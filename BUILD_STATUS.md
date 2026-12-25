# 3.0.0
Node 24.24.0. `npm run check`, `npm run build`, 214 tests and the Chromium `browser_smoke.py` all pass. Screenshots taken in local mode with this project's own `server` and `src` directories. The official dsh headless subprocess was verified up to the missing-credentials hint. No paid model was connected; container builds, production load and business-inference accuracy were not verified.

# 2.28.0
Build, static checks, 212 tests, `browser_smoke.py` and `upload_smoke.py` all pass. Set `CHROMIUM` to an executable path, then run the two scripts under `scripts/` one by one. Progress was verified under a 200,000 B/s rate limit. Additionally a single comparison with this project's `server`, `src` and two TS files at 500,000 B/s: multipart 1,414,908 B / 2.99 s vs gzip 342,379 B / 0.93 s, timed from directory selection to HTTP 201, excluding subsequent indexing. No concurrency stress test was run.

# 2.27.0
Build succeeded, 209 tests passed. Chromium smoke test passed, covering journey orchestration, saving and drill-down. Production load validation has not yet been performed.

# 2.26.0
`npm run check`, `npm run build` and `npm test` (207 passed) pass. Chromium `scripts/browser_smoke.py` verifies automatic upload, multi-stage labels, call mapping, tool switching and drill-down. Additionally this project's four source directories were imported for screenshots. After display-order tweaks, the frontend was rebuilt and feature mapping was re-verified separately.
