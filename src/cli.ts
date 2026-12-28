#!/usr/bin/env node
import { capture, version } from './capture.js';
import { InputError, validateOptions, type CaptureOptions, type ViewportSelection } from './config.js';

const help = `Usage: diffscope capture <url> --out <directory> [--viewport desktop|mobile|both] [--timeout <ms>]
       diffscope --help
       diffscope --version

Capture two independent viewport samples of an HTTP or HTTPS page.
Defaults: both viewports, 30000 ms per sample. Output directory must be empty or absent.`;

export function parseArgs(args: string[]): CaptureOptions | 'help' | 'version' {
  if (args.length === 1 && args[0] === '--help') return 'help';
  if (args.length === 1 && args[0] === '--version') return 'version';
  if (args[0] !== 'capture' || !args[1] || args[1].startsWith('--')) throw new InputError('Expected capture <url>. Use --help for usage.');
  const options: CaptureOptions = { url: args[1], out: '' };
  const seen = new Set<string>();
  for (let i = 2; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!['--out', '--viewport', '--timeout'].includes(key) || seen.has(key) || !value || value.startsWith('--')) {
      throw new InputError('Invalid, repeated or missing option. Use --help for usage.');
    }
    seen.add(key);
    if (key === '--out') options.out = value;
    else if (key === '--viewport') options.viewport = value as ViewportSelection;
    else {
      if (!/^\d+$/.test(value)) throw new InputError('Timeout must be an integer in milliseconds.');
      options.timeoutMs = Number(value);
    }
  }
  validateOptions(options);
  return options;
}

async function main(args: string[]) {
  let parsed: ReturnType<typeof parseArgs>;
  try { parsed = parseArgs(args); }
  catch (error) {
    console.error(error instanceof InputError ? error.message : 'Invalid arguments.');
    return 2;
  }
  if (parsed === 'help') { console.log(help); return 0; }
  if (parsed === 'version') { console.log(version); return 0; }
  try {
    const result = await capture(parsed);
    console.log('Capture ' + result.status + '. See manifest.json in the output directory.');
    for (const error of [...result.errors, ...result.viewports.flatMap(v => [...v.errors, ...v.samples.flatMap(s => s.errors)])]) {
      console.error(error.code + ': ' + error.message);
    }
    for (const v of result.viewports) for (const s of v.samples) for (const warning of s.warnings) console.error('Warning: ' + warning);
    return result.status === 'complete' ? 0 : 1;
  } catch {
    console.error('Could not initialize or finalize the output. Use a writable, empty directory (not a symlink).');
    return 1;
  }
}
process.exitCode = await main(process.argv.slice(2));
