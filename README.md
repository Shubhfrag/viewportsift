# ViewportSift

Compare two website versions and review the evidence in one portable HTML file.

![ViewportSift reviewing a project workspace with a draggable split and observed variation counts](https://raw.githubusercontent.com/Shubhfrag/viewportsift/main/docs/review.png)

A timestamp, rotating banner or live counter can dominate a screenshot diff. ViewportSift captures each version twice so you can see where cross-version differences overlap movement observed within either version. Inspect the original pixels alongside layout measurements and accessibility snapshot changes, then export a review note.

## Installation

Use Node.js 22.23.5 or 24.22.3. For a downloaded release, verify its SHA-256 and run these commands in an empty directory. Once published, you can replace the tarball path with `viewportsift@0.1.0`.

```sh
npm init -y
npm install ./viewportsift-0.1.0.tgz
npx playwright install chromium
npx viewportsift compare http://localhost:3000 http://localhost:3001 --out review
```

Start both development servers first. Use the supported Node 22 or 24 runtime for browser installation. On Windows, the pinned Playwright installer stalled under Node 26.15.1. Linux hosts may need `npx playwright install --with-deps chromium`. Open **review/report.html** directly in your browser. Copy that file alone to review offline. No account, server or AI service is needed for viewing.

## Review a change

- Switch between desktop (1280 × 720) and mobile (390 × 844). Use Swipe with a pointer or arrow keys, inspect each version alone or place them side by side.
- **Pixel diff** shows perceptual changes in the selected pair. Exact RGBA differences still count toward the outcome even if none pass the threshold.
- **Stability** combines both pairs. Blue marks variation only, amber marks overlap, red marks differences in both pairs outside observed variation and purple marks differences in one pair outside variation. Two samples cannot establish permanent stability.
- **Layout** highlights measured rectangles. Structural paths have low confidence. Unmatched entries cannot establish additions or removals. **ARIA** shows ordered text edits.
- Drag a region or select a layout match and add a note. Export Markdown for discussion and JSON for reimport into the same comparison. Notes live in the tab. Check that your download completed before closing.

## Reuse evidence

```sh
npx viewportsift capture http://localhost:3000 --wait 500 --out before
npx viewportsift capture http://localhost:3001 --wait 500 --out after
npx viewportsift compare-captures before after --out saved
npx viewportsift report saved --name another.html
```

Capture waits for DOMContentLoaded and bounded font readiness. For asynchronous pages add `--wait` to capture or compare (0–10000 ms within the sample timeout). Use new output folders. Saved comparison and report regeneration require no browser. Report generation rechecks the bundle against the current engine. If old results disagree, compare the original captures again into a fresh folder.

Exit 0 means analysis completed, including when differences were observed. Exit 1 indicates failure or incomplete evidence and 2 indicates invalid arguments. See `npx viewportsift --help`.

## Limits and privacy

Use trusted development URLs. Capturing a page executes its code and can make network requests. Screenshots, ARIA names, DOM attributes, URL paths and notes may contain secrets. Removing queries and fragments is incomplete redaction. Review files before sharing and only open HTML from a trusted generator.

Viewport captures use Chromium at scale 1. Mobile is a viewport profile. Geometry samples up to 2,000 elements in the top-level light DOM. Evidence is collected sequentially. Environment differences, fonts and timing affect results. These observations cannot establish correctness or accessibility compliance.

Serialized review data is limited to 64 MiB and HTML to 65 MiB. Decoding and replay require additional memory. Keep inputs unchanged during analysis.

## Development


Run `npm ci`, install Chromium as above, then `npm run typecheck`, `npm run build`, `npm test` and `npm run test:package`. See [contributing](CONTRIBUTING.md) and [security](SECURITY.md).

[MIT license](LICENSE)
