## 4.1.0 Source-Based Agent Analysis

Removed the module word-lists, domain-name regexes, and preset usage paths. Manual registration and import remain available. When no model is configured, only the actual directories, files, symbols, and index relationships are kept. The legacy auto-named browser flow is no longer loaded.

In an isolated environment with access control, after confirming that project source code may be sent to the model service, configure the following environment variables and restart the service. Docker Compose users set them in .env and recreate the service. Do not commit secrets to the repository.

    DSH_ARCHITECTURE=true
    DSH_SEND_SOURCE=true
    DEEPSEEK_API_KEY=replace_with_your_key
    DSH_MAX_BATCHES=48

Once enabled, opening an already-indexed project automatically invokes DeepSeek Harness and may incur costs. The actual source code, file paths, and invocation information are sent to the model. Simple redaction cannot guarantee the removal of all sensitive data. The legacy authorization that only covered sending metadata no longer applies. Do not enable this on projects that have not been approved.

The first stage checks snapshots against the source-index hash and cuts chunks at function and method start lines, 160-line, and approximately 6000-character boundaries. Actions, processing logic, and original code text are extracted batch by batch; results without a matching original text are ignored. The second stage summarizes system domains, functions, and optional operation sequences. Agent relationship explanations must match the static evidence of the selected chunks. L4 click evidence links back to the file. Model names and flows remain inferred. Multi-responsibility files may belong to multiple functions, and governance events are still matched by file.

Each batch is about 24,000 characters with at most 32 chunks, up to 48 batches by default (configurable 1–64), plus one summarization request. Each call times out at 120 seconds. Snapshot mismatches, overly long single lines, tests and some non-code files, and over-budget content may not be analyzed. Relationship summarization uses at most 800 cross-chunk clues. The top shows the number of mapped chunks and the candidate total; without complete mapping it must not be treated as a full analysis. Very large projects may hit the model context limit. Results are reused by project fingerprint within a process only.

## 4.0.0 Five-Layer Architecture Canvas

Run with npm ci, npm run build, and npm start under Node 24.24.0; frontend and backend are upgraded together. After importing code, enter L1; click a system domain to enter L2, then select a feature to enter L3. L4 and L5 at the top continue with the current feature. Click dependency edges to check the supporting evidence. L1 and L2 use React Flow with the ELK Web Worker, up to 12 nodes per page, and only draw edges on the same page. L3's global relationship graph can verify cross-page relationships. L5 matches files against the current dashboard event window and traverses static dependencies backward with deduplication. Potential impact does not mean a regression has occurred. Use cases are counted per current feature.

### Data Ingestion and Boundaries

The local index provides paths, definitions, calls, imports, and HTTP static matches. Business registration, external mapping, optional DSH, and local inference are attributed by priority. Each layer uses the same feature and evidence objects. After import, only the current page and index version are valid. External analysis should come from the same commit; the platform matches file paths but does not verify the commit. Switching indexes or refreshing requires a re-import. DSH is off by default; once enabled, a ready index may trigger model requests first, and re-importing cannot undo requests that have already been sent.

The import graph at the top right supports a single semantic mapping and a single edge table, each applied as a separate replacement. File size limit is 32 MiB.

* CodeBoarding's .codeboarding/analysis.json reads components, key_entities[].reference_file, and components_relations src_id and dst_id. Top-level domains are kept, and files are preferentially assigned to the deepest components matched first; intermediate layers are collapsed, and unmatched endpoints do not create edges. The Python engine is not started. See https://github.com/CodeBoarding/CodeBoarding .
* GitNexus requires exporting a JSON line array in a separate, already-authorized environment; the source and target fields are repository-relative file paths, with direction from consumer to provider. Results of the form [{"source":"src/App.jsx","target":"src/FunctionMap.jsx"}] are accepted. Only external dependencies are marked; call counts are not inferred. GitNexus is not bundled; review https://github.com/nxpatterns/gitnexus/blob/main/LICENSE before use.
* Understand Anything references the layered semantic mechanism and adapts to the convention subset {"nodes":[{"id":"a","filePath":"src/App.jsx"}],"layers":[{"id":"ui","name":"Interaction Entry","nodeIds":["a"]}]}. No general-version compatibility is promised. Its runtime is not introduced.
* Generic Tree-sitter, SCIP/LSP, and Sigma.js are not integrated. JS/TS continues to use the compiler; other language capabilities depend on the existing parsers. The L3 flow is inferred or manually orchestrated, with no cross-language dynamic data-flow or control-flow reconstruction. DSH prompts cover only limited metadata.

Third-party frontend dependencies are @xyflow/react (MIT) and elkjs (EPL-2.0 fork, unmodified, source https://github.com/kieler/elkjs ). Review the complete transitive dependencies and commercial licenses yourself before release.

## v3.1.0 Business Flows, Dependencies, and Verification Evidence

The first screen shows usage steps from left to right. Once selected, the middle shows the feature's responsibilities, with consumers on the left and providers on the right, and static call paths at the bottom. When there is no flow evidence, selection falls back to features without forcing a sequence. Unrecognized code is kept separately by directory. Selecting another feature or searching files and symbols locates the implementation. Each side shows three items, with pagination.

The global relationship graph uses a matrix to avoid crossing lines. Rows use columns; numbers are deduplicated counts of static or registered evidence, and clicking shows the source. With more than 40 items, a row can be selected by consumer. HTTP matching only covers static literals of some fetch, axios, open, and app/router calls in JS/TS, inferred with the same request method, path, and a unique handling endpoint. It cannot prove runtime routing, service prefixes, network connectivity, or request success. Dynamic calls and unresolved languages may be missing.

Drill-down into implementations enters source code by file and symbol. Test references indicate an existing import or call pointing to the implementation, not that the use case was executed. Pass/fail come from the most recently recorded per-case results and cannot directly derive a requirements-completion percentage. Unassociated files, missing test results, and actual execution failures are shown separately. After an upgrade, the legacy architecture cache is invalidated and the first run re-indexes. The optional DSH inference from 3.0 is retained; metadata is only sent to the model when it is enabled.

## v3.0.0 Functional Architecture Workbench

Use Node.js 24.24.0 and run npm ci, npm run build, npm start. Frontend and backend are upgraded together. The new version uses the official @deepseek-ai/dsh 0.3.0-rc.4 pre-release package with pinned dependencies. The existing general LLM settings are independent of this analyzer.

Local analysis is the default. Click a usage step to expand its implementation in place, click a relationship to view static evidence, and click a function to enter the file graph and view source code. The global relationship graph supports dragging, zooming, focusing, and jumping back to functions. The vertical order is inferred or manually orchestrated; horizontal arrows point from consumer to provider. Historical test results cannot prove that the current business functionality is complete.

### Enabling DeepSeek Harness

After confirming that the model service is allowed to process project metadata, configure DSH_ARCHITECTURE=true and DEEPSEEK_API_KEY in the service process environment and restart the service. Compose can rebuild after using .env. Opening an already-indexed project automatically starts analysis and incurs model costs. Enabling this is recommended only on isolated instances with access control; the pre-release agent's read-only mode is not a substitute for a system sandbox. No model credentials are needed when it is not configured.

The server submits, via headless standard input, relative paths of up to 300 files, the first 8 symbol names per file, and up to 500 dependency pairs. Prompts do not include source text. A dedicated temporary directory is used with read-only permissions, and interactive approval is forbidden. The model may take at most 12 steps and only accepts file numbers on the manifest. Registered files take priority; the rest retain local inference. Coverage is limited, and business attribution requires manual confirmation. Requests are merged by project and fingerprint, with an in-memory cache of 24 items, at most two parallel tasks, and a 120-second timeout. If the model fails, the local feature graph remains usable and can be retried.

## v2.28.0 Upload Optimization

Progress is displayed in stages by files read, bytes actually sent, and server-side write counts, with each stage measured independently. Transfer is merged starting at 64 files or 256 KiB, and gzip is applied to code packages reaching 256 KiB when CompressionStream is supported. Small projects keep multipart. Update frontend and backend together; the proxy must allow application/x-agentsteward and Content-Encoding gzip, preserving request bodies and encoding headers.

## v2.27.0 Usage Flows and Feature Drill-down

Feature names are matched against project-change review, transaction fulfillment, user access, and service request templates; suggestions appear only with at least two steps. Click a step to view upstream/downstream dependencies; expanding internal implementation can filter call paths by entry point; clicking again enters the file graph and source code. Usage-flow arrows indicate suggested order; static-call arrows indicate code relationships. Correct the order through orchestrated flows, and results are saved per project in the current browser. Unmatched features are accessible from the selector.

## v2.26.0 Feature and Implementation Linkage

When selecting a feature domain, center, or upstream/downstream feature, the implementation path updates on the same screen. The bottom joins up to two hops of static calls by file and qualified symbol name, annotating call-site line numbers; clicking a node enters the file graph. Cross-file calls are prioritized and self-calls are omitted. With no call records, it falls back to definition evidence. The first 8000 calls are used, mainly covering JS/TS. Static paths only indicate possible call connections, not actual execution order. Feature domains are inferred from registered names and built-in rules; historical use-case results do not equal the current requirements-completion rate.

Upload shows browser transfer and server write counts echoed back via WebSocket. The indexing stage shows filenames, call analysis, and quality progress; after 5 seconds without new feedback, the wait duration is displayed. For custom-port deployments, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single pre-warmed background thread, with the first pass overlapping file parsing. Quality scans only reuse hash-matched snapshots during indexing.
## v2.25.0 Feature Topology

Browsing by feature is the default. Registered features are mapped by file and symbol paths; the rest infer candidate responsibilities from built-in domain word-lists, directories, filenames, and symbols. Unmatched code is classified separately. Inferred responsibilities are for navigation only. Business definitions and tests can be maintained in the feature list. Select a center feature to view upstream/downstream; click an edge to view up to 20 examples per category; click an implementation entry to enter the script and call graph. The directory graph is toggled at the top left.

Feature relationships show registered dependencies first, then static calls and import dependencies. Shared files are not attributed automatically. Cross-file calls take the first 8000 entries, based on the current JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered use cases, and per-case results from the most recent 200 runs; tests may come from older versions. Unregistered tests do not mean no real tests exist. Candidate features require manual confirmation; business completion percentages are not inferred.
## v2.24.0 Single-Canvas Architecture Navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Click modules, directories, files, or symbols to expand layer by layer in the current canvas. The original global graph remains at the bottom left: hover to zoom, click a node to switch modules, and click the title to return to the global view. The overview can be hidden. The path at the top supports jumping. Source, monitoring, task, and other content open in a bottom overlay, collapsed with Esc, with feature selection at the top right. The view may re-fit on viewport size or topology changes. This section supersedes the legacy two-column description.

## v2.23.0 Layer-by-Layer Graph Drill-down

Cytoscape.js keeps the global graph resident, and Dagre computes directed layouts for drill-down layers. Click a global node to enter the directory graph, then click subdirectories, files, and symbols in turn. Gray dashed lines represent containment, cyan solid lines represent dependencies, and gold solid lines represent static calls or constructions. Directory relationships only count direct dependencies between child nodes of that layer; opening files can trace across directories. Click a cross-file symbol to enter its definition file, and click the current symbol to view the source definition line. The upper layer supports file-jump fallback, and path buttons return directly to ancestor directories.

Each page shows at most 6 neighbors, connecting only nodes visible on the current page. Search covers all nodes in the layer; paging and filtering change the visible edges. The symbol view reads by project, index fingerprint, and file, returning at most 4000 associated calls; the TypeScript compiler analyzes JS/TS with a limit of 1200 candidate files. Dynamic dispatch, reflection, and unresolved targets may be missing. Languages without call evidence can still show existing symbols and file dependencies.

## v2.22.0 Architecture-Linked Workbench

The global graph stays visible. The dropdown at the top or the navigation bar switches linked views; tools, directories, linked files, and source open on the right, expanding below on narrow screens. After clicking a node to drill down, click the tool tab to return. Details can be collapsed; fullscreen exits with Esc. Switching features keeps the graph coordinates; the view may re-fit on canvas size changes, project switches, and topology additions/removals.

Orange marks indexed files explicitly matched by path in the current tool record, with counts deduplicated by path. The "current directory only" toggle narrows the scope. Hovering over arrows highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; the absence of markers must not be interpreted as no risk. The feature view links task, event, scan, and run evidence; integration and policy configuration are still done in modals. Quality-risk items can jump to source lines; line numbers follow the most recent scan.

## v2.21.0 Global Module Graph

By default, directed dependencies are aggregated by top-level directory, with root-directory files grouped independently. When there is only one group, it is entered automatically on first load. Click a directory to drill down layer by layer; the current layer only shows intra-directory relationships. Click a file to trace cross-directory direct dependencies. Use the path buttons to return, or search nodes in the current layer. Hovering shows the full name and in/out relationships: gold for in-edges, cyan for out-edges. The default clear view prioritizes font size; nodes beyond the canvas are viewed by panning, searching, or fit-all. Fullscreen exits with Esc. The original index module metrics continue to be counted under the background-module scope and may differ from per-layer group counts.

## v2.20.0 Upload on Folder Confirmation

The home page and the new-project modal use the same flow. After the system picker confirms, files are filtered and uploaded automatically; failed uploads can be retried. The progress page labels transfer and indexing as two separate stages; 100% upload means the request body transfer is complete, after which the server builds the manifest, parses symbols, and generates dependencies and the quality baseline. The parsing percentage uses stage weights, and call analysis shows the number of processed JS/TS files.

The server merges creation operations by directory, writing files with up to 12 concurrent file writes. The first index reuses the just-written file manifest; later rescans still check the file system. During parsing, the event loop is periodically yielded.

## v2.19.0 Code Architecture Home

On first entry, choose a project directory in the canvas, confirm the filtered results, then click "Upload and Generate Architecture Diagram". After uploading to the current server, indexing is built automatically: the directory preview appears first, then dependencies update. The browser only saves the ID of the most recently opened project to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synced automatically.

Click a module, then choose files from the right to view direct dependencies and the files that depend on it. Arrows point from the referencing side to the target; click a node to keep tracing. At most 20 linked files per page. Relationships come from the static index; dynamic loads and unresolvable aliases may be missing. A single project is limited to 2500 filtered files, 100 MB, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. Default port is 4174. For production, configure access control, a project-directory allowlist, a fixed token, and a persistent data directory first.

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

- The upload API directly returns a directory-level architecture preview after project persistence; the frontend immediately switches to the code parsing workbench instead of waiting for the full AST, call graph, and quality baseline before showing the project structure.
- Added `GET /api/projects/:id/architecture-preview` and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and symbol/call graphs update in stages.
- The new workbench shows real-time parsing stages, percentages, file counts, module counts, lines of code, symbol counts, AST coverage, cache hits, and syntax diagnostics; parse errors are presented inside the workbench and do not cover the already-displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workbench, supporting canvas drag, zoom, fit-all, node selection, and upstream/downstream neighborhood focus.
- Parallel source parsing with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parse input prefers reusing the watcher snapshot, avoiding sequential repeated file reads after import.
- Added a per-file SHA-256 parse cache; incremental indexing only re-parses files whose content changed and naturally removes stale cache entries for deleted files.
- Fixed the numeric regression in indexing progress when jumping from AST parsing to module-dependency building; the first directory preview keeps the real line counts.
- Clarified Tree-sitter multi-language syntax parsing and SCIP semantic indexing as later pluggable integration targets; this version does not claim these language indexers are enabled. GitNexus is not bundled directly, avoiding bringing its PolyForm Noncommercial license into product dependencies.
- Verification boundary: server-side syntax and static-link checks are executed; the full dependency install/production build was affected by npm install timeouts in the current environment and must be run in a standard deployment environment with `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index Persistence, Background Startup, and Incremental Refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and the quality baseline are persisted with gzip, validating the project ID, cache structure, and the current workspace SHA-256 content fingerprint before restore; invalid caches are automatically re-indexed.
- Removed the blocking of the HTTP service startup listener by full AST/quality rescans of existing projects; project indexing is scheduled after the service is available, avoiding large repositories being synchronously indexed one by one and leaving the service port unavailable for a long time.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- Marks the index as queued after file changes and merges consecutive writes with a default 900ms debounce; automatically retries when a new revision is detected during indexing, avoiding marking stale results as ready.
- Frontend Dashboard requests are isolated per project index cycle, avoiding reuse of stale Promises on project switch or forced retry; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh stage and progress shown at the top.
- Added tests for disk-cache recovery, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current limited test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not be executed because Vite is missing from the environment, so real OS file watching and full browser E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — Code Import, Index State Machine, and End-to-End Hardening of Real Module Topology

- Explicitly models project code indexing as an `idle → queued → indexing → ready/failed` state machine; adds stage, progress, file counts, module counts, symbol counts, dependency-edge counts, and recoverable error information, served via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as an explicit start/forced-retry entry; frontend polling and WebSocket share the same state, and the monitoring Dashboard is only fetched after the index is `ready`; index failures show the concrete server-side reason.
- Upload/registration background guidance no longer decides index success by calling the full Dashboard aggregation, avoiding Git, governance panel, or other subsidiary module failures being misreported as code-index failures.
- Security governance metadata initialization is downgraded to a non-blocking subsidiary capability; its failure no longer makes an already-persisted project import API return failure or block core code indexing and the real-time monitoring page.
- On quality-baseline scan failure, keeps the real file inventory, code symbols, and module topology, and shows the unavailability reason separately in the quality area; a single source file AST parse exception degrades automatically to heuristic parsing, so one anomaly cannot make the whole repository unopenable.
- Optimizes path lookup and edge deduplication in topology building, eliminating duplicate linear searches; the topology graph directly draws index-generated module dependency edges and shows the real dependency counts. When there are no static edges, it clearly shows "No static dependencies identified" instead of fabricating links.
- Fixes the error-page retry logic: when the index is ready but Dashboard aggregation fails, only the monitoring view is reloaded without forcing a full repository rescan; the WebSocket `ready` event can directly trigger Dashboard loading.
- Added quality-baseline fault-isolation tests and extended dedicated checks for import, status polling, index recovery, topology edges, and UI retry.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-Time Code Change Oversight and Code-Block-Level Risk Protection

- Before starting file-system watching in each isolated Git Worktree, captures a prior full content snapshot of the bounded working tree (not only approved paths), so unplanned path changes also show real diffs as much as possible; each subsequent add, modify, and delete event is compared before and after.
- Added JS/TS AST and multi-language heuristic symbol-diff analysis identifying added, modified, and deleted functions, classes, methods, interfaces, types, and module-level declarations.
- Compares code-block changes against the approved plan, clearly distinguishing "planned operation", "candidate review point", "operation mismatch", and "unplanned code-block change", so candidate points are not mistaken for already-approved.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and auto-freeze the task; any public exported-symbol deletion (even if planned) and export signature changes freeze as high risk pending caller-compatibility verification; unplanned internal function/class deletions also trigger high-risk freezes.
- Records redacted line-level source diff previews; the Dashboard expands real added/deleted lines through a dedicated change query API, and task overviews do not repeatedly carry large diffs; full file bodies are never written into the audit ledger, and diff previews are not generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` for the console and external governance components to read real-time change records; health checks report the new capability flag.
- Limits prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files without a baseline do not fabricate symbol-deletion conclusions and explicitly mark the baseline as insufficient.
- Added 21 dedicated unit tests covering approved modifications, accidental export-function deletion, planned deletions, candidate review points, export signature changes, whole-file deletion, Python public-function deletion, and missing baselines.
- Note: current watching is near-real-time observation and freezing after file-system writes; atomic blocking before the first write still requires Agent write hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard is open by default: browsing pages, reading project data, and using platform management APIs no longer require an admin token.
- The management API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- Model Base URL supports HTTP/HTTPS for connecting to local and on-premises model services; credentials and query parameters embedded in the URL remain forbidden.
- Removed the behavior of automatically popping up the admin authentication window when the task list is empty.
- Kept the inter-service Token for the Agent reporting API, so free login on platform pages is not misread as external Agent reports requiring no identity.

## 2.11.0 — AgentSteward Branding Upgrade and Real Data Governance

- Unified the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes, and Git safety references under AgentSteward; removed the old product identity.
- First startup no longer auto-registers a sample repository; built-in Demo projects found in old data do not enter the project list either.
- Repository registration changed to a system folder picker; the frontend previews filtered files and uploads them as a copy in the platform workspace, with no manual server-side path entry.
- Clarified that browser directory imports do not sync subsequent file changes on the user's computer; real-time watching of the original directory requires an admin-mounted server-side workspace.
- Directory imports support at most 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately upon reaching the total limit, avoiding buffering an oversized request entirely in memory.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence must not be presented as a 100 score.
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

## 2.7.0 — Feature Completeness Proofs, Runtime Contract Gates, and Signed Audit Anchors

### Feature Completeness Proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity period, and candidate Commit.
- Added Commit-bound feature completeness proofs linking the candidate Git Commit, contract summary, feature archive version, Git Blob source-file fingerprints, per-case test results, and runtime differentials.
- Proof records must be exactly associated with the `proof.generated` audit event; after contract or feature-archive changes, old proofs are retained as history and explicitly invalidated, and must not continue to serve as credentials for the current version.
- Risk waivers changed to per-`findingId` confirmation; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly non-waivable.

### Runtime Contract Gates
- Feature contracts can independently set thresholds for span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; when sufficient business-outcome evidence is missing, the case enters manual review and is not misjudged as stable.
- Samples, candidate Commit, service, environment, evidence freshness, version identity, and latency-histogram integrity all participate in the gates.

### Audit Ledger Hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar detecting tail-event deletion, ledger truncation, signature stripping, and anchor rollback.
- After tampering is detected, verification operations do not rewrite the anchor; contract and approval write operations continue to fail closed.
- Files and anchors are persisted with temporary files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, HMAC wrong keys, log tail truncation, signature stripping, and independent anchor deletion.
- Note: losing or changing the HMAC key makes signed ledgers unverifiable; this version does not provide automatic key rotation. High-grade deployments should host keys in a Secret Manager and periodically replicate anchors to external immutable storage.

## v2.5.0 — Smart Regression Governance Reliability and Idempotency Enhancements

### Additions and Optimizations
- Feature test coverage statistics exclude disabled/pending cases, preventing unverified drafts from inflating coverage.
- Multiple model-generated test drafts are matched exactly by `draftId`; unmatched drafts retain rule-generated results.
- Limits the context size of a single model test draft; the excess continues to use deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting repeated requests and mid-way recovery without duplicate registration.
- Fix suggestions only accept "strong/highly correlated" evidence; when correlation is only possible or evidence is insufficient, manual root-cause investigation is required first.
- Fix tasks inherit the whitelisted verification commands of the enabled tests of the affected features, supporting non-Node projects such as pytest.
- Repeated approval of a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and controls the suggestion entry point by evidence strength.
- Added dedicated tests for disabled-test coverage, model-draft pairing, repeated approval, evidence thresholds, and command inheritance.

### Security Boundary
- Generated test code remains a draft pending review: never auto-written to the repository and never auto-executed.
- Any new test still requires an isolated Runner to pass precisely per case and be Commit-bound before it can be enabled.
- Low-confidence correlations are not escalated to automatic fixes; all fixes still require manual approval and must re-pass the standard task-plan approval.

## v2.4.0 — Smart Test Generation, Cross-Feature Regression Correlation, and Controlled Fixes

### Additions
- Added a smart regression governance workbench integrating test-design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Generates test-design drafts from task-affected features, affected symbols, historical use-case coverage gaps, and runtime differential anomalies.
- Supports optional OpenAI-compatible models to help refine test preconditions, steps, assertions, and code drafts; when no model is configured, structured rules generate them.
- Test-design drafts must be manually approved; after approval, only disabled feature-test records and separate test-implementation tasks are created, never auto-writing to the repository or executing generated code.
- Added an explicit per-item validation entry for disabled test drafts by a trusted Runner; only after the Runner returns the exact `testCaseId`, per-case `passed`, and Git Commit may the platform allow manually enabling tests.
- Added cross-feature regression correlation analysis combining static feature impact, runtime nested spans, candidate Commit, service/environment consistency, and per-case historical test failures.
- Clear regressions with high multi-evidence correlation can freeze the linked tasks and generate a severe alert requiring engineering-owner confirmation.
- Added fix-task suggestions with a manual approval flow; approval only creates a regular task plan, continuing to reuse the existing isolated Worktree, verification Runner, manual approval, and Git safety integration loop.
- Added persistent storage of engineering intelligence profiles and dedicated automated tests.

### Security Boundary
- Model-generated test code is always a non-executed draft and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and a matching Commit.
- Cross-feature analysis outputs a "correlation degree", not a formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require manual approval; after approval, they still pass through the standard task-plan approval and secure development flow, and never auto-create secure worktrees or move the main branch.
- Regressions with insufficient runtime correlation evidence are not root-cause guessed and do not auto-trigger high-confidence freezes.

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
