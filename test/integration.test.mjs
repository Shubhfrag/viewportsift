import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, isAbsolute } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { capture } from '../dist/index.js';
import { sha256,pngDimensions } from '../dist/artifacts.js';
import { startFixture } from './fixtures/server.mjs';
const exec = promisify(execFile);
let fixture, root;
const evidence = resolve('artifacts','review space 日本語');
const json = async path => JSON.parse(await readFile(path,'utf8'));
before(async () => {
  fixture = await startFixture();
  root = await mkdtemp(join(tmpdir(),'diffscope-test-'));
  await mkdir(evidence,{recursive:true});
});
after(async () => { try { await fixture?.close(); } finally { if(root) await rm(root,{recursive:true,force:true}); } });

async function verify(out, expected, stability) {
  const m = await json(join(out,'manifest.json'));
  assert.equal(m.schemaVersion,1); assert.equal(m.status,'complete'); assert.deepEqual(m.requestedViewports,expected);
  assert.equal(m.browser.name,'chromium'); assert.match(m.browser.version,/^\d+\./); assert.equal(m.playwrightVersion,'1.57.0');
  assert.equal(m.platform,process.platform); assert.equal(m.nodeVersion,process.version);
  assert.equal(m.settings.deviceScaleFactor,1); assert.equal(m.settings.timezoneId,'UTC');
  for(const view of m.viewports) {
    assert.equal(view.status,'complete'); assert.equal(view.stability,stability); assert.equal(view.samples.length,2);
    assert.deepEqual(await json(join(out,view.metadata)),view);
    const images=[];
    for(const s of view.samples) {
      assert.equal(s.status,'complete'); assert.equal(s.httpStatus,200); assert(s.durationMs>=0);
      for(const p of [s.screenshot.path,s.geometry,s.aria,view.metadata]) { assert(!isAbsolute(p)); assert(!p.split('/').includes('..')); }
      const image=await readFile(join(out,s.screenshot.path)); images.push(image);
      const dims=view.profile==='desktop'?{width:1280,height:720}:{width:390,height:844};
      assert.deepEqual(pngDimensions(image),dims);
      assert.deepEqual({width:s.screenshot.width,height:s.screenshot.height},dims);
      assert.equal(sha256(image),s.screenshot.sha256);
      const geometry=await json(join(out,s.geometry));
      assert.equal(geometry.coordinateSpace,'viewport-css-pixels');
      const button=geometry.elements.find(e=>e.id==='review');
      assert.equal(button.rect.width,stability==='different-encoded-png'&&s.index===2?180:120);
      assert.equal(button.rect.height,40); assert.equal(button.testId,'review'); assert(button.path.startsWith('html >'));
      assert(!geometry.elements.some(e=>e.tag==='div'&&e.rect.height===0));
      const aria=await readFile(join(out,s.aria),'utf8');
      assert.match(aria,/heading "DiffScope fixture"/); assert.match(aria,/button "Review(?: changes)?"/);
      assert.match(aria,/fresh/); assert.doesNotMatch(aria,/reused/);
    }
    assert.equal(images[0].equals(images[1]),stability==='identical-encoded-png');
  }
  return m;
}

test('built CLI captures both static viewports, fresh contexts and complete artifacts', {timeout:90000}, async()=>{
  const out=join(evidence,'static');
  const r=await exec(process.execPath,['dist/cli.js','capture',fixture.origin+'/static?token=secret#fragment','--out',out],{timeout:85000});
  assert.match(r.stdout,/Capture complete/);
  const m=await verify(out,['desktop','mobile'],'identical-encoded-png');
  assert.equal(m.requestedUrl,fixture.origin+'/static');
  assert(!JSON.stringify(m).includes('secret'));
});
test('public API detects controlled dynamic samples in mobile profile', {timeout:90000}, async()=>{
  const out=join(evidence,'dynamic');
  const m=await capture({url:fixture.origin+'/dynamic',out,viewport:'mobile'});
  assert.equal(m.status,'complete');
  await verify(out,['mobile'],'different-encoded-png');
});
test('desktop profile and redacted redirected URL', {timeout:90000}, async()=>{
  const out=join(root,'redirect');
  const m=await capture({url:fixture.origin+'/redirect?token=initial',out,viewport:'desktop'});
  assert.equal(m.status,'complete'); assert.equal(m.viewports[0].samples[0].finalUrl,fixture.origin+'/static');
  assert(!JSON.stringify(m).includes('secret')); await verify(out,['desktop'],'identical-encoded-png');
});
test('HTTP 404, 500 and connection abort produce failed manifests', {timeout:90000}, async()=>{
  for(const [path,code] of [['missing','http-status'],['error','http-status'],['abort','navigation-failed']]) {
    const out=join(root,path);
    const m=await capture({url:fixture.origin+'/'+path,out,viewport:'desktop',timeoutMs:5000});
    assert.equal(m.status,'failed'); assert.equal(m.viewports[0].stability,'incomplete');
    for(const s of m.viewports[0].samples) { assert.equal(s.status,'failed'); assert(!s.screenshot); assert.equal(s.errors[0].code,code); }
    assert.equal((await json(join(out,'manifest.json'))).status,'failed');
  }
});
test('navigation and readiness deadlines, CLI exit and cleanup', {timeout:90000}, async()=>{
  for(const [path,stage] of [['hang','navigation'],['font-hang','readiness']]) {
    const out=join(root,path);
    const start=Date.now();
    await assert.rejects(exec(process.execPath,['dist/cli.js','capture',fixture.origin+'/'+path,'--out',out,'--viewport','desktop','--timeout','2500'],{timeout:30000}),e=>e.code===1 && e.stderr.includes(stage));
    assert(Date.now()-start<30000);
    const m=await json(join(out,'manifest.json')); assert.equal(m.status,'failed');
    assert(m.viewports[0].samples.every(s=>s.errors[0].code.startsWith(stage)));
  }
  const m=await capture({url:fixture.origin+'/static',out:join(root,'after-failure'),viewport:'desktop'});
  assert.equal(m.status,'complete');
});
test('geometry collection limit is observable', {timeout:90000}, async()=>{
  const out=join(root,'large');
  const m=await capture({url:fixture.origin+'/large',out,viewport:'desktop'});
  assert.equal(m.status,'complete');
  for(const s of m.viewports[0].samples) {
    assert(s.warnings.some(w=>w.includes('truncated')));
    const g=await json(join(out,s.geometry)); assert.equal(g.truncated,true); assert.equal(g.elements.length,2000);
  }
});
test('CLI protects nonempty directories and rejects file output', {timeout:30000}, async()=>{
  const dir=join(root,'occupied'); await mkdir(dir); await writeFile(join(dir,'keep.txt'),'keep');
  for(const out of [dir,join(dir,'keep.txt')]) await assert.rejects(exec(process.execPath,['dist/cli.js','capture',fixture.origin,'--out',out],{timeout:10000}),e=>e.code===1);
  assert.equal(await readFile(join(dir,'keep.txt'),'utf8'),'keep');
});
