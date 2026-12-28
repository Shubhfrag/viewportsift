import type { Geometry } from './geometry.js';

type Element = Geometry['elements'][number];
type Evidence = 'test-id' | 'id' | 'structural';
type Match = { baseline: number; candidate: number; evidence: Evidence };
function indexBy(elements: Element[], key: 'id'|'testId'|'path') {
  const index = new Map<string,number[]>();
  elements.forEach((e,i)=>{const value=e[key];if(value){const list=index.get(value);if(list)list.push(i);else index.set(value,[i]);}});
  return index;
}

export function matchGeometry(a: Geometry,b: Geometry) {
  const keys=['testId','id','path'] as const;
  const ai=keys.map(k=>indexBy(a.elements,k)),bi=keys.map(k=>indexBy(b.elements,k));
  const matches: Match[]=[];
  const used=new Set<number>(), blocked=new Set<number>();
  const ambiguous: number[]=[];
  // A duplicate on either side also disqualifies a claim via the
  // other key. Include candidate-only collisions in the inventory.
  for (let k=0;k<2;k++) {
    for (const [value,right] of bi[k]) {
      if (right.length>1 || (ai[k].get(value)?.length??0)>1)
        right.forEach(j=>blocked.add(j));
    }
  }
  // Build proposals first: a unique test ID and unique ID that point at
  // different candidates are contradictory, not a tie to break.
  const proposals = new Map<number,Match>();
  a.elements.forEach((el,i)=>{
    const possible: Match[]=[];
    let conflict=false;
    for(let k=0;k<2;k++){
      const value=el[keys[k]];
      if(!value)continue;
      const left=ai[k].get(value)??[],right=bi[k].get(value)??[];
      if(left.length>1||right.length>1){conflict=true;continue;}
      if(right.length===1){
        const j=right[0],other=b.elements[j];
        if(el.tag!==other.tag || (el.id&&other.id&&el.id!==other.id) || (el.testId&&other.testId&&el.testId!==other.testId)){
          conflict=true;blocked.add(j);continue;
        }
        possible.push({baseline:i,candidate:j,evidence:k===0?'test-id':'id'});
      }
    }
    if(conflict||new Set(possible.map(p=>p.candidate)).size>1){ambiguous.push(i);possible.forEach(p=>blocked.add(p.candidate));return;}
    if(possible.length)proposals.set(i,possible[0]);
  });
  const claimCount=new Map<number,number>();
  for(const p of proposals.values())claimCount.set(p.candidate,(claimCount.get(p.candidate)??0)+1);
  for(const p of proposals.values()){
    if(blocked.has(p.candidate)||claimCount.get(p.candidate)!==1){ambiguous.push(p.baseline);blocked.add(p.candidate);continue;}
    matches.push(p);used.add(p.candidate);
  }
  const matched=new Set(matches.map(m=>m.baseline));
  const ambiguousSet=new Set(ambiguous);
  a.elements.forEach((el,i)=>{
    if(matched.has(i)||ambiguousSet.has(i)||el.id||el.testId)return;
    const left=ai[2].get(el.path)??[],right=bi[2].get(el.path)??[];
    if(left.length!==1||right.length!==1)return;
    const j=right[0],other=b.elements[j];
    if(used.has(j)||blocked.has(j)||other.id||other.testId||el.tag!==other.tag)return;
    matches.push({baseline:i,candidate:j,evidence:'structural'});matched.add(i);used.add(j);
  });
  matches.sort((x,y)=>x.baseline-y.baseline);
  return {matches,ambiguousBaseline:[...new Set(ambiguous)].sort((x,y)=>x-y),ambiguousCandidate:[...blocked].sort((x,y)=>x-y),
    unmatchedBaseline:a.elements.flatMap((_,i)=>matched.has(i)?[]:[i]),
    unmatchedCandidate:b.elements.flatMap((_,i)=>used.has(i)?[]:[i])};
}
function delta(a:Element,b:Element){
  return {x:b.rect.x-a.rect.x,y:b.rect.y-a.rect.y,width:b.rect.width-a.rect.width,height:b.rect.height-a.rect.height,
    viewportIntersectionChanged:a.intersectsViewport!==b.intersectsViewport};
}
function changed(d:ReturnType<typeof delta>,tolerance:number){
  return d.viewportIntersectionChanged||[d.x,d.y,d.width,d.height].some(n=>Math.abs(n)>tolerance);
}
export function compareGeometry(a:Geometry,b:Geometry,tolerance=0.5){
  const matching=matchGeometry(a,b);
  const changes=matching.matches.flatMap(m=>{
    const before=a.elements[m.baseline],after=b.elements[m.candidate],d=delta(before,after);
    return changed(d,tolerance)?[{...m,confidence:m.evidence==='structural'?'low':'identifier',before,after,delta:d}]:[];
  });
  return {...matching,changes,tolerance,inventoryIncomplete:a.truncated||b.truncated,
    unmatchedMeaning:'Unmatched inventory observations, not proven additions or removals.'};
}
export function geometryWithRepeats(a1:Geometry,a2:Geometry,b1:Geometry,b2:Geometry,tolerance=0.5){
  const first=compareGeometry(a1,b1,tolerance),repeat=compareGeometry(a2,b2,tolerance);
  const baselineVariation=compareGeometry(a1,a2,tolerance),candidateVariation=compareGeometry(b1,b2,tolerance);
  const stable=(index:number,variation:ReturnType<typeof compareGeometry>)=>
    variation.matches.some(m=>m.baseline===index&&m.evidence!=='structural')&&!variation.changes.some(m=>m.baseline===index);
  return {...first,changes:first.changes.map(c=>({...c,repeatMeasurement:
    stable(c.baseline,baselineVariation)&&stable(c.candidate,candidateVariation)?'no-observed-within-version-movement':'varying-or-uncertain'})),
    repeat,baselineVariation,candidateVariation,
    caveat:'Structural paths are low-confidence; inventories are sequential observations. Raw descendant changes are retained.'};
}
