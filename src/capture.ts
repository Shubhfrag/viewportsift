import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { chromium, errors, type Browser, type BrowserContext } from 'playwright';
import { ArtifactDirectory, pngDimensions, sha256 } from './artifacts.js';
import { profiles, validateOptions, redactedUrl, type CaptureOptions, type Viewport } from './config.js';
import { collectGeometry, geometryLimits } from './geometry.js';

const require = createRequire(import.meta.url);
export const version: string = require('../package.json').version;
const playwrightVersion: string = require('playwright/package.json').version;
const settings = {
  deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC',
  colorScheme: 'light', reducedMotion: 'reduce'
} as const;
const screenshotSettings = { animations: 'disabled', caret: 'hide', scale: 'css', fullPage: false } as const;
const fontTimeoutMs = 5000;
const ariaMaxBytes = 1024 * 1024;
const cleanupTimeoutMs = 5000;
type Status = 'complete' | 'partial' | 'failed';
type Issue = { code: string; message: string };
type Image = { path: string; width: number; height: number; sha256: string };
export interface Sample {
  index: number;
  status: Status;
  startedAt: string;
  durationMs: number;
  finalUrl?: string;
  httpStatus?: number;
  screenshot?: Image;
  geometry?: string;
  aria?: string;
  warnings: string[];
  errors: Issue[];
}
export interface ViewportCapture {
  profile: Viewport;
  viewport: { width: number; height: number };
  status: Status;
  samples: Sample[];
  stability: 'identical-encoded-png' | 'different-encoded-png' | 'incomplete';
  metadata?: string;
  errors: Issue[];
}
export interface CaptureManifest {
  schemaVersion: 1;
  status: Status | 'incomplete';
  diffscopeVersion: string;
  requestedUrl: string;
  requestedViewports: Viewport[];
  browser: { name: 'chromium'; version: string | null };
  playwrightVersion: string;
  nodeVersion: string;
  platform: NodeJS.Platform;
  arch: string;
  settings: typeof settings & { screenshot: typeof screenshotSettings; waitMs?:number; timeoutMs: number; fontTimeoutMs: number; geometryLimits: typeof geometryLimits; ariaMaxBytes: number };
  startedAt: string;
  durationMs: number;
  viewports: ViewportCapture[];
  warnings: string[];
  errors: Issue[];
}
class CaptureFailure extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const issue = (error: unknown, code: string, message: string): Issue =>
  error instanceof CaptureFailure ? { code: error.code, message: error.message } :
    error instanceof errors.TimeoutError ? { code: code.replace(/-failed$/, '-timeout'), message: 'Browser operation timed out. Check page readiness or increase --timeout.' } : { code, message };

async function bounded<T>(operation: () => Promise<T>, ms: number, code: string, message: string, disposeLate?: (value: T) => Promise<unknown>): Promise<T> {
  if (ms <= 0) throw new CaptureFailure(code, message);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  try {
    return await Promise.race([
      Promise.resolve().then(operation).then(value => {
        if (expired && disposeLate) void Promise.resolve().then(() => disposeLate(value)).catch(() => {});
        return value;
      }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { expired = true; reject(new CaptureFailure(code, message)); }, ms); })
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function captureSample(browser: Browser, directory: ArtifactDirectory, profile: Viewport, url: URL, index: number, timeoutMs: number, waitMs=0): Promise<{ sample: Sample; png?: Buffer }> {
  const started = performance.now();
  const remaining = () => Math.max(0, Math.ceil(timeoutMs - (performance.now() - started)));
  const sample: Sample = { index, status: 'failed', startedAt: new Date().toISOString(), durationMs: 0, warnings: [], errors: [] };
  const prefix = profile + '/';
  const repeat = index === 2;
  let context: BrowserContext | undefined;
  let png: Buffer | undefined;
  let stage = 'context';
  const step = <T>(operation: () => Promise<T>, limit = remaining(), disposeLate?: (value: T) => Promise<unknown>) =>
    bounded(operation, Math.min(limit, remaining()), stage + '-timeout', stage + ' exceeded its time limit.', disposeLate);

  try {
    context = await step(() => browser.newContext({ ...settings, viewport: profiles[profile] }), remaining(), ctx => ctx.close());
    const page = await step(() => context!.newPage(), remaining(), late => late.close());
    stage = 'navigation';
    const response = await step(() => page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: Math.max(1, remaining()) }));
    sample.finalUrl = redactedUrl(page.url());
    if (!response) throw new CaptureFailure('navigation-no-response', 'Main navigation returned no HTTP response.');
    sample.httpStatus = response.status();
    if (!response.ok()) throw new CaptureFailure('http-status', 'Main document returned HTTP ' + response.status() + '.');
    stage = 'readiness';
    if(waitMs)await step(()=>page.waitForTimeout(waitMs),remaining());
    await step(() => page.evaluate(() => document.fonts.ready.then(() => undefined)), fontTimeoutMs);
    stage = 'screenshot';
    png = await step(() => page.screenshot({ ...screenshotSettings, timeout: Math.max(1, remaining()) }));
    const dimensions = pngDimensions(png);
    if (dimensions.width !== profiles[profile].width || dimensions.height !== profiles[profile].height) {
      throw new CaptureFailure('screenshot-dimensions', 'Screenshot dimensions differ from the configured viewport.');
    }
    stage = 'artifact';
    const imagePath = await directory.write(prefix + (repeat ? 'repeat.png' : 'screenshot.png'), png);
    sample.screenshot = { path: imagePath, ...dimensions, sha256: sha256(png) };

    // A failed extraction must not erase an already-written screenshot or hide the other extraction.
    stage = 'geometry';
    try {
      const geometry = await step(() => page.evaluate(collectGeometry, geometryLimits));
      if (geometry.truncated) sample.warnings.push('Geometry collection truncated by configured limits.');
      sample.geometry = await directory.json(prefix + (repeat ? 'repeat-geometry.json' : 'geometry.json'), geometry);
    } catch (error) { sample.errors.push(issue(error, 'geometry-failed', 'Could not extract or save DOM geometry.')); }

    stage = 'aria';
    try {
      const aria = await step(() => page.locator('body').ariaSnapshot({ timeout: Math.max(1, remaining()) }));
      if (Buffer.byteLength(aria) > ariaMaxBytes) throw new CaptureFailure('aria-limit', 'ARIA snapshot exceeds the configured size limit.');
      sample.aria = await directory.write(prefix + (repeat ? 'repeat-aria.yaml' : 'aria.yaml'), aria + '\n');
    } catch (error) { sample.errors.push(issue(error, 'aria-failed', 'Could not extract or save the ARIA snapshot.')); }
  } catch (error) {
    sample.errors.push(issue(error, stage + '-failed', stage === 'navigation'
      ? 'Could not navigate to the HTTP URL. Check that the server is reachable and the timeout is sufficient.'
      : 'Capture failed during ' + stage + '.'));
  } finally {
    if (context) {
      try { await bounded(() => context!.close(), cleanupTimeoutMs, 'context-cleanup-timeout', 'Browser context cleanup timed out.'); }
      catch (error) { sample.errors.push(issue(error, 'context-cleanup-failed', 'Browser context cleanup failed.')); }
    }
    sample.durationMs = Math.round(performance.now() - started);
    sample.status = sample.errors.length === 0 && sample.screenshot && sample.geometry && sample.aria
      ? 'complete' : sample.screenshot || sample.geometry || sample.aria ? 'partial' : 'failed';
  }
  return { sample, png: sample.screenshot ? png : undefined };
}

export async function capture(options: CaptureOptions): Promise<CaptureManifest> {
  const config = validateOptions(options);
  const started = performance.now();
  const directory = await ArtifactDirectory.open(config.out);
  const manifest: CaptureManifest = {
    schemaVersion: 1, status: 'incomplete', diffscopeVersion: version,
    requestedUrl: redactedUrl(config.url), requestedViewports: config.viewports,
    browser: { name: 'chromium', version: null }, playwrightVersion,
    nodeVersion: process.version, platform: process.platform, arch: process.arch,
    settings: { ...settings, screenshot: screenshotSettings, timeoutMs: config.timeoutMs, waitMs:config.waitMs, fontTimeoutMs, geometryLimits, ariaMaxBytes },
    startedAt: new Date().toISOString(), durationMs: 0, viewports: config.viewports.map(profile => ({
      profile, viewport: profiles[profile], status: 'failed', samples: [], stability: 'incomplete', errors: []
    })), warnings: [], errors: []
  };
  await directory.json('manifest.json', manifest);
  let browser: Browser | undefined;
  try {
    try {
      browser = await chromium.launch({ headless: true, timeout: config.timeoutMs });
      manifest.browser.version = browser.version();
    } catch (error) {
      const missing = error instanceof Error && /Executable doesn't exist|playwright install/i.test(error.message);
      throw new CaptureFailure('browser-launch', missing ? 'Chromium is not installed. Run npx playwright install chromium.' : 'Could not launch Chromium. Check browser installation and system dependencies.');
    }
    for (const view of manifest.viewports) {
      try {
        await directory.directory(view.profile);
        const first = await captureSample(browser, directory, view.profile, config.url, 1, config.timeoutMs,config.waitMs);
        view.samples.push(first.sample);
        const second = await captureSample(browser, directory, view.profile, config.url, 2, config.timeoutMs,config.waitMs);
        view.samples.push(second.sample);
        if (first.sample.status === 'complete' && second.sample.status === 'complete' && first.png && second.png) {
          view.status = 'complete';
          view.stability = first.png.equals(second.png) ? 'identical-encoded-png' : 'different-encoded-png';
        } else view.status = view.samples.some(s => s.status !== 'failed') ? 'partial' : 'failed';
        view.metadata = view.profile + '/metadata.json';
        await directory.json(view.metadata, view);
      } catch (error) {
        delete view.metadata;
        view.errors.push(issue(error, 'artifact-failed', 'Could not create or save viewport artifacts.'));
        view.status = view.samples.some(s => s.status !== 'failed') ? 'partial' : 'failed';
        view.stability = 'incomplete';
      }
    }
  } catch (error) {
    manifest.errors.push(issue(error, 'capture-failed', 'Capture could not be started or completed.'));
  } finally {
    if (browser) {
      try { await bounded(() => browser!.close(), cleanupTimeoutMs, 'browser-cleanup-timeout', 'Browser cleanup timed out.'); }
      catch (error) { manifest.errors.push(issue(error, 'browser-cleanup-failed', 'Browser cleanup failed.')); }
    }
    manifest.durationMs = Math.round(performance.now() - started);
    manifest.status = manifest.errors.length === 0 && manifest.viewports.every(v => v.status === 'complete')
      ? 'complete' : manifest.viewports.some(v => v.status !== 'failed') ? 'partial' : 'failed';
    await directory.finish(manifest);
  }
  return manifest;
}
