<div align="center">

# ViewportSift

**Compare two versions of a website. See what changed between versions and what varied on its own.**

[![npm](https://img.shields.io/npm/v/viewportsift?color=2563eb&label=npm)](https://www.npmjs.com/package/viewportsift)
[![License: MIT](https://img.shields.io/badge/license-MIT-087f68)](LICENSE)

[**Try the interactive demo**](https://shubhfrag.github.io/viewportsift/)　·　[Quick start](#quick-start)　·　[Watch the walkthrough](https://raw.githubusercontent.com/Shubhfrag/viewportsift/main/docs/ViewportSift-wide.mp4)　·　[Download sample report](https://github.com/Shubhfrag/viewportsift/releases/download/v0.1.0/report.html)

</div>

[![Swipe across a project dashboard to see the Create project button grow by 50 CSS pixels](https://raw.githubusercontent.com/Shubhfrag/viewportsift/main/docs/review.gif)](https://shubhfrag.github.io/viewportsift/)

The button got wider. The online count changed too. Which changes would you flag in a code review?

ViewportSift captures each URL twice in Chromium. You can inspect all the differences, see which ones overlap variation within either version, and leave a note on the part you want changed. The **entire review fits in one offline HTML file**.

## Quick start

Start both development servers. In an empty directory, use Node.js 22.23.5 or 24.22.3 and run the following commands.

```sh
npm init -y
npm install viewportsift
npx playwright install chromium
npx viewportsift compare http://localhost:3000 http://localhost:3001 --out review
```

Open **`review/report.html`** in a browser. Send that file alone to a teammate. They can review it without installing anything.

> On Linux you may need `npx playwright install --with-deps chromium`. Use the supported Node versions above. The pinned browser installer stalled on Windows under Node 26.15.1.

## Read the evidence

![ViewportSift workspace with a draggable split, desktop and mobile profiles, and pixel counts](https://raw.githubusercontent.com/Shubhfrag/viewportsift/main/docs/review.png)

| Question | Where to look |
| --- | --- |
| What changed visually? | Drag **Swipe** or use the arrow keys. Switch to **Side by side**, **Baseline** or **Candidate** for an unobstructed view. |
| How many pixels changed? | **Pixel diff** shows perceptual differences for the selected pair. The exact RGBA count includes changes below the threshold. |
| Did it change both times? | **Stability** compares both pairs with the variation observed inside each version. |
| Which element moved? | **Layout** shows before and after rectangles, displacement and size changes. Structural matches have low confidence. |
| Did the accessible name change? | **ARIA** shows ordered snapshot edits and the source text. Read the surrounding lines before inferring a rename. |

### Try it on the sample

In the [sample report](https://shubhfrag.github.io/viewportsift/), open **Layout** and select `button #create`. The button grew from **124 to 174 CSS pixels** and shifted 50 pixels left. Its right edge stayed in place.

In **Stability**, 44 of the 6,930 thresholded desktop pixels overlapped observed variation. The other 6,886 differed in both pairs outside that variation.

- **Red** · Both pairs differed outside observed variation.
- **Purple** · Only one pair differed outside observed variation.
- **Amber** · A cross-version difference overlapped variation.
- **Blue** · Only within-version variation appeared.

Two samples can miss intermittent changes. Use the counts to guide inspection.

### Share feedback

Select a layout match or drag a **Region**. Add a note, then export **Markdown** for a pull request or **JSON** to reopen the notes with the same report. Notes live in the browser tab. Check that your download finished before closing it.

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
