# v2.23.0 Validation

- `npm run check` and `npm run build` pass. `npm test` passes 204 tests, 0 failures, 0 skipped. New tests cover containment relationships, file dependency direction, recursive and cross-file calls, and paginated retrieval.
- Before running `python scripts/browser_smoke.py`, install Python Playwright and build the frontend; `CHROMIUM` can point to a custom browser executable.
- Using a temporary uploaded TypeScript project, the smoke run verifies the three-level path `api/v1/main.ts`: clicking the `run` function shows its call to `sum` in `core/math.ts`, then returns and reads the source. Chromium also verifies the 10 feature-view switches, risk-line navigation, fullscreen and narrow-screen split layout. Additionally, this project's own `src`, `server`, `scripts`, `examples` directories were imported to verify and capture screenshots.
- Production acceptance for large-scale dense graphs, multi-user concurrency and cross-browser behavior has not yet been performed.
