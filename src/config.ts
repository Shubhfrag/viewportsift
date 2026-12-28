export const profiles = {
  desktop: { width: 1280, height: 720 },
  mobile: { width: 390, height: 844 }
} as const;
export type Viewport = keyof typeof profiles;
export type ViewportSelection = Viewport | 'both';
export interface CaptureOptions {
  url: string;
  out: string;
  viewport?: ViewportSelection;
  timeoutMs?: number;
}
export class InputError extends Error {}
export function validateOptions(options: CaptureOptions) {
  let url: URL;
  try { url = new URL(options.url); }
  catch { throw new InputError('Provide a valid absolute HTTP or HTTPS URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new InputError('Only HTTP and HTTPS URLs are supported.');
  if (url.username || url.password) throw new InputError('Embedded URL credentials are not supported.');
  if (typeof options.out !== 'string' || !options.out.trim() || options.out.includes('\0')) {
    throw new InputError('Provide a valid output directory.');
  }
  const viewport = options.viewport ?? 'both';
  if (!['desktop', 'mobile', 'both'].includes(viewport)) throw new InputError('Viewport must be desktop, mobile or both.');
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    throw new InputError('Timeout must be an integer from 1000 to 120000 milliseconds.');
  }
  const viewports: Viewport[] = viewport === 'both' ? ['desktop', 'mobile'] : [viewport];
  return { url, out: options.out, viewports, timeoutMs };
}
export function redactedUrl(input: string | URL): string {
  const url = new URL(input);
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.href;
}
