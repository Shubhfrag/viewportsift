// Run with node verify.cjs from any directory. No global installation.
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict'), crypto=require('node:crypto');
const {createServer}=require('node:http'),{pathToFileURL}=require('node:url');
const {execFile}=require('node:child_process'),exec=require('node:util').promisify(execFile);
const here=__dirname, file='viewportsift-0.1.0.tgz';
const logPath=process.versions.node.startsWith('24.')&&process.env.VIEWPORTSIFT_CHECK_LOG||path.join(here,'verification-'+Date.now()+'.log');
function log(s){console.log(s);fs.appendFileSync(logPath,s+'\n')}
async function main(){
  if(process.versions.node.startsWith('26.')){
    assert.equal(process.arch,'x64','Use the x64 build of Node.js on Windows');
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'viewportsift-runtime-'));
    try{
      const base='https://nodejs.org/dist/v24.22.3/';
      log('Preparing temporary Node 24.22.3 from nodejs.org');
      const checks=await fetch(base+'SHASUMS256.txt',{signal:AbortSignal.timeout(45000)});
      assert(checks.ok,'Could not fetch official Node checksums');
      const hash=(await checks.text()).match(/^([a-f0-9]{64})\s+win-x64\/node\.exe\s*$/m)?.[1];
      assert(hash,'No checksum for this Windows runtime');
      const response=await fetch(base+'win-x64/node.exe',{signal:AbortSignal.timeout(180000)});
      assert(response.ok,'Could not download isolated Node');
      const bytes=Buffer.from(await response.arrayBuffer());
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),hash);
      const node=path.join(dir,'node.exe');
      fs.writeFileSync(node,bytes,{flag:'wx'});
      const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
      assert(fs.existsSync(npm),'npm-cli.js missing beside your Node installation');
      const child=require('node:child_process').spawnSync(node,[__filename],{
        stdio:'inherit',env:{...process.env,PATH:dir+';'+process.env.PATH,VIEWPORTSIFT_NPM:npm,VIEWPORTSIFT_CHECK_LOG:logPath}
      });
      assert.equal(child.status,0,'Isolated verification failed, see log');
      return;
    }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:6})}
  }
  log('Node '+process.version+' '+process.platform+' '+process.arch);
  const [major,minor,patch]=process.versions.node.split('.').map(Number);
  assert(major===22&&minor>=18||major===24&&(minor>22||minor===22&&patch>=3),'Use a supported Node 22 or 24 version');
  const bytes=fs.readFileSync(path.join(here,file));
  const sum=crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(sum,fs.readFileSync(path.join(here,'SHA256SUMS'),'utf8').trim().split(/\s+/)[0]);
  log('SHA256 OK '+sum);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'viewportsift-check-')),servers=[];
  const at=f=>path.join(dir,f),env={...process.env,PLAYWRIGHT_BROWSERS_PATH:at('browser')};
  const run=async(bin,args)=>exec(bin,args,{cwd:dir,env,windowsHide:true,timeout:600000,maxBuffer:8*1024*1024});
  const npm=cmd=>process.env.VIEWPORTSIFT_NPM?run(process.execPath,[process.env.VIEWPORTSIFT_NPM,...cmd.split(' ')]):run('cmd.exe',['/d','/c','npm.cmd '+cmd]);
  async function fixture(width){
    const server=createServer((req,res)=>{
      res.writeHead(200,{'Content-Type':'text/html'});
      res.end('<!doctype html><style>body{margin:0}div{width:'+width+'px;height:40px;background:black}</style><div id="sample"></div>');
    });
    servers.push(server);
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    return 'http://127.0.0.1:'+server.address().port;
  }
  let browser;
  try{
    fs.writeFileSync(at(file),bytes);fs.writeFileSync(at('package.json'),'{"private":true}');
    log('npm '+(await npm('--version')).stdout.trim());
    await npm('install ./viewportsift-0.1.0.tgz --ignore-scripts --no-audit --no-fund');
    const installed=at('node_modules/viewportsift'),cli=path.join(installed,'dist/cli.js');
    const tool=(...args)=>run(process.execPath,[cli,...args]);
    assert.equal((await tool('--version')).stdout.trim(),'0.1.0');
    const pw=path.dirname(require.resolve('playwright/package.json',{paths:[installed]}));
    assert.equal(require(path.join(pw,'package.json')).version,'1.57.0');
    log('Installed candidate. Installing managed Chromium...');
    await run(process.execPath,[path.join(pw,'cli.js'),'install','chromium']);
    const a=await fixture(120),b=await fixture(180);
    await tool('compare',a,b,'--out','review');
    function check(root){
      const c=JSON.parse(fs.readFileSync(at(root+'/comparison.json')));
      assert.equal(c.status,'complete');assert.equal(c.outcome,'differences-observed');
      assert.deepEqual(c.viewports.map(x=>x.profile),['desktop','mobile']);
      for(const v of c.viewports){
        for(const m of [v.pixels.first,v.pixels.repeat]){
          assert.equal(m.exactChangedPixels,2400);assert.equal(m.thresholdedChangedPixels,2400);
        }
        assert.equal(v.stability.variationPixels,0);assert.equal(v.stability.consistentOutsideVariationPixels,2400);
        const g=JSON.parse(fs.readFileSync(at(root+'/'+v.geometry.path)));
        assert.equal(g.changes.find(x=>x.before.id==='sample').delta.width,60);
      }
      assert(fs.statSync(at(root+'/report.html')).size>10000);
      log(root+' OK, desktop and mobile: 2400 pixels, +60px width, zero variation');
    }
    check('review');
    // Playwright resolves its browser cache at module load in this process too.
    process.env.PLAYWRIGHT_BROWSERS_PATH=env.PLAYWRIGHT_BROWSERS_PATH;
    browser=await require(pw).chromium.launch({headless:process.env.GITHUB_ACTIONS==='true'});
    const page=await browser.newPage();
    await page.goto(pathToFileURL(at('review/report.html')).href);
    await page.getByRole('slider').press('End',{timeout:5000});
    assert.equal(await page.getByRole('slider').inputValue(),'100');
    await page.getByRole('button',{name:'Pixel diff',exact:true}).click();
    assert.equal(await page.locator('img').first().evaluate(async i=>{await i.decode();return i.naturalWidth}),1280);
    log('Offline report opened in Chromium '+browser.version());
    if(!process.env.GITHUB_ACTIONS)await page.waitForTimeout(5000);
    await browser.close();browser=null;
    env.PLAYWRIGHT_BROWSERS_PATH=at('absent');
    await tool('compare-captures','review/baseline','review/candidate','--out','saved');
    check('saved');await tool('report','saved','--name','again.html');
    assert(fs.readFileSync(at('saved/report.html')).equals(fs.readFileSync(at('saved/again.html'))));
    log('Browser-free replay and regeneration OK');
  }finally{
    for(const s of servers){s.close();s.closeAllConnections()}
    try{await browser?.close()}finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250})}
  }
  log('PASS — temporary verification directory removed');
}
console.log('Log:',logPath);
main().catch(e=>{log('FAIL '+e.message.slice(0,500));process.exitCode=1});
