# v2.27.0 Validation

- Build succeeded, 209 tests passed. Chromium smoke test passed, covering journey orchestration, saving and drill-down. Production load validation has not yet been performed.

# v2.26.0

- `npm run check`, `npm run build` and `npm test` (207 passed) pass. Chromium `scripts/browser_smoke.py` verifies automatic upload, multi-stage labels, call mapping, tool switching and drill-down. Additionally this project's four source directories were imported for screenshots. After display-order tweaks, the frontend was rebuilt and feature mapping was re-verified separately.
- `scripts/upload_benchmark.py` (same-host HTTP loopback) uploaded 500 single-line TS files across 10 directories three times in a row: upload response time old 174/135/207 ms vs new 172/115/98 ms; from request start to index-ready polling, old 1627/1383/706 ms vs new 806/441/401 ms. Excludes browser rendering and directory selection; sample is small and affected by warm-up, filesystem and CPU load. Production network, large repositories and multi-user concurrency were not verified.
