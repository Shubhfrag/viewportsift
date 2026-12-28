# DiffScope state

Phase 0B qualification passed on hosted Ubuntu and Windows; engineering lead review required before Phase 1. No application implementation authorized.
Approved direction: TypeScript, Node.js, Playwright Chromium, npm distribution, offline HTML reports, MIT. No runtime AI, telemetry or mandatory cloud service.

## Verified baseline

Private repository Shubhfrag/diffscope; qualification/phase-0b. Main unchanged at f0e86ce60ff74f051953059814bb582cdfbcc806.
Phase 0A isolated Linux: npm DNS and browser URL navigation blocked; filesystem, shell, synthetic Python Playwright and Git work. Phase 0B previously reported original qualification files persisted across one message boundary; indefinite persistence not guaranteed. GitHub is authoritative.
Authenticated repository reads, branch creation, file creation, tree and commit creation, non-force ref update, workflow run/job/log/artifact retrieval and ZIP download verified. PR creation not exercised.

## CI evidence (2026-12-28 UTC)

- Bootstrap commit e40bdb135b28db8d6bac8f1a2b526489af68e8f8: [run 52370372653](https://github.com/Shubhfrag/diffscope/actions/runs/52370372653), completed success; Ubuntu job 161984706668, 3 passed / 0 failed, 1.520 s test duration. npm install generated lockfile; artifact 18082400870 downloaded and verified.
- Latest tested commit bd41e606ca0d213dd66e78a75e409a7007cacabf: [run 52371520216](https://github.com/Shubhfrag/diffscope/actions/runs/52371520216), completed success. Ubuntu job 161988694830: 3 passed / 0 failed, 1.532 s; Windows Server 2022 job 161988694521: 3 passed / 0 failed, 3.118 s. No cancelled or skipped tests. Both npm ci installs and Chromium installations succeeded.
- Ubuntu 24.04.5 x64 Node v22.23.5; Windows Server 2022 x64 Node v22.24.0; npm 10.9.9 and Playwright 1.57.0 / Chromium 143.0.7499.4 on both.
- Both platforms: real localhost navigation, desktop 1280x720 and mobile 390x844 captures, exact repeat PNG equality, changed captures, DOM button width 120 to 180 CSS px, ARIA Review to Review changes, HTTP 404 and connection abort rejection, space/Unicode artifact path verified.
- Matrix artifacts: Ubuntu 18081467573, Windows 18081641949. All three downloaded ZIPs matched reported SHA-256 digests, passed ZIP integrity checks, contained 12 files each. Hosted screenshots visually inspected on Ubuntu and Windows; decoded pixel comparisons independently confirmed changes (Ubuntu 7189, Windows 7172 per viewport) and byte-identical repeats on each platform. Cross-platform equality not expected or asserted.
- Genuine npm-generated qualification/package-lock.json committed unchanged (Git blob 9176c9926137cf7d6010a95a8d62380e5426e475; SHA-256 b6f2d2653ed20355b079948afbbe0522ccf733fe6bb50170487d03e3eb717248). Both matrix artifacts match after normalizing Windows CRLF to LF; Ubuntu exact match.

## Reproduction

From qualification/: npm ci --no-audit --no-fund; npx playwright install --with-deps chromium (Ubuntu) or npx playwright install chromium (Windows); npm test.
Workflow: .github/workflows/qualification.yml; 12-minute timeout, read-only contents token, 3-day artifact retention. PROJECT_STATE.md-only pushes do not trigger CI, to avoid redundant runs. Keep evidence before expiry (2026-12-31 UTC).

## Remaining limitations and next step

Local isolated environment restrictions remain. Hosted tests use controlled localhost only, not public websites, full mobile emulation, arbitrary dynamic page stability, or user's physical Windows PC. macOS and product-level behavior not tested. CI action v4 versions completed with Node 20 deprecation warnings (runner forced Node 24); review action upgrades separately. No failed CI job occurred, so actual failed-job repair/rerun not exercised; intentional navigation errors were tested. No product architecture beyond approved direction, publishing, merge to main or Phase 1 work until engineering lead approval.
