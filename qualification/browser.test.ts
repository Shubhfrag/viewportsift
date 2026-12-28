import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { before, after, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = join(root, 'artifacts', 'review space 日本語');
let server: Server;
let browser: Browser;
let origin: string;

before(async () => {
  await mkdir(output, { recursive: true });
  const fixture = join(output, 'fixture.html');
  await copyFile(join(root, 'fixture.html'), fixture);
  const html = await readFile(fixture);
  server = createServer((req, res) => {
    if (req.url === '/abort') {
      req.socket.destroy();
      return;
    }
    if (req.url === '/missing') {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  origin = 'http://127.0.0.1:' + address.port;
  browser = await chromium.launch({ headless: true, timeout: 30_000 });
  await writeFile(join(output, 'environment.json'), JSON.stringify({
    node: process.version, platform: process.platform, arch: process.arch,
    browser: browser.version(), origin
  }, null, 2));
});

after(async () => {
  try { await browser?.close(); }
  finally {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close(err => err ? reject(err) : resolve());
        server.closeAllConnections();
      });
    }
  }
});

async function navigate(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 10_000 });
  assert(response?.ok(), 'HTTP navigation failed: ' + (response?.status() ?? 'no response'));
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function capture(page: Page, name: string) {
  return page.screenshot({ path: join(output, name + '.png'), animations: 'disabled', caret: 'hide', scale: 'css', timeout: 10_000 });
}

function dimensions(png: Buffer) {
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

async function geometry(page: Page) {
  return page.getByRole('button').evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });
}

for (const [name, width, height] of [['desktop', 1280, 720], ['mobile', 390, 844]] as const) {
  test(name + ': URL navigation, stable captures, DOM and ARIA change', { timeout: 60_000 }, async () => {
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US',
      timezoneId: 'UTC', colorScheme: 'light', reducedMotion: 'reduce'
    });
    try {
      const page = await context.newPage();
      await navigate(page, origin + '/');
      const first = await capture(page, name);
      await navigate(page, origin + '/');
      const repeated = await capture(page, name + '-repeat');
      assert.deepEqual(dimensions(first), [width, height]);
      assert.deepEqual(dimensions(repeated), [width, height]);
      assert(first.equals(repeated), 'Unchanged PNG bytes differ');
      const before = await geometry(page);
      assert.equal(before.width, 120);
      assert.equal(before.height, 40);
      assert(before.x >= 0 && before.x + before.width <= width);
      const ariaBefore = await page.locator('main').ariaSnapshot();
      assert.match(ariaBefore, /heading "DiffScope qualification"/);
      assert.match(ariaBefore, /button "Review"/);
      await navigate(page, origin + '/?changed=1');
      const changed = await capture(page, name + '-changed');
      assert.deepEqual(dimensions(changed), [width, height]);
      assert(!first.equals(changed), 'Modified fixture produced identical PNG');
      const after = await geometry(page);
      const ariaAfter = await page.locator('main').ariaSnapshot();
      assert.equal(after.width - before.width, 60);
      assert.equal(after.height, before.height);
      assert.match(ariaAfter, /button "Review changes"/);
      assert.notEqual(ariaBefore, ariaAfter);
      await writeFile(join(output, name + '.json'), JSON.stringify({
        dimensions: [width, height], repeatedPngBytesEqual: true,
        modifiedPngBytesEqual: false, geometryBefore: before, geometryAfter: after,
        ariaBefore, ariaAfter
      }, null, 2));
    } finally { await context.close(); }
  });
}

test('navigation failures propagate', { timeout: 30_000 }, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await assert.rejects(navigate(page, origin + '/missing'), /HTTP navigation failed: 404/);
    await assert.rejects(navigate(page, origin + '/abort'), /net::ERR_/);
    await writeFile(join(output, 'navigation-failures.json'), JSON.stringify({
      http404Rejected: true, networkAbortRejected: true
    }, null, 2));
  } finally { await context.close(); }
});
