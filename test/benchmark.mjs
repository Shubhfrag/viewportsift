import { readdir,readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { decodePng,encodePng,comparePixels,diffImage } from '../dist/pixels.js';
const root=resolve('artifacts'),dir=(await readdir(root)).filter(n=>n.startsWith('comparison-')).sort().at(-1);
if(!dir)throw new Error('Run comparison integration tests first.');
const bundle=join(root,dir,'review');
const cases=[];
for(const profile of ['desktop','mobile'])cases.push({name:profile,a:await readFile(join(bundle,'baseline',profile,'screenshot.png')),b:await readFile(join(bundle,'candidate',profile,'screenshot.png'))});
const width=1920,height=1080,data=Buffer.alloc(width*height*4,255),changed=Buffer.from(data);
for(let y=100;y<400;y++)for(let x=100;x<600;x++){const p=(y*width+x)*4;changed[p]=changed[p+1]=changed[p+2]=0;}
cases.push({name:'synthetic-1920x1080',a:encodePng({width,height,data}),b:encodePng({width,height,data:changed})});
const results=[];
for(const c of cases){
  const samples=[];
  for(let i=0;i<4;i++){
    const start=performance.now(),a=decodePng(c.a),b=decodePng(c.b),decoded=performance.now();
    const r=comparePixels(a,b,{threshold:0.1,includeAA:false}),compared=performance.now();
    const png=encodePng(diffImage(a,r.mask)),end=performance.now();
    if(i) samples.push({decodeMs:decoded-start,compareMs:compared-decoded,outputMs:end-compared,totalMs:end-start,outputBytes:png.length});
  }
  results.push({name:c.name,dimensions:[decodePng(c.a).width,decodePng(c.a).height],samples});
}
const report={platform:process.platform,node:process.version,algorithm:'pixelmatch 7.1.0 + pngjs 7.0.0',warmups:1,repeats:3,results};
await writeFile(join(root,'pixel-benchmark.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
