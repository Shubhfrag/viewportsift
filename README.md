# DiffScope

Local-first website capture utility. Phase 1 implements capture only; not yet released.

## Development

Requires Node.js 22 (22.18 or later), npm and Playwright-managed Chromium.

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm run build
npm test
npm run test:package
```

On Linux use `npx playwright install --with-deps chromium` to install system dependencies. During initial lockfile bootstrapping use npm install instead of npm ci.

## Capture

```sh
node dist/cli.js capture http://localhost:3000 --out captures/example
node dist/cli.js capture http://localhost:3000 --out captures/mobile --viewport mobile --timeout 30000
```

The packaged executable is named `diffscope`. Use `--help` or `--version`. Default viewport selection is both (1280×720 and 390×844 CSS pixels, scale 1), not physical-device emulation. Timeout is per sample (1000–120000 ms, default 30000); launch and cleanup have separate bounds. Exit 0 means complete, 1 means capture/output failure, 2 means invalid arguments.

The engine launches one browser, sequentially takes two samples per viewport in fresh contexts, waits for DOMContentLoaded and fonts (at most 5 seconds, within the sample deadline), and captures a viewport PNG with animations disabled and caret hidden. Locale en-US, UTC, light and reduced motion are fixed. It does not wait for network idle or guarantee that asynchronous application content is ready.

## Artifacts

The output directory must be absent or empty, not a symlink. The initial manifest is incomplete; the final manifest replaces it only after cleanup. A failed or interrupted capture can leave partial artifacts. Use a new directory for retries.

```text
manifest.json
desktop/
  screenshot.png
  repeat.png
  geometry.json
  repeat-geometry.json
  aria.yaml
  repeat-aria.yaml
  metadata.json
mobile/ (same structure)
```

Manifest schema 1 records requested/final URLs (credentials, query and fragment stripped), browser/runtime versions, settings, per-sample timings, status, errors and relative artifact paths. A complete capture has both samples and required artifacts for every requested viewport. Partial means some evidence exists but capture or cleanup failed. Failed means no usable capture evidence. Identical encoded PNG bytes only describe these two samples; differing bytes do not prove visible pixel differences. Geometry is sampled after the screenshot and ARIA after geometry, not atomically. DOM inventory is top-level light DOM, with nonzero rectangles, visible computed visibility and nonzero own opacity. It does not prove absence of occlusion, clipping or ancestor opacity. Rectangles are viewport-relative CSS pixels, including transforms as axis-aligned bounds; paths use nth-child positions and are not cross-version identities. Limits: 2,000 elements, 10,000 visited nodes, depth 64, attribute strings 256 characters. Truncation is warned. Iframe contents, shadow DOM geometry and canvas internals are not captured. ARIA uses the body snapshot (max 1 MiB), not a WCAG audit.

No telemetry or account is required. Screenshots, ARIA snapshots and identifying attributes can contain private page content, including text shown by form controls; review before sharing. URL paths themselves may contain sensitive information. No user browser profiles, cookies or storage are read into metadata. Capture is a local CLI, not a service. Cross-platform rendering, dynamic page readiness and repeat stability are not guaranteed. Comparison, full-page screenshots and reports are not implemented.
