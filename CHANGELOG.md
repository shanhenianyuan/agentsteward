## v2.27.0 Usage Flow and Feature Drill-Down

Matches project change review, trade fulfillment, user access, and service request templates by feature name; suggestions appear only after at least two steps have been entered. Click a step to view its upstream/downstream dependencies; expanding the internal implementation lets you filter call paths by entry point, then click through to the file graph and source. Usage-flow arrows denote the suggested order; static call arrows denote code relationships. The order can be corrected by orchestrating the flow, and results are saved per project in the current browser. Features that never matched remain reachable from the selector.

## v2.26.0 Feature-to-Implementation Linkage

Selecting a feature domain, a center feature, or an upstream/downstream feature updates the implementation path on the same screen. The bottom pane concatenates static calls of at most two hops by file and qualified symbol name, annotates call-site line numbers, and clicking a node enters the file graph. Cross-file calls are preferred; self-calls are omitted. When no call records exist, it falls back to definition evidence. The first 8,000 calls are used, mainly covering JS/TS. Static paths only indicate possible call connections, not the actual execution order. Feature domains are inferred from registered names and built-in rules; historical test-case results do not equal the current requirement completion rate.

Upload shows the browser transfer plus the server-side write count echoed back via WebSocket. The indexing phase shows file names, call analysis, and quality progress; after 5 seconds without new feedback, the expected waiting time is displayed. For custom-port deployments, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single pre-warmed background thread, and its first pass overlaps with file parsing. During indexing, the quality scan reuses only hash-matched snapshots.
## v2.25.0 Feature Topology

Browsing is by feature by default. Registered features map by file and symbol path; the rest infer candidate responsibilities from built-in domain vocabularies, directories, file names, and symbols. Code that matches nothing is grouped separately. Inferred responsibilities are navigation aids only. Business definitions and tests can be maintained in the feature list. Select a center feature to view upstream/downstream; click a link to see up to 20 examples per type; click an implementation entry point to enter the script and call graph. The top-left corner switches to the directory graph.

Feature relationships show registered dependencies first, then static calls and import dependencies. Shared files are not attributed automatically. Cross-file calls take the first 8,000 records, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered test cases, and per-case results from the last 200 runs; tests may come from older versions. An unregistered test does not mean no real test exists. Candidate features require manual confirmation, and business completion percentages are never extrapolated.
## v2.24.0 Single-Canvas Architecture Navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Click a module, directory, file, or symbol to expand it layer by layer within the current canvas. The original global graph stays in the bottom-left corner: hover to enlarge it, click a node to switch modules, and click the title to return to the global view. The overview can be hidden. The path bar at the top supports navigation. Source, monitoring, and task content open in a bottom overlay, dismissed with Esc, with feature selection at the top right. Re-fitting may occur on viewport size or topology changes. This section supersedes the old two-pane description.

## v2.23.0 Layer-by-Layer Graph Drill-Down

Cytoscape.js keeps the global graph resident, and Dagre computes the directed layout of the drill-down layers. Click a global node to enter the directory graph, then click subdirectories, files, and symbols in turn. Gray dashed lines denote containment, cyan solid lines denote dependencies, and gold solid lines denote static calls or construction. Directory relationships count only direct dependencies among the child nodes of that layer; opening a file allows cross-directory tracing. Clicking a cross-file symbol goes to its definition file; clicking the current symbol shows the source definition line. The upper layer supports file-jump back-navigation, and the path button returns directly to the ancestor directory.

Each page shows at most 6 neighbors, connecting only nodes visible on the current page. Search covers every node in the layer; paging and filtering change the visible edges. The symbol view is read by project, index fingerprint, and file, returning up to 4,000 related calls; the TypeScript compiler's analysis cap for JS/TS is 1,200 candidate files. Dynamic dispatch, reflection, and unresolved targets may be missing. Languages without call evidence can still display existing symbols and file dependencies.

## v2.22.0 Architecture-Linked Workbench

The global graph stays visible. A dropdown at the top or the navigation bar switches the associated views; tools, directories, associated files, and source open on the right, expanding below on narrow screens. Clicking a node drills down, and a tool tab returns afterward. Details can be collapsed; Esc exits fullscreen. Switching features preserves the graph coordinates; re-fitting may occur on canvas resizes, project switches, and topology additions and removals.

Orange marks indexed files matched by explicit paths in the current tool record, with counts deduplicated by path. The "current directory only" toggle narrows the scope. Hovering an arrow highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located, and the absence of a marker must not be read as no risk. The feature view reacts to task, event, scan, and run evidence, while integration and policy configuration remain in the modal dialogs. Quality risk items can jump to source lines, with line numbers based on the latest scan.

## v2.21.0 Global Module Graph

Directed dependencies are aggregated by top-level directory by default; root-directory files form a separate group. When there is only one group, it is entered automatically on first load. Click a directory to drill down layer by layer; the current layer shows only intra-directory relationships. Click a file to trace cross-directory direct dependencies. Use the path button to go back, or search the nodes of this layer. Hovering shows the full name and in/out relationships: gold edges are incoming, cyan edges are outgoing. The default clarity view prioritizes font size; nodes outside the canvas are reached by panning, search, or fit-to-graph. Esc exits fullscreen. The original index module metrics continue to be measured with the backend module definition and may differ from the per-layer group counts.

## v2.20.0 Folder Confirmation Uploads Immediately

The home page and the new-project dialog share the same flow. After the system picker confirms, files are filtered and uploaded automatically; failed uploads can be retried. The progress page marks the transfer and indexing phases separately — 100% upload means the request body was fully transferred; the server then builds the manifest, parses symbols, and generates the dependency graph and quality baseline. The parse percentage uses per-phase weights, and call analysis shows the number of JS/TS files processed.

The server coalesces creation operations by directory, writing files with up to 12 concurrent paths. The first index reuses the just-written file manifest; later rescans still check the file system. Parsing periodically yields the event loop.

## v2.19.0 Code Architecture Home

On first entry, select a project directory on the canvas; after confirming the filter results, click "Upload and Generate Architecture Graph". After the upload lands on the current server, indexing starts automatically: the directory preview shows first, then dependencies update. The browser stores only the most recently opened project ID for restoring the selection. What gets uploaded is a copy of the project; later modifications to the original directory are not synced automatically.

After clicking a module, select a file on the right to view its direct dependencies and dependent files. Arrows point from the referrer to the target; click a node to continue tracing. Each page shows at most 20 related files. Relationships come from the static index; dynamically loaded modules and unresolvable aliases may be missing. Per-project limits: 2,500 filtered files, 100 MB total, 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. The default port is 4174. For production, configure access control, a project-directory allowlist, a fixed token, and a persistent data directory first.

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

- The upload API returns a directory-level architecture preview as soon as the project is persisted; the frontend immediately switches to the code parsing workbench instead of waiting for the full AST, call graph, and quality baseline before showing the project structure.
- Added the `GET /api/projects/:id/architecture-preview` endpoint and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and the symbol/call graph update in phases.
- The new workbench shows the live parsing stage, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits, and syntax diagnostics; parse errors are presented within the workbench and do not overwrite the already-displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network graph renderer for the first architecture workbench, supporting canvas drag, zoom, fit-to-graph, node selection, and upstream/downstream neighborhood focus.
- Parse source in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parse input reuses the watcher snapshot first to avoid re-reading files sequentially after import.
- Added per-file SHA-256 parse caching; incremental indexing re-parses only files whose content changed and naturally evicts stale cache entries for deleted files.
- Fixed the progress value regressing when the indexing phase moves from AST parsing to module dependency building; the initial directory preview keeps the real line counts.
- Clarified Tree-sitter multi-language syntax parsing and SCIP semantic indexing as targets for later plugin-based integration; this release does not claim these language indexers are enabled. GitNexus is not bundled directly, avoiding bringing its PolyForm Noncommercial license into product dependencies.
- Verification boundary: server-side syntax and static linkage checks were executed; full dependency installation/production build is affected by npm install timeouts in the current environment and must be run in a standard deployment environment with `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index Persistence, Background Startup, and Incremental Refresh

- Added compressed index caching: modules, files, symbols, dependency edges, and the quality baseline are persisted with gzip; before restoration, the project ID, cache structure, and the current workspace SHA-256 content fingerprint are validated; the index is rebuilt automatically when the cache is invalid.
- Removed the blocking of HTTP server startup/listening by full AST/quality scans of existing projects; project indexing is scheduled after the service is available, avoiding long-unavailable service ports caused by synchronously indexing large repositories one by one.
- Added a global concurrency limit for cross-project indexing, defaulting to `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- After file changes, the index is marked queued and consecutive writes are coalesced with a 900ms debounce by default; when a new revision is detected while indexing runs, it retries automatically instead of marking stale results ready.
- Frontend Dashboard requests are isolated per project index cycle, preventing stale Promise reuse on project switches/forced retries; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh stage and progress shown at the top.
- Added tests for disk cache restoration, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current restricted test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because Vite is missing in this environment, so real OS file watching and full browser E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — End-to-End Hardening of Code Import, Index State Machine, and Real Module Topology

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine; added stage, progress, file count, module count, symbol count, dependency edge count, and recoverable error information, surfaced with real state via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/force-retry entry point; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and failures show the specific server-side reason.
- Upload/registration background bootstrapping no longer decides indexing success by calling the full Dashboard aggregation, so failures in Git, the governance panel, or other side modules are not misreported as code indexing failures.
- Security governance metadata initialization is demoted to a non-blocking side capability; its failure no longer makes a persisted project import request fail and no longer blocks core code indexing or the real-time monitoring page.
- When the quality baseline scan fails, the real file manifest, code symbols, and module topology are kept, and the quality area separately shows the unavailability reason; an AST parse failure in a single source file degrades automatically to heuristic parsing so one exception cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology building, eliminating repeated linear searches; the topology graph draws the module dependency edges produced by the index directly and shows the real dependency counts. When no static edges exist, "no static dependencies detected" is displayed explicitly instead of fabricating links.
- Fixed the error-page retry logic: when the index is ready but Dashboard aggregation fails, only the monitoring view reloads instead of forcing a full repository rescan; a WebSocket `ready` event can trigger Dashboard loading directly.
- Added quality-baseline fault-isolation tests and extended dedicated checks for import, status polling, index recovery, topology edges, and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-time Code Change Supervision and Code-block-level Risk Protection

- Before starting file-system watching in each isolated Git Worktree, capture a prior-content snapshot of the entire bounded worktree (not just approved paths), so unplanned path changes also show real diffs where possible; compare the before/after versions for each subsequent add, modify, and delete event.
- Added JS/TS AST and multi-language heuristic symbol-diff analysis, detecting additions, modifications, and deletions of functions, classes, methods, interfaces, types, and module-level declarations.
- Compares code-block changes against the approved plan, clearly distinguishing "planned operation", "candidate review point", "operation mismatch", and "unplanned code-block change", so a candidate point is never mistaken for an approved one.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and auto-freeze the task; any public exported-symbol deletion (even if planned) and export signature changes freeze at high risk pending caller-compatibility verification; unplanned internal function/class deletions also trigger a high-risk freeze.
- Records redacted line-level source Diff previews; the Dashboard expands the real added/deleted lines through a dedicated change-query API, so task summaries do not carry bulky diffs; full file bodies are never written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` for the console and external governance components to read real-time change records; the health check reports the new capability flag.
- Bounds the prior snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files without a baseline never fabricate symbol-deletion conclusions and are explicitly marked as insufficient baseline.
- Added 21 dedicated unit tests covering approved modifications, accidental deletion of exported functions, planned deletions, candidate review points, export signature changes, whole-file deletions, Python public-function deletions, and missing baselines.
- Note: the current watching is near-real-time observation and freezing after file-system writes; atomic prevention before the first write still requires a write-hook/tool-gateway integration with the Agent, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data, and using platform admin APIs no longer require an admin token.
- Admin API tokens are now explicitly optional: enabled only when `AUTH_MODE=token` is set.
- Model Base URLs support HTTP/HTTPS for connecting to local and intranet model services; embedding account passwords and query parameters in URLs remains forbidden.
- Removed the behavior of auto-opening the admin authentication dialog when the task list is empty.
- Kept the inter-service Token for the Agent reporting API, so open access to platform pages is not misread as external Agent reports needing no identity.

## 2.11.0 — AgentSteward Brand Upgrade and Real Data Governance

- Renamed the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes, and Git security references uniformly to AgentSteward; removed the old product identity.
- First startup no longer auto-registers the sample repository; built-in Demo projects recognized in legacy data do not enter the project list either.
- Repository registration now uses a system folder picker: the frontend previews and filters files before uploading them as a platform workspace copy; no manual server-side path entry is needed.
- Clarified that browser directory imports do not sync later file changes on the user's machine; real-time watching of the original directory requires an admin-mounted server-side workspace.
- Directory import supports up to 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately once the total limit is reached, avoiding buffering an over-limit request fully in memory first.
- Removed the extrapolated default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence can never be displayed as a perfect 100.
- The Dashboard shows a true empty state when there are no observed events; the footer connection status now reflects the event stream's actual connection state.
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
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity windows, and candidate Commits.
- Added Commit-bound feature completeness proofs linking the candidate Git Commit, contract digest, feature-profile version, Git Blob source-file fingerprints, per-case test results, and runtime differentials.
- Proof records must be linked precisely to the `proof.generated` audit event; after contract or feature-profile changes, old proofs remain as history and are explicitly invalidated — they must not continue to serve as credentials for the current version.
- Risk waivers now require per-item `findingId` confirmation; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly non-waivable.

### Runtime Contract Gates
- Feature contracts can set independent thresholds for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to report `agentsteward.outcome=success/failure` explicitly; without sufficient business-outcome evidence, the case enters manual review and is never mistaken for stable.
- Samples, candidate Commits, service, environment, evidence freshness, version identity, and latency-histogram completeness all participate in the gate.

### Audit Ledger Hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar that detects event tail deletions, ledger truncation, signature stripping, and anchor rollback.
- Once tampering is detected, verification operations do not rewrite the anchor; contract and approval write operations continue to fail-closed.
- Files and anchors are persisted with temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log tail truncation, signature stripping, and independent anchor deletion.
- Note: losing or changing the HMAC key makes already-signed ledgers unverifiable; this release provides no automatic key rotation. High-assurance deployments should host the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart Regression Governance Reliability and Idempotency Enhancements

### Additions and Optimizations
- Feature test coverage statistics exclude disabled/not-yet-implemented cases, so unverified drafts cannot inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts keep the rule-generated results.
- Bounds the per-request context size of model test drafts; overflow continues with deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting duplicate requests and mid-way recovery without duplicate registration.
- Fix suggestions accept only "strong/highly correlated" evidence; possible correlation or insufficient evidence requires manual root-cause investigation first.
- Fix tasks inherit the whitelisted verification command of the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry by evidence strength.
- Added dedicated tests for disabled-test coverage, model draft pairing, duplicate approval, evidence thresholds, and command inheritance.

### Security Boundaries
- Generated test code remains a draft awaiting review — it is never written to the repository or executed automatically.
- Any new test can be enabled only after the isolated Runner reports exact per-case passes bound to a Commit.
- Low-confidence correlation is never escalated to automated fixing; all fixes still require manual approval and pass through standard task-plan approval again.

## v2.4.0 — Smart Test Generation, Cross-Feature Regression Correlation, and Controlled Fixes

### Additions
- Added a smart regression governance workbench combining test design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Test design drafts are generated from task-affected features, affected symbols, historical test coverage gaps, and runtime differential anomalies.
- An optional OpenAI-compatible model can help refine test preconditions, steps, assertions, and code drafts; when no model is configured, structured rules generate them.
- Test design drafts require manual approval; approval only creates disabled feature-test records and a separate test-implementation task — nothing is written to the repository and generated code is never executed automatically.
- Added an explicit per-item verification entry where a trusted Runner validates disabled test drafts; only after the Runner returns the exact `testCaseId`, per-case `passed`, and the Git Commit does the platform allow manually enabling a test.
- Added cross-feature regression correlation analysis combining static feature impact, nested runtime Spans, candidate Commits, service/environment consistency, and historical per-case test failures.
- Clear regressions with high multi-evidence correlation can freeze the linked tasks and raise a severe alert requiring engineering-lead confirmation.
- Added fix-task suggestions with a manual approval flow; approval only creates a regular task plan, reusing the existing closed loop of isolated Worktrees, verification Runners, manual approval, and Git security integration.
- Added persistent storage for the engineering intelligence profile and dedicated automated tests.

### Security Boundaries
- Model-generated test code is always an unexecuted draft; the platform never writes or runs it directly.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the matching Commit.
- Cross-feature analysis outputs a "correlation level", never claiming formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require manual approval; even after approval they still pass through standard task-plan approval and the secure development flow, never auto-creating security worktrees or moving the main branch.
- Regressions with insufficient runtime correlation evidence get no root-cause guesses and no automatic high-confidence freeze.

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
