import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Reader,captureRoot,loadCapture } from './capture-input.js';
import { analyzeView,type ComparisonResult,type ViewComparison } from './compare.js';
import { decodePng,encodePng,imageLimits } from './pixels.js';
import { sha256 } from './artifacts.js';
import { review,css } from './review.js';

const MiB=1024*1024;
function valid(ok:unknown):asserts ok {
  if(!ok) throw new Error('Invalid or inconsistent comparison evidence.');
}
function messages(a:string[]){
  valid(Array.isArray(a)&&a.length<=100&&a.every(x=>typeof x==='string'&&x.length<=4096));
  return a;
}
const parse=(b:Buffer)=>JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(b));

// Replay the engine against validated captures. Only engine-generated paths
// reach Reader. Compare decoded pixels to tolerate different PNG encoders.
export async function report(input:string,name='report.html'){
  valid(/^[a-zA-Z0-9_-]{1,64}\.html$/.test(name)&&! /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name));
  const root=await captureRoot(input),reader=new Reader(root);
  const raw= await reader.read('comparison.json',MiB);
  const c:ComparisonResult=parse(raw),a=c.algorithm;
  valid(Object.keys(c).every(k=>'schemaVersion diffscopeVersion status outcome baseline candidate requestedViewports algorithm allowEnvironmentMismatch evidenceSynchronization viewports warnings errors startedAt durationMs'.split(' ').includes(k)));
  valid(Object.keys(a).every(k=>'name version threshold includeAA exact geometryToleranceCssPx'.split(' ').includes(k)));
  valid(c.schemaVersion===1&&c.baseline==='baseline/manifest.json'&&c.candidate==='candidate/manifest.json'
    &&typeof c.diffscopeVersion==='string'&&typeof c.startedAt==='string'&&Number.isFinite(Date.parse(c.startedAt))
    &&Number.isFinite(c.durationMs)&&c.durationMs>=0&&typeof c.allowEnvironmentMismatch==='boolean'
    &&c.evidenceSynchronization==='sequential-not-atomic'&&a.name==='pixelmatch'&&a.version==='7.1.0'
    &&a.geometryToleranceCssPx===0.5&&a.exact==='decoded-rgba'&&typeof a.includeAA==='boolean'
    &&Number.isFinite(a.threshold)&&a.threshold>=0&&a.threshold<=1);
  valid(Array.isArray(c.viewports)&&c.viewports.length>=1&&c.viewports.length<=2
    &&new Set(c.requestedViewports).size===c.viewports.length
    &&isDeepStrictEqual(c.requestedViewports,c.viewports.map(v=>v.profile))
    &&c.requestedViewports.every(p=>p==='desktop'||p==='mobile'));
  const errors=messages(c.errors);
  const complete=c.viewports.every(v=>v.status==='complete')&&!errors.length;
  valid(c.status===(complete?'complete':'partial')&&c.outcome===(complete?
    c.viewports.some(v=>v.outcome==='differences-observed')?'differences-observed':'no-differences-observed':'unknown'));
  const left=await loadCapture(join(root,'baseline')),right=await loadCapture(join(root,'candidate'));
  let budget=64*MiB;
  const views=[];
  for(const v of c.viewports){
    const p=v.profile;
    const warnings=[...messages(v.errors),...messages(v.warnings)];
    if(v.status==='failed'){
      valid(v.outcome==='unknown'&&v.errors.length&&!v.evidence&&!v.geometry&&!v.aria&&!v.pixels&&!v.stability&&!v.dimensions);
      views.push({profile:p,status:v.status,warnings});continue;
    }
    const x=left.viewports.get(p),y=right.viewports.get(p);
    valid(x&&y);
    const expected:ViewComparison={profile:p,status:'failed',outcome:'unknown',warnings:[],errors:[]};
    const images:Record<string,string>={},details:Record<string,unknown>={};
    function embed(key:string,bytes:Buffer){
      budget-=4*Math.ceil(bytes.length/3);
      valid(budget>=0);
      images[key]='data:image/png;base64,'+bytes.toString('base64');
    }
    for(const [i,s] of [...x,...y].entries()) embed(String(i),encodePng(s.image));
    await analyzeView({
      async directory(){},
      async write(path,value){
        valid(Buffer.isBuffer(value));
        const bytes=await reader.read(path,imageLimits.bytes);
        // Byte equality with freshly encoded engine output also proves validity.
        if(!bytes.equals(value))valid(isDeepStrictEqual(decodePng(bytes),decodePng(value)));
        if(/\/(diff|repeat-diff|stability-mask)\.png$/.test(path))embed(path.split('/')[1],value);
        return path;
      },
      async json(path,value){
        const bytes=await reader.read(path,24*MiB);
        budget-=bytes.length;
        valid(budget>=0&&isDeepStrictEqual(parse(bytes),value));
        details[path.endsWith('aria-diff.json')?'aria':'layout']=value;
        return path;
      }
    },expected,left,right,a,c.allowEnvironmentMismatch);
    valid(isDeepStrictEqual(v,expected));
    views.push({...expected,...details,images,snapshots:[...x,...y].map(s=>s.aria),
      inventory:[...x,...y].map(s=>s.geometry.elements.map(({tag,id,testId,path})=>({tag,id,testId,path})))});
  }
  valid(views.some(v=>'images' in v));
  const urls=[left.manifest.requestedUrl,right.manifest.requestedUrl];
  const identity=createHash('sha256').update(raw);
  for(const capture of [left,right])for(const bytes of capture.files.values())identity.update(sha256(bytes));
  const id=identity.digest('hex');
  const data=JSON.stringify({id,urls,views,status:c.status,outcome:c.outcome,threshold:a.threshold,aa:a.includeAA,
    warnings:[...messages(c.warnings),...c.errors]}).replaceAll('<','\\u003c');
  valid(Buffer.byteLength(data)<=64*MiB);
  const script='('+review.toString().replace(/\r\n?/g,'\n')+')()';
  const hash=createHash('sha256').update(script).digest('base64');
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-"+hash+"'";
  const html= '<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ViewportSift · Visual review</title><style>'+css+
    '</style><body><script id="data" type="application/json">'+data+'</script><script>'+script+'</script></body></html>';
  valid(Buffer.byteLength(html)<=65*MiB);
  const path=join(root,name);
  await writeFile(path,html,{flag:'wx'});
  return path;
}
