# v2.22.0 Validation

- `npm run check` and `npm run build` pass. `npm test` passes 200 tests, 0 failures, 0 skipped.
- Before running `python scripts/browser_smoke.py`, install Python Playwright and build the frontend; `CHROMIUM` can point to a custom browser executable.
- With a local Chromium, temporary data directory and a two-module TypeScript sample, the smoke run covers: automatic upload, main graph fullscreen, all ten feature-view switches, zoom/pan retention, impact-view highlighting, quality issue jump-to-source-line, node drill-down, source reading, and a 960px-wide top/bottom split layout plus refresh recovery.
- View switches were not exercised for every business write operation. Production traffic, cross-browser behavior, large-scale dense dependency graphs, real multi-user permission isolation and external model connectivity were not verified.
