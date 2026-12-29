export const ariaLimits={bytes:1024*1024,lines:12000,cells:1_000_000} as const;
export function snapshotLines(text:string):string[]{
  if(Buffer.byteLength(text)>ariaLimits.bytes||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))throw new Error('Invalid ARIA snapshot text.');
  const lines=text.replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n');
  if(lines.at(-1)==='')lines.pop();
  if(lines.length>ariaLimits.lines)throw new Error('ARIA snapshot exceeds line limit.');
  const first=lines.find(l=>l.trim()!=='');
  if(first&&!/^\s*-\s/.test(first))throw new Error('Invalid ARIA snapshot entry text.');
  return lines;
}
type Edit={kind:'removed'|'added';line:number;text:string};
export function compareAria(a:string,b:string){
  const before=snapshotLines(a),after=snapshotLines(b);
  let prefix=0,suffix=0;
  while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
  while(suffix<before.length-prefix&&suffix<after.length-prefix&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  const x=before.slice(prefix,before.length-suffix),y=after.slice(prefix,after.length-suffix);
  const edits:Edit[]=[];
  let algorithm:'ordered-line-lcs'|'bounded-replacement'='ordered-line-lcs';
  if(!x.length||!y.length||(x.length+1)*(y.length+1)>ariaLimits.cells){
    if(x.length&&y.length)algorithm='bounded-replacement';
    x.forEach((text,i)=>edits.push({kind:'removed',line:prefix+i+1,text}));
    y.forEach((text,i)=>edits.push({kind:'added',line:prefix+i+1,text}));
  }else{
    const stride=y.length+1,dp=new Uint32Array((x.length+1)*stride);
    for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)
      dp[i*stride+j]=x[i]===y[j]?1+dp[(i+1)*stride+j+1]:Math.max(dp[(i+1)*stride+j],dp[i*stride+j+1]);
    let i=0,j=0;
    while(i<x.length||j<y.length){
      if(i<x.length&&j<y.length&&x[i]===y[j]){i++;j++;continue;}
      if(j===y.length||(i<x.length&&dp[(i+1)*stride+j]>=dp[i*stride+j+1])){edits.push({kind:'removed',line:prefix+i+1,text:x[i++]});}
      else edits.push({kind:'added',line:prefix+j+1,text:y[j++]});
    }
  }
  return {algorithm,removed:edits.filter(e=>e.kind==='removed').length,added:edits.filter(e=>e.kind==='added').length,edits,
    caveat:'Ordered snapshot text, not inferred semantic renames or an accessibility audit.'};
}
export function ariaWithRepeats(a1:string,a2:string,b1:string,b2:string){
  return {first:compareAria(a1,b1),repeat:compareAria(a2,b2),baselineVariation:compareAria(a1,a2),candidateVariation:compareAria(b1,b2)};
}
