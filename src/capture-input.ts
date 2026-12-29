import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { CaptureManifest, ViewportCapture, Sample } from './capture.js';
import type { Geometry } from './geometry.js';
import { redactedUrl, type Viewport } from './config.js';
import { sha256, ArtifactDirectory } from './artifacts.js';
import { decodePng, validateDimensions, imageLimits, type PixelImage } from './pixels.js';
import { snapshotLines, ariaLimits } from './aria-diff.js';

const MiB=1024*1024;
type Dict=Record<string,unknown>;
function check(ok:unknown,message:string):asserts ok { if(!ok)throw new Error(message); }
function object(x:unknown):Dict { check(x!==null&&typeof x==='object'&&!Array.isArray(x),'Invalid object in capture evidence.');return x as Dict; }
function string(x:unknown,max=4096):x is string {return typeof x==='string'&&x.length<=max&&!x.includes('\0');}
function number(x:unknown):x is number {return typeof x==='number'&&Number.isFinite(x);}
function integer(x:unknown,min:number,max:number):x is number {return number(x)&&Number.isSafeInteger(x)&&x>=min&&x<=max;}
function strings(x:unknown):boolean {return Array.isArray(x)&&x.length<=100&&x.every(v=>string(v));}
function issues(x:unknown):boolean {return Array.isArray(x)&&x.length<=100&&x.every(v=>{const i=object(v);return string(i.code,128)&&string(i.message);});}
function profile(x:unknown):x is Viewport {return x==='desktop'||x==='mobile';}
function url(x:unknown):string {
  check(string(x),'Invalid capture URL metadata.');
  try {const u=new URL(x);check(u.protocol==='http:'||u.protocol==='https:','Invalid URL protocol.');return redactedUrl(u);}
  catch {throw new Error('Invalid capture URL metadata.');}
}
function dimensions(x:unknown) {
  const v=object(x);check(number(v.width)&&number(v.height),'Invalid capture dimensions.');
  validateDimensions(v.width,v.height);return {width:v.width,height:v.height};
}
function text(bytes:Buffer):string {
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{throw new Error('Capture evidence is not valid UTF-8.');}
}
function json(bytes:Buffer):unknown {
  try{return JSON.parse(text(bytes));}catch{throw new Error('Malformed capture JSON.');}
}
function inside(root:string,path:string) {
  const r=relative(root,path);
  return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));
}
function canonicalCase(path:string){return process.platform==='win32'?path.toLowerCase():path;}
export async function captureRoot(path:string){
  const absolute=resolve(path),st=await lstat(absolute);
  check(st.isDirectory()&&!st.isSymbolicLink(),'Capture root must be a directory, not a symlink.');
  return realpath(absolute);
}
async function projectedRealPath(path:string):Promise<string>{
  try{return await realpath(path);}
  catch(e){
    if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;
    // Broken symlinks must not be treated as absent directories.
    try{await lstat(path);throw new Error('Invalid output path indirection.');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    const up=dirname(path);check(up!==path,'Cannot resolve output directory.');
    return join(await projectedRealPath(up),relative(up,path));
  }
}
export async function ensureSeparateOutput(out:string,roots:string[]){
  const destination=canonicalCase(await projectedRealPath(resolve(out)));
  for(const root of roots.map(canonicalCase)){
    check(!inside(root,destination)&&!inside(destination,root),'Comparison output must not overlap either input capture directory.');
  }
}

export class Reader {
  private total=0;
  constructor(private readonly root:string){}
  async read(path:string,limit:number):Promise<Buffer>{
    // Only canonical, engine-generated paths are accepted by callers; enforce
    // a second generic allowlist so no platform-specific separators or ADS slip in.
    check(/^(?:desktop\/|mobile\/)?[a-z][a-z0-9.-]*$/.test(path)&&!path.includes('..'),'Unsafe capture artifact path.');
    let p=this.root;
    for(const part of path.split('/')){
      p=join(p,part);
      const st=await lstat(p);
      check(!st.isSymbolicLink(),'Capture artifact symlinks are not supported.');
    }
    check(inside(canonicalCase(this.root),canonicalCase(await realpath(p))),'Capture artifact escapes its root.');
    const st=await lstat(p);
    check(st.isFile()&&st.nlink===1&&st.size<=limit,'Capture artifact is not a supported bounded regular file.');
    const handle=await open(p,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    try{
      const actual=await handle.stat();
      check(actual.isFile()&&actual.nlink===1&&actual.size===st.size&&actual.ino===st.ino&&actual.dev===st.dev,'Capture artifact changed while being opened.');
      this.total+=actual.size;
      check(this.total<=80*MiB,'Capture exceeds total evidence size limit.');
      const buffer=Buffer.alloc(actual.size+1);
      let offset=0;
      while(offset<buffer.length){
        const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,null);
        if(!bytesRead)break;offset+=bytesRead;
      }
      check(offset===actual.size,'Capture artifact changed while being read.');
      return buffer.subarray(0,offset);
    }finally{await handle.close();}
  }
}

function validateGeometry(value:unknown):Geometry{
  const g=object(value),scroll=object(g.scroll);
  check(g.coordinateSpace==='viewport-css-pixels'&&number(scroll.x)&&number(scroll.y)&&integer(g.scanned,0,10000)&&typeof g.truncated==='boolean','Invalid geometry inventory metadata.');
  check(Array.isArray(g.elements)&&g.elements.length<=2000&&g.scanned>=g.elements.length,'Invalid geometry inventory size.');
  const paths=new Set<string>();
  for(const entry of g.elements){
    const e=object(entry),r=object(e.rect);
    check(string(e.tag,256)&&e.tag.length>0&&string(e.path,2048)&&/^html(?: > :nth-child\([1-9]\d*\))*$/.test(e.path)&&!paths.has(e.path),'Invalid geometry structural path.');
    paths.add(e.path);
    check([e.id,e.testId,e.role].every(v=>v===null||string(v,256))&&typeof e.intersectsViewport==='boolean','Invalid geometry attributes.');
    check([r.x,r.y,r.width,r.height].every(v=>number(v)&&Math.abs(v)<=1e9)&&number(r.width)&&r.width>0&&number(r.height)&&r.height>0,'Invalid geometry rectangle.');
  }
  // Do not propagate unrecognized input fields into derived evidence.
  const inventory=value as Geometry;
  return {...inventory,elements:inventory.elements.map(({tag,id,testId,role,path,rect,intersectsViewport})=>({
    tag,id,testId,role,path,intersectsViewport,rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}
  }))};
}
function validateManifest(value:unknown):CaptureManifest {
  const m=object(value);
  check(m.schemaVersion===1,'Unsupported capture schema version.');
  check(m.status==='complete','Capture is incomplete, partial or failed; only complete capture bundles can be compared.');
  check(string(m.diffscopeVersion,128)&&string(m.playwrightVersion,128)&&string(m.nodeVersion,128)&&string(m.platform,128)&&string(m.arch,128)&&string(m.startedAt,128)&&number(m.durationMs)&&m.durationMs>=0&&strings(m.warnings)&&issues(m.errors)&&Array.isArray(m.errors)&&!m.errors.length,'Invalid capture manifest metadata.');
  url(m.requestedUrl);
  const browser=object(m.browser);check(browser.name==='chromium'&&string(browser.version,128)&&browser.version.length>0,'Unsupported capture browser.');
  const s=object(m.settings),shot=object(s.screenshot),limits=object(s.geometryLimits);
  check(number(s.deviceScaleFactor)&&s.deviceScaleFactor>0&&s.deviceScaleFactor<=4&&[s.locale,s.timezoneId,s.colorScheme,s.reducedMotion].every(v=>string(v,128))&&integer(s.timeoutMs,1000,120000)&&integer(s.fontTimeoutMs,1,120000)&&integer(s.ariaMaxBytes,1,ariaLimits.bytes),'Invalid capture settings.');
  check(s.waitMs===undefined||integer(s.waitMs,0,10000),'Invalid readiness delay.');
  check(shot.animations==='disabled'&&shot.caret==='hide'&&shot.scale==='css'&&shot.fullPage===false,'Unsupported screenshot settings.');
  check(integer(limits.elements,1,2000)&&integer(limits.scanned,1,10000)&&integer(limits.depth,1,64)&&integer(limits.attributeLength,1,256),'Unsupported geometry limits.');
  check(Array.isArray(m.requestedViewports)&&m.requestedViewports.length>=1&&m.requestedViewports.length<=2&&m.requestedViewports.every(profile)&&new Set(m.requestedViewports).size===m.requestedViewports.length,'Invalid requested viewport profiles.');
  check(Array.isArray(m.viewports)&&m.viewports.length===m.requestedViewports.length,'Invalid capture viewport count.');
  const seen=new Set<Viewport>();
  let totalPixels=0;
  for(const entry of m.viewports){
    const v=object(entry);
    check(profile(v.profile)&&m.requestedViewports.includes(v.profile)&&!seen.has(v.profile)&&v.status==='complete'&&issues(v.errors)&&Array.isArray(v.errors)&&!v.errors.length,'Invalid or incomplete viewport.');
    seen.add(v.profile);
    const d=dimensions(v.viewport);totalPixels+=d.width*d.height*2;check(totalPixels<=8_388_608,'Capture exceeds total decoded pixel limit.');
    check(v.stability==='identical-encoded-png'||v.stability==='different-encoded-png','Invalid capture repeat status.');
    check(v.metadata===v.profile+'/metadata.json'&&Array.isArray(v.samples)&&v.samples.length===2,'Invalid viewport metadata or sample count.');
    for(let i=0;i<2;i++){
      const sample=object(v.samples[i]),repeat=i===1,prefix=v.profile+'/';
      check(sample.index===i+1&&sample.status==='complete'&&string(sample.startedAt,128)&&number(sample.durationMs)&&sample.durationMs>=0&&integer(sample.httpStatus,200,299)&&strings(sample.warnings)&&issues(sample.errors)&&Array.isArray(sample.errors)&&!sample.errors.length,'Invalid or incomplete capture sample.');
      url(sample.finalUrl);
      const img=object(sample.screenshot);
      check(img.path===prefix+(repeat?'repeat.png':'screenshot.png')&&img.width===d.width&&img.height===d.height&&string(img.sha256,64)&&/^[a-f0-9]{64}$/.test(img.sha256),'Invalid screenshot reference or dimensions.');
      check(sample.geometry===prefix+(repeat?'repeat-geometry.json':'geometry.json')&&sample.aria===prefix+(repeat?'repeat-aria.yaml':'aria.yaml'),'Invalid geometry or ARIA reference.');
    }
  }
  return value as CaptureManifest;
}
export interface LoadedSample { image:PixelImage; geometry:Geometry; aria:string }
export interface LoadedCapture { manifest:CaptureManifest; viewports:Map<Viewport,[LoadedSample,LoadedSample]>; files:Map<string,Buffer> }

export async function loadCapture(root:string):Promise<LoadedCapture>{
  const reader=new Reader(await captureRoot(root));
  const files=new Map<string,Buffer>();
  const read=async(path:string,limit:number)=>{const b=await reader.read(path,limit);files.set(path,b);return b;};
  const manifest=validateManifest(json(await read('manifest.json',MiB)));
  const views=new Map<Viewport,[LoadedSample,LoadedSample]>();
  for(const view of manifest.viewports){
    const metadata=json(await read(view.metadata!,MiB));
    check(isDeepStrictEqual(metadata,view),'Viewport metadata does not match the manifest.');
    const samples:LoadedSample[]=[];
    for(const s of view.samples){
      const bytes=await read(s.screenshot!.path,imageLimits.bytes);
      check(sha256(bytes)===s.screenshot!.sha256,'Screenshot hash mismatch.');
      const image=decodePng(bytes);
      check(image.width===s.screenshot!.width&&image.height===s.screenshot!.height,'Decoded screenshot dimensions do not match metadata.');
      const geometry=validateGeometry(json(await read(s.geometry!,8*MiB)));
      const aria=text(await read(s.aria!,ariaLimits.bytes));
      snapshotLines(aria);
      samples.push({image,geometry,aria});
    }
    const equal=view.samples[0].screenshot!.sha256===view.samples[1].screenshot!.sha256;
    check(equal===(view.stability==='identical-encoded-png'),'Capture encoded repeat status contradicts supplied evidence.');
    views.set(view.profile,[samples[0],samples[1]]);
  }
  // Preserve valid v1 evidence but redact navigation metadata even for imported bundles.
  // The capture manifest is rebuilt from recognized fields, never treated as code.
  const cleanSample=(s:Sample):Sample=>({index:s.index,status:s.status,startedAt:s.startedAt,durationMs:s.durationMs,
    finalUrl:url(s.finalUrl),httpStatus:s.httpStatus,screenshot:{path:s.screenshot!.path,width:s.screenshot!.width,height:s.screenshot!.height,sha256:s.screenshot!.sha256},
    geometry:s.geometry,aria:s.aria,warnings:s.warnings,errors:[]});
  const cleanViews:ViewportCapture[]=manifest.viewports.map(v=>({profile:v.profile,viewport:{width:v.viewport.width,height:v.viewport.height},
    status:v.status,samples:v.samples.map(cleanSample),stability:v.stability,metadata:v.metadata,errors:[]}));
  const s=manifest.settings;
  const clean:CaptureManifest={schemaVersion:1,status:manifest.status,diffscopeVersion:manifest.diffscopeVersion,requestedUrl:url(manifest.requestedUrl),
    requestedViewports:manifest.requestedViewports,browser:{name:manifest.browser.name,version:manifest.browser.version},playwrightVersion:manifest.playwrightVersion,
    nodeVersion:manifest.nodeVersion,platform:manifest.platform,arch:manifest.arch,
    settings:{deviceScaleFactor:s.deviceScaleFactor,locale:s.locale,timezoneId:s.timezoneId,colorScheme:s.colorScheme,reducedMotion:s.reducedMotion,
      screenshot:{animations:s.screenshot.animations,caret:s.screenshot.caret,scale:s.screenshot.scale,fullPage:s.screenshot.fullPage},timeoutMs:s.timeoutMs,...(s.waitMs===undefined?{}:{waitMs:s.waitMs}),fontTimeoutMs:s.fontTimeoutMs,
      geometryLimits:{elements:s.geometryLimits.elements,scanned:s.geometryLimits.scanned,depth:s.geometryLimits.depth,attributeLength:s.geometryLimits.attributeLength},ariaMaxBytes:s.ariaMaxBytes},
    startedAt:manifest.startedAt,durationMs:manifest.durationMs,viewports:cleanViews,warnings:manifest.warnings,errors:[]};
  files.set('manifest.json',Buffer.from(JSON.stringify(clean,null,2)+'\n'));
  for(const v of cleanViews)files.set(v.metadata!,Buffer.from(JSON.stringify(v,null,2)+'\n'));
  return {manifest:clean,viewports:views,files};
}

export async function copyCapture(directory:ArtifactDirectory,name:'baseline'|'candidate',capture:LoadedCapture){
  await directory.directory(name);
  for(const view of capture.manifest.viewports)await directory.directory(name+'/'+view.profile);
  for(const [path,bytes] of capture.files)await directory.write(name+'/'+path,bytes);
}
