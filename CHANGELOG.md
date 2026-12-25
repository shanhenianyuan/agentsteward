## 4.0.0 Five-Layer Architecture Canvas

Run with Node 24.24.0 via npm ci, npm run build, npm start; frontend and backend are upgraded together. After importing code you land on L1; click a system domain to enter L2, then select a feature to enter L3. The top-level L4 and L5 reuse the current features. Click a dependency edge to verify the evidence behind it. L1 and L2 use React Flow with the ELK Web Worker, at most 12 nodes per page, drawing only same-page edges. L3's global relationship graph lets you verify cross-page relationships. L5 matches files against the current dashboard event window and walks static dependencies in reverse with deduplication. Potential impact does not mean a regression has actually occurred. Test cases are counted per the current features.

### Data Ingestion and Boundaries

The local index provides path, definition, call, import and HTTP static matching. Business registration, external mappings, optional DSH and local inference are attributed by priority. All layers share the same feature and evidence objects. After an import, only the current page and index version are valid. External analyses should come from the same commit; the platform matches file paths but does not verify the commit. Switching the index or refreshing requires a new import. DSH is off by default; once enabled, a ready index may trigger model requests first, and importing again cannot undo requests that were already sent.

The import-graph control at the top right accepts a single semantic mapping and a single edge table, each replaced separately. File limit is 32 MiB.

* CodeBoarding's .codeboarding/analysis.json: reads components, key_entities[].reference_file and components_relations' src_id, dst_id. Top-level domains are kept and files are preferentially assigned to the deepest component that matches first; intermediate layers are collapsed and unmatched endpoints produce no edges. No Python engine is started. See https://github.com/CodeBoarding/CodeBoarding .
* GitNexus requires exporting a JSON line array from a separately authorized environment; the source and target fields are repository-relative file paths, with direction from consumer to provider. Results shaped like [{"source":"src/App.jsx","target":"src/FunctionMap.jsx"}] are accepted. Only external dependencies are annotated; call counts are not inferred. GitNexus is not bundled; check https://github.com/nxpatterns/gitnexus/blob/main/LICENSE before use.
* Understand Anything's layered semantic mechanism is used as a reference; the adapted convention subset is {"nodes":[{"id":"a","filePath":"src/App.jsx"}],"layers":[{"id":"ui","name":"interaction entry","nodeIds":["a"]}]}. This is not a promise of compatibility with arbitrary versions. Its runtime is not pulled in.
* Generic Tree-sitter, SCIP/LSP and Sigma.js are not integrated. JS/TS reuse the compiler; other language capabilities depend on existing parsers. L3 flows are inferred or manually orchestrated; cross-language dynamic data-flow and control-flow recovery are not performed. DSH prompts cover only limited metadata.

Third-party frontend dependencies: @xyflow/react (MIT), elkjs (EPL-2.0 fork, unmodified, source https://github.com/kieler/elkjs ). Review the full transitive dependency and commercial licensing yourself before release.

## v3.1.0 Business Flows, Dependencies and Verification Evidence

The first screen shows usage steps from left to right; selecting one displays the feature responsibility in the middle, with the consumer on the left and the provider on the right, and the static call path at the bottom. Without flow evidence, features are selected individually; order is not forced into a chain. Unrecognized code is kept separately by directory. Selecting another feature or searching files and symbols locates the implementation. Three items are shown per side, with paging.

The global relationship graph uses a matrix to avoid crossing lines. Rows use columns; the numbers are deduplicated static or registered evidence counts, clickable to view the source. With more than 40 items, a row can be selected by consumer. HTTP matching covers only some static literals of fetch, axios, open and app/router in JS/TS, inferred with the same request method, path and a unique handler. It cannot prove runtime routing, service prefixes, network connectivity or request success. Dynamic calls and unresolved languages may be missing.

Drilling into an implementation opens the source by file and symbol. Test references indicate an import or call pointing at the implementation, not test execution. Pass/fail come from the most recently recorded per-case results and cannot directly derive a requirement-completion percentage. Unlinked files, missing test results and actual execution failures are shown separately. After an upgrade the legacy architecture cache is invalidated and the first run re-indexes. The optional DSH inference from 3.0 is kept; metadata is sent to the model only when enabled.

## v3.0.0 Feature Architecture Workbench

Use Node.js 24.24.0; run npm ci, npm run build, npm start. Frontend and backend upgrade together. This release uses the official @deepseek-ai/dsh 0.3.0-rc.4 prerelease package with locked dependencies. The existing generic LLM settings and this analyzer are independent of each other.

Local analysis is the default. Click a usage step to expand its implementation in place, click a relationship to view static evidence, and click a function to enter the file graph and view the source. The global relationship graph supports dragging, zooming, focusing and jumping back to features. Vertical ordering is inferred or manually orchestrated; horizontal arrows point from consumer to provider. Historical test results cannot prove that the current business features are complete.

### Enabling DeepSeek Harness

After confirming that the model service is allowed to process project metadata, set DSH_ARCHITECTURE=true and DEEPSEEK_API_KEY in the service process environment and restart the service. Compose can use a .env file and rebuild. Opening an already-indexed project automatically starts an analysis and incurs model costs. Enabling this is recommended only on an isolated instance with access control; a prerelease agent's read-only mode is not a substitute for a system sandbox. When not configured, no model credentials are required.

The server submits up to 300 relative file paths, the first 8 symbol names per file and up to 500 dependency pairs through headless standard input. The prompt does not include source text. A dedicated temporary directory with read-only permissions is used; interactive approval is forbidden. The model suggests at most 12 steps and only file numbers from the manifest are accepted. Registered files take priority; the remaining files keep local inference. Coverage is limited, so business attribution needs human confirmation. Requests are merged by project and fingerprint, with an in-memory cache of 24 entries, at most two parallel tasks and a 120-second timeout. If the model fails, the local feature graph remains usable and can be retried.

## v2.28.0 Upload Optimization

Progress is shown in phases for files read, bytes actually sent and server-side writes, each measured independently. From 64 files or 256 KiB onward, transfers are batched; gzip is used for code bundles reaching 256 KiB when CompressionStream is supported. Small projects keep using multipart. Update frontend and backend together; proxies must allow application/x-agentsteward and Content-Encoding gzip, preserving the request body and the encoding header.

## v2.27.0 Usage Flows and Feature Drill-Down

Templates for engineering change review, transaction fulfillment, user access and service requests are matched by feature name; suggestions appear only with at least two steps. Click a step to view upstream/downstream dependencies; expanding the internal implementation filters call paths by entry, and clicking again enters the file graph and source. Usage-flow arrows represent the suggested order; static-call arrows represent code relationships. Order is corrected through orchestrated flows; results are saved per project in the current browser. Unmatched features remain reachable from the selector.

## v2.26.0 Feature and Implementation Linking

Selecting a feature domain, the center, or an upstream/downstream feature updates the implementation path on the same screen. The bottom joins up to two hops of static calls by file and qualified symbol name, marking call-site line numbers; clicking a node enters the file graph. Cross-file calls are preferred and self-calls are omitted. When no calls are recorded, it falls back to definition evidence. The first 8,000 calls are used, covering mainly JS/TS. Static paths indicate possible call connections only, not actual execution order. Feature domains are inferred from registered names and built-in rules; historical case results do not equal the current requirement-completion rate.

Upload shows browser transfer and server write counts relayed over WebSocket. The indexing phase displays file-name, call-analysis and quality progress; after 5 seconds without new feedback it shows the elapsed wait. For custom-port deployments, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single warmed-up background thread and overlaps file parsing on the first pass. During indexing, the quality scan only reuses snapshots matched by hash.
## v2.25.0 Feature Topology

Browsing is by feature by default. Registered features are mapped by file and symbol path; the rest get candidate responsibilities inferred from the built-in domain vocabulary, directories, file names and symbols. Unmatched code is grouped separately. Inferred responsibilities are for navigation only. Business definitions and tests can be maintained in the feature registry. Select the center feature to view upstream/downstream, click an edge to view up to 20 examples per category, and click an implementation entry to enter the script and call graph. Switch to the directory graph from the top left.

Feature relationships show registered dependencies first, then static calls and import dependencies. Shared files are not attributed automatically. Cross-file calls take the first 8,000 entries, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered test cases and per-case results from the most recent 200 runs; tests may come from older versions. Unregistered tests do not mean no actual tests exist. Candidate features need human confirmation; no business-completion percentage is derived.
## v2.24.0 Single-Canvas Architecture Navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Clicking a module, directory, file or symbol expands it layer by layer within the current canvas. The original global graph stays in the bottom-left corner: hover to zoom, click a node to switch modules, and click the title to return to the global view. The overview can be hidden. The path bar at the top supports jumps. Source, monitoring and task content open in a bottom overlay; Esc collapses it and the top right selects features. The layout may re-fit on viewport-size or topology changes. This section supersedes the old split-pane description.

## v2.23.0 Layer-by-Layer Graph Drill-Down

Cytoscape.js keeps a resident global graph; Dagre computes the directed layout of the drill-down layers. Click a global node to enter the directory graph, then click subdirectories, files and symbols in turn. Gray dashed lines represent containment, cyan solid lines represent dependencies, and gold solid lines represent static calls or constructions. Directory relationships count only direct dependencies between the child nodes of that layer; opening a file allows cross-directory tracing. Click a cross-file symbol to enter its defining file; click the current symbol to view the definition line in the source. The upper layer supports file-jump back-navigation, and path buttons return directly to the ancestor directory.

Each page shows at most 6 neighbors, connecting only visible nodes on the current page. Search covers all nodes of the layer; paging and filtering change the visible edges. The symbol view reads by project, index fingerprint and file, returning at most 4,000 related calls; the TypeScript compiler analyzes JS/TS with a cap of 1,200 candidate files. Dynamic dispatch, reflection and unresolved targets may be missing. Languages without call evidence can still display existing symbols and file dependencies.

## v2.22.0 Architecture-Linked Workbench

The global graph stays visible. The top dropdown or navigation bar switches linked views; tools, directories, related files and source open on the right, expanding below on narrow screens. After drilling into a node, clicking the tool tab returns. Details can be collapsed; press Esc to exit full screen. Switching features preserves graph coordinates; the layout may re-fit on canvas-size changes, project switches and topology additions/removals.

Orange marks indexed files matched by an explicit path in the current tool records; counts are deduplicated by path. The "current directory only" toggle narrows the scope. Hovering an arrow highlights direct dependencies. Files without path records, deleted files and unindexed files cannot be located, and the absence of a marker must not be read as the absence of risk. The feature view links task, event, scan and run evidence; ingestion and policy configuration are still done in dialogs. Quality-risk items can jump to a source line; line numbers follow the most recent scan.

## v2.21.0 Global Module Graph

Directed dependencies are aggregated by top-level directory by default; root-level files form their own group. When only one group exists, it is entered automatically on first visit. Click a directory to drill down layer by layer; the current layer shows only relationships inside the directory. Click a file to trace cross-directory direct dependencies. Use the path buttons to go back, or search nodes in the current layer. Hovering shows the full name and in/out relationships, with gold for in-edges and cyan for out-edges. The default clarity view prioritizes font size; nodes beyond the canvas are found by panning, searching or fitting the whole graph. Press Esc to exit full screen. The original index-module metrics keep the backend module scope and may differ from the per-layer group counts.

## v2.20.0 Upload on Folder Confirmation

The home page and the new-project dialog use the same flow. After the system picker confirms, files are filtered and uploaded automatically; failed uploads can be retried. The progress page marks the transfer and indexing phases separately; 100% upload means the request body has finished transferring, after which the server builds the manifest, parses symbols and generates dependencies and the quality baseline. The parsing percentage uses per-phase weights; call analysis shows the count of JS/TS files processed.

The server merges creation operations by directory, writing files with up to 12 concurrent paths. The first index reuses the just-written file manifest; later rescans still check the file system. During parsing, the event loop yields periodically.

## v2.19.0 Code Architecture Home

On first entry, choose a project directory on the canvas; after confirming the filtered results, click "Upload and generate architecture diagram". Once uploaded to the current server, indexing starts automatically: the directory preview appears first, then dependencies update. The browser only keeps the most recently opened project ID to restore the selection. What is uploaded is a copy of the project; later changes in the original directory are not synced automatically.

After clicking a module, pick a file on the right to view its direct dependencies and dependents. Arrows point from the referencing side to the target; click a node to keep tracing. At most 20 related files per page. Relationships come from the static index; dynamic loading and unresolvable aliases may be missing. A single project is capped at 2,500 filtered files, 100 MB total and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. Default port 4174. For production, configure access control, a project-directory allowlist, a fixed token and a persistent data directory first.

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


## v2.16.0 — Progressive Code Architecture Parsing and Graph Workbench

- The upload API returns a directory-level architecture preview immediately after project persistence; the frontend switches to the code parsing workbench at once instead of waiting for the full AST, call graph and quality baseline before showing the project structure.
- Added the `GET /api/projects/:id/architecture-preview` endpoint and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies and the symbol/call graph update in phases.
- The new workbench shows live parse phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits and syntax diagnostics; parse errors are shown inside the workbench without covering the displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workbench, supporting canvas drag, zoom, fit-to-graph, node selection and upstream/downstream neighborhood focus.
- Parse source in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parse input reuses the watcher snapshot first to avoid sequential rereads after import.
- Added per-file SHA-256 parse caching; incremental indexing reparses only files whose content changed and naturally evicts stale cache entries for deleted files.
- Fixed the progress regression when the indexing phase moves from AST parsing to module-dependency building; the first directory preview keeps the real line counts.
- Clarified Tree-sitter multilingual syntax parsing and SCIP semantic indexing as future plugin integration targets; this release does not claim those language indexers are enabled. GitNexus is not bundled directly, keeping its PolyForm Noncommercial license out of the product's dependencies.
- Verification boundary: server-side syntax and static-chain checks were executed; full dependency installation/production build was affected by npm install timeouts in the current environment and must be run in a standard deployment environment with `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index Persistence, Background Startup and Incremental Refresh

- Added a compressed index cache: modules, files, symbols, dependency edges and the quality baseline persist as gzip and are validated against the project ID, cache structure and current workspace SHA-256 content fingerprint before restore; the index rebuilds automatically when the cache is invalid.
- Removed the blocking of the HTTP service's startup listener by full AST/quality scans of existing projects; project indexing is scheduled after the service is available, avoiding long-unavailable ports from sequential synchronous indexing of large repositories.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- File changes mark the index as queued; consecutive writes are merged through a 900ms default debounce. When a new revision is detected while indexing is running, it retries automatically so stale results are never marked ready.
- Frontend Dashboard requests are isolated per project indexing cycle, preventing stale Promises from being reused on project switches/forced retries; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh phase and progress shown at the top.
- Added tests for disk-cache restore, cache-fingerprint invalidation, automatic incremental rebuild and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 cases (the current restricted test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because Vite is missing in this environment. Real OS file watching and full browser-side E2E still need verification in a deployment environment with the project dependencies installed.

## v2.14.0 — End-to-End Hardening of Code Import, Index State Machine and Real Module Topology

- Modeled the project code index explicitly as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency-edge count and recoverable error info, exposed as real status through `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and a failed index shows the server-side reason.
- Upload/registration background boot no longer judges index success by calling the full Dashboard aggregation, so failures in Git, the governance panel or other side modules are no longer misreported as code-index failures.
- Safety-governance metadata initialization degrades to a non-blocking side capability; its failure neither fails the already-persisted project import API nor blocks the core code index and the live monitoring page.
- When the quality-baseline scan fails, the real file inventory, code symbols and module topology are kept, and the quality area shows the unavailability reason separately; a single source file's AST parse failure degrades automatically to heuristic parsing so one anomaly cannot make the whole repository unopenable.
- Optimized path lookups and edge deduplication in topology building, eliminating repeated linear searches; the topology graph draws the indexed module dependency edges directly and shows the real dependency count. With no static edges it explicitly shows "no static dependencies recognized" instead of fabricating connections.
- Fixed the error-page retry logic: when the index is ready but the Dashboard aggregation fails, only the monitoring view reloads instead of forcing a full repository rescan; a WebSocket `ready` event can trigger the Dashboard load directly.
- Added quality-baseline fault-isolation tests and extended dedicated checks for import, status polling, index recovery, topology edges and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-Time Code Change Oversight and Code-Block-Level Risk Protection

- Before starting the file-system watcher in each isolated Git Worktree, capture a prior-content snapshot of the entire bounded working tree (not just approved paths), so unplanned path changes also show a real Diff where possible; subsequent add/modify/delete events are compared version-by-version.
- Added JS/TS AST and multilingual heuristic symbol-diff analysis, recognizing additions, modifications and deletions of functions, classes, methods, interfaces, types and module-level declarations.
- Code-block changes are compared against the approved plan, distinctly labeling "planned operation", "candidate review point", "operation mismatch" and "unplanned code-block change" so candidate points are never mistaken for already-approved ones.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and freeze the task automatically; any public exported-symbol deletion (even when planned) and export-signature changes freeze at high risk pending caller-compatibility verification; unplanned internal function/class deletions also trigger a high-risk freeze.
- Redacted line-level source Diff previews are recorded; the Dashboard expands real added/removed lines through a dedicated change-query API, and the task overview does not carry bulky Diffs redundantly. Full file bodies are not written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` for the console and external governance components to read live change records; the health check reports the new capability flag.
- Bounded prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files with a missing baseline never fabricate symbol-deletion conclusions and are explicitly marked as insufficient-baseline.
- Added 21 dedicated unit tests covering approved modifications, accidentally deleted exported functions, planned deletions, candidate review points, export-signature changes, whole-file deletions, Python public-function deletions and missing baselines.
- Note: current watching is near-real-time observation and freezing after file-system writes; atomic blocking before the first write still requires Agent write-hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard is open by default: browsing pages, reading project data and using platform administration APIs no longer require an admin token.
- The admin API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- Model Base URL supports HTTP/HTTPS for connecting to local and intranet model services; embedding credentials or query parameters in the URL remains forbidden.
- Removed the automatic admin-auth popup when the task list is empty.
- Kept the service-to-service Token for Agent reporting endpoints, so login-free platform pages are not mistaken for external Agent reporting without identity.

## 2.11.0 — AgentSteward Branding Upgrade and Honest Data Governance

- Renamed the product, package name, Docker services/containers, SDK samples, API identifiers, event attributes and Git security references to AgentSteward; removed the old product identity.
- First startup no longer auto-registers a sample repository; built-in Demo projects recognized in old data do not enter the project list either.
- Repository registration now uses a system folder picker: the frontend previews and filters files, then uploads a copy into the platform workspace; no manual server-side path is needed.
- Clarified that browser directory imports do not sync later file changes on the user's machine; live watching of the original directory requires an admin-mounted server-side workspace.
- Directory imports support at most 2,500 files, 2 MiB per file and 100 MiB total; the server streams to storage and rejects immediately at the total cap instead of buffering an oversized request in memory first.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence is never presented as a 100 score.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the actual event-stream connection state.
- Added regression tests verifying that sample projects are not auto-registered, Dashboard metrics come from the current repository, and no health index is computed without evidence.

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

## 2.7.0 — Feature-Integrity Proofs, Runtime Contract Gates and Signature Audit Anchors

### Feature-Integrity Proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity and candidate Commits.
- Added Commit-bound feature-integrity proofs tying together the candidate Git Commit, contract summary, feature-profile version, Git Blob source-file fingerprints, per-case test results and runtime differentials.
- A proof record must be exactly associated with the `proof.generated` audit event; after contract or feature-profile changes, old proofs are kept as history and explicitly invalidated, no longer valid as credentials for the current version.
- Risk waivers are now confirmed per `findingId`; test failures, runtime regressions, Commit mismatches, stale evidence and incomplete source fingerprints are explicitly non-waivable.

### Runtime Contract Gates
- Feature contracts can set independent thresholds for Span error-rate increase, P95 latency increase and business-failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; without enough business-outcome evidence, the entry goes to manual review instead of being wrongly treated as stable.
- Sample size, candidate Commit, service, environment, evidence freshness, version identity and latency-histogram integrity all participate in the gate.

### Audit Ledger Hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar detecting event-tail deletion, ledger truncation, signature stripping and anchor rollback.
- After tampering is detected, verification operations do not rewrite anchors; contract and approval writes remain fail-closed.
- Files and anchors are persisted with temp files, fsync, tightened permissions and atomic rename.

### Verification
- Added tests for runtime-threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log-tail truncation, signature stripping and standalone-anchor deletion.
- Note: losing/changing the HMAC key makes signed ledgers unverifiable; this release does not provide automatic key rotation. High-assurance deployments should host the key in a Secret Manager and periodically replicate anchors to external immutable storage.

## v2.5.0 — Smart Regression Governance Reliability and Idempotency Enhancements

### Additions and Optimizations
- Feature test-coverage statistics exclude disabled/not-yet-implemented cases so unverified drafts do not inflate coverage.
- Multiple model-generated test drafts are matched exactly by `draftId`; unmatched drafts keep the rule-generated results.
- The context size of a single model test-draft pass is bounded; anything beyond it continues with deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting repeated requests and mid-way recovery without duplicate registration.
- Fix suggestions accept only "stronger/highly related" evidence; possible-relation and insufficient-evidence cases require manual root-cause investigation first.
- Fix tasks inherit the allowlisted verification command of the affected features' enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry by evidence strength.
- Added dedicated tests for disabled-test coverage, model-draft pairing, duplicate approval, evidence thresholds and command inheritance.

### Security Boundaries
- Generated test code remains drafts pending review: never auto-written to the repository and never auto-executed.
- Any new test can only be enabled after it passes case-by-case in the isolated Runner and is bound to a Commit.
- Low-confidence associations are never escalated to auto-fixes; all fixes still require human approval and must pass the standard task-plan review again.

## v2.4.0 — Smart Test Generation, Cross-Feature Regression Correlation and Controlled Fixes

### Additions
- Added a smart regression-governance workbench combining test-design drafts, cross-feature anomaly-correlation analysis and fix-task suggestions.
- Test-design drafts are generated from task-affected features, affected symbols, historical coverage gaps and runtime-differential anomalies.
- An optional OpenAI-compatible model can help refine test preconditions, steps, assertions and code drafts; without a configured model, structured rules generate them.
- Test-design drafts require human approval; approval only creates disabled feature-test records and standalone test-implementation tasks, never auto-writing to the repository or executing generated code.
- Added an explicit single-item verification entry in the trusted Runner for disabled test drafts; only after the Runner returns the exact `testCaseId`, per-case `passed` and Git Commit can tests be enabled manually.
- Added cross-feature regression-correlation analysis fusing static feature impact, runtime nested Spans, candidate Commits, service/environment consistency and historical per-case test failures.
- Clear regressions highly correlated across multiple evidence sources can freeze the associated tasks and produce a severe alert requiring engineering-owner confirmation.
- Added fix-task suggestions with a human approval flow; approval only creates a normal task plan, reusing the existing closed loop of isolated Worktrees, verification Runner, human approval and Git security integration.
- Added persistent storage of the engineering intelligence profile and dedicated automated tests.

### Security Boundaries
- Model-generated test code is always an unexecuted draft and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the corresponding Commit.
- Cross-feature analysis outputs "correlation strength", never claiming formal causal proof; low-evidence cases clearly show insufficient evidence.
- Fix suggestions require human approval; even after approval they must pass the standard task-plan review and secure development flow, never auto-creating secure worktrees or moving the main branch.
- Regressions with insufficient runtime-correlation evidence get no root-cause guessing and no automatic high-confidence freeze.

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
