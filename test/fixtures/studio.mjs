import {createServer} from 'node:http';
export async function studio(candidate=false){
  let n=0;
  const server=createServer((req,res)=>{
    const large=req.url==='/large',mobile=req.url==='/mobile',b=candidate&&!mobile;
    const live=req.url==='/'||large,flip=live&&((++n+Number(b))%2);
    res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store'});
    const names=['North Loop','Juniper House','Pacific Trail','Signal Hill','The Atrium','Cedar Grove'];
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>
    *{box-sizing:border-box}body{margin:0;color:#1b293b;background:#f6f7fa;font:15px Arial,sans-serif}
    aside{position:fixed;inset:0 auto 0 0;background:#10283a;color:#c1d2dc;width:205px;padding:30px 18px}
    strong{display:block;font-size:22px;color:white;margin:0 10px 48px}nav{padding:14px;border-radius:6px;margin-bottom:6px}
    nav:first-of-type{background:#245164;color:white}main{margin-left:205px;padding:30px 4%}
    header,section,article{display:flex;align-items:center;gap:16px}header{justify-content:space-between}
    h1{font-size:31px;letter-spacing:-1px;margin:0}p,small{color:#51677b}
    button{background:${b?'#086d5a':'#194664'};color:white;border:0;border-radius:6px;width:${b?174:124}px;height:42px;font-weight:bold}
    section{margin:18px 0}div{background:white;border:1px solid #dbe1e8;padding:20px;flex:1;border-radius:9px}
    b{display:block;font-size:29px;margin-top:12px}input{padding:11px;border:1px solid #dbe1e8;border-radius:5px;width:200px}
    label{margin-left:auto;color:#176855;background:#e0f3ea;padding:7px}
    article{background:white;border-bottom:1px solid #e4e9ed;padding:14px}
    i{width:35px;height:35px;border-radius:8px;background:#95ccbf;display:grid;place-items:center;font-style:normal}
    article:nth-child(3n) i{background:#ffcb88}article:nth-child(3n+1) i{background:#b9c4f8}
    span{flex:1;font-weight:bold}small{width:17%}progress{accent-color:#008772;width:20%}
    @media(max-width:680px){aside{position:static;width:auto;padding:15px}nav,small,div:last-child{display:none}
    strong{margin:0}main{margin:0;padding:16px}h1{font-size:24px}header{flex-wrap:wrap;${candidate?'flex-direction:column;align-items:stretch':''}}
    button{width:${candidate?'100%':'120px'}}input{width:140px}section{gap:8px}article{padding:10px}}
    </style><aside><strong>◈　Waypoint</strong><nav>Projects</nav><nav>Calendar</nav><nav>Team</nav><nav>Reports</nav></aside>
    <main><header><h1>Project overview</h1><button id="create">${b?'+ Create project':'+ New project'}</button></header>
    <p>Studio workspace　 /　 Spring season</p><section><div>Active projects<b>24</b></div><div>In review<b>8</b></div><div>Delivered<b>36</b></div></section>
    <section><input aria-label="Search projects" placeholder="Search projects"><label id="live">●　${flip?8:7} online</label></section>
    ${Array.from({length:large?275:18},(_,i)=>'<article id="row'+i+'"><i>'+String(i+1).padStart(2,'0')+'</i><span>'+names[i%6]+'</span><small>'+['Planning','Production','Review'][i%3]+'</small><progress max="100" value="'+(25+i*21%74)+'"></progress><small>Apr '+(i%27+1)+'</small></article>').join('')}</main>
    <script>setTimeout(()=>document.querySelector('p').textContent='Studio workspace　 /　 April planning',100)</script>`);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {url:'http://127.0.0.1:'+server.address().port,close(){server.close();server.closeAllConnections()}};
}
