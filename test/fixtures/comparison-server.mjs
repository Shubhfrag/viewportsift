import { createServer } from 'node:http';
export async function comparisonFixture(){
  const counts=new Map();
  const server=createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    const n=(counts.get(path)??0)+1;counts.set(path,n);
    const candidate=path==='/candidate',dynamic=path!=='/static';
    const flip=dynamic&&((n+(candidate?1:0))%2===0);
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Comparison fixture</title>
<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:16px Arial,sans-serif}main{padding:40px}
#clock{position:absolute;left:10px;top:10px;width:120px;height:24px;background:${flip?'#111':'#eee'};color:${flip?'white':'black'}}
#review{position:absolute;left:40px;top:100px;width:${candidate?180:120}px;height:40px;border:0;background:#174b82;color:white}</style>
<main><h1>Comparison fixture</h1><span id="clock">Time ${flip?'02':'01'}</span><button id="review" data-testid="review">${candidate?'Review changes':'Review'}</button></main></html>`);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {origin:'http://127.0.0.1:'+server.address().port,async close(){await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});}};
}
