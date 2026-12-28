// Serialized after tsc compilation. Keep this closure independent of module scope.
export function review(){
  const data=JSON.parse(document.getElementById('data')!.textContent!);
  function el<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text='',cls=''){
    const e=document.createElement(tag);e.className=cls;e.textContent=text;parent.append(e);return e;
  }
  const box=(p:HTMLElement,c='')=>el(p,'div','',c);
  function button(p:HTMLElement,label:string,click:()=>void,on=false){
    const b=el(p,'button',label,on?'active':'');b.onclick=click;if(p===nav||p.className==='group')b.setAttribute('aria-pressed',String(on));return b;
  }
  function select(p:HTMLElement,label:string,items:string[],index:number,change:(n:number)=>void){
    const s=el(p,'select');s.setAttribute('aria-label',label);
    items.forEach(t=>el(s,'option',t));s.selectedIndex=index;s.onchange=()=>change(s.selectedIndex);return s;
  }
  const modes=['Baseline','Candidate','Side by side','Swipe','Pixel diff','Stability'];
  const pairs=['First pair','Repeat pair'],tabs=['Pixels','Layout','ARIA','Notes'];
  const states=data.views.map(()=>({mode:3,pair:0,split:50,zoom:0,match:-1,aria:0}));
  type Rect={x:number,y:number,width:number,height:number};
  type Note={view:number,pair:number,mode:number,side:number,rect?:Rect,match:number,text:string};
  let index=data.views.findIndex((v:any)=>v.images),tab=0,notes:Note[]=[],dirty=false;
  let draft:Note|undefined,editing=-1,mark=false,selected=-1;
  const v=()=>data.views[index],s=()=>states[index];
  const top=el(document.body,'header'),tools=box(document.body,'tools'),main=el(document.body,'main');
  const work=box(main,'work'),labels=box(work,'labels'),canvas=box(work,'canvas'),stage=box(canvas,'stage');
  const rail=el(main,'aside'),nav=el(rail,'nav'),panel=box(rail,'panel'),foot=el(document.body,'footer');
  const modal=el(document.body,'dialog');
  function details(){
    modal.replaceChildren();el(modal,'h2','Comparison details');
    el(modal,'p',data.id,'mono');
    data.urls.forEach((url:string,i:number)=>el(modal,'p',modes[i]+' · '+url));
    for(const view of data.views){
      el(modal,'h3',view.profile+' · '+view.status);
      el(modal,'p',view.compatibility?.status??'Unavailable');
      for(const d of view.compatibility?.differences??[])el(modal,'pre',JSON.stringify(d,null,2));
      view.warnings.forEach((w:string)=>el(modal,'p',w));
    }
    data.warnings.forEach((w:string)=>el(modal,'p',w));
    el(modal,'p','Private evidence · Screenshots, URLs, names and review notes may contain sensitive information. Check before sharing.');
    button(modal,'Close',()=>modal.close(),true);modal.showModal();
  }
  function reset(){selected=-1;mark=false;draft=undefined;editing=-1}
  function change(fn:()=>void){
    canvas.scrollTo(0,0);
    if(draft?.text&& !confirm('Discard the unsaved draft?')){render();return}
    reset();fn();render();
  }
  function render(){
    const view=v(),state=s(),dim=view.dimensions;
    top.replaceChildren();tools.replaceChildren();labels.replaceChildren();foot.replaceChildren();
    el(top,'strong','ViewportSift','brand');
    button(top,data.status+' · '+data.outcome.replaceAll('-',' '),details).className='status';
    el(top,'span','','spacer');
    select(top,'Viewport',data.views.map((x:any)=>x.profile+' · '+(x.dimensions?x.dimensions.width+' × '+x.dimensions.height:'Unavailable')),index,i=>change(()=>index=i));
    if(dim)select(top,'Sample pair',pairs,state.pair,i=>change(()=>{state.pair=i;state.match=-1}));
    button(top,'Details',details);
    if(dim){
      const strip=box(tools,'group');
      modes.forEach((m,i)=>button(strip,m,()=>change(()=>{state.mode=i;if(i>=4)tab=0}),state.mode===i));
      el(tools,'span','','spacer');
      select(tools,'Zoom',['Fit','50%','100%','150%','200%'],state.zoom,i=>{state.zoom=i;work.classList.toggle('wide',dim.width>dim.height&&state.mode!==2&&!i);draw()});
      button(tools,mark?'Cancel region':'＋ Region',()=>{if(mark){mark=false;render()}else change(()=>{mark=true})},mark);
      button(tools,'Add note',()=>change(()=>begin(-1)),false).className='primary';
      const mode=state.mode;
      for(const side of mode===2||mode===3?[0,1]:[mode]){
        const name=side<2?modes[side]+'   /   '+data.urls[side]:modes[side]+(side===5?'   /   Both pairs':'   /   '+pairs[state.pair]);
        el(labels,'span',name,side===1?'candidate':'').title=name;
      }
    }else el(tools,'b','Evidence unavailable for this viewport');
    el(foot,'span',view.profile+' · '+view.status+'  /  '+(view.compatibility?.status??'Unavailable'));
    if(state.match>=0)button(foot,'Clear layout highlight',()=>change(()=>state.match=-1));
    el(foot,'span',mark?'Drag on the image to mark a region':dim?'Sequential evidence · Two samples per version':'See details');
    el(foot,'span','Private evidence · Check before sharing');
    work.classList.toggle('wide',!!dim&&dim.width>dim.height&&state.mode!==2&&!state.zoom);
    draw();inspect();
  }
  function draw(){
    stage.replaceChildren();
    if(!v().dimensions){el(stage,'p',v().warnings.join(' ')||'Unavailable');return}
    const {width:w,height:h}=v().dimensions,{mode,pair,zoom,match}=s();
    const dual=mode===2,stack=dual&&canvas.clientWidth<650;
    const scale=zoom?[0,.5,1,1.5,2][zoom]:Math.min((canvas.clientWidth-36)/(dual&&!stack?2*w:w),(canvas.clientHeight-32)/h);
    stage.style.flexDirection=stack?'column':'row';
    const g=v().layout,obs=(pair?g.repeat:g).changes[match];
    for(const side of dual?[0,1]:[mode===3?0:mode]){
      const frame=box(stage,'frame'+(mark?' marking':''));
      frame.style.width=Math.max(1,w*scale)+'px';frame.style.aspectRatio=w+'/'+h;
      const layer=(n:number)=>{
        const layer=box(frame,'layer'),img=el(layer,'img');
        img.alt=modes[n]+' · '+(n===5?'Both pairs':pairs[pair]);img.draggable=false;
        img.src=v().images[n<2?n*2+pair:n===4?(pair?'repeat-diff.png':'diff.png'):'stability-mask.png'];
        if(obs&&n<2)outline(layer,n?obs.after.rect:obs.before.rect,n?'after':'before');
        return layer;
      };
      function outline(parent:HTMLElement,r:Rect,c:string){
        const b=box(parent,'outline '+c);
        Object.assign(b.style,{left:r.x/w*100+'%',top:r.y/h*100+'%',width:r.width/w*100+'%',height:r.height/h*100+'%'});
        return b;
      }
      const first=layer(side);
      if(mode===3){
        const second=layer(1),line=box(frame,'line'),slider=el(frame,'input');
        slider.type='range';slider.min='0';slider.max='100';slider.value=String(s().split);
        slider.setAttribute('aria-label','Baseline visible percent');slider.disabled=mark;
        const slide=()=>{
          const p=s().split=Number(slider.value);
          first.style.clipPath='inset(0 '+(100-p)+'% 0 0)';
          second.style.clipPath='inset(0 0 0 '+p+'%)';
          line.style.left=p+'%';line.hidden=p===0||p===100;
        };slider.oninput=slide;slide();
      }
      if(stack)el(frame,'b',modes[side],'badge');
      const note=draft??notes[selected];
      if(note?.rect&&note.side===side)outline(frame,note.rect,'region');
      if(mark){
        frame.onpointerdown=e=>{
          if(e.button||!e.isPrimary)return;
          frame.setPointerCapture(e.pointerId);
          const bounds=frame.getBoundingClientRect();
          const point=(ev:PointerEvent)=>[Math.max(0,Math.min(w,Math.round((ev.clientX-bounds.left)*w/bounds.width))),
            Math.max(0,Math.min(h,Math.round((ev.clientY-bounds.top)*h/bounds.height)))];
          const [x,y]=point(e);let preview:HTMLElement|undefined;
          function rect(ev:PointerEvent){
            const [a,b]=point(ev);return {x:Math.min(x,a),y:Math.min(y,b),width:Math.abs(a-x),height:Math.abs(b-y)};
          }
          frame.onpointermove=ev=>{preview?.remove();preview=outline(frame,rect(ev),'region')};
          frame.onpointercancel=()=>draw();
          frame.onpointerup=ev=>{const r=rect(ev);if(r.width&&r.height){begin(side,r);render()}else draw()};
        };
      }
    }
  }
  new ResizeObserver(draw).observe(canvas);
  function begin(side:number,rect?:Rect){
    tab=3;mark=false;if(notes.length>=100)return;draft={view:index,pair:s().pair,mode:s().mode,match:s().match,side,rect,text:''};
  }
  function inspect(){
    nav.replaceChildren();panel.replaceChildren();panel.scrollTop=0;
    tabs.forEach((t,i)=>button(nav,t+(i===3?' '+notes.length:''),()=>change(()=>tab=i),tab===i));
    const view=v(),state=s(),key=state.pair?'repeat':'first';
    if(view.status!=='complete'||view.compatibility?.status!=='compatible')
      el(panel,'p',[view.status,...view.warnings].join(' · '),'warn');
    if(tab===3){feedback();return}
    if(!view.images){el(panel,'p','Evidence unavailable');return}
    const num=(n:number)=>n.toLocaleString('en-US');
    const row=(label:string,n:number,c='')=>{
      const r=box(panel,'row');if(c)el(r,'span','',c+' dot');el(r,'span',label);el(r,'b',num(n));
    };
    if(tab===0){
      const p=view.pixels,m=p[key],t=view.stability;
      el(panel,'h2',pairs[state.pair]+' · pixels');
      row('Exact RGBA',m.exactChangedPixels);
      row('Thresholded',m.thresholdedChangedPixels);
      el(panel,'p',m.changedPercent.toFixed(4)+'% of '+num(m.totalPixels)+' pixels · Threshold '+data.threshold+' · AA '+(data.aa?'included':'filtered'));
      if(m.exactChangedPixels&&!m.thresholdedChangedPixels)el(panel,'p','Exact changes count toward the outcome even when none pass the threshold.','warn');
      el(panel,'h3','Across samples · pixels');
      const table=el(panel,'table');
      for(const [label,metric] of Object.entries({Pair:null,First:p.first,Repeat:p.repeat,'Within A':p.baselineVariation,'Within B':p.candidateVariation}) as [string,any][]){
        const r=el(table,'tr');for(const x of [label,metric?num(metric.exactChangedPixels):'Exact',metric?num(metric.thresholdedChangedPixels):'Thresholded'])el(r,metric?'td':'th',x);
      }
      el(panel,'h3','Stability · thresholded pixels');
      row('Within-version variation',t.variationPixels);row('Cross-pair union',t.crossUnionPixels);
      row('Outside variation',t.outsideVariationPixels);
      row('Blue · variation only',t.variationPixels-t.overlapPixels,'blue');
      row('Amber · overlap',t.overlapPixels,'amber');
      row('Red · both pairs outside variation',t.consistentOutsideVariationPixels,'red');
      row('Purple · one pair outside variation',t.onePairOutsideVariationPixels,'purple');
      el(panel,'p','Transparent areas show neither. Two samples describe observed variation and cannot establish lasting stability.');
      button(panel,'View stability mask',()=>change(()=>state.mode=5));
    }
    if(tab===1){
      const g=state.pair?view.layout.repeat:view.layout;
      el(panel,'h2','Changed matches · '+g.changes.length);
      el(panel,'p','Structural paths have low confidence. CSS pixels measured after capture · 0.5 px tolerance.');
      const title=(e:any)=>e.tag+(e.testId?' [test: '+e.testId+']':'')+(e.id?' #'+e.id:'');
      const info=box(panel),search=el(panel,'input');search.placeholder='Filter tag, ID or path';search.setAttribute('aria-label',search.placeholder);
      const list=box(panel,'list');
      function show(){
        list.replaceChildren();
        g.changes.forEach((c:any,i:number)=>{
          if(!(title(c.before)+title(c.after)+c.before.path).toLowerCase().includes(search.value.toLowerCase()))return;
          const b=button(list,title(c.before)+' · '+(c.confidence==='low'?'low':c.evidence),()=>{
            state.match=state.match===i?-1:i;if(state.mode>=4)state.mode=2;
            render();
          },state.match===i);b.title=c.before.path;
        });
        if(!list.childElementCount)el(list,'p','No matching observations in this inventory.');
      }
      search.oninput=show;show();
      const c=g.changes[state.match];
      if(c){
        const fmt=(r:any)=>[r.x,r.y,r.width,r.height].map(n=>String(+n.toFixed(2)));
        el(info,'b',title(c.before)===title(c.after)?title(c.before):title(c.before)+' → '+title(c.after));
        el(info,'p',(c.confidence==='low'?'Structural · low confidence':'Unique '+c.evidence)+' · '+(c.repeatMeasurement??'Repeat observation').replaceAll('-',' '));
        const grid=el(info,'table');
        for(const [label,values] of [['','X Y W H'.split(' ')],['A solid',fmt(c.before.rect)],['B dashed',fmt(c.after.rect)],['Delta',fmt(c.delta)]] as [string,string[]][]){
          const r=el(grid,'tr');
          for(const x of [label,...values])el(r,label?'td':'th',x);
        }
        el(info,'p','Intersects viewport · '+c.before.intersectsViewport+' → '+c.after.intersectsViewport);
        button(info,'Note on match',()=>change(()=>begin(-1)));
      }
      el(panel,'h3','Unmatched inventory');
      el(panel,'p','These observations cannot prove additions or removals.');
      for(const [i,label] of ['Baseline','Candidate'].entries()){
        const ids=g['unmatched'+label],amb=new Set(g['ambiguous'+label]),d=el(panel,'details');
        el(d,'summary',label+' · '+ids.length+' unmatched / '+amb.size+' ambiguous');
        el(d,'pre',ids.map((n:number)=>{const e=view.inventory[2*i+state.pair][n];return (amb.has(n)?'? ':'')+title(e)+' '+e.path}).join('\n'));
      }
    }
    if(tab===2){
      el(panel,'h2','Accessibility snapshot');
      el(panel,'p','Ordered text observations only. Changes do not establish renames or accessibility compliance.');
      select(panel,'Snapshot',['Changes','Baseline','Candidate','Baseline variation','Candidate variation'],state.aria,i=>{state.aria=i;inspect()});
      if([1,2].includes(state.aria))el(panel,'pre',view.snapshots[(state.aria-1)*2+state.pair]||'Empty snapshot');
      else{
        const diff=view.aria[state.aria===3?'baselineVariation':state.aria===4?'candidateVariation':key];
        el(panel,'h3','+'+diff.added+' added   −'+diff.removed+' removed');
        if(diff.algorithm==='bounded-replacement')el(panel,'p','Bounded replacement · may include unchanged lines','warn');
        for(const e of diff.edits)el(panel,'pre',(e.kind==='added'?'+ ':'− ')+e.line+'  '+e.text,e.kind);
      }
    }
  }

  function match(n:Note){
    const g=data.views[n.view].layout;return (n.pair?g.repeat:g).changes[n.match];
  }
  function context(n:Note){
    const view=data.views[n.view],d=view.dimensions,r=n.rect;
    return [view.profile,d.width+'×'+d.height,pairs[n.pair],modes[n.mode],n.mode===2&&n.side>=0?modes[n.side]:'',
      r?'x '+r.x+' y '+r.y+' · '+r.width+'×'+r.height:'',n.match>=0?'Layout #'+(n.match+1):''].filter(Boolean).join(' · ');
  }
  function openNote(i:number,edit:boolean){
    change(()=>{
      const n=notes[i];index=n.view;
      Object.assign(s(),{pair:n.pair,mode:n.mode,match:n.match});
      selected=i;if(edit){editing=i;draft={...n}}
    });
  }
  function feedback(){
    el(panel,'h2',dirty?'Review notes · unsaved':'Review notes');
    el(panel,'p','Stored in this tab only. Export JSON before closing. Notes and page evidence may be private.');
    if(draft){
      el(panel,'p',context(draft),'mono');
      const input=el(panel,'textarea');input.maxLength=2000;input.value=draft.text;input.placeholder='Describe the change you want…';
      input.setAttribute('aria-label','Review note');
      const save=button(panel,'Save note',()=>{
        if(!draft?.text.trim())return;
        selected=editing<0?notes.length:editing;notes[selected]=draft;draft=undefined;editing=-1;dirty=true;render();
      },true);
      save.disabled=!draft.text.trim();
      input.oninput=()=>{draft!.text=input.value;save.disabled=!input.value.trim()};
      button(panel,'Cancel',()=>{reset();render()});input.focus();return;
    }
    const actions=box(panel,'actions');
    for(const ext of ['JSON','Markdown'])button(actions,'Export '+ext,()=>download(ext==='JSON')).disabled=!notes.length;
    const file=el(panel,'input');file.type='file';file.accept='.json';file.hidden=true;
    button(actions,'Import JSON',()=>file.click());
    file.onchange=async()=>{
      try{
        const f=file.files?.[0];if(!f||f.size>8*1024*1024)throw Error();
        const doc=JSON.parse(await f.text());
        if(doc.id!==data.id||doc.version!==1||!Array.isArray(doc.notes)||doc.notes.length>100)throw Error();
        const imported=doc.notes.map((n:Note)=>{
          const {view,pair,mode,match:i,side,text,rect:r}=n;
          const d=data.views[view]?.dimensions;
          if(![view,pair,mode,side,i].every(Number.isSafeInteger)||!d||![0,1].includes(pair)||!modes[mode]||
            i< -1||(i>=0&&!match(n))||typeof text!=='string'||!text.trim()||text.length>2000)throw Error();
          let rect;
          if(r!==undefined){
            const {x,y,width,height}=r;
            if(![x,y,width,height].every(Number.isSafeInteger)||x<0||y<0||width<=0||height<=0||
              x+width>d.width||y+height>d.height||!(mode===2?[0,1]:[mode===3?0:mode]).includes(side))throw Error();
            rect={x,y,width,height};
          }else if(side!==-1)throw Error();
          return {view,pair,mode,side,match:i,text,rect};
        });
        if((notes.length||draft)&&!confirm('Replace current notes?'))return;
        notes=imported;reset();dirty=false;render();
      }catch{el(panel,'p','Import rejected. Check comparison ID, note limits and coordinates.','warn')}
      file.value='';
    };
    if(!notes.length)el(panel,'p','Use Add note or drag a region to start.');
    if(notes.length>=100)el(panel,'p','100-note limit reached. Export before deleting notes.','warn');
    notes.forEach((n,i)=>{
      const item=box(panel,'note'+(i===selected?' chosen':''));
      button(item,context(n),()=>openNote(i,false));el(item,'pre',n.text);
      button(item,'Edit',()=>openNote(i,true));
      button(item,'Delete',()=>{notes.splice(i,1);dirty=true;reset();render()});
    });
  }
  function download(json:boolean){
    const records=notes.map(n=>({...n,context:context(n),profile:data.views[n.view].profile,dimensions:data.views[n.view].dimensions,
      measured:match(n),stability:n.mode===5?data.views[n.view].stability:undefined,pixels:data.views[n.view].pixels[n.pair?'repeat':'first']}));
    const content=json?JSON.stringify({version:1,id:data.id,notes:records},null,2):
      '# ViewportSift review\n\nComparison '+data.id+'\n\n'+records.map((n,i)=>
        '## '+(i+1)+' · '+n.context+'\n\nMeasured evidence\n\n    '+JSON.stringify({pixels:n.pixels,layout:n.measured,stability:n.stability})+
        '\n\nReviewer request\n\n    '+n.text.replace(/\r\n?|\n/g,'\n    ')).join('\n\n');
    const a=el(document.body,'a');a.download='review.'+(json?'json':'md');
    a.href=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}));a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    if(json){
      const notice=box(panel,'warn');
      el(notice,'p','Download requested. Check your downloads before closing.');
      button(notice,'I saved this JSON',()=>{dirty=false;inspect()});
      panel.prepend(notice);panel.scrollTop=0;
    }
  }
  window.onbeforeunload=e=>{if(dirty||draft?.text){e.preventDefault();e.returnValue=true}};
  render();
}

export const css=`
*{box-sizing:border-box}
:root{font:13px/1.5 "Segoe UI",system-ui,sans-serif;color:#182433;--border:#d4dae2;--ink:#174fc3;--muted:#526277}
body{margin:0;height:100dvh;display:flex;flex-direction:column}
header,.tools,footer,.group,.actions,.row,.labels,nav{display:flex;align-items:center;gap:8px}
header,.tools,footer{padding:10px 18px;border-bottom:1px solid var(--border);flex-wrap:wrap}
.brand{letter-spacing:-.65px;font-size:18px;display:flex;align-items:center;margin-right:12px}
.brand:before{content:'';width:21px;height:21px;margin-right:9px;background:linear-gradient(90deg,#1755d0 44%,transparent 44% 56%,#71a4ff 56%);border-radius:4px}
.spacer{flex:1}
button,select,input,textarea{font:inherit;color:inherit;padding:6px 10px;border:1px solid var(--border);background:white;border-radius:5px;max-width:100%}
button,select,summary{cursor:pointer;font-weight:550}
button:hover,select:hover{background:#edf2f8}
button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:3px solid #246ced;outline-offset:1px}
.status{background:#f1f4f8;color:#43546b;border:0;text-transform:capitalize;font-size:12px}
.tools{background:#fafbfd;padding-block:8px}
.group{gap:0;flex-wrap:wrap}
.group button{border-radius:0;margin-right:-1px}
.group button:first-child{border-radius:5px 0 0 5px}
.group button:last-child{border-radius:0 5px 5px 0}
.active{color:var(--ink);background:#e8f0ff;border-color:#94b6fa;z-index:1}
.primary,.primary:hover{background:#1957c9;color:white;border-color:#1247a8}
main{display:grid;grid-template-columns:minmax(0,1fr) clamp(328px,21vw,400px);min-height:0;flex:1}
.work,aside{display:flex;flex-direction:column;min-height:0;min-width:0}
.work{background:#e8ecf1}
.labels{padding:9px 18px;justify-content:space-between;color:#445469;font-size:12px;font-weight:600}
.labels span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.labels span:before{content:'';display:inline-block;background:#2763d6;width:8px;height:8px;border-radius:50%;margin-right:7px}
.labels .candidate:before{background:#00826b}
.canvas{overflow:auto;min-height:0;flex:1;display:flex}
.stage{display:flex;margin:auto;gap:12px;padding:12px 12px 18px}
.frame{position:relative;overflow:hidden;background:white;box-shadow:0 1px 5px #14243730,0 0 0 1px #c7cfd9;user-select:none}
.layer,.frame img,.frame input{position:absolute;inset:0;width:100%;height:100%;margin:0}
.frame input{opacity:0;cursor:ew-resize;padding:0;border:0;touch-action:none}
.frame:focus-within{outline:3px solid var(--ink)}
.line{position:absolute;top:0;bottom:0;width:2px;background:#165ded;box-shadow:0 0 0 1px white}
.line:before{content:'‹ ›';position:absolute;top:50%;transform:translate(-50%,-50%);background:#1757cd;color:white;border:2px solid white;border-radius:50%;width:32px;text-align:center;font:bold 18px/32px Arial;box-shadow:0 1px 6px #0004}
.marking,.marking input{cursor:crosshair;touch-action:none}
.badge{position:absolute;top:0;left:0;background:#102239;color:white;padding:3px}
.outline{position:absolute;pointer-events:none;outline:2px solid #155fee;outline-offset:-2px;background:#1265ff20}
.after{outline:2px dashed #00826b;background:#00c49b30}
.region{outline:2px solid #bc4600;background:#ffa60044}
aside{border-left:1px solid var(--border)}
nav{gap:0;border-bottom:1px solid var(--border)}
nav button{flex:1;border:0;border-radius:0;padding:12px 3px;white-space:nowrap}
nav .active{box-shadow:inset 0 -2px var(--ink);background:white}
.panel{padding:16px;overflow:auto;overflow-wrap:anywhere;flex:1}
h2,h3,p{margin:0 0 10px}
h2{font-size:16px;letter-spacing:-.3px}
h3{font-size:13px;border-top:1px solid var(--border);padding-top:15px;margin-top:16px}
p,footer{color:var(--muted);font-size:12px}
.row{padding:4px 0;font-size:12px;gap:5px}
.row b{margin-left:auto;font-variant-numeric:tabular-nums}
.dot{width:9px;height:9px;flex-shrink:0;border-radius:2px}
.blue{background:#3b82f6}.amber{background:#f59e0b}.red{background:#dc2626}.purple{background:#a855f7}
table{border-collapse:collapse;width:100%;font-size:12px;font-variant-numeric:tabular-nums}
td,th{padding:5px;text-align:right;border-bottom:1px solid #e6ebf2}
th{background:#f5f7fa;color:var(--muted)}
td:first-child,th:first-child{text-align:left}
.warn{color:#794010;background:#fff3d9;padding:9px;border-left:3px solid #e8a325}
pre,.mono{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.55 Consolas,monospace}
.added,.removed{margin:0;padding:5px}
.added{background:#dbf7e9;color:#115439}.removed{background:#ffe3e1;color:#84211c}
.list{max-height:29vh;overflow:auto;margin:8px 0}
.list button,.note button:first-child{display:block;text-align:left;width:100%;margin-bottom:3px;font-size:12px}
textarea,.panel input{width:100%;margin:8px 0}
textarea{min-height:125px}
.actions{flex-wrap:wrap;gap:5px;margin-bottom:14px}
.actions button,.note button{font-size:12px;padding:5px 7px}
.note{padding:10px 0;border-top:1px solid var(--border)}
.chosen{background:#edf4ff}
dialog{width:min(92vw,540px);max-height:82vh;overflow:auto;border:1px solid var(--border);padding:24px;border-radius:8px;overflow-wrap:anywhere}
dialog::backdrop{background:#10233870}
footer button{font-size:11px;padding:0 6px}
.panel table+p{margin-top:8px}
.panel td{overflow-wrap:anywhere}
.panel input[type=file]{display:none}
@media(min-width:1500px){.row,table,p,.labels{font-size:13px}.panel{padding:20px}.row{padding:6px 0}}
footer{justify-content:space-between;padding-block:5px;border-top:1px solid var(--border);font-size:11px}
@media(max-width:980px){
body{height:auto}main{display:block}.work{height:60vh}aside{border:0}.panel{overflow:visible}
header,.tools{padding:7px;gap:5px}button,select{font-size:12px;padding:6px}
.group{width:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:2px}
.group button{margin:0;border-radius:3px}.status{order:4;width:100%}.brand{margin-right:0}
header .spacer,.tools .spacer{display:none}header select{margin-left:auto}.tools select{margin-right:auto}
footer{flex-wrap:wrap}.labels{padding:6px}.panel{padding:12px}.row{font-size:13px}
}
@media(max-width:520px){.work.wide{height:calc(56vw + 54px);min-height:0}.work{height:62svh;min-height:330px}.brand{font-size:16px;margin-right:auto}header select{margin:0;order:5;flex:auto}.status{order:0;width:auto;font-size:11px}.labels span:not(:only-child){max-width:49%}.tools{gap:4px}}
`;
