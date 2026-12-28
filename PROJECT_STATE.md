# DiffScope state

Phase 0B only. No application implementation authorized.
Approved direction: TypeScript, Node.js, Playwright Chromium, npm distribution, offline HTML reports, MIT. No runtime AI, telemetry or mandatory cloud service.
Phase 0A: isolated Linux; npm DNS and browser URL navigation blocked. Phase 0B confirmed original marker, Git commit 8ce89dc, bundle, ZIP, test files and screenshots survived one message boundary.
Qualification branch: qualification/phase-0b. Base main: f0e86ce60ff74f051953059814bb582cdfbcc806.
Harness commands (from qualification/): npm install --no-audit --no-fund; npx playwright install --with-deps chromium (Ubuntu), npx playwright install chromium (Windows); npm test.
Until a real lockfile is generated, CI bootstraps via npm install and uploads package-lock.json. Commit the actual generated lockfile and validate npm ci in a follow-up run.
Outstanding: hosted Ubuntu pass, then Windows pass, logs/artifact retrieval, lockfile synchronization and engineering lead review. Workflow results are authoritative; no pass claimed here.
