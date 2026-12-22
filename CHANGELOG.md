## v2.22.0 Architecture-Linked Workbench

The global graph remains persistently displayed. Use the top dropdown or the navigation bar to switch associated views; tools, directories, related files, and source code open on the right side and expand below on narrow screens. After drilling down by clicking a node, click the tool tab to return. Details can be collapsed; press Esc to exit fullscreen. Switching features preserves the graph coordinates; the canvas may re-fit on size changes, project switches, and topology additions/removals.

Orange marks indexed files matched by explicit paths in the current tool's records, with counts deduplicated by path. The "Current directory only" toggle narrows the scope. Hovering over arrows highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; a missing marker must not be interpreted as no risk. Feature views are linked based on task, event, scan, and runtime evidence; integration and policy configuration still happen in modal dialogs. Quality risk items can jump to source lines, with line numbers based on the most recent scan.

## v2.21.0 Global Module Graph

By default, directed dependencies are aggregated by top-level directory, with root-directory files grouped independently. When only one group exists, it is entered automatically on first load. Click a directory to drill down level by level; the current level shows only intra-directory relationships. Click a file to trace cross-directory direct dependencies. Use the path button to go back, or search nodes in the current level. Hovering shows the full name plus in/out relationships: gold for incoming edges, cyan for outgoing edges. The default clear view prioritizes legible font sizes; nodes beyond the canvas can be viewed by panning, searching, or fitting the whole graph. Press Esc to exit fullscreen. The original index-module metrics continue to be counted on the backend module basis and may differ from the group count at each level.

## v2.20.0 Upload on Folder Confirmation

The home page and the new-project dialog use the same flow. After the system picker confirms the folder, files are automatically filtered and uploaded; failed uploads can be retried. The progress page marks the transfer and indexing phases separately: 100% upload means the request body has been fully transferred, after which the server builds the manifest, parses symbols, and generates the dependency and quality baselines. The parsing percentage uses per-phase weights, and the call analysis shows the number of JS/TS files processed.

The server merges creation operations by directory and writes files with up to 12 concurrent workers. The first index reuses the freshly written file manifest; later rescans still check the file system. The event loop is yielded periodically during parsing.

## v2.19.0 Code Architecture Home

On first entry, select a project directory on the canvas and click "Upload and Generate Architecture Graph" after confirming the filtered results. Uploading to the current server automatically builds the index; the directory preview appears first, then dependencies update. The browser only stores the most recently opened project ID to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synced automatically.

After clicking a module, select files from the right side to view direct dependencies and dependent files. Arrows point from the referencer to the target; click a node to keep tracing. Each page shows up to 20 related files. Relationships come from the static index; dynamically loaded files and unresolvable aliases may be missing. Per-project limits: 2,500 filtered files, 100 MB total, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, and npm start. Default port: 4174. For production, configure access control, a project-directory allowlist, a fixed token, and a persistent data directory first.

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

- The upload API now returns a directory-level architecture preview directly after the project is persisted; the front end switches to the code parsing workbench immediately instead of waiting for the full AST, call graph, and quality baseline before showing the project structure.
- Added `GET /api/projects/:id/architecture-preview` and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and symbol/call graphs update in phases.
- The new workbench shows the live parsing phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits, and syntax diagnostics; parse errors surface inside the workbench and never overwrite the already-rendered graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the graph renderer for the first architecture workbench, supporting canvas panning, zooming, fit-to-view, node selection, and upstream/downstream neighborhood focus.
- Parse source code in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, range 2–12); parsing input reuses the watcher snapshot first to avoid re-reading every file sequentially after import.
- Added a per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally evicts stale cache entries for files that were deleted.
- Fixed the progress regression when the indexing phase transitions from AST parsing to module dependency building; the first directory preview keeps the real line counts.
- Explicitly positioned Tree-sitter multi-language syntax parsing and SCIP semantic indexing as future pluggable integrations; this release does not claim these language indexers are enabled. GitNexus is not bundled directly, keeping its PolyForm Noncommercial license out of product dependencies.
- Verification boundary: server-side syntax and static-chain checks ran; full dependency installation/production build was affected by npm install timeouts in the current environment, so `npm install && npm run check && npm test && npm run build` must be run in a standard deployment environment.

## v2.15.0 — Index Persistence, Background Startup, and Incremental Refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and quality baselines are persisted with gzip; project ID, cache structure, and the current workspace SHA-256 content fingerprint are validated before recovery, with automatic re-indexing on cache invalidation.
- Removed the blocking of HTTP server startup/listening by full AST/quality scans of existing projects; project indexing is scheduled only after the service is available, avoiding long-unavailable service ports caused by synchronously indexing large repositories one by one.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable within the 1–4 range.
- Marks the index as queued after file changes and debounces consecutive writes by 900 ms by default; automatically retries when a new revision is detected while indexing is running, avoiding stale results being marked ready.
- Front-end Dashboard requests are isolated per project indexing cycle, preventing stale Promises from being reused on project switch/forced retry; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh phase and progress shown at the top.
- Added tests for disk cache recovery, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passed; `npm test` passed 190 tests (the current restricted test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because Vite is missing from the environment, so real OS file watching and full browser-side E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — Code Import, Index State Machine, and End-to-End Hardening of Real Module Topology

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency edge count, and recoverable error info, exposed as real state via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry point; front-end polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and specific server-side reasons are shown on index failure.
- Upload/registration background bootstrapping no longer determines index success by calling the full Dashboard aggregate, so failures in Git, governance panels, or other auxiliary modules cannot be misreported as code index failures.
- Security-governance metadata initialization is degraded to a non-blocking auxiliary capability; its failure neither makes the persisted project import API return failure nor blocks the core code index and real-time monitoring pages.
- When the quality baseline scan fails, the real file manifest, code symbols, and module topology are retained, with the quality section showing only its own unavailability reason; an AST parse failure in a single source file automatically degrades to heuristic parsing so one anomaly cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology building, removing repeated linear scans; the topology graph draws the module dependency edges produced by the index directly and shows the real number of dependencies. When no static edges exist, it explicitly shows "No static dependencies recognized" instead of fabricating links.
- Fixed the error-page retry logic: when the index is ready but the Dashboard aggregation fails, only the monitoring view is reloaded, without forcing a full repository rescan; the WebSocket `ready` event can trigger the Dashboard load directly.
- Added quality-baseline fault-isolation tests and expanded targeted checks for import, status polling, index recovery, topology edges, and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-Time Code Change Supervision with Code-Block-Level Risk Protection

- Before starting file-system watching in each isolated Git worktree, capture a prior file-content snapshot of the entire bounded worktree (not limited to approved paths), so unplanned path changes also show real diffs where possible; compare before/after versions for each subsequent add, modify, and delete event.
- Added JS/TS AST plus multi-language heuristic symbol diff analysis that identifies added, modified, and deleted functions, classes, methods, interfaces, types, and module-level declarations.
- Compare code-block changes against the approved plan, clearly distinguishing "planned operations," "candidate review points," "operation mismatches," and "unplanned code-block changes," so candidate points are never mistaken for already-approved ones.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and freeze the task automatically; any public exported-symbol deletion (even if planned) and any export signature change freeze at high risk pending caller compatibility review; unplanned internal function/class deletions also trigger high-risk freezes.
- Record redacted line-level source diff previews; the Dashboard expands real added/deleted lines via a dedicated change-query API, and task overviews do not carry bulky diffs; full file bodies are never written to the audit ledger, and no diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` so the console and external governance components can read real-time change records; health checks report capability flags for the new feature.
- Bounded prior-snapshot size (2 MiB per file, 64 MiB total, up to 2,500 files); binary files or files with missing baselines never fabricate symbol-deletion conclusions and are explicitly marked as having insufficient baselines.
- Added 21 targeted unit tests covering approved modifications, accidentally deleted exported functions, planned deletions, candidate review points, export signature changes, whole-file deletions, Python public function deletions, and missing-baseline edge cases.
- Note: the current watching provides near-real-time observation and freezing after file-system writes; atomic blocking before the first write still requires Agent write-hook/tool-gateway integration, and post-write watching must not be presented as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data, and using platform management APIs no longer require an admin token.
- The management API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- The model Base URL supports HTTP/HTTPS, making it easy to connect to local and intranet model services; embedding account credentials or query parameters in the URL remains forbidden.
- Removed the behavior of automatically popping up the admin authentication dialog when the task list is empty.
- Kept the inter-service token for the Agent reporting API, so the login-free platform pages are not mistaken for external Agent reporting requiring no identity.

## 2.11.0 — AgentSteward Brand Upgrade and Truthful Data Governance

- Renamed the product, package name, Docker services/containers, SDK examples, API identifiers, event attributes, and Git security references uniformly to AgentSteward; removed the old product branding.
- No longer auto-registers the sample repository on first startup; built-in Demo projects recognized in legacy data do not appear in the project list either.
- Repository registration now uses the system folder picker: the front end previews and filters files, then uploads them as a workspace copy in the platform; no manual server-side path entry is needed.
- Made explicit that browser directory imports do not sync later file changes on the user's machine; real-time watching of the original directory requires an admin-mounted server-side workspace.
- Directory imports support up to 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately once the total limit is reached, avoiding buffering the whole oversized request in memory first.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no functional/quality evidence, and missing evidence must not be presented as a score of 100.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the actual event-stream connection state.
- Added regression tests verifying that sample projects are not auto-registered, Dashboard metrics come from the current repository, and the health index is not computed without evidence.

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

## 2.7.0 — Feature Integrity Proofs, Runtime Contract Gates, and Signed Audit Anchors

### Feature Integrity Proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environments/services, evidence validity periods, and candidate Commits.
- Added Commit-bound feature integrity proofs associating the candidate Git Commit, contract digest, feature-profile version, Git Blob source-file fingerprints, per-case test results, and runtime differentials.
- Proof records must be exactly associated with the `proof.generated` audit event; after a contract or feature-profile change, old proofs are kept as history and explicitly invalidated, and must not continue to serve as credentials for the current version.
- Risk waivers now require per-`findingId` confirmation; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly non-waivable.

### Runtime Contract Gates
- Feature contracts can set thresholds independently for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to report `agentsteward.outcome=success/failure` explicitly; when sufficient business-outcome evidence is missing, the case goes to manual review and is never mistaken for stable.
- Samples, candidate Commits, services, environments, evidence freshness, version identity, and latency-histogram completeness all participate in the gating.

### Audit Ledger Hardening
- Audit events support per-entry HMAC-SHA256 signing via `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar that detects event-tail deletion, ledger truncation, signature stripping, and anchor rollback.
- Validation operations do not rewrite anchors after tampering is detected; contract and approval writes remain fail-closed.
- Files and anchors are persisted via temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log-tail truncation, signature stripping, and standalone anchor deletion.
- Note: losing or changing the HMAC key makes signed ledgers unverifiable; this release does not provide automatic key rotation. High-assurance deployments should store the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart Regression Governance Reliability and Idempotency Enhancements

### Additions and Optimizations
- Feature test coverage statistics exclude disabled/pending cases, so unverified drafts cannot inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts keep the rule-generated results.
- Limits the context size of a single model-generated test draft; anything beyond the limit falls back to deterministic rule-based drafts.
- Test draft approval uses stable test-case IDs, supporting repeated requests and mid-way recovery without duplicate registration.
- Fix suggestions accept only "strong/highly correlated" evidence; possible correlation or insufficient evidence requires manual root-cause investigation first.
- Fix tasks inherit the allowlisted verification command of the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, preventing duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry point by evidence strength.
- Added targeted tests for disabled-test coverage, model draft pairing, duplicate approval, evidence thresholds, and command inheritance.

### Security Boundaries
- Generated test code remains a draft awaiting review; it is not written to the repository or executed automatically.
- Any new test still requires an isolated Runner to pass precisely per test case and to be bound to a Commit before it can be enabled.
- Low-confidence correlations are never escalated into automatic fixes; all fixes still require manual approval and must pass the standard task-plan approval again.

## v2.4.0 — Intelligent Test Generation, Cross-Feature Regression Correlation, and Controlled Fixes

### Additions
- Added a smart regression governance workbench integrating test-design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Generates test-design drafts from task-affected features, affected symbols, historical case-coverage gaps, and runtime differential anomalies.
- Supports an optional OpenAI-compatible model to help refine test preconditions, steps, assertions, and code drafts; when no model is configured, structured rules are used for generation.
- Test-design drafts must be manually approved; approval only creates disabled feature-test records and a separate test-implementation task, and never writes to the repository or executes generated code automatically.
- Added an explicit single-item verification entry point for trusted Runners to validate disabled test drafts; the platform allows manual test enablement only after the Runner returns the exact `testCaseId`, per-case `passed`, and Git Commit.
- Added cross-feature regression correlation analysis combining static feature impact, runtime nested spans, candidate Commits, service/environment consistency, and historical per-case test failures.
- For clear regressions highly correlated across multiple evidence sources, the related tasks can be frozen with a severe alert generated, requiring confirmation from the engineering lead.
- Added fix-task suggestions with a manual approval flow; approval only creates a regular task plan, reusing the existing closed loop of isolated Worktree, verification Runner, manual approval, and Git security integration.
- Added persistent storage for engineering intelligence profiles and targeted automated tests.

### Security Boundaries
- Model-generated test code is always an unexecuted draft: it is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the corresponding Commit.
- Cross-feature analysis outputs "correlation strength" and never claims formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require manual approval and, once approved, still must pass standard task-plan approval and the secure development process; no safe worktree is created or main branch moved automatically.
- For regressions with insufficient runtime correlation evidence, no root cause is guessed and no high-confidence freeze is triggered automatically.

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
