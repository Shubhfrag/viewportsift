# Contributing

Use Node 22.23.5 and npm. Run `npm ci`, `npx playwright install chromium`, `npm run typecheck`, `npm run build`, `npm test`, then `npm run test:package`. Linux runners may need `npx playwright install --with-deps chromium`.

Keep fixtures local and synthetic. Include a failing example with a bug fix. For viewer changes, open the copied HTML over file:// and test keyboard access, small screens and exports. Avoid posting real captures in issues.
