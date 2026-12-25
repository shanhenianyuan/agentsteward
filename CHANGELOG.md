## v3.0.0 Feature Architecture Workbench

Use Node.js 24.24.0 and run npm ci, npm run build, npm start. Frontend and backend are upgraded together. The new version uses the official @deepseek-ai/dsh 0.3.0-rc.4 prerelease package with pinned dependencies. The existing general LLM settings and this analyzer are independent of each other.

Local analysis is the default. Click a usage step to expand its implementation in place, click a relationship to view static evidence, and click a function to enter the file graph and view source code. The global relationship graph supports dragging, zooming, focusing, and jumping back. The vertical order is inferred or manually orchestrated; horizontal arrows point from users to providers. Historical test results cannot prove that the current business features are complete.

### Enabling DeepSeek Harness

After confirming that the model service is allowed to process project metadata, set DSH_ARCHITECTURE=true and DEEPSEEK_API_KEY in the service process environment and restart the service. Compose can be rebuilt after using a .env file. Opening an indexed project automatically starts analysis and incurs model costs. It is recommended to enable this only on isolated instances with access control; the prerelease agent's read-only mode cannot replace a system sandbox. No model credentials are needed when it is not configured.

The server submits up to 300 file relative paths, the first 8 symbol names of each file, and up to 500 dependency pairs via headless standard input. The prompt does not contain source code bodies. A dedicated temporary directory is used with read-only permissions, and interactive approval is prohibited. The model suggests at most 12 steps and only accepts file numbers from the manifest. Registered files take priority; the remaining files keep local inference. Coverage is limited, and business ownership requires manual confirmation. Requests are merged by project and fingerprint, with an in-memory cache of 24 entries, at most two parallel tasks, and a 120-second timeout. When the model fails, the local feature graph remains usable and can be retried.

## v2.28.0 Upload optimizations

Progress is displayed in phases by files read, bytes actually sent, and server-side write count, with each phase measured independently. Transfers are combined starting at 64 files or 256 KiB; when CompressionStream is supported, gzip is applied to code packages reaching 256 KiB. Small projects keep using multipart. Update the frontend and backend together; proxies must allow application/x-agentsteward and Content-Encoding gzip, preserving the request body and the encoding header.

## v2.27.0 Usage flow and feature drill-down

Engineering change review, transaction fulfillment, user access, and service request templates are matched by feature name; suggestions appear only after at least two steps. Click a step to view upstream/downstream dependencies; expanding an internal implementation can filter call paths by entry point, and clicking again enters the file graph and source code. Usage-flow arrows represent the suggested order; static call arrows represent code relationships. The order is corrected through orchestrated flows, and results are saved per project in the current browser. Unmatched features remain accessible from the selector.

## v2.26.0 Feature-to-implementation linkage

Selecting a feature domain, center, or upstream/downstream feature updates the implementation paths on the same screen. The bottom pane stitches static calls of up to two hops by file and qualified symbol name, annotating call-site line numbers; clicking a node enters the file graph. Cross-file calls take priority, and self-calls are omitted. When no call records exist, it falls back to definition evidence. The first 8000 calls are used, mainly covering JS/TS. Static paths only indicate possible call connections, not actual execution order. Feature domains are inferred from registered names and built-in rules; historical case results do not equal the current requirement completion rate.

Upload displays the bytes transferred by the browser and the server write count reported back over WebSocket. The indexing phase shows file names, call analysis, and quality progress; when no new feedback arrives within 5 seconds, the elapsed wait time is shown. For deployments on a custom port, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single warmed-up background thread, overlapping with file parsing in the first round. Quality scanning reuses only hash-matched snapshots during indexing.
## v2.25.0 Feature topology

Browse by feature by default. Registered features are mapped by file and symbol paths; the rest infer candidate responsibilities from the built-in domain vocabulary, directories, file names, and symbols. Code that does not match is grouped separately. Inferred responsibilities are for navigation only. Business definitions and tests can be maintained in the feature manifest. Select a center feature to view upstream/downstream, click an edge to view up to 20 examples per category, and click an implementation entry to enter the scripts and call graph. The top-left corner switches to the directory graph.

Feature relationships prioritize registered dependencies, then show static calls and import dependencies. Shared files are not attributed automatically. Cross-file calls take the first 8000 entries, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered cases, and per-case results from the most recent 200 runs; tests may come from older versions. Unregistered tests do not mean that no real tests exist. Candidate features require manual confirmation, and no business completion percentage is extrapolated.
## v2.24.0 Single-canvas architecture navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Clicking a module, directory, file, or symbol expands it layer by layer within the current canvas. The bottom-left corner keeps the original global graph: hovering zooms in, clicking a node switches modules, and clicking the title returns to the global view. The overview can be hidden. The path bar at the top supports navigation. Source code, monitoring, and task content open in a bottom overlay, collapsed with Esc, with feature selection in the top-right corner. The view may re-adapt when the viewport size or topology changes. This section supersedes the old two-pane description.

## v2.23.0 Layer-by-layer graph drill-down

Cytoscape.js renders the persistent global graph, and Dagre computes the directed layout for drill-down layers. Click a global node to enter the directory graph, then click subdirectories, files, and symbols in turn. Gray dashed lines represent containment, cyan solid lines represent dependencies, and gold solid lines represent static calls or constructions. Directory relationships count only direct dependencies among the child nodes of that layer; opening a file can trace across directories. Clicking a cross-file symbol enters the definition file; clicking the current symbol views the source definition line. The upper layer supports file-jump fallback, and the path buttons return directly to ancestor directories.

Each page shows at most 6 neighbors, connecting only nodes visible on the current page. Search covers all nodes in this layer; paging and filtering change the visible edges. The symbol view is read by project, index fingerprint, and file, returning at most 4000 related calls; the TypeScript compiler analyzes up to 1200 candidate files for JS/TS. Dynamic dispatch, reflection, and unresolved targets may be missing. Languages without call evidence can still display existing symbols and file dependencies.

## v2.22.0 Architecture-linked workbench

The global graph stays visible. The top dropdown or navbar switches linked views; tools, directories, related files, and source code open on the right, expanding below on narrow screens. After drilling into a node, click the tool tab to return. Details can be collapsed, and Esc exits fullscreen. Switching features preserves the graph coordinates; the view may re-adapt on canvas size changes, project switches, and topology additions/removals.

Orange indicates indexed files explicitly matched by paths in the current tool records, with counts deduplicated by path. The "Current directory only" toggle narrows the scope. Hovering an arrow highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; the absence of a marker must not be interpreted as no risk. The feature view is linked based on task, event, scan, and run evidence; integration and policy configuration still happen in the popup. Quality risk items can jump to the source line, with line numbers based on the most recent scan.

## v2.21.0 Global module graph

By default, directed dependencies are aggregated by top-level directory, and root files are grouped independently. When there is only one group, it is entered automatically on first load. Click a directory to drill down layer by layer; the current layer shows only internal directory relationships. Click a file to trace cross-directory direct dependencies. Use the path buttons to go back or search nodes in this layer. Hovering shows the full name and in/out relationships: gold for in-edges and cyan for out-edges. The default clear view prioritizes legible font sizes; nodes beyond the canvas are reached by panning, searching, or fitting the whole graph. Esc exits fullscreen. The original index module metrics continue to be counted by the backend module definition and may differ from per-layer group counts.

## v2.20.0 Upload on folder confirmation

The home page and the new-project popup use the same flow. After the system picker confirms, files are filtered and uploaded automatically, and failed uploads can be retried. The progress page marks two separate phases, transfer and indexing; 100% upload means the request body has finished transferring, after which the server builds the manifest, parses symbols, and generates dependencies and the quality baseline. The parse percentage uses phase weights, and call analysis shows the number of processed JS/TS files.

The server merges creation operations by directory and writes files with up to 12 concurrent workers. The first index reuses the file manifest just written; later rescans still check the file system. The event loop is periodically yielded during parsing.

## v2.19.0 Code architecture home page

On first entry, select the project directory in the canvas; after confirming the filter results, click "Upload and generate architecture diagram". The upload to the current server automatically starts indexing: the directory preview appears first, then dependencies update. The browser only stores the most recently opened project ID to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synchronized automatically.

After clicking a module, select a file on the right to view its direct dependencies and dependent files. Arrows point from the referencing side to the target; click a node to keep tracing. Each page shows at most 20 related files. Relationships come from the static index; dynamically loaded and unresolvable aliases may be missing. Per-project limits are 2500 filtered files, 100 MB total, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. Default port 4174. For production, configure access control, a project-directory allowlist, a fixed token, and a persistent data directory first.

# v2.18.0

- Preserve graph viewport during ordinary updates; aggregate directed evidence with stable IDs.
- Search and paginate module files; expose source parser, symbols and file dependencies.
- Guard stale file responses and index publication after cache persistence.
- Align health version and registration navigation.

# Changelog

## v2.17.0 — Architecture-first workspace

- Changed the first-run experience from a standalone project-registration/upload screen to the code architecture visualization workspace.
- Added a polished empty architecture canvas with an explicit “no source connected” state, a contextual local-folder picker, selected-folder summary and import action.
- Made Code Architecture the default page after application startup and after switching projects; the real-time monitoring dashboard remains available as a separate workspace view.
- Added a dedicated architecture page with real module/dependency topology, project metrics, searchable module inspector, module file list and an inline source preview.
- Preserved the upload-to-index flow: a successful import still opens the architecture indexing workspace immediately and the graph is progressively populated from actual parser output.
- Added UI/bootstrap assertions covering the architecture-first entry, empty state and source inspector.


## v2.16.0 — Progressive code architecture parsing and graph workbench

- The upload endpoint returns a directory-level architecture preview as soon as the project is persisted; the frontend switches to the code parsing workbench immediately instead of waiting for the full AST, call graph, and quality baseline before showing the project structure.
- Added a `GET /api/projects/:id/architecture-preview` endpoint and a `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and the symbol/call graph update in stages.
- The new workbench shows the live parsing phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits, and syntax diagnostics; parse errors appear within the workbench and do not overwrite the displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workbench, supporting canvas panning, zooming, fit-to-graph, node selection, and upstream/downstream neighborhood focus.
- Parse source code in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parsing input reuses the watcher snapshot when possible to avoid re-reading files sequentially after import.
- Added per-file SHA-256 parse caching; incremental indexing re-parses only files whose content changed and naturally removes stale cache entries for deleted files.
- Fixed the progress regression when the indexing phase moves from AST parsing to module-dependency building; the first directory preview keeps the real line counts.
- Explicitly set Tree-sitter multi-language syntax parsing and SCIP semantic indexing as future pluggable integration targets; this version does not claim those language indexers are enabled. GitNexus is not bundled directly, avoiding bringing its PolyForm Noncommercial license into product dependencies.
- Verification boundary: server-side syntax and static-link checks were executed; full dependency installation and production build were affected by npm install timeouts in the current environment and must be run in a standard deployment environment with `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index persistence, background startup, and incremental refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and the quality baseline are persisted with gzip; the project ID, cache structure, and current workspace SHA-256 content fingerprint are validated before restore, and the index is rebuilt automatically when the cache is invalid.
- Removed the blocking of HTTP server startup listening by full AST/quality scans of existing projects; project indexing is scheduled after the service is available, avoiding long port unavailability from sequentially indexing large repositories.
- Added a global concurrency limit for cross-project indexing, defaulting to `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- Marks the index as queued after file changes and coalesces consecutive writes with a default 900ms debounce; when a new revision is detected while indexing is running, it retries automatically instead of marking stale results as ready.
- Frontend Dashboard requests are isolated per project indexing cycle, preventing stale Promise reuse on project switches and forced retries; for already-loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh phase and progress shown at the top.
- Added tests for disk cache restore, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current constrained test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not be executed because Vite is missing from the environment; real OS file watching and full browser E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — Code import, index state machine, and end-to-end hardening of real module topology

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency-edge count, and recoverable error information, exposed via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry point; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after indexing is `ready`, and specific server-side reasons are shown on failure.
- The upload/registration bootstrap no longer decides index success by calling the full Dashboard aggregation, preventing Git, governance-panel, or other auxiliary module failures from being misreported as code-indexing failures.
- Safety-governance metadata initialization is degraded to a non-blocking auxiliary capability; its failure neither fails the already-persisted project import endpoint nor blocks the core code index and real-time monitoring pages.
- When the quality-baseline scan fails, the real file manifest, code symbols, and module topology are kept, and the quality area shows its own unavailability reason; an AST parse exception in a single source file degrades automatically to heuristic parsing so one anomaly cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology building, eliminating repeated linear searches; the topology graph draws the module dependency edges generated by the index directly and shows the real dependency count. When there are no static edges, it explicitly shows "no static dependencies identified" instead of fabricating connections.
- Fixed the error-page retry logic: when indexing is ready but Dashboard aggregation fails, only the monitoring view is reloaded instead of forcing a full repository rescan; a `ready` event received over WebSocket can trigger the Dashboard load directly.
- Added quality-baseline fault-isolation tests and extended targeted checks for import, status polling, index recovery, topology edges, and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-time code change supervision and code-block-level risk protection

- Before starting filesystem watching in each isolated Git Worktree, capture a prior-content snapshot of the entire bounded working tree (not limited to approved paths) so unplanned path changes also show real diffs wherever possible; compare before/after versions for each subsequent add, modify, and delete event.
- Added JS/TS AST and multi-language heuristic symbol-diff analysis, identifying added, modified, and deleted functions, classes, methods, interfaces, types, and module-level declarations.
- Code-block changes are compared against the approved plan, explicitly distinguishing "planned operations", "candidate review points", "operation mismatches", and "unplanned code-block changes", preventing candidate points from being mistaken for already approved.
- Unplanned whole-file deletion or exported-symbol deletion escalates to critical and freezes the task automatically; any public exported-symbol deletion (even if planned) and export signature changes freeze as high risk pending caller compatibility verification; unplanned internal function/class deletion also triggers a high-risk freeze.
- Record sanitized source line-level diff previews; the Dashboard expands real added/deleted lines through a dedicated change-query endpoint, and task overviews do not repeatedly carry bulky diffs; full file bodies are never written to the audit ledger, and no diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` so the console and external governance components can read real-time change records; the health check reports a new capability flag.
- Bounded the prior snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files with a missing baseline never fabricate symbol-deletion conclusions and are explicitly marked as having an insufficient baseline.
- Added 21 targeted unit tests covering approved modifications, erroneously deleted exported functions, planned deletions, candidate review points, export signature changes, whole-file deletion, Python public-function deletion, and missing-baseline edge cases.
- Note: current watching provides near-real-time observation and freezing after filesystem writes; atomic blocking before the first write still requires Agent write hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data, and using platform management APIs no longer require an admin token.
- The management API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- The model Base URL supports HTTP/HTTPS for connecting to local and intranet model services; embedding credentials and query parameters in the URL remains forbidden.
- Removed the behavior of automatically popping up the admin authentication window when the task list is empty.
- Kept the inter-service token for the Agent reporting endpoint, so login-free platform pages are not misinterpreted as external Agent reports needing no identity.

## 2.11.0 — AgentSteward brand upgrade and real data governance

- Renamed the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes, and Git security references to AgentSteward uniformly; removed the old product branding.
- First startup no longer registers an example repository automatically; built-in Demo projects recognized in old data do not enter the project list either.
- Repository registration now uses the system folder picker; the frontend previews and filters files before uploading them as a copy in the platform workspace; no manual server-side path input is needed.
- Clarified that browser directory imports do not sync subsequent file changes on the user's machine; real-time watching of the original directory requires the admin to mount a server-side workspace.
- Directory imports support at most 2,500 files, 2 MiB per file, and 100 MiB total; streaming server-side storage rejects immediately when the total limit is reached, avoiding buffering the entire over-limit request in memory first.
- Removed the extrapolated default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence must not be presented as a 100 score.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the actual event-stream connection state.
- Added regression tests verifying that example projects are not auto-registered, Dashboard metrics come from the current repository, and no health index is computed without evidence.

## 2.9.0 — Continuous Health Governance Hardening

- Added optional server-side scheduled health scans (`HEALTH_GOVERNANCE_SCAN_INTERVAL_MINUTES`, default disabled, 15–1440 min when enabled).
- Deduplicated manual and scheduled scans per project within a server process.
- Bound health-governance application state (`policy`, `issues`, scans, latest report) to a state-commit event in the audit hash chain; HMAC signs the committed digest when configured.
- Added a signed-entry requirement marker so stripping a newly required HMAC signature is detected.
- Added online disk verification API and Dashboard control; verification reads persisted data and locks mutations on mismatch.
- Added monotonic audit sequence tracking and state tamper checks for issue/policy/report payloads.
- Fixed low-confidence-only findings being incorrectly promoted to `attention` after persistence.
- Fixed issues reappearing after pending confirmation to reopen with their stable identity.
- Current proof coverage now requires a non-empty Git Commit matching a clean HEAD.
- Hardened HMAC hex validation before constant-time signature comparison.
- Added regression tests for state-only tampering, signature stripping, malformed signatures, stale proofs, debt reopening and scan status.

## 2.7.0 — Feature integrity proofs, runtime contract gating, and signed audit anchors

### Feature integrity proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity periods, and candidate Commits.
- Added Commit-bound feature integrity proofs linking candidate Git Commits, contract digests, feature profile versions, Git Blob source-file fingerprints, per-case test results, and runtime differentials.
- Proof records must be precisely associated with the `proof.generated` audit event; after contract or feature-profile changes, old proofs are kept as history and explicitly invalidated, and must not continue to serve as credentials for the current version.
- Risk waivers now require per-item `findingId` confirmation; failed tests, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly not waivable.

### Runtime contract gating
- Feature contracts can set independent thresholds for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; when sufficient business-outcome evidence is missing, the case enters manual review and is not mistakenly deemed stable.
- Samples, candidate Commits, services, environments, evidence freshness, version identity, and latency-histogram integrity all participate in gating.

### Audit ledger hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key of at least 32 bytes).
- Added an independent ledger-header anchor sidecar detecting event-tail deletion, ledger truncation, signature stripping, and anchor rollback.
- After tampering is detected, verification operations do not rewrite anchors; contract and approval write operations remain fail-closed.
- Files and anchors are persisted with temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log-tail truncation, signature stripping, and independent anchor deletion.
- Caveat: losing or changing the HMAC key makes signed ledgers unverifiable; this version provides no automatic key rotation. High-assurance deployments should host the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Intelligent regression governance reliability and idempotency enhancements

### Additions and optimizations
- Feature test-coverage statistics exclude disabled/pending cases so unverified drafts do not inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts keep their rule-generated results.
- The per-request model test-draft context size is bounded; beyond the limit, deterministic rule drafts continue to be used.
- Test-draft approval uses stable test-case IDs, supporting duplicate requests and mid-way recovery without duplicate registration.
- Fix suggestions accept only "strong/highly related" evidence; possible-relation and insufficient-evidence cases require manual root-cause investigation first.
- Fix tasks inherit the allowlist verification command from the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry by evidence strength.
- Added targeted tests for disabled-test coverage, model-draft pairing, duplicate approvals, evidence thresholds, and command inheritance.

### Security boundary
- Generated test code remains an unreviewed draft: it is never written to the repository or executed automatically.
- Any new test still requires exact per-case passes on an isolated Runner and Commit binding before it can be enabled.
- Low-confidence relations are never escalated to automatic fixes; all fixes still require manual approval and re-pass the standard task-plan approval.

## v2.4.0 — Intelligent test generation, cross-feature regression correlation, and controlled fixes

### Additions
- Added an intelligent regression-governance workbench integrating test-design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Test-design drafts are generated from task-affected features, affected symbols, historical case coverage gaps, and runtime differential anomalies.
- An optional OpenAI-compatible model can help refine test preconditions, steps, assertions, and code drafts; when no model is configured, structured rules generate them.
- Test-design drafts require manual approval; after approval, only disabled feature-test records and standalone test-implementation tasks are created, and generated code is never written to the repository or executed automatically.
- Added an explicit single-item verification entry for disabled test drafts on the trusted Runner; the platform allows manual test enabling only after the Runner returns the exact `testCaseId`, per-case `passed` results, and Git Commit.
- Added cross-feature regression correlation analysis combining static feature impact, runtime nested spans, candidate Commits, service/environment consistency, and per-case historical test failures.
- For clear regressions highly correlated across multiple evidence sources, related tasks can be frozen with a critical alert requiring confirmation from the engineering owner.
- Added fix-task suggestions with a manual approval flow; approval only creates regular task plans, reusing the existing closed loop of isolated Worktrees, verification Runners, manual approval, and Git security integration.
- Added persistent storage for engineering intelligence profiles and targeted automated tests.

### Security boundary
- Model-generated test code is always an unexecuted draft and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the corresponding Commit.
- Cross-feature analysis outputs a "correlation degree" and does not claim formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require manual approval; after approval they still pass the standard task-plan approval and secure development flow, and never auto-create secured worktrees or move the main branch.
- Regressions lacking sufficient runtime-correlation evidence are not root-cause-guessed and never auto-trigger high-confidence freezes.

## 2.2.0

- Hardened runtime differential gating when P50/P95 quantiles reach the top histogram bucket; overflow values are lower bounds and require manual review.
- Added first-class Commit aggregation to feature/symbol runtime evidence summaries and Dashboard candidate details.
- Excluded old Commit spans without `service.version` from unattributed candidate traffic.
- Prevented a candidate version/Commit identical to the captured baseline identity from being treated as proof of a new release.
- Prefer a uniquely observed new Git Commit when the supplied `service.version` is unchanged, preserving precise comparison for same-version redeployments.
- Extended the OTel helper to attach `vcs.revision` and expanded regression coverage for Commit-only deployments and latency histogram saturation.

## 2.1.0

- Added version-aware, feature-level before/after runtime differential regression for task and release review.
- Added Git Commit identity from OTLP Resource/Span attributes (`vcs.revision`, `deployment.revision`, `service.commit`) and explicit candidate Commit comparison.
- Prioritized Commit-level candidate isolation over service version; mixed Commit/version deployments and unversioned traffic require human review.
- Added same-hour capture watermarks and pre-capture subtraction for candidate Commit/version metrics.
- Excluded old Commit telemetry without `service.version` from unattributed candidate traffic.
- Added P50/P95 saturation flags; quantiles that hit the top histogram bucket are treated as lower bounds and cannot auto-pass latency comparison.
- Added Commit counts to persisted runtime aggregation and exposed candidate Commit identity in the differential Dashboard.
- Extended the Node.js OTel helper with `serviceCommit` annotation and documented injecting the deployed Git SHA.
- Added regression tests for same-version/different-Commit deployments, pre-capture watermark handling, stale Commit exclusion, P95 overflow, and Resource-level Git revision parsing.

## 2.0.0

- Added persisted, windowed code-level runtime evidence mapped from OTLP spans to indexed files, symbols, registered features and historical test cases.
- Added a full feature observability matrix that retains unobserved features and explicitly labels missing observations as unknown, not unused.
- Added hourly/daily runtime activity timeline, observed symbol lists, service version/environment evidence and nested-span relationships.
- Improved OTLP resource attribute handling for `service.version` and deployment environment metadata.
- Added runtime evidence overlays to impact analysis and task-planning model context, including changed/affected code symbols.
- Added an optional Node.js helper for attaching AgentSteward code/feature/test attributes to active OpenTelemetry spans.
- Added explicit limitations: runtime spans are not test coverage or proof of correctness; nested spans are not static call edges; raw trace retention belongs in a dedicated trace backend.
- Added service/environment/error-span context to affected feature impact cards and surfaced existing runtime errors as baseline review signals, not as automatic defect assertions.
- Hardened OTLP event persistence: raw host source paths are used only for in-memory unique matching; event history retains relative paths/basenames and a small allowlist of attributes, not arbitrary telemetry fields or secrets.
- Added regression tests for complete feature matrix, hourly timeline, OTel attributes and task-planning runtime context.

## 1.9.0

- Fixed symbol indexing so ordinary local variables do not become standalone graph nodes.
- Added caller-owned unresolved call-site evidence with source file, line, expression and call kind.
- Scoped unresolved-call risk to the changed symbols/files and their propagated impact scope.
- Added an impact-graph panel for unresolved call sites relevant to a selected change.
- Kept conservative project-wide risk for legacy graph snapshots that do not include call-site ownership.
- Added explicit truncation signals for unresolved-call evidence and task-focused graph context.


## 1.8.0

- Added a TypeScript Compiler API symbol-reference graph alongside the function call graph.
- Indexed interfaces, type aliases, enums, enum members, properties, module constants and scoped helper functions.
- Propagated public contract changes to downstream features and historical regression cases.
- Added explicit index truncation signals and high-risk gating for incomplete impact graphs.
- Excluded non-project dependency declarations from workspace-owned symbol indexes.
- Updated impact graph and task review UI to separate calls from contract references.

## 1.7.0

- Added function-level impact graph, TypeScript path alias resolution, affected feature mapping and regression test selection.
