import {studio} from './fixtures/studio.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,stat,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import os from 'node:os';
const dir=resolve('artifacts/demo');await mkdir(dir,{recursive:true});
const a=await studio(),b=await studio(true);
const run=async(label,...args)=>{
  const start=performance.now();
  const {stdout,stderr}=await promisify(execFile)(process.execPath,['--import','./test/rss.mjs','dist/cli.js',...args]);
  console.log('PERF',label,Math.round(performance.now()-start),stderr.match(/RSS=\d+/)?.[0]);
  return stdout;
};
const size=async p=>(await stat(p)).isDirectory()?(await Promise.all((await readdir(p)).map(n=>size(join(p,n))))).reduce((a,b)=>a+b,0):(await stat(p)).size;
const browser=await chromium.launch();
try{
  console.log('PERF',process.platform,os.cpus()[0].model,browser.version());
  const demo=join(dir,'review'),large=join(dir,'large');
  const command=['compare',a.url,b.url,'--out','artifacts/demo/review','--wait','250'];
  const stdout=await run('both',...command);
  await writeFile(join(dir,'terminal.txt'),'node dist/cli.js '+command.join(' ')+'\n'+stdout);
  assert.match(await readFile(join(demo,'baseline/desktop/aria.yaml'),'utf8'),/April planning/);
  await run('capture','capture',a.url,'--viewport','desktop','--out',join(dir,'single'));
  await run('desktop','compare',a.url+'/large',b.url+'/large','--out',large,'--viewport','desktop','--wait','250');
  await run('saved','compare-captures',join(large,'baseline'),join(large,'candidate'),'--out',join(dir,'saved'),'--viewport','desktop');
  await run('report','report',large,'--name','second.html');
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  for(const path of [large,demo]){
    const start=performance.now(),file=join(path,'report.html');
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
    const ms=Math.round(performance.now()-start);
    const g=JSON.parse(await readFile(join(path,'baseline/desktop/geometry.json')));
    console.log('PERF open',ms,'html',await size(file),'bundle',await size(path),'elements',g.elements.length);
    if(path===large){assert(g.elements.length>1500&&!g.truncated);continue}
    await page.screenshot({path:join(dir,'hero.png')});
  }
  await run('mobile-only','compare',a.url+'/mobile',b.url+'/mobile','--wait','250','--out',join(dir,'mobile'));
  const m=JSON.parse(await readFile(join(dir,'mobile/comparison.json')));
  assert.equal(m.viewports[0].pixels.first.exactChangedPixels,0);
  assert(m.viewports[1].pixels.first.thresholdedChangedPixels>0);
}finally{await browser.close();a.close();b.close()}
