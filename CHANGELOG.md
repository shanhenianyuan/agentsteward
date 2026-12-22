## v2.25.0 Feature Topology

Browsing is feature-first by default. Registered features are mapped by file and symbol paths; candidate responsibilities for the rest are inferred from built-in domain vocabularies, directories, file names, and symbols. Code that matches nothing is grouped separately. Inferred responsibilities are for navigation only. Business definitions and tests can be maintained in the feature list. Select a center feature to view its upstream and downstream; click an edge to view up to 20 examples per type; click an implementation entry to open the script and call graph. The top-left corner switches to the directory view.

Feature relationships show registered dependencies first, then static calls and import dependencies. Shared files are not auto-attributed. Cross-file calls take the first 8,000 entries, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from index files, definition counts, acceptance criteria, enabled registered test cases, and per-case results from the most recent 200 runs; tests may come from older versions. Unregistered tests do not mean there are no actual tests. Candidate features require manual confirmation; no business completion percentage is inferred.
## v2.24.0 Single-Canvas Architecture Navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Click a module, directory, file, or symbol to expand layer by layer within the current canvas. The original global graph stays in the bottom-left corner: hover to zoom, click a node to switch modules, and click the title to return to the global view. The overview can be hidden. The breadcrumbs at the top support navigation. Source code, monitoring, and task content open in a bottom overlay; press Esc to collapse it, and select features from the top right. The view may re-fit when the viewport size or the topology changes. This section supersedes the older two-column description.

## v2.23.0 Layer-by-Layer Graph Drill-Down

Cytoscape.js keeps a resident global graph, and Dagre computes the directed layout of drilled-down layers. Click a global node to enter the directory view, then click subdirectories, files, and symbols in turn. Gray dashed edges represent containment, cyan solid edges represent dependencies, and gold solid edges represent static calls or constructions. Directory relationships count only direct dependencies between the child nodes of that layer; opening a file can trace across directories. Click a cross-file symbol to jump to its definition file, and click the current symbol to view the source definition line. The layer above supports file-jump fallback, and path buttons return directly to ancestor directories.

Each page shows at most 6 neighbors, connecting only nodes visible on the current page. Search covers all nodes in the current layer; paging and filtering change the visible edges. The symbol view reads by project, index fingerprint, and file, returning at most 4,000 associated calls; the TypeScript compiler analyzes at most 1,200 candidate files for JS/TS. Dynamic dispatch, reflection, and unresolved targets may be missing. Languages without call evidence can still show existing symbols and file dependencies.

## v2.22.0 Architecture-Linked Workbench

The global graph stays visible. Switch linked views from the top dropdown or navigation bar; tools, directories, linked files, and source code open on the right and expand below on narrow screens. After drilling down by clicking a node, click the tool label to return. Details can be collapsed, and fullscreen exits with Esc. Graph coordinates are kept when switching features; the canvas may re-fit on size changes, project switches, and topology additions or removals.

Orange marks index files matched by explicit paths in the current tool's records, counted deduplicated by path. The "Current directory only" toggle narrows the scope. Hovering an arrow highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; the absence of a marker must not be read as no risk. The feature view is driven by task, event, scan, and run evidence; integrations and policy configuration still happen in dialogs. Quality risk items can jump to source lines, with line numbers based on the most recent scan.

## v2.21.0 Global Module Graph

By default, directed dependencies are aggregated by top-level directory, with root-directory files grouped separately. When only one group exists, it is entered automatically on first load. Click a directory to drill down layer by layer; the current layer shows only relationships inside that directory. Click a file to trace direct cross-directory dependencies. Use the path buttons to go back, or search nodes in the current layer. Hovering shows the full name and in/out relationships: gold for incoming edges, cyan for outgoing. The default clear view prioritizes font size; nodes beyond the canvas can be reached by panning, searching, or fitting the whole graph. Fullscreen exits with Esc. The original index module metrics continue to be computed by the backend module scope and may differ from the per-layer group counts.

## v2.20.0 Folder Confirmation Then Upload

The home page and the new-project dialog use the same flow. After the system picker confirms, files are filtered and uploaded automatically; failed uploads can be retried. The progress page labels the transfer and indexing stages separately; 100% upload means the request body has finished transferring, after which the server builds the manifest, parses symbols, and generates dependencies and quality baselines. The parse percentage uses stage weights, and call analysis shows how many JS/TS files were processed.

The server merges creation operations by directory, writing files with up to 12 concurrent workers. The first indexing run reuses the just-written file manifest; later rescans still check the file system. The event loop is yielded periodically during parsing.

## v2.19.0 Code Architecture Home

On first entry, select a project directory on the canvas; after confirming the filtered results, click "Upload and generate architecture diagram". Uploading to the current server starts indexing automatically, showing the directory preview first and updating dependencies afterward. The browser only keeps the most recently opened project ID to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synced automatically.

After clicking a module, choose a file from the right to view its direct dependencies and the files that depend on it. Arrows point from the referrer to the target; click a node to keep tracing. Up to 20 linked files per page. Relationships come from the static index; dynamic loading and unresolvable aliases may be missing. A single project is limited to 2,500 filtered files, 100 MB, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. Default port 4174. In production, configure access control, a project directory allowlist, a fixed token, and a persistent data directory first.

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

- The upload API returns a directory-level architecture preview right after the project is persisted; the frontend switches to the code-parsing workbench immediately instead of waiting for the full AST, call graph, and quality baseline to finish before showing the project structure.
- Added the `GET /api/projects/:id/architecture-preview` endpoint and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and symbol/call graphs update in stages.
- The new workbench shows real-time parsing stages, percentages, file counts, module counts, line counts, symbol counts, AST coverage, cache hits, and syntax diagnostics; parse errors appear inside the workbench without covering the already-displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workbench, supporting canvas pan, zoom, fit-to-graph, node selection, and upstream/downstream neighbor focus.
- Parsed source code in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2-12); parsing input reuses the watcher snapshot first, avoiding repeated sequential file reads after an import.
- Added a per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally removes stale cache entries for deleted files.
- Fixed the numeric regression in index-stage progress when moving from AST parsing to module-dependency construction; the first directory preview keeps true line counts.
- Clarified that Tree-sitter multi-language syntax parsing and SCIP semantic indexing are targets for later plugin-based integration; this version does not claim to have enabled those language indexers. GitNexus is not bundled directly, keeping its PolyForm Noncommercial license out of the product's dependencies.
- Verification boundary: server-side syntax and static-link checks were executed; full dependency installation/production build was affected by npm install timeouts in the current environment and must be run in a standard deployment environment: `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index Persistence, Background Startup, and Incremental Refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and quality baselines are persisted with gzip, validating the project ID, cache structure, and the current workspace's SHA-256 content fingerprint before restore; a stale cache triggers automatic re-indexing.
- Removed the blocking of the HTTP service startup listen by full AST/quality rescans of existing projects; project indexing is scheduled after the service is available, so large repositories no longer hold the service port hostage with one-by-one synchronous indexing.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable within 1-4.
- After a file change, the index is marked queued and consecutive writes are coalesced with a 900ms debounce by default; when a new revision is detected while indexing runs, it retries automatically instead of marking stale results ready.
- Frontend Dashboard requests are isolated by project index cycle, preventing stale Promises from being reused on project switch or forced retry; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh stage and progress shown at the top.
- Added tests for disk-cache restore, cache-fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current restricted test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because the environment lacks Vite; real OS file watching and full browser E2E still need to be verified in a deployment environment with project dependencies installed.

## v2.14.0 — Code Import, Index State Machine, and Real Module Topology End-to-End Hardening

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine, adding stage, progress, file count, module count, symbol count, dependency-edge count, and recoverable error information, exposed as real status through `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after indexing is `ready`, and failures show the server-side reason.
- Upload/registration background bootstrap no longer decides indexing success by calling the full Dashboard aggregation, so a failure in Git, the governance panel, or another side module is no longer misreported as a code-indexing failure.
- Safety-governance metadata initialization is downgraded to a non-blocking side capability; its failure no longer makes the already-persisted project import API fail, nor does it block the core code index and real-time monitoring pages.
- When the quality-baseline scan fails, the real file manifest, code symbols, and module topology are kept, and the quality area shows its own unavailable reason; a single source file's AST parse anomaly falls back to heuristic parsing automatically, so one anomaly cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology construction, eliminating repeated linear searches; the topology graph draws the index-generated module dependency edges directly and shows real dependency counts. With no static edges, it explicitly shows "No static dependencies recognized" instead of fabricating edges.
- Fixed error-page retry logic: when indexing is ready but Dashboard aggregation fails, only the monitoring view is reloaded without forcing a full repository rescan; a WebSocket `ready` event can trigger a Dashboard load directly.
- Added quality-baseline fault-isolation tests and extended dedicated checks for import, status polling, index recovery, topology edges, and UI retry.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-Time Code Change Supervision and Code-Block-Level Risk Protection

- Before the filesystem watcher starts in each isolated Git Worktree, capture a prior-content snapshot of the entire bounded worktree (not limited to approved paths), so unplanned path changes also show real diffs as far as possible; for each subsequent create, modify, and delete event, compare the before and after versions.
- Added JS/TS AST and multi-language heuristic symbol diff analysis that identifies added, modified, and deleted functions, classes, methods, interfaces, types, and module-level declarations.
- Compare code-block changes against the approval plan, explicitly distinguishing "planned operations", "candidate review points", "operation mismatches", and "unplanned code-block changes", so candidate points are not mistaken for already approved.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and auto-freeze the task; any public exported-symbol deletion (even if planned) and any export-signature change freezes at high risk pending caller compatibility verification; unplanned internal function/class deletions also trigger a high-risk freeze.
- Record redacted line-level source Diff previews; the Dashboard expands real added/deleted lines through a dedicated change-query API, and the task overview does not repeatedly carry bulky diffs; full file bodies are never written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` so the console and external governance components can read real-time change records; the health check reports the new capability flag.
- Bounded the prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary or baseline-missing files do not fabricate symbol-deletion conclusions and are explicitly marked as having insufficient baseline.
- Added 21 dedicated unit tests covering approved modifications, accidentally deleted export functions, planned deletions, candidate review points, export-signature changes, whole-file deletions, Python public-function deletions, and missing baselines.
- Note: the current watching is near-real-time observation and freezing after filesystem writes; atomic blocking before the first write still requires Agent write Hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- The Dashboard is open by default: browsing pages, reading project data, and using platform admin APIs no longer require an admin token.
- The admin API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- The model Base URL supports HTTP/HTTPS for connecting to local and intranet model services; embedding account passwords and query parameters in the URL remains forbidden.
- Removed the behavior of automatically popping up the admin authentication window when the task list is empty.
- Kept the inter-service Token for Agent reporting endpoints, so the login-free platform pages are not misread as meaning external Agent reporting needs no identity.

## 2.11.0 — AgentSteward Brand Upgrade and Real Data Governance

- Renamed the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes, and Git security references uniformly to AgentSteward; removed the old product identity.
- First startup no longer auto-registers an example repository; built-in Demo projects recognized in old data do not enter the project list either.
- Registering a codebase now uses a system folder picker; the frontend previews and filters files, then uploads them as a platform workspace copy; no manual server-path input is needed.
- Made explicit that browser directory imports do not sync later file changes on the user's computer; real-time watching of the original directory requires the administrator to mount a server-side workspace.
- Directory import supports at most 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately when the total limit is reached, instead of first buffering the whole over-limit request in memory.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence must not be presented as a score of 100.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the event stream's actual connection state.
- Added regression tests verifying that no example project is auto-registered, Dashboard metrics come from the current repository, and no health index is computed without evidence.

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
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/services, evidence validity, and candidate Commits.
- Added Commit-bound feature completeness proofs associating candidate Git Commits, contract digests, feature-profile versions, Git Blob source-file fingerprints, per-case test results, and runtime diffs.
- Proof records must be precisely associated with the `proof.generated` audit event; when a contract or feature profile changes, old proofs remain as history and are explicitly invalidated, and must not continue to serve as credentials for the current version.
- Risk waivers are now confirmed per `findingId`; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly non-waivable.

### Runtime Contract Gates
- Feature contracts can set thresholds independently for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; with insufficient business-outcome evidence, the state enters manual review and is not mistaken for stable.
- Samples, candidate Commits, services, environments, evidence freshness, version identity, and latency histogram completeness all participate in the gates.

### Audit Ledger Hardening
- Audit events support per-entry HMAC-SHA256 signing via `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar that detects event-tail deletion, ledger truncation, signature stripping, and anchor rollback.
- Once tampering is found, verification operations do not rewrite anchors; contract and approval write operations continue to fail closed.
- Files and anchors are persisted with temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log-tail truncation, signature stripping, and independent-anchor deletion.
- Note: losing or changing the HMAC key makes signed ledgers unverifiable; this version provides no automatic key rotation. High-grade deployments should host the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart Regression Governance Reliability and Idempotency Enhancements

### Additions and Optimizations
- Feature-test coverage statistics exclude disabled/pending cases, so unverified drafts do not inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts keep the rule-generated results.
- Bounded the context size of a single model test draft; the excess continues to use deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting repeated requests and mid-flight resumption without duplicate registration.
- Fix suggestions accept only "fairly strong/highly correlated" evidence; when the correlation is only possible or the evidence is insufficient, manual root-cause investigation is required first.
- Fix tasks inherit the whitelisted verification command of the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry by evidence strength.
- Added dedicated tests for disabled-test coverage, model-draft pairing, duplicate approval, evidence thresholds, and command inheritance.

### Security Boundaries
- Generated test code remains a pending-review draft; it is not auto-written to the repository and not auto-executed.
- Any new test can be enabled only after passing the isolated Runner's precise per-case checks and Commit binding.
- Low-confidence associations are not escalated to auto-fixes; all fixes still require manual approval and must re-pass standard task-plan approval.

## v2.4.0 — Smart Test Generation, Cross-Feature Regression Correlation, and Controlled Fixes

### Additions
- Added a smart regression governance workbench integrating test design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Test design drafts are generated from features affected by the task, affected symbols, historical case-coverage gaps, and runtime diff anomalies.
- An optional OpenAI-compatible model can help refine test preconditions, steps, assertions, and code drafts; without a configured model, structured rules generate them.
- Test design drafts require manual approval; approval only creates disabled feature-test records and a separate test-implementation task, never auto-writing to the repository or executing generated code.
- Added an explicit per-item verification entry in the trusted Runner for disabled test drafts; only after the Runner returns the exact `testCaseId`, per-case `passed`, and a Git Commit does the platform allow the test to be enabled manually.
- Added cross-feature regression correlation analysis combining static feature impact, runtime nested Spans, candidate Commits, service/environment consistency, and historical per-case test failures.
- For clear regressions highly correlated across multiple evidence, the associated task can be frozen and a high-severity alert generated, requiring confirmation from the engineering lead.
- Added fix-task suggestions with a manual approval flow; approval only creates a regular task plan, reusing the existing closed loop of isolated Worktree, verification Runner, manual approval, and Git security integration.
- Added persistent storage of the engineering profile and dedicated automated tests.

### Security Boundaries
- Model-generated test code is always an unexecuted draft and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without precise per-case results and the corresponding Commit.
- Cross-feature analysis outputs "correlation strength", not formal causal proof; low-evidence cases clearly show insufficient evidence.
- Fix suggestions require manual approval; after approval they still pass through standard task-plan approval and the secure development flow, and never auto-create security worktrees or move the main branch.
- Regressions with insufficient runtime correlation evidence get no root-cause guess and no automatic high-confidence freeze.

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
