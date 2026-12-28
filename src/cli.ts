#!/usr/bin/env node
import { report } from './report.js';
import { capture, version } from './capture.js';
import { compare, compareCaptures, type CompareOptions } from './compare.js';
import { InputError, validateOptions, type CaptureOptions, type ViewportSelection } from './config.js';

const help = `Usage: viewportsift capture <url> --out <directory> [--viewport desktop|mobile|both] [--timeout <ms>] [--wait <ms>]
       viewportsift compare <baseline-url> <candidate-url> --out <directory> [options]
       viewportsift compare-captures <baseline-dir> <candidate-dir> --out <directory> [options]
       viewportsift report <comparison-dir> [--name review.html]\n       viewportsift --help
       viewportsift --version

Comparison options: --viewport desktop|mobile|both, --threshold 0..1 (default 0.1),
--include-aa, --allow-environment-mismatch. URL comparisons also accept --timeout <ms> and --wait <ms> (0–10000).
Defaults: both viewports, 30000 ms per capture sample. Output must be empty or absent.
Comparison exit 0 means completed analysis, with or without observed differences.`;

type Parsed={command:'capture';options:CaptureOptions}|{command:'compare'|'compare-captures';options:CompareOptions}|'help'|'version';
export function parseArgs(args: string[]): Parsed {
  if (args.length === 1 && args[0] === '--help') return 'help';
  if (args.length === 1 && args[0] === '--version') return 'version';
  const command=args[0],isCapture=command==='capture';
  if(!isCapture&&command!=='compare'&&command!=='compare-captures')throw new InputError('Expected capture, compare or compare-captures. Use --help.');
  const start=isCapture?2:3;
  if(args.slice(1,start).length!==start-1||args.slice(1,start).some(v=>!v||v.startsWith('--')))throw new InputError('Missing required input. Use --help.');
  const options:CompareOptions={baseline:args[1],candidate:args[2]??'',out:''};
  const seen=new Set<string>();
  for(let i=start;i<args.length;){
    const key=args[i++];
    if(seen.has(key))throw new InputError('Repeated option.');
    seen.add(key);
    if(!isCapture&&(key==='--include-aa'||key==='--allow-environment-mismatch')){
      if(key==='--include-aa')options.includeAA=true;else options.allowEnvironmentMismatch=true;
      continue;
    }
    const value=args[i++];
    if(!value||value.startsWith('--'))throw new InputError('Invalid or missing option value.');
    if(key==='--out')options.out=value;
    else if(key==='--viewport')options.viewport=value as ViewportSelection;
    else if(key==='--wait'&&command!=='compare-captures'){
      if(!/^\d+$/.test(value))throw new InputError('Wait must be an integer in milliseconds.');
      options.waitMs=Number(value);
    }else if(key==='--timeout'&&command!=='compare-captures'){
      if(!/^\d+$/.test(value))throw new InputError('Timeout must be an integer in milliseconds.');
      options.timeoutMs=Number(value);
    }else if(key==='--threshold'&&!isCapture){
      if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||Number(value)<0||Number(value)>1)throw new InputError('Threshold must be between 0 and 1.');
      options.threshold=Number(value);
    }else throw new InputError('Unsupported option. Use --help.');
  }
  const captureOptions={url:options.baseline,out:options.out,viewport:options.viewport,timeoutMs:options.timeoutMs,waitMs:options.waitMs};
  validateOptions(command==='compare-captures'?{...captureOptions,url:'http://localhost'}:captureOptions);
  if(isCapture)return {command,options:captureOptions};
  if(command==='compare')validateOptions({...captureOptions,url:options.candidate});
  return {command,options};
}

async function main(args:string[]){
  try{
    if(args[0]==='report'){
      if(!(args.length===2||args.length===4&&args[2]==='--name')||!args[1]||args[1].startsWith('-'))
        throw new InputError('Usage: viewportsift report <comparison-dir> [--name review.html]');
      return generate(args[1],args[3]);
    }
    const parsed=parseArgs(args);
    if(parsed==='help'){console.log(help);return 0;}
    if(parsed==='version'){console.log(version);return 0;}
    if(parsed.command==='capture'){
      const result=await capture(parsed.options);
      console.log('Capture '+result.status+'. See manifest.json in the output directory.');
      for(const error of [...result.errors,...result.viewports.flatMap(v=>[...v.errors,...v.samples.flatMap(s=>s.errors)])])console.error(error.code+': '+error.message);
      for(const v of result.viewports)for(const s of v.samples)for(const warning of s.warnings)console.error('Warning: '+warning);
      return result.status==='complete'?0:1;
    }
    const result=await (parsed.command==='compare'?compare(parsed.options):compareCaptures(parsed.options));
    for(const v of result.viewports){
      console.log(v.profile+': '+v.status);
      if(v.pixels)console.log('  Exact RGBA pixels (first / repeat): '+v.pixels.first.exactChangedPixels+' / '+v.pixels.repeat.exactChangedPixels+'. Exact changes count toward outcome even below threshold.');
      if(v.pixels&&v.stability)console.log('  Thresholded pixels: '+v.pixels.first.thresholdedChangedPixels+'/'+v.pixels.first.totalPixels+' ('+v.pixels.first.changedPercent.toFixed(3)+'%) in first pair; '+v.stability.variationPixels+' observed variation pixels');
      if(v.geometry)console.log('  Layout observations: '+v.geometry.firstChanges+' changed matches; '+v.geometry.unmatchedBaseline+'/'+v.geometry.unmatchedCandidate+' unmatched');
      if(v.aria)console.log('  ARIA lines: +'+v.aria.firstAdded+' -'+v.aria.firstRemoved);
      for(const e of v.errors)console.error(e);
      for(const w of v.warnings)console.error('Warning: '+w);
    }
    for(const e of result.errors)console.error(e);
    console.log('Comparison '+result.status+' ('+result.outcome+'). Evidence: comparison.json');
    if(result.status!=='failed'&&await generate(parsed.options.out))return 1;
    return result.status==='complete'?0:1;
  }catch(error){
    if(error instanceof InputError){console.error(error.message);return 2;}
    console.error('Could not initialize or finalize evidence. Check input directories and use a separate writable, empty output directory.');
    return 1;
  }
}
async function generate(root:string,name?:string){
  try{console.log('Report: '+await report(root,name));return 0;}
  catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST'){console.error('Report exists. Choose a fresh --name filename.html.');return 1;}console.error('Report not written. Check evidence, size limits and permissions. Use --name with a new simple .html filename.');return 1;}
}
process.exitCode=await main(process.argv.slice(2));
