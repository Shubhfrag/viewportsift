import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startFixture } from './fixtures/server.mjs';
const exec=promisify(execFile);
test('pack allowlist, fresh consumer install and installed compiled CLI capture', {timeout:180000}, async()=>{
  const temp=await mkdtemp(join(tmpdir(),'viewportsift-pack-'));
  const fixture=await startFixture();
  try {
    const npm=process.env.npm_execpath;
    assert(npm,'Run through npm run test:package');
    const r=await exec(process.execPath,[npm,'pack','--json','--pack-destination',temp],{timeout:30000});
    const [pack]=JSON.parse(r.stdout);
    assert(pack.files.some(f=>f.path==='dist/cli.js')); assert(pack.files.some(f=>f.path==='dist/index.d.ts'));
    for(const f of pack.files) assert(/^(dist\/[^/]+\.(js|d\.ts)|package\.json|README\.md|LICENSE)$/.test(f.path),f.path);
    const app=join(temp,'consumer'); await mkdir(app); await writeFile(join(app,'package.json'),'{"private":true}');
    await exec(process.execPath,[npm,'install','--prefer-offline','--fetch-retries=0','--fetch-timeout=20000','--ignore-scripts','--no-audit','--no-fund',join(temp,pack.filename)],{cwd:app,timeout:45000});
    const installed=join(app,'node_modules','viewportsift','dist','cli.js');
    await access(join(app,'node_modules','.bin',process.platform==='win32'?'viewportsift.cmd':'viewportsift'));
    const version=await exec(process.execPath,[npm,'exec','--offline','--','viewportsift','--version'],{cwd:app,timeout:10000});
    assert.equal(version.stdout.trim(),'0.1.0');
    const help=await exec(process.execPath,[installed,'--help'],{cwd:app});
    assert.match(help.stdout,/viewportsift report/);
    const demo=join(temp,'url-comparison');
    await exec(process.execPath,[installed,'compare',fixture.origin,fixture.origin,'--out',demo,'--viewport','desktop'],{cwd:app,timeout:60000});
    const {chromium}=await import('playwright');
    const {pathToFileURL}=await import('node:url');
    const browser=await chromium.launch();
    try{
      const page=await browser.newPage();
      await page.goto(pathToFileURL(join(demo,'report.html')).href);
      assert.equal(await page.locator('img').first().evaluate(i=>i.naturalWidth),1280);
    }finally{await browser.close()}
    const out=join(temp,'capture');
    await exec(process.execPath,[installed,'capture',fixture.origin,'--out',out,'--viewport','desktop'],{timeout:30000});
    assert.equal(JSON.parse(await readFile(join(out,'manifest.json'),'utf8')).status,'complete');
    const comparison=join(temp,'comparison');
    await exec(process.execPath,[installed,'compare-captures',out,out,'--out',comparison,'--viewport','desktop'],{timeout:30000,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:join(temp,'missing-browser')}});
    assert.equal(JSON.parse(await readFile(join(comparison,'comparison.json'),'utf8')).status,'complete');
    await access(join(comparison,'report.html'));
    await exec(process.execPath,[installed,'report',comparison,'--name','second.html'],{cwd:app,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:join(temp,'missing-browser')}});
    assert.deepEqual(await readFile(join(comparison,'report.html')),await readFile(join(comparison,'second.html')));
    await exec(process.execPath,[npm,'uninstall','--offline','--no-audit','--ignore-scripts',pack.name],{cwd:app});
    await assert.rejects(access(installed));
    console.log('Pack bytes',pack.size,'files',pack.files.length);
    await mkdir(resolve('artifacts'),{recursive:true});
    await writeFile(resolve('artifacts','package-files.json'),JSON.stringify(pack,null,2));
  } finally { await fixture.close(); await rm(temp,{recursive:true,force:true}); }
});
