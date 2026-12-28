import {cp} from 'node:fs/promises';
import {compareCaptures} from '../dist/compare.js';
import {decodePng,encodePng} from '../dist/pixels.js';
import {sha256} from '../dist/artifacts.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm,rename,truncate} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {report} from '../dist/report.js';

const attack='</script><img src=https://invalid.example onerror=window.pwned=1> Ω 😀';
const cli=(...args)=>promisify(execFile)(process.execPath,['dist/cli.js',...args]);
const out=resolve('artifacts/review');
const local=async()=>{
  const counts={};
  const server=createServer((req,res)=>{
    const b=req.url==='/b',flip=((counts[req.url]=(counts[req.url]||0)+1)+Number(b))%2;
    res.writeHead(200,{'content-type':'text/html;charset=utf-8'});
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>
    *{box-sizing:border-box}body{margin:0;font:16px/1.5 Arial;color:#143437;background:#f6f7f1}
    header{display:flex;align-items:center;gap:42px;font-size:14px;padding:16px 6%;background:white}
    strong{font-size:23px;margin-right:auto;letter-spacing:-1px}main{margin:3% 6%}
    section{padding:4%;background:#0b4545;color:white;border-radius:10px;position:relative;overflow:hidden}
    section:before,section:after{content:'';position:absolute;width:35vw;height:35vw;right:-3%;top:-18%;border-radius:50%;background:#ffbd5c}
    section:after{right:9%;top:28%;background:#00887d;box-shadow:100px 60px 0 #b2dfbb}
    h1{font-size:clamp(30px,4vw,60px);line-height:1.07;letter-spacing:-2px;margin:16px 0 24px}
    button{height:46px;width:${b?194:144}px;background:${b?'#ffcd70':'white'};border:none;border-radius:6px;font-weight:bold;color:#143437}
    article{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
    div{padding:20px;background:white;border:1px solid #d2dcd5;border-radius:8px}
    small{float:right;color:#38635b;font-size:14px}
    i{display:inline-block;width:10px;height:10px;background:${flip?'#ea872b':'#00887d'};border-radius:50%}
    @media(max-width:650px){article{grid-template-columns:1fr}header span,section:before,section:after{display:none}section{padding:24px}small{float:none;display:block}}
    </style><header><strong>◒ Fieldwork</strong><span>Journal</span><span>Workshops</span><b>My library</b></header>
    <main><section>FIELD NOTES　 /　 07<h1>Make space for<br>better ideas.</h1>
    <button data-testid="join">${b?'Reserve your place':'Join session'}</button></section>
    <h2><small><i></i>　${flip?'12':'13'} online</small>Upcoming workshops</h2>
    <article>${['Sketch in layers','Living systems','Colour in print'].map((label,i)=>'<div id="dup">0'+(i+1)+'　 /　 Studio<h3>'+label+'</h3>June '+(10+i)+'　 ·　 '+(40+i*5)+' min</div>').join('')}</article>
    <p role="img" id="${attack}" aria-label="${attack}">Studio archive</p></main>`);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {server,url:'http://127.0.0.1:'+server.address().port};
};
test('standalone real comparison, interaction, feedback and offline isolation',{timeout:150000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'review-')),bundle=join(dir,'bundle');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {server,url}=await local();
  try{await cli('compare',url+'/a',url+'/b','--out',bundle)}finally{server.close();server.closeAllConnections()}
  await mkdir(out,{recursive:true});
  const html=join(out,'report.html');
  await copyFile(join(bundle,'report.html'),html);
  await rename(bundle,join(dir,'hidden'));
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>{if(!r.url().startsWith('data:')&&r.url()!==pathToFileURL(html).href)requests.push(r.url())});
  await page.goto(pathToFileURL(html).href);
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const select=(label,index)=>page.getByLabel(label,{exact:true}).selectOption({index});
  const shot=async(name,width,height)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);await Promise.all([...document.images].map(i=>i.decode()))});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:join(out,name+'.png')});
  };
  assert.deepEqual(errors,[]);
  await shot('desktop',1920,1080);
  const slider=page.getByRole('slider'),box=await slider.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+10);await page.mouse.down();
  await page.mouse.move(box.x+box.width*.77,box.y+10);await page.mouse.up();
  assert(Number(await slider.inputValue())>70);
  await slider.press('Home');assert.equal(await slider.inputValue(),'0');
  await slider.press('End');assert.equal(await slider.inputValue(),'100');
  await slider.press('ArrowLeft');assert.equal(await slider.inputValue(),'99');
  for(const name of ['Baseline','Candidate','Pixel diff','Stability','Side by side']){
    await click(name);assert.equal(await page.locator('img').count(),name==='Side by side'?2:1);
    assert.equal(await page.locator('img').first().getAttribute('alt'),(name==='Side by side'?'Baseline':name)+' · '+(name==='Stability'?'Both pairs':'First pair'));
  }
  await select('Sample pair',1);await click('Layout');
  await page.getByRole('button',{name:/test: join/}).click();
  await shot('layout',1280,720);
  for(const [cls,width] of [['before',144],['after',194]]){
    const b=await page.locator('.'+cls).boundingBox(),frame=await page.locator('.frame').first().boundingBox();
    assert(Math.abs(b.width*1280/frame.width-width)<1);
  }
  assert.match(await page.locator('aside').innerText(),/ambiguous/);
  await click('ARIA');assert(await page.locator('.added').count());assert(await page.locator('.removed').count());
  await select('Snapshot',1);assert((await page.locator('aside').textContent()).includes('Ω'));
  await select('Viewport',1);await click('Candidate');await click('Pixels');
  await shot('phone',390,844);
  assert.equal(await page.locator('img').evaluate(i=>i.naturalWidth),390);
  await select('Viewport',0);await page.setViewportSize({width:1280,height:720});
  await click('Candidate');await select('Zoom',2);await click('＋ Region');
  const frame=await page.locator('.frame').boundingBox();
  await page.mouse.move(frame.x+100,frame.y+100);await page.mouse.down();await page.mouse.move(frame.x+300,frame.y+160);await page.mouse.up();
  await page.getByLabel('Review note').fill('Check the button');await click('Save note');
  await click('Edit');await page.getByLabel('Review note').fill(attack);await click('Save note');
  await select('Zoom',0);await shot('note',1440,900);
  const region=await page.locator('.region').boundingBox();
  assert(Math.abs(region.width*1280/(await page.locator('.frame').boundingBox()).width-200)<1);
  for(const [label,file] of [['JSON','review.json'],['Markdown','review.md']]){
    const [d]=await Promise.all([page.waitForEvent('download'),click('Export '+label)]);await d.saveAs(join(out,file));
  }
  const json=join(out,'review.json'),doc=JSON.parse(await readFile(json,'utf8'));
  assert.deepEqual(doc.notes[0].rect,{x:100,y:100,width:200,height:60});
  assert.match(await readFile(join(out,'review.md'),'utf8'),/Reviewer request/);
  assert.match(await page.locator('aside').innerText(),/unsaved/);
  await click('I saved this JSON');
  await click('Delete');await page.locator('input[type=file]').setInputFiles(json);
  await page.locator('.note').waitFor();assert.equal(await page.locator('.note pre').textContent(),attack);
  doc.notes[0].rect.x=-1;
  await page.locator('input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
  await page.getByText(/Import rejected/).waitFor();
  assert.equal(await page.evaluate(()=>window.pwned),undefined);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  await rename(join(dir,'hidden'),bundle);
  await assert.rejects(report(bundle),/EEXIST/);
  const path=join(bundle,'comparison.json'),original=JSON.parse(await readFile(path,'utf8'));
  for(const mutate of [c=>c.extra=attack,c=>c.schemaVersion=9,c=>c.viewports[0].evidence.diff='../secret.png',c=>c.viewports[0].pixels.first.exactChangedPixels=-1]){
    const c=structuredClone(original);mutate(c);await writeFile(path,JSON.stringify(c));await assert.rejects(report(bundle,'invalid.html'));
  }
  await assert.rejects(report(bundle,'../elsewhere.html'));
  const partial=structuredClone(original);partial.status='partial';partial.outcome='unknown';
  partial.viewports[1]={profile:'mobile',status:'failed',outcome:'unknown',errors:[attack],warnings:[]};
  await writeFile(path,JSON.stringify(partial));
  const hostile=await report(bundle,'hostile.html');
  page.once('dialog',d=>d.accept());
  await page.goto(pathToFileURL(hostile).href);
  await select('Viewport',1);
  assert((await page.locator('aside').textContent()).includes(attack));
  assert.equal(await page.locator('img').count(),0);
  assert.equal(await page.evaluate(()=>window.pwned),undefined);
  await writeFile(path,JSON.stringify(original));
  const derived=join(bundle,'desktop','geometry-diff.json');
  const backup=await readFile(derived);
  await truncate(derived,24*1024*1024+1);
  await assert.rejects(report(bundle,'oversized.html'),/bounded regular/);
  await writeFile(derived,backup);
  const png=join(bundle,'desktop','diff.png');await writeFile(png,'not png');await assert.rejects(report(bundle,'bad.html'));
  await rm(png);await assert.rejects(report(bundle,'missing.html'));
  await truncate(path,1048577);await assert.rejects(report(bundle,'large.html'));
});

test('observed outcomes, incomplete inventory and unavailable profiles stay distinct',{timeout:120000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scope-truth-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {server,url}=await local();
  const a=join(dir,'a'),b=join(dir,'b');
  try{await cli('capture',url+'/a','--out',a,'--viewport','desktop')}finally{server.close();server.closeAllConnections()}
  await cp(a,b,{recursive:true});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  async function check(name,viewport='desktop'){
    const out=join(dir,name);
    const result=await compareCaptures({baseline:a,candidate:b,out,viewport,allowEnvironmentMismatch:true});
    const file=await report(out);
    await page.goto(pathToFileURL(file).href);
    assert.equal(await page.locator('.status').textContent(),result.status+' · '+result.outcome.replaceAll('-',' '));
    return result.viewports[0];
  }
  const same=await check('same');
  assert.equal(same.geometry.ambiguousCandidate,3);
  assert.equal(same.outcome,'no-differences-observed');assert(same.stability.variationPixels>0);
  assert.equal(same.stability.crossUnionPixels,0);
  await check('partial','both');
  await page.getByLabel('Viewport',{exact:true}).selectOption({index:1});
  assert.match(await page.locator('aside').innerText(),/unavailable/i);
  assert.equal(await page.locator('img').count(),0);
  const path=join(b,'manifest.json'),m=JSON.parse(await readFile(path,'utf8')),view=m.viewports[0];
  const shot=view.samples[0].screenshot,png=join(b,shot.path),im=decodePng(await readFile(png));
  im.data[0]^=1;const bytes=encodePng(im);shot.sha256=sha256(bytes);
  await writeFile(png,bytes);await writeFile(join(b,view.metadata),JSON.stringify(view));
  await writeFile(path,JSON.stringify(m));
  const subtle=await check('exact');
  assert.equal(subtle.pixels.first.exactChangedPixels,1);assert.equal(subtle.pixels.first.thresholdedChangedPixels,0);
  assert.match(await page.locator('aside').innerText(),/Exact changes count/);
  m.platform='another platform';await writeFile(path,JSON.stringify(m));
  const geometry=join(b,view.samples[0].geometry),g=JSON.parse(await readFile(geometry,'utf8'));
  g.truncated=true;g.elements.find(e=>!e.id&&!e.testId).rect.x+=3;
  await writeFile(geometry,JSON.stringify(g));
  const incomplete=await check('truncated');
  assert.equal(incomplete.outcome,'unknown');
  await page.getByRole('button',{name:'Layout',exact:true}).click();
  const text=await page.locator('aside').innerText();
  assert.match(text,/truncated/);assert.match(text,/environments differ/);assert.match(text,/· low/);
});

test('test-owned browser exits after context shutdown',{timeout:30000},async()=>{
  const server=await chromium.launchServer();
  const proc=server.process();
  try{
    const client=await chromium.connect(server.wsEndpoint());
    const context=await client.newContext();
    const page=await context.newPage();
    await page.route('**/*',()=>{});
    await assert.rejects(page.goto('http://127.0.0.1:31234/stall',{timeout:300}),/Timeout/);
    await context.close();assert.equal(client.contexts().length,0);
    const next=await client.newPage();await next.setContent('<button>Recovered</button>');
    assert.equal(await next.innerText('button'),'Recovered');
    await client.close();
  }finally{await server.close()}
  assert(proc.exitCode!==null||proc.signalCode!==null);
});
