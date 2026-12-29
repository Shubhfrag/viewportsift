import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { capture,version,type CaptureManifest } from './capture.js';
import { validateOptions,InputError,type Viewport,type ViewportSelection } from './config.js';
import { ArtifactDirectory } from './artifacts.js';
import { captureRoot,ensureSeparateOutput,loadCapture,copyCapture,type LoadedCapture } from './capture-input.js';
import { analyzeStability,diffImage,encodePng,type PixelOptions,type PixelMetrics } from './pixels.js';
import { geometryWithRepeats } from './geometry-diff.js';
import { ariaWithRepeats } from './aria-diff.js';
import { isDeepStrictEqual } from 'node:util';

export interface CompareCapturesOptions {
  baseline:string; candidate:string; out:string;
  viewport?:ViewportSelection; threshold?:number; includeAA?:boolean; allowEnvironmentMismatch?:boolean;
}
export interface CompareOptions extends CompareCapturesOptions { timeoutMs?:number; waitMs?:number }
type Compatibility={status:'compatible'|'environment-mismatch'|'incompatible';differences:Array<{field:string;baseline:unknown;candidate:unknown}>;acknowledged:boolean};
type Status='complete'|'partial'|'failed';
export interface ViewComparison {
  profile:Viewport;status:Status;outcome:'differences-observed'|'no-differences-observed'|'unknown';
  compatibility?:Compatibility; dimensions?:{width:number;height:number};
  pixels?:{first:PixelMetrics;repeat:PixelMetrics;baselineVariation:PixelMetrics;candidateVariation:PixelMetrics};
  stability?:ReturnType<typeof analyzeStability>['classification'];
  geometry?:{path:string;firstChanges:number;repeatChanges:number;unmatchedBaseline:number;unmatchedCandidate:number;ambiguousBaseline:number;ambiguousCandidate:number;inventoryIncomplete:boolean};
  aria?:{path:string;firstAdded:number;firstRemoved:number;repeatAdded:number;repeatRemoved:number;boundedFallback:boolean};
  evidence?:{diff:string;repeatDiff:string;firstMask:string;repeatMask:string;baselineVariation:string;candidateVariation:string;stabilityMask:string};
  warnings:string[];errors:string[];
}
export interface ComparisonResult {
  schemaVersion:1;diffscopeVersion:string;status:Status|'incomplete';outcome:'differences-observed'|'no-differences-observed'|'unknown';
  baseline:string|null;candidate:string|null;requestedViewports:Viewport[];
  algorithm:{name:'pixelmatch';version:'7.1.0';threshold:number;includeAA:boolean;exact:'decoded-rgba';geometryToleranceCssPx:number};
  allowEnvironmentMismatch:boolean;
  evidenceSynchronization:'sequential-not-atomic';
  viewports:ViewComparison[];warnings:string[];errors:string[];startedAt:string;durationMs:number;
}
const geometryTolerance=0.5;
function validate(options:CompareCapturesOptions){
  // Reuse capture profile/out validation, without treating directory paths as URLs.
  const {viewports}=validateOptions({url:'http://localhost',out:options.out,viewport:options.viewport});
  if(typeof options.baseline!=='string'||!options.baseline.trim()||typeof options.candidate!=='string'||!options.candidate.trim())throw new InputError('Provide baseline and candidate inputs.');
  const threshold=options.threshold??0.1,includeAA=options.includeAA??false,allow=options.allowEnvironmentMismatch??false;
  if(!Number.isFinite(threshold)||threshold<0||threshold>1||typeof includeAA!=='boolean'||typeof allow!=='boolean')throw new InputError('Threshold must be between 0 and 1; flags must be boolean.');
  return {viewports,pixel:{threshold,includeAA},allow};
}
function environment(a:CaptureManifest,b:CaptureManifest,profile:Viewport,acknowledged:boolean):Compatibility{
  const x=a.viewports.find(v=>v.profile===profile),y=b.viewports.find(v=>v.profile===profile);
  const fields:Array<[string,unknown,unknown]>=[
    ['schemaVersion',a.schemaVersion,b.schemaVersion],['browser',a.browser,b.browser],['playwrightVersion',a.playwrightVersion,b.playwrightVersion],
    ['platform',a.platform,b.platform],['arch',a.arch,b.arch],['deviceScaleFactor',a.settings.deviceScaleFactor,b.settings.deviceScaleFactor],
    ['waitMs',a.settings.waitMs??0,b.settings.waitMs??0],['locale',a.settings.locale,b.settings.locale],['timezoneId',a.settings.timezoneId,b.settings.timezoneId],
    ['colorScheme',a.settings.colorScheme,b.settings.colorScheme],['reducedMotion',a.settings.reducedMotion,b.settings.reducedMotion],
    ['screenshot',a.settings.screenshot,b.settings.screenshot],['geometryLimits',a.settings.geometryLimits,b.settings.geometryLimits],
    ['viewport',x?.viewport??null,y?.viewport??null]
  ];
  const differences=fields.filter(([,a,b])=>!isDeepStrictEqual(a,b)).map(([field,baseline,candidate])=>({field,baseline,candidate}));
  return {status:!x||!y||differences.some(d=>d.field==='viewport'||d.field==='schemaVersion')?'incompatible':differences.length?'environment-mismatch':'compatible',differences,acknowledged};
}
export async function analyzeView(directory:Pick<ArtifactDirectory,'directory'|'write'|'json'>,result:ViewComparison,a:LoadedCapture,b:LoadedCapture,pixel:PixelOptions,allow:boolean){
  const p=result.profile;
  result.compatibility=environment(a.manifest,b.manifest,p,allow);
  if(result.compatibility.status==='incompatible')throw new Error('Missing viewport or incompatible dimensions.');
  if(result.compatibility.status==='environment-mismatch'){
    if(!allow)throw new Error('Capture environments differ; explicitly acknowledge with --allow-environment-mismatch.');
    result.warnings.push('Capture environments differ. Rendering differences may not be caused by website changes.');
  }
  const [a1,a2]=a.viewports.get(p)!,[b1,b2]=b.viewports.get(p)!;
  const analysis=analyzeStability(a1.image,a2.image,b1.image,b2.image,pixel);
  const geometry=geometryWithRepeats(a1.geometry,a2.geometry,b1.geometry,b2.geometry,geometryTolerance);
  const aria=ariaWithRepeats(a1.aria,a2.aria,b1.aria,b2.aria);
  const prefix=p+'/';
  await directory.directory(p);
  const png=async(name:string,image:Parameters<typeof encodePng>[0])=>directory.write(prefix+name,encodePng(image));
  result.dimensions={width:a1.image.width,height:a1.image.height};
  result.evidence={
    diff:await png('diff.png',diffImage(a1.image,analysis.first.mask)),
    repeatDiff:await png('repeat-diff.png',diffImage(a2.image,analysis.repeat.mask)),
    firstMask:await png('diff-mask.png',analysis.first.mask),
    repeatMask:await png('repeat-diff-mask.png',analysis.repeat.mask),
    baselineVariation:await png('baseline-variation.png',analysis.baseline.mask),
    candidateVariation:await png('candidate-variation.png',analysis.candidate.mask),
    stabilityMask:await png('stability-mask.png',analysis.mask)
  };
  result.pixels={first:analysis.first.metrics,repeat:analysis.repeat.metrics,baselineVariation:analysis.baseline.metrics,candidateVariation:analysis.candidate.metrics};
  result.stability=analysis.classification;
  const geometryPath=await directory.json(prefix+'geometry-diff.json',geometry);
  const incomplete=geometry.inventoryIncomplete||geometry.repeat.inventoryIncomplete||geometry.baselineVariation.inventoryIncomplete||geometry.candidateVariation.inventoryIncomplete;
  result.geometry={path:geometryPath,firstChanges:geometry.changes.length,repeatChanges:geometry.repeat.changes.length,unmatchedBaseline:geometry.unmatchedBaseline.length,unmatchedCandidate:geometry.unmatchedCandidate.length,
    ambiguousBaseline:geometry.ambiguousBaseline.length,ambiguousCandidate:geometry.ambiguousCandidate.length,inventoryIncomplete:incomplete};
  const ariaPath=await directory.json(prefix+'aria-diff.json',aria);
  result.aria={path:ariaPath,firstAdded:aria.first.added,firstRemoved:aria.first.removed,repeatAdded:aria.repeat.added,repeatRemoved:aria.repeat.removed,
    boundedFallback:Object.values(aria).some(v=>v.algorithm==='bounded-replacement')};
  if(incomplete)result.warnings.push('At least one geometry inventory is truncated; unmatched observations are uncertain and geometry analysis is partial.');
  if(result.aria.boundedFallback)result.warnings.push('Large ARIA change used bounded replacement rather than a minimal ordered diff.');
  if(analysis.classification.variationPixels||analysis.baseline.metrics.exactChangedPixels||analysis.candidate.metrics.exactChangedPixels||
     geometry.baselineVariation.changes.length||geometry.candidateVariation.changes.length||aria.baselineVariation.edits.length||aria.candidateVariation.edits.length)
    result.warnings.push('Repeat evidence differs. Screenshots, geometry and ARIA are sequential, not synchronized frame observations.');
  // Ambiguity is evidence about matching, not by itself a difference.
  // Compare ordered unmatched observations without assigning them identities.
  const geometryDifferent=[geometry,geometry.repeat].some((v,i)=>{
    if(v.changes.length)return true;
    const before=i?a2:a1,after=i?b2:b1;
    return !isDeepStrictEqual(v.unmatchedBaseline.map(j=>before.geometry.elements[j]),
      v.unmatchedCandidate.map(j=>after.geometry.elements[j]));
  });
  const different=analysis.first.metrics.exactChangedPixels||analysis.repeat.metrics.exactChangedPixels||geometryDifferent||aria.first.edits.length||aria.repeat.edits.length;
  result.status=incomplete?'partial':'complete';
  result.outcome=incomplete?'unknown':different?'differences-observed':'no-differences-observed';
}
async function execute(options:CompareCapturesOptions,source:'captures'|'urls',timeoutMs?:number,waitMs?:number):Promise<ComparisonResult>{
  const config=validate(options);
  let roots:string[]=[];
  if(source==='captures'){
    roots=await Promise.all([captureRoot(options.baseline),captureRoot(options.candidate)]);
    await ensureSeparateOutput(options.out,roots);
  }else{
    validateOptions({url:options.baseline,out:options.out,viewport:options.viewport,timeoutMs,waitMs});
    validateOptions({url:options.candidate,out:options.out,viewport:options.viewport,timeoutMs,waitMs});
  }
  const started=performance.now(),directory=await ArtifactDirectory.open(options.out);
  const result:ComparisonResult={schemaVersion:1,diffscopeVersion:version,status:'incomplete',outcome:'unknown',baseline:null,candidate:null,
    requestedViewports:config.viewports,algorithm:{name:'pixelmatch',version:'7.1.0',...config.pixel,exact:'decoded-rgba',geometryToleranceCssPx:geometryTolerance},
    allowEnvironmentMismatch:config.allow,evidenceSynchronization:'sequential-not-atomic',
    viewports:config.viewports.map(profile=>({profile,status:'failed',outcome:'unknown',warnings:[],errors:[]})),
    warnings:['Two samples describe observed variation, not statistical confidence. Geometry and ARIA are collected sequentially.'],errors:[],startedAt:new Date().toISOString(),durationMs:0};
  await directory.json('comparison.json',result);
  try{
    let baseline:LoadedCapture,candidate:LoadedCapture;
    if(source==='urls'){
      const a=await capture({url:options.baseline,out:join(options.out,'baseline'),viewport:options.viewport,timeoutMs,waitMs});
      result.baseline='baseline/manifest.json';
      const b=await capture({url:options.candidate,out:join(options.out,'candidate'),viewport:options.viewport,timeoutMs,waitMs});
      result.candidate='candidate/manifest.json';
      if(a.status!=='complete'||b.status!=='complete')throw new Error('URL capture incomplete; inspect baseline and candidate manifests.');
      baseline=await loadCapture(join(options.out,'baseline'));candidate=await loadCapture(join(options.out,'candidate'));
    }else{
      baseline=await loadCapture(roots[0]);candidate=await loadCapture(roots[1]);
      await copyCapture(directory,'baseline',baseline);result.baseline='baseline/manifest.json';
      await copyCapture(directory,'candidate',candidate);result.candidate='candidate/manifest.json';
    }
    for(const view of result.viewports){
      try{await analyzeView(directory,view,baseline,candidate,config.pixel,config.allow);}
      catch(error){view.errors.push(safeError(error));view.status=view.pixels?'partial':'failed';view.outcome='unknown';}
    }
  }catch(error){result.errors.push(safeError(error));}
  finally{
    result.durationMs=Math.round(performance.now()-started);
    result.status=result.errors.length===0&&result.viewports.every(v=>v.status==='complete')?'complete':result.viewports.some(v=>v.status!=='failed')?'partial':'failed';
    result.outcome=result.status!=='complete'?'unknown':result.viewports.some(v=>v.outcome==='differences-observed')?'differences-observed':'no-differences-observed';
    await directory.finish(result,'comparison.json');
  }
  return result;
}
// Filesystem errors contain absolute local paths. Avoid logging those in a portable bundle.
function safeError(error:unknown):string{
  if(error instanceof Error && !(error as NodeJS.ErrnoException).code && !/^(Unexpected|Cannot read|Invalid regular expression)/.test(error.message))return error.message.slice(0,300);
  return 'Could not read, validate or write comparison evidence. Check capture files and output directory.';
}
export function compareCaptures(options:CompareCapturesOptions){return execute(options,'captures');}
export function compare(options:CompareOptions){return execute(options,'urls',options.timeoutMs,options.waitMs);}
