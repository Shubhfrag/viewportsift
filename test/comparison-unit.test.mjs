import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { comparePixels,analyzeStability,decodePng,encodePng,diffImage } from '../dist/pixels.js';
import { compareGeometry,geometryWithRepeats } from '../dist/geometry-diff.js';
import { compareAria,ariaWithRepeats,snapshotLines } from '../dist/aria-diff.js';
import { captureSample } from '../dist/capture.js';

const image=(width=8,height=8)=>({width,height,data:Buffer.alloc(width*height*4,255)});
function paint(im,x,y,w=1,h=1,rgba=[0,0,0,255]){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)im.data.set(rgba,(j*im.width+i)*4);return im;}
const opts={threshold:0,includeAA:true};
test('decoded equality independent of PNG encoding, exact rectangle and bounding box',()=>{
  const a=image(),encoded=encodePng(a),other=PNG.sync.write(a,{colorType:2,inputColorType:6,deflateLevel:1});
  assert(!encoded.equals(other));assert.equal(comparePixels(decodePng(encoded),decodePng(other),opts).metrics.exactChangedPixels,0);
  const b=paint(image(),2,3,3,2),r=comparePixels(a,b,opts);
  assert.equal(r.metrics.exactChangedPixels,6);assert.equal(r.metrics.thresholdedChangedPixels,6);
  assert.deepEqual(r.metrics.bounds,{x:2,y:3,width:3,height:2});
  assert.equal(r.metrics.changedPercent,6/64*100);
  assert.deepEqual(decodePng(encodePng(r.mask)).data,r.mask.data);
  assert.deepEqual([...diffImage(a,r.mask).data.subarray((3*8+2)*4,(3*8+2)*4+4)],[255,0,0,255]);
  assert.equal(comparePixels(a,paint(image(),0,0),opts).metrics.exactChangedPixels,1);
});
test('sensitivity, anti-alias handling and transparent RGBA semantics',()=>{
  const a=image(),b=paint(image(),1,1,1,1,[254,254,254,255]);
  assert.equal(comparePixels(a,b,opts).metrics.thresholdedChangedPixels,1);
  assert.equal(comparePixels(a,b,{threshold:0.1,includeAA:true}).metrics.thresholdedChangedPixels,0);
  const x=paint(image(5,5),0,0,2,5),y=paint(image(5,5),0,0,2,5);
  paint(x,2,0,1,5,[127,127,127,255]);paint(y,2,0,1,5,[127,127,127,255]);paint(y,2,2,1,1,[190,190,190,255]);
  assert.equal(comparePixels(x,y,opts).metrics.thresholdedChangedPixels,1);
  assert.equal(comparePixels(x,y,{threshold:0,includeAA:false}).metrics.thresholdedChangedPixels,0);
  const clear1=paint(image(),0,0,1,1,[255,0,0,0]),clear2=paint(image(),0,0,1,1,[0,255,0,0]);
  const clear=comparePixels(clear1,clear2,opts);assert.equal(clear.metrics.exactChangedPixels,1);assert.equal(clear.metrics.thresholdedChangedPixels,0);
});
test('reject incompatible, corrupt and oversized image data',()=>{
  assert.throws(()=>comparePixels(image(),image(9,8),opts),/dimensions/);
  assert.throws(()=>decodePng(Buffer.from('bad')),/PNG/);
  const bad=Buffer.from(encodePng(image()));bad[bad.length-5]^=1;assert.throws(()=>decodePng(bad),/PNG/);
  const huge=Buffer.from(encodePng(image()));huge.writeUInt32BE(50000,16);assert.throws(()=>decodePng(huge),/limits/);
  assert.throws(()=>decodePng(Buffer.concat([encodePng(image()),Buffer.from('extra')])),/stream/);
});
test('stability classifications retain all cross differences and observed variation',()=>{
  const a1=image(),a2=paint(image(),0,0),b1=paint(paint(image(),0,0),1,0),b2=paint(paint(image(),1,0),2,0);
  const r=analyzeStability(a1,a2,b1,b2,opts);
  assert.deepEqual(r.classification,{variationPixels:2,crossUnionPixels:3,overlapPixels:2,outsideVariationPixels:1,consistentOutsideVariationPixels:1,onePairOutsideVariationPixels:0});
  assert.equal(r.first.metrics.thresholdedChangedPixels,2);assert.equal(r.repeat.metrics.thresholdedChangedPixels,3);
  assert.deepEqual([...r.mask.data.subarray(0,4)],[245,158,11,255]);
  assert.deepEqual([...r.mask.data.subarray(4,8)],[220,38,38,255]);
  const same=analyzeStability(a1,a2,a1,a2,opts);assert.equal(same.classification.crossUnionPixels,0);assert.equal(same.classification.variationPixels,1);
  const independent=analyzeStability(a1,a2,a2,a1,opts);assert.equal(independent.classification.overlapPixels,1);
  const candidateOnly=analyzeStability(a1,a1,a1,a2,opts);assert.equal(candidateOnly.classification.overlapPixels,1);
  assert.equal(analyzeStability(a1,a1,a2,a2,opts).classification.consistentOutsideVariationPixels,1);
});
const el=(path,props={})=>({tag:'button',id:null,testId:null,role:null,path,rect:{x:0,y:0,width:10,height:10},intersectsViewport:true,...props});
const g=(elements,truncated=false)=>({coordinateSpace:'viewport-css-pixels',scroll:{x:0,y:0},scanned:elements.length,truncated,elements});
test('geometry unique test IDs and IDs, structural lower confidence and tolerance',()=>{
  const a=g([el('html > :nth-child(1)',{testId:'cta'}),el('html > :nth-child(2)',{id:'save'}),el('html > :nth-child(3)')]);
  const b=g([el('html > :nth-child(1)',{id:'save',rect:{x:3,y:4,width:12,height:9}}),el('html > :nth-child(2)',{testId:'cta',rect:{x:0.4,y:0,width:10,height:10}}),el('html > :nth-child(3)',{rect:{x:5,y:0,width:10,height:10}})]);
  const r=compareGeometry(a,b);
  assert.deepEqual(r.matches.map(m=>m.evidence),['test-id','id','structural']);
  assert.equal(r.changes.length,2);assert.equal(r.changes[0].delta.width,2);assert.equal(r.changes[1].confidence,'low');
  const repeats=geometryWithRepeats(a,a,b,b);assert.equal(repeats.changes[0].repeatMeasurement,'no-observed-within-version-movement');assert.equal(repeats.changes[1].repeatMeasurement,'varying-or-uncertain');
});
test('geometry refuses duplicate and contradictory identities, truncation and unmatched are explicit',()=>{
  const a=g([el('html > :nth-child(1)',{id:'x',testId:'t'}),el('html > :nth-child(2)',{id:'dup'}),el('html > :nth-child(3)',{id:'dup'})],true);
  const b=g([el('html > :nth-child(1)',{id:'x',testId:'other'}),el('html > :nth-child(2)',{testId:'t'}),el('html > :nth-child(3)',{id:'dup'})]);
  const r=compareGeometry(a,b);assert.equal(r.matches.length,0);assert.equal(r.ambiguousBaseline.length,3);assert.equal(r.unmatchedBaseline.length,3);assert.equal(r.inventoryIncomplete,true);
  const inserted=compareGeometry(g([el('html > :nth-child(1)')]),g([el('html > :nth-child(1)'),el('html > :nth-child(2)')]));
  assert.equal(inserted.matches[0].evidence,'structural');assert.equal(inserted.unmatchedCandidate.length,1);
  const a1=g([el('html',{id:'x'})]),a2=g([el('html',{id:'x',rect:{x:2,y:0,width:10,height:10}})]);
  assert.equal(geometryWithRepeats(a1,a2,a2,a2).changes[0].repeatMeasurement,'varying-or-uncertain');
});
test('ARIA ordered diff retains duplicates, nesting, Unicode, roles and line endings',()=>{
  const a='- main:\r\n  - button "保存"\r\n  - button "保存"\r\n';
  const b='- main:\n  - button "保存"\n  - link "変更"\n  - paragraph: note\n';
  assert.equal(compareAria(a,a.replaceAll('\r\n','\n')).edits.length,0);
  const r=compareAria(a,b);assert.equal(r.removed,1);assert.equal(r.added,2);assert.equal(r.edits[0].line,3);
  assert(r.edits.some(e=>e.text.includes('変更')));
  assert(ariaWithRepeats(a,b,b,a).baselineVariation.edits.length>0);
  assert(compareAria('- button "A"\n- button "B"','- button "B"\n- button "A"').edits.length>0);
  assert.equal(compareAria('','- button "A"').added,1);
  assert.throws(()=>snapshotLines('not snapshot'),/Invalid/);assert.throws(()=>snapshotLines('- a\0'),/Invalid/);
  const bigA=Array.from({length:1200},(_,i)=>'- button "A'+i+'"').join('\n');
  const bigB=bigA.replaceAll('A','B');assert.equal(compareAria(bigA,bigB).algorithm,'bounded-replacement');
});
test('screenshot and ARIA fault injection preserve truthful sample status and cleanup',async()=>{
  let closes=0;
  const directory={write:async p=>p,json:async p=>p};
  const page={goto:async()=>({ok:()=>true,status:()=>200}),url:()=> 'http://localhost/',
    evaluate:async()=>({truncated:false}),screenshot:async()=>{throw Error('fault')},locator:()=>({ariaSnapshot:async()=>{throw Error('fault')}})};
  const ctx={newPage:async()=>page,close:async()=>{closes++;}};
  const browser={newContext:async()=>ctx};
  const a=await captureSample(browser,directory,'desktop',new URL('http://localhost'),1,1000);
  assert.equal(a.sample.status,'failed');assert.equal(a.sample.errors[0].code,'screenshot-failed');assert(!a.sample.screenshot);
  const header=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(header);header.write('IHDR',12);header.writeUInt32BE(1280,16);header.writeUInt32BE(720,20);
  page.screenshot=async()=>header;
  const b=await captureSample(browser,directory,'desktop',new URL('http://localhost'),1,1000);
  assert.equal(b.sample.status,'partial');assert.equal(b.sample.errors[0].code,'aria-failed');assert(b.sample.screenshot);assert(!b.sample.aria);assert.equal(closes,2);
});
test('late context creation after a deadline is disposed',async()=>{
  let closed=false;
  const browser={newContext:()=>new Promise(resolve=>setTimeout(()=>resolve({close:async()=>{closed=true;}}),60))};
  const r=await captureSample(browser,{},'desktop',new URL('http://localhost'),1,10);
  assert.equal(r.sample.status,'failed');assert.equal(r.sample.errors[0].code,'context-timeout');
  await new Promise(resolve=>setTimeout(resolve,100));assert.equal(closed,true);
});

import { crc32 } from 'node:zlib';
test('duplicate claims are ambiguous in both directions, including secondary keys',()=>{
  const a=g([el('a',{id:'x'})]), b=g([el('b',{id:'x',testId:'t'}),el('c',{testId:'t'})]);
  for(const [left,right] of [[a,b],[b,a],[g([el('a',{id:'x'}),el('b',{testId:'t'})]),g([el('c',{id:'x',testId:'t'})])]]){
    const r=compareGeometry(left,right);
    assert.equal(r.matches.length,0);
    assert.equal(r.ambiguousCandidate.length,right.elements.length);
    assert.equal(r.ambiguousBaseline.length,left.elements.length);
  }
});
test('reject duplicate headers, interrupted data, unknown critical chunks and bad ancillary CRC',()=>{
  const png=encodePng(image());
  function chunk(name,data=Buffer.alloc(0)){
    const b=Buffer.alloc(data.length+12);b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const bad=chunk('tEXt');bad[8]^=1;
  for(const extra of [png.subarray(8,33),chunk('ABCD'),bad,Buffer.concat([chunk('IDAT'),chunk('tEXt')])])
    assert.throws(()=>decodePng(Buffer.concat([png.subarray(0,33),extra,png.subarray(33)])),/PNG/);
  const unsupported=Buffer.from(png);unsupported[24]=16;
  assert.throws(()=>decodePng(unsupported),/8-bit/);
});

test('context and page creation failures do not strand an acquired context',async()=>{
  for(const page of [true,false]){
    let closed=0;
    const browser={async newContext(){
      if(!page)throw Error('context');
      return {async newPage(){throw Error('page')},async close(){closed++}};
    }};
    const {sample}=await captureSample(browser,{},'desktop',new URL('http://localhost'),1,1000);
    assert.equal(sample.status,'failed');assert.equal(closed,Number(page));
  }
});
