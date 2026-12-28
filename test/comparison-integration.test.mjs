import assert from 'node:assert/strict';
import { before,after,test } from 'node:test';
import { mkdir,mkdtemp,readFile,writeFile,rm,cp,rename,symlink,readdir } from 'node:fs/promises';
import { join,resolve,isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { capture,compareCaptures } from '../dist/index.js';
import { decodePng } from '../dist/pixels.js';
import { loadCapture } from '../dist/capture-input.js';
import { comparisonFixture } from './fixtures/comparison-server.mjs';
const exec=promisify(execFile),json=async p=>JSON.parse(await readFile(p,'utf8'));
let fixture,root,evidence,bundle;
before(async()=>{fixture=await comparisonFixture();root=await mkdtemp(join(tmpdir(),'viewportsift-compare-'));await mkdir(resolve('artifacts'),{recursive:true});evidence=await mkdtemp(resolve('artifacts','comparison-'));});
after(async()=>{try{await fixture?.close();}finally{if(root)await rm(root,{recursive:true,force:true});}});
const cli=(args,env=process.env)=>exec(process.execPath,['dist/cli.js',...args],{env,timeout:90000});
test('compiled compare CLI creates real portable evidence for both viewports', {timeout:120000},async()=>{
  bundle=join(evidence,'review');
  const r=await cli(['compare',fixture.origin+'/baseline',fixture.origin+'/candidate','--out',bundle,'--threshold','0','--include-aa']);
  assert.match(r.stdout,/Comparison complete/);
  const result=await json(join(bundle,'comparison.json'));
  assert.equal(result.status,'complete');assert.equal(result.outcome,'differences-observed');assert.equal(result.schemaVersion,1);assert.equal(result.evidenceSynchronization,'sequential-not-atomic');
  assert.equal(result.algorithm.includeAA,true);assert.equal(result.algorithm.threshold,0);
  const a=await loadCapture(join(bundle,'baseline')),b=await loadCapture(join(bundle,'candidate'));
  for(const v of result.viewports){
    assert.equal(v.compatibility.status,'compatible');assert.equal(v.status,'complete');
    assert(v.pixels.first.exactChangedPixels>0);assert(v.stability.overlapPixels>0);assert(v.stability.consistentOutsideVariationPixels>0);
    assert.equal(v.stability.crossUnionPixels,v.stability.overlapPixels+v.stability.outsideVariationPixels);
    assert.equal(v.stability.outsideVariationPixels,v.stability.consistentOutsideVariationPixels+v.stability.onePairOutsideVariationPixels);
    const aa=a.viewports.get(v.profile)[0].image,bb=b.viewports.get(v.profile)[0].image;
    let exact=0;for(let p=0;p<aa.data.length;p+=4)if(aa.data.readUInt32LE(p)!==bb.data.readUInt32LE(p))exact++;
    assert.equal(exact,v.pixels.first.exactChangedPixels);
    for(const path of Object.values(v.evidence)){assert(!isAbsolute(path));const im=decodePng(await readFile(join(bundle,path)));assert.equal(im.width,aa.width);assert.equal(im.height,aa.height);}
    const stable=decodePng(await readFile(join(bundle,v.evidence.stabilityMask)));
    const color=(x,y)=>[...stable.data.subarray((y*stable.width+x)*4,(y*stable.width+x)*4+4)];
    assert.deepEqual(color(12,12),[245,158,11,255]);assert.deepEqual(color(200,120),[220,38,38,255]);
    const raw=decodePng(await readFile(join(bundle,v.evidence.firstMask)));assert.equal(raw.data[(12*raw.width+12)*4+3],255);
    const g=await json(join(bundle,v.geometry.path));const change=g.changes.find(c=>c.before.testId==='review');
    assert.equal(change.evidence,'test-id');assert.equal(change.delta.width,60);assert.equal(change.repeatMeasurement,'no-observed-within-version-movement');
    const aria=await json(join(bundle,v.aria.path));assert(aria.first.edits.some(e=>e.kind==='added'&&e.text.includes('Review changes')));
    assert(aria.baselineVariation.edits.length>0);assert(aria.candidateVariation.edits.length>0);
  }
});
test('saved captures compare without browser installation and copy only necessary evidence', {timeout:120000},async()=>{
  const a=join(root,'a'),b=join(root,'b');
  await cp(join(bundle,'baseline'),a,{recursive:true});await cp(join(bundle,'candidate'),b,{recursive:true});
  await writeFile(join(a,'unrelated.txt'),'do not copy');
  const out=join(root,'portable');
  const noBrowser=join(root,'no-browser');await mkdir(noBrowser);
  await cli(['compare-captures',a,b,'--out',out,'--viewport','mobile','--threshold','0','--include-aa'],{...process.env,PLAYWRIGHT_BROWSERS_PATH:noBrowser});
  await rm(a,{recursive:true});await rm(b,{recursive:true});
  assert.equal((await json(join(out,'comparison.json'))).status,'complete');
  assert(!(await readdir(join(out,'baseline'))).includes('unrelated.txt'));
  assert.equal((await loadCapture(join(out,'baseline'))).manifest.status,'complete');
  assert.equal((await loadCapture(join(out,'candidate'))).manifest.status,'complete');
});
test('static capture comparison succeeds without differences; absent viewport is partial', {timeout:120000},async()=>{
  const a=join(root,'static-a'),b=join(root,'static-b');
  await capture({url:fixture.origin+'/static',out:a,viewport:'desktop'});
  await capture({url:fixture.origin+'/static',out:b,viewport:'desktop'});
  const good=await compareCaptures({baseline:a,candidate:b,out:join(root,'same'),viewport:'desktop'});
  assert.equal(good.status,'complete');assert.equal(good.outcome,'no-differences-observed');
  assert.equal(good.viewports[0].pixels.first.exactChangedPixels,0);
  const missing=await compareCaptures({baseline:a,candidate:b,out:join(root,'absent')});
  assert.equal(missing.status,'partial');assert.equal(missing.viewports[1].status,'failed');
});
async function modified(name,mutate,alsoMetadata=false){
  const a=join(root,name);await cp(join(bundle,'baseline'),a,{recursive:true});
  const m=await json(join(a,'manifest.json'));await mutate(m,a);
  await writeFile(join(a,'manifest.json'),JSON.stringify(m));
  if(alsoMetadata)for(const v of m.viewports)await writeFile(join(a,v.metadata),JSON.stringify(v));
  return a;
}
test('untrusted input schema, hash, paths and missing repeats fail closed', {timeout:120000},async()=>{
  const cases=[
    ['version',m=>m.schemaVersion=99,false],['types',m=>m.settings.deviceScaleFactor='1',false],
    ['hash',m=>m.viewports[0].samples[0].screenshot.sha256='0'.repeat(64),true],
    ['traversal',m=>m.viewports[0].samples[0].screenshot.path='../secret.png',false],
    ['absolute',m=>m.viewports[0].samples[0].geometry=resolve('secret.json'),false],
    ['windows-path',m=>m.viewports[0].samples[0].aria='desktop\\aria.yaml:stream',false],
    ['missing-repeat',async(m,a)=>rm(join(a,'desktop','repeat.png')),false],
    ['partial-input',m=>m.status='partial',false],
    ['bad-geometry',async(m,a)=>writeFile(join(a,'desktop','geometry.json'),'{"elements":[]}'),false],
    ['bad-aria',async(m,a)=>writeFile(join(a,'desktop','aria.yaml'),Buffer.from([0xff,0x00])),false]
  ];
  for(const [name,mutate,meta] of cases){
    const a=await modified(name,mutate,meta);
    const out=join(root,'reject-'+name);
    const r=await compareCaptures({baseline:a,candidate:join(bundle,'candidate'),out,viewport:'desktop'});
    assert.equal(r.status,'failed',name);assert.equal(r.outcome,'unknown');assert(r.errors.length,name);
    assert.equal((await json(join(out,'comparison.json'))).status,'failed');
  }
});
test('symlink and junction escape, overlapping and nonempty output rejected', {timeout:120000},async()=>{
  const a=await modified('link-input',()=>{});
  const outside=join(root,'outside');await rename(join(a,'desktop'),outside);
  await symlink(outside,join(a,'desktop'),process.platform==='win32'?'junction':'dir');
  const r=await compareCaptures({baseline:a,candidate:join(bundle,'candidate'),out:join(root,'link-reject'),viewport:'desktop'});
  assert.equal(r.status,'failed');assert.match(r.errors[0],/symlink|root/);
  const input=join(bundle,'baseline'),candidate=join(bundle,'candidate');
  const args={baseline:input,candidate};
  for(const out of [input,join(input,'nested'),bundle])await assert.rejects(compareCaptures({...args,out}),/overlap/);
  const alias=join(root,'alias');await symlink(input,alias,process.platform==='win32'?'junction':'dir');
  await assert.rejects(compareCaptures({...args,out:join(alias,'nested')}),/overlap/);
  const occupied=join(root,'occupied');await mkdir(occupied);await writeFile(join(occupied,'keep'),'keep');
  await assert.rejects(compareCaptures({...args,out:occupied}),/empty/);assert.equal(await readFile(join(occupied,'keep'),'utf8'),'keep');
});
test('environment mismatch needs acknowledgement; dimensions remain incompatible', {timeout:120000},async()=>{
  const a=await modified('platform',m=>{m.platform=m.platform==='win32'?'linux':'win32';});
  const candidate=join(bundle,'candidate'),opts={baseline:a,candidate,viewport:'desktop'};
  const refused=await compareCaptures({...opts,out:join(root,'env-reject')});
  assert.equal(refused.status,'failed');assert.equal(refused.viewports[0].compatibility.status,'environment-mismatch');
  const accepted=await compareCaptures({...opts,out:join(root,'env-allow'),allowEnvironmentMismatch:true});
  assert.equal(accepted.status,'complete');assert(accepted.viewports[0].warnings.some(w=>w.includes('environments differ')));
  const dimensions=await modified('dimensions',m=>{m.viewports[0].viewport.width=1;m.viewports[0].samples.forEach(s=>s.screenshot.width=1);},true);
  assert.equal((await compareCaptures({baseline:dimensions,candidate,out:join(root,'dimension-reject'),viewport:'desktop',allowEnvironmentMismatch:true})).status,'failed');
});
test('CLI invalid comparison flags and failed capture cannot exit success', {timeout:120000},async()=>{
  for(const args of [['compare','bad','bad','--out','x'],['compare-captures','a','b','--out','x','--threshold','2'],['compare-captures','a','b','--out','x','--timeout','1000']])await assert.rejects(cli(args),e=>e.code===2);
  await assert.rejects(cli(['compare-captures',join(root,'missing'),join(bundle,'candidate'),'--out',join(root,'no-output')]),e=>e.code===1);
});
