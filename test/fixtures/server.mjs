import { createServer } from 'node:http';

export async function startFixture() {
  let count = 0;
  let partialCount = 0;
  const server = createServer((req,res) => {
    const path = new URL(req.url,'http://localhost').pathname;
    if (path === '/abort') { req.socket.destroy(); return; }
    if (path === '/hang' || path === '/font') return;
    if (path === '/partial' && ++partialCount > 1) { res.writeHead(500).end('second sample failed'); return; }
    if (path === '/missing' || path === '/error') { res.writeHead(path === '/missing' ? 404 : 500).end('error'); return; }
    if (path === '/redirect') { res.writeHead(302,{Location:'/static?token=redirect-secret#hidden'}).end(); return; }
    const dynamic = path === '/dynamic' && (++count % 2 === 0);
    const width = dynamic ? 180 : 120;
    const font = path === '/font-hang' ? "@font-face{font-family:pending;src:url('/font')}body{font-family:pending,sans-serif}" : '';
    const many = path === '/large' ? '<div style="height:1px">x</div>'.repeat(2100) : '';
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f1f5f9;color:#15263b;font:16px Arial,sans-serif}main{margin:24px auto;padding:24px;width:min(640px,calc(100% - 32px));background:white}h1{margin:0 0 16px;font-size:24px}button{width:${width}px;height:40px;border:0;background:${dynamic?'#993d22':'#174b82'};color:white}${font}</style>
<main><h1>ViewportSift fixture</h1><p>Controlled local website.</p><button id="review" data-testid="review" type="button">${dynamic?'Review changes':'Review'}</button><p id="isolation"></p><div hidden>Hidden</div>${many}</main>
<script>document.getElementById('isolation').textContent = localStorage.getItem('seen') || document.cookie.includes('seen=1') ? 'reused' : 'fresh'; localStorage.setItem('seen','1'); document.cookie='seen=1; path=/'; if(location.pathname==='/geometry-error') Element.prototype.getBoundingClientRect=function(){throw new Error('controlled geometry failure')};</script></html>`);
  });
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  return { origin:'http://127.0.0.1:'+server.address().port, async close(){ await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();}); } };
}
