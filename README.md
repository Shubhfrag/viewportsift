# DiffScope

Local-first website capture and comparison utility. Phase 3 review; not yet released.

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

On Linux use `npx playwright install --with-deps chromium` to install system dependencies.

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

No telemetry or account is required. Screenshots, ARIA snapshots and identifying attributes can contain private page content, including text shown by form controls; review before sharing. URL paths themselves may contain sensitive information. No user browser profiles, cookies or storage are read into metadata. Capture is a local CLI, not a service. Cross-platform rendering, dynamic page readiness and repeat stability are not guaranteed. Full-page screenshots are outside the scope of the capture engine.

## Compare

```sh
node dist/cli.js compare http://localhost:3000 http://localhost:3001 --out captures/review
node dist/cli.js compare-captures captures/baseline captures/candidate --out captures/review --viewport desktop --threshold 0.1
```

The API exports `compare({baseline,candidate,out,viewport,timeoutMs,threshold,includeAA,allowEnvironmentMismatch})` for URLs and `compareCaptures` for capture directories (no browser launch). Default both viewports; use the same profile selection for inputs. Exit 0 means analysis completed regardless of observed differences; 1 means incomplete or failed; 2 means invalid arguments. Inputs must be complete v1 captures. Missing profiles and truncated geometry yield explicit failed/partial analysis, never unchanged. Output cannot overlap inputs. Import copies only validated evidence; no external references are fetched. Hashes check consistency, not authenticity. Do not mutate input/output files concurrently with analysis.

Pixelmatch 7.1.0 (ISC) compares PNGJS 7.0.0 (MIT) decoded RGBA. Exact count includes differences in hidden RGB; thresholded count uses Pixelmatch's perceptual metric with threshold 0..1 (default 0.1) and excludes detected anti-aliasing unless `--include-aa`. Pixelmatch blends transparent pixels against its patterned background; exact decoded differences may not be visible. Bounds enclose thresholded changed pixels in viewport pixels. No resizing. Non-interlaced 8-bit RGB/RGBA PNG only; max dimension 4096, 4,194,304 pixels per image, 32 MiB compressed; 80 MiB total evidence and 8,388,608 decoded pixels per capture. Both capture roots must contain real regular files; symlinks and hard links rejected. Windows paths must use canonical relative evidence filenames. Different browser/platform/context settings require explicit `--allow-environment-mismatch`; missing or mismatched dimensions never allowed.

For A1/A2 and B1/B2, compare within each version and across corresponding pairs. The stability mask uses transparent for no observed thresholded change, blue for within-version variation only, amber for cross differences overlapping that variation, red for cross differences in both pairs outside observed variation, purple for one cross pair outside variation. These are set operations on masks, not statistical confidence; thresholded comparison is not transitive. Original differences are not suppressed. Sequential screenshot, geometry and ARIA evidence is not atomic.

Geometry prefers unique test ID then unique ID with compatible tags and no conflicting identifiers; duplicate/conflicting identities are not matched. Structural-only matches require no identifiers and have low confidence. Report rectangle and viewport intersection changes beyond 0.5 CSS px, plus unmatched observations (not proven additions/removals); repeat evidence flags uncertain measurements. Raw descendant observations retained. ARIA uses ordered line LCS with common prefix/suffix and a one-million-cell bound; large replacements are explicitly coarse, not inferred renames. CRLF normalized, Unicode preserved; missing/malformed text rejected, no YAML execution or WCAG audit.

`comparison.json` schema 1 records status/outcome, capture references, environment differences, algorithm options, per-viewport metrics, stability counts, geometry/ARIA summaries and relative evidence paths. Each analyzed viewport includes diff.png, repeat-diff.png, both raw diff masks, baseline/candidate variation masks, stability-mask.png, geometry-diff.json and aria-diff.json. Full validated captures live under baseline/ and candidate/. All data is local and may contain private page content. CI uploads synthetic fixtures only.

Run `npm run test:comparison` after building and installing Chromium; `npm run benchmark` measures decode, comparison and output generation on the generated desktop/mobile and 1920x1080 synthetic images. These are machine-specific observations, not competing-engine benchmarks.

## Review offline

Both comparison CLI commands generate `report.html` alongside `comparison.json`. Open the HTML directly or copy it alone. No server, network connection or installed package is required for viewing.

```sh
diffscope compare http://localhost:3000 http://localhost:3001 --out review
diffscope compare-captures review/baseline review/candidate --out second
diffscope report ./review --name another.html
```

`report <bundle>` defaults to report.html. Use a fresh filename with 1–64 ASCII letters, digits, underscores or hyphens followed by .html. Existing files are never replaced. Generation validates both captures and replays analysis in memory without visiting either URL. It checks derived JSON and decoded PNG evidence against this engine, so incompatible older results may require compare-captures into a new directory. The programmatic comparison API continues to return raw evidence. CLI output failures exit 1 and preserve completed analysis. A partially analyzed comparison can show unavailable profiles when at least one profile has complete evidence or a truncated inventory. Missing or corrupt required artifacts fail generation.

Use Swipe with a pointer or focus it and press the arrow keys, Home or End. Fit preserves proportions. At 100% one image pixel occupies one CSS pixel. Scroll the workspace for larger images. Pixel diff shows thresholded changes for the selected pair. Stability summarizes both pairs. Exact RGBA changes count toward the outcome even if the thresholded count is zero.

Select a layout match to inspect the baseline (solid) and candidate (dashed) rectangles. Filter by tag, identifier or path. Structural matches are uncertain. ARIA shows ordered line edits and both versions' snapshots. These measurements cannot establish a defect.

Choose **Region** and drag, or use **Add note**. The Notes tab exports Markdown for review and JSON for reimport into the same comparison. Import replaces the current list after confirmation. Save JSON before closing the tab. Up to 100 notes, 2,000 characters each, 8 MiB import. Regions use original image pixels. Inspect screenshots, URL paths, accessibility text, identifiers and feedback for sensitive information before sharing. Open only reports from a trusted generator.

The report reader caps comparison.json at 1 MiB, each derived JSON file at 24 MiB and total derived input at 80 MiB. A 64 MiB budget covers base64 images and derived JSON, serialized data is capped at 64 MiB and final HTML at 65 MiB. Only decoded and re-encoded PNGs are embedded. A CSP hash permits the compiled viewer. Inline style rules and numeric style changes position overlays. External assets, connections, frames, objects and form submissions are blocked. This does not authenticate an HTML file modified after generation.
