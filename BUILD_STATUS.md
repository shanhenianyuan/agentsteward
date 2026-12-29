# 4.8.0
Node 24; production build, static checks and 241 automated tests pass. Chromium uploaded the 4.7.0 `src` and `server`, exercising the function graph, interface and function drill-down, technical graph and narrow-viewport canvas. `semantic_smoke` uses fixed frontend responses; `cooperation_smoke` verifies the real backend, citation validation and cooperation-graph drill-down against fixed local HTTP model responses. Real DeepSeek model integration and production-load acceptance were not performed.

# 4.7.0
Node 24; production build, static checks and 237 automated tests pass. Chromium uploaded the 4.6.0 `src` and `server`, exercising task-plan dual branches, interface and function drill-down, back navigation, the technical graph and narrow-viewport canvas. Real model integration and production-load acceptance were not performed.

# 4.6.0
Node 24; `npm ci`, build, static checks and 235 tests pass. Local JSX entry analysis validated by self-analysis replay against the 4.5.0 top-level files (`docs/replay46`), plus browser replay via `canvas_smoke.py`. Dynamic dispatch, indirect callbacks and reflection remain unverified.

# 4.5.0
Node 24; `npm ci`, `npm run build`, `npm start` verified locally. Self-analysis replay against the 4.4.0 top-level files (`docs/analysis` two JSONs) passes. Local provider default; Harness/chat adapters verified at interface level only, no paid model calls, no production load.

# 4.4.0
Build and 231 tests pass. AST-extracted feature entries and partial route matching validated on this project's own `src`/`server`. No model credentials used; business-semantic review and production load not evaluated.

# 4.3.0
Build and 228 tests pass. `canvas_smoke.py` with real Chromium validated full-viewport canvas, icon interactions, technical-view drill-down and edge safety. Screenshots are structural mode without model credentials.

# 4.2.0
Build and 226 tests pass. Deep-semantics pipeline verified structurally (chunking, induction bounds, review sampling) without a connected model. Feature/technical dual-architecture mapping validated on local source.

# 4.1.0
Static checks, build, 222 automated tests and the local structural-pattern browser tests pass. Agent contracts are constrained by fixed-output test evidence; no paid model was connected and real model naming quality was not verified. Old screenshots represent historical versions only.

# 4.0.0
Static checks, build and 221 tests pass. Chromium exercised levels L1–L5 against this project's own `src` and `server`; screenshots are at `docs/screenshots/L1.png` through `L5.png`. A CodeBoarding repository sample was format-validated using its referenced paths. Combined three-engine runs, real paid model calls, production load and multi-language accuracy were not evaluated.

# 3.1.0
`npm run check`, `npm run build`, `npm test` (218 passed), the Chromium `browser_smoke.py` and `architecture_smoke.py` all pass. Local mode validated journeys, matrix and relation evidence with this project's `server` and `src` directories. No paid model integration, production load testing or container builds were performed.

# 3.0.0
Node 24.24.0. `npm run check`, `npm run build`, 214 tests and the Chromium `browser_smoke.py` all pass. Screenshots taken in local mode with this project's own `server` and `src` directories. The official dsh headless subprocess was verified up to the missing-credentials hint. No paid model was connected; container builds, production load and business-inference accuracy were not verified.

# 2.28.0
Build, static checks, 212 tests, `browser_smoke.py` and `upload_smoke.py` all pass. Set `CHROMIUM` to an executable path, then run the two scripts under `scripts/` one by one. Progress was verified under a 200,000 B/s rate limit. Additionally a single comparison with this project's `server`, `src` and two TS files at 500,000 B/s: multipart 1,414,908 B / 2.99 s vs gzip 342,379 B / 0.93 s, timed from directory selection to HTTP 201, excluding subsequent indexing. No concurrency stress test was run.

# 2.27.0
Build succeeded, 209 tests passed. Chromium smoke test passed, covering journey orchestration, saving and drill-down. Production load validation has not yet been performed.

# 2.26.0
`npm run check`, `npm run build` and `npm test` (207 passed) pass. Chromium `scripts/browser_smoke.py` verifies automatic upload, multi-stage labels, call mapping, tool switching and drill-down. Additionally this project's four source directories were imported for screenshots. After display-order tweaks, the frontend was rebuilt and feature mapping was re-verified separately.
