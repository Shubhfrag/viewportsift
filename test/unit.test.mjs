import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateOptions, redactedUrl, InputError } from '../dist/config.js';
import { ArtifactDirectory, pngDimensions, sha256 } from '../dist/artifacts.js';

const base = { url: 'http://localhost:3000', out: 'capture' };
test('default and explicit viewport profiles and timeout', () => {
  assert.deepEqual(validateOptions(base).viewports, ['desktop', 'mobile']);
  for (const viewport of ['desktop','mobile']) assert.deepEqual(validateOptions({...base,viewport}).viewports,[viewport]);
  assert.equal(validateOptions(base).timeoutMs, 30000);
  assert.equal(validateOptions({...base,timeoutMs:1000}).timeoutMs, 1000);
});
test('reject malformed, unsupported and credential-bearing URLs', () => {
  for (const url of ['not a URL','file:///tmp/x','ftp://example.org','http://user:secret@localhost/']) {
    assert.throws(() => validateOptions({...base,url}), InputError);
  }
  assert.equal(redactedUrl('https://user:secret@example.org/path?token=secret#secret'), 'https://example.org/path');
});
test('reject invalid viewport, timeout and output', () => {
  for (const bad of [{viewport:'tablet'},{timeoutMs:999},{timeoutMs:120001},{timeoutMs:NaN},{timeoutMs:1000.5},{out:''}]) {
    assert.throws(() => validateOptions({...base,...bad}), InputError);
  }
});
test('PNG header validation and hashing', () => {
  assert.throws(() => pngDimensions(Buffer.alloc(24)), /Invalid PNG/);
  assert.equal(sha256(Buffer.from('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('output reservation, no overwrite and finalization', async () => {
  const dir = await mkdtemp(join(tmpdir(),'viewportsift-unit-'));
  try {
    const a = await ArtifactDirectory.open(dir);
    await a.json('manifest.json',{status:'incomplete'});
    await assert.rejects(a.write('manifest.json','replacement'), {code:'EEXIST'});
    await assert.rejects(ArtifactDirectory.open(dir), /empty/);
    await a.finish({status:'failed'});
    assert.equal(JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')).status,'failed');
    const file = join(dir,'file');
    await writeFile(file,'keep');
    await assert.rejects(ArtifactDirectory.open(file));
    assert.equal(await readFile(file,'utf8'),'keep');
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('compiled CLI help, version and invalid arguments', () => {
  const cli = (...args) => spawnSync(process.execPath,['dist/cli.js',...args],{encoding:'utf8',timeout:10000});
  const help = cli('--help');
  assert.equal(help.status,0); assert.match(help.stdout,/viewportsift capture/); assert.match(help.stdout,/viewportsift compare-captures/);
  const version = cli('--version');
  assert.equal(version.status,0); assert.equal(version.stdout.trim(),'0.1.0');
  for (const args of [[],['compare','a','b'],['capture','bad','--out','x'],['capture',base.url],['capture',base.url,'--out','x','--viewport','tablet'],['capture',base.url,'--out','x','--timeout','1e4'],['capture',base.url,'--out','x','--out','y']]) {
    const r = cli(...args); assert.equal(r.status,2,r.stderr); assert(!r.stdout.includes('complete'));
  }
});

test('optional readiness budget stays within the sample deadline',()=>{
  assert.equal(validateOptions(base).waitMs,0);
  for(const waitMs of [-1,1000,0.2,10001])assert.throws(()=>validateOptions({...base,timeoutMs:1000,waitMs}),InputError);
});
