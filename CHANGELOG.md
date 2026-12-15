# Changelog

## v2.16.0 — Incremental code architecture parsing and graph workbench

- The upload API now returns a directory-level architecture preview directly after the project is persisted; the frontend immediately switches to the code parsing workbench instead of waiting for the full AST, call graph and quality baseline to complete before showing the project structure.
- Added the `GET /api/projects/:id/architecture-preview` endpoint and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies and the symbol/call graph update in stages.
- The new workbench shows the live parsing stage, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits and syntax diagnostics; parse errors are surfaced inside the workbench and do not overwrite the graph already displayed.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workbench, supporting canvas panning, zooming, fit-to-view, node selection and up/downstream neighborhood focus.
- Sources are parsed in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2-12); parsing input reuses the watcher snapshot when available instead of re-reading every file sequentially after import.
- Added a per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally evicts stale cache entries for deleted files.
- Fixed the index-stage progress value regressing when moving from AST parsing to module-dependency building; the first directory preview retains the real line counts.
- Clarified that Tree-sitter multi-language syntax parsing and SCIP semantic indexing are targets for future plugin-based integration; this release does not claim these language indexers are enabled. GitNexus is not bundled directly, to avoid bringing its PolyForm Noncommercial license into the product dependencies.
- Verification boundary: server-side syntax and static-link checks were executed; full dependency installation/production build is affected by npm install timeouts in the current environment and must be run as `npm install && npm run check && npm test && npm run build` in a standard deployment environment.

## v2.15.0 — Index persistence, background startup and incremental refresh

- Added a compressed index cache: modules, files, symbols, dependency edges and the quality baseline are persisted with gzip, and the project ID, cache structure and current workspace SHA-256 content fingerprint are verified before restore; when the cache is invalid the index is rebuilt automatically.
- Removed the blocking of the HTTP service's startup listener by full AST/quality scans of existing projects; project indexing is scheduled after the service is available, so large repositories no longer leave the service port unavailable while being indexed one by one.
- Added a global concurrency limit for cross-project indexing, defaulting to `INDEX_CONCURRENCY=2`, configurable within the 1-4 range.
- File changes mark the index as queued, and consecutive writes are coalesced with a 900ms debounce by default; if a new revision is detected while indexing is running, it automatically retries so stale results are never marked ready.
- Frontend Dashboard requests are scoped per project indexing cycle, avoiding project switches/forced retries reusing stale Promises; for already-loaded projects, the last valid monitoring view is retained during incremental indexing, with the refresh stage and progress shown at the top.
- Added tests for disk-cache restore, cache-fingerprint invalidation, automatic incremental rebuild and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (temporary Chokidar/Diff test adapters are used in the current constrained test environment); `npm run build` could not run because Vite is missing from the environment, and real OS file watching plus full browser E2E still need to be verified in a deployment environment with the project dependencies installed.

## v2.14.0 — Code import, index state machine and end-to-end hardening of real module topology

- Modeled project code indexing explicitly as the `idle → queued → indexing → ready/failed` state machine; added stage, progress, file count, module count, symbol count, dependency-edge count and recoverable error information, exposed as real state via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry point; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and failures show the specific server-side reason.
- Upload/registration background bootstrap no longer determines index success by calling the full Dashboard aggregation, so failures in Git, the governance panel or other side modules are no longer misreported as code-index failures.
- Safety-governance metadata initialization is downgraded to a non-blocking side capability; its failure neither makes the already-persisted project import API return failure nor blocks the core code index and live monitoring page.
- When the quality-baseline scan fails, the real file inventory, code symbols and module topology are retained, and the quality area separately shows the unavailability reason; AST parse errors in a single source file degrade automatically to heuristic parsing so one anomaly does not make the whole repository unopenable.
- Optimized path lookups and edge deduplication in topology building, eliminating repeated linear searches; the topology graph directly draws the module-dependency edges produced by the index and shows the real dependency count. When no static edges exist, it explicitly shows "no static dependencies recognized" instead of fabricating connections.
- Fixed the error-page retry logic: when the index is ready but Dashboard aggregation failed, only the monitoring view is reloaded instead of forcing a full repository rescan; a WebSocket `ready` event can trigger Dashboard loading directly.
- Added quality-baseline fault-isolation tests and extended specialized checks for import, status polling, index recovery, topology edges and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Live code-change supervision and code-block-level risk protection

- Before starting file-system watching on each isolated Git Worktree, capture a prior-content snapshot of the entire bounded worktree (not just the approved paths), so unplanned path changes also show a real Diff as far as possible; each subsequent add, modify and delete event is compared between its before/after versions.
- Added JS/TS AST and multi-language heuristic symbol-diff analysis that identifies added, modified and deleted functions, classes, methods, interfaces, types and module-level declarations.
- Code-block changes are cross-checked against the approval plan and explicitly classified as "planned operation", "candidate review point", "operation mismatch" and "unplanned code-block change", so candidate points are never mistaken for already-approved ones.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and freeze the task automatically; any public exported-symbol deletion (even a planned one) and any export-signature change freeze as high risk pending caller-compatibility verification; unplanned deletions of internal functions/classes also trigger a high-risk freeze.
- Record redacted line-level Diff previews of source code; the Dashboard expands the real added/deleted lines through a dedicated change-query API, so task overviews do not carry bulky Diffs; full file bodies are never written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` for the console and external governance components to read live change records; the health check reports the new capability flag.
- Bounded the prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); files that are binary or lack a baseline never fabricate symbol-deletion conclusions and are explicitly flagged as baseline-insufficient.
- Added 21 targeted unit tests covering edge cases such as approved modifications, accidental deletion of exported functions, planned deletions, candidate review points, export-signature changes, whole-file deletions, deletion of Python public functions and missing baselines.
- Note: the current watching is near-real-time observation and freezing after file-system writes; atomic pre-write blocking would still require an Agent write Hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data and using the platform management API no longer require an admin token.
- The management API token is now explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- The model Base URL supports HTTP/HTTPS for connecting to local and intranet model services; embedding account credentials or query parameters in the URL remains forbidden.
- Removed the behavior of automatically popping up the admin auth window when the task list is empty.
- Kept the inter-service Token on the Agent report API, so the platform's login-free pages are not misread as external Agent reporting needing no identity.

## 2.11.0 — AgentSteward brand upgrade and truthful data governance

- Renamed the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes and Git security references uniformly to AgentSteward; removed the old product identity.
- First startup no longer auto-registers a sample repository; built-in Demo projects detected in old data do not enter the project list either.
- Repository registration now uses a system folder picker; the frontend previews and filters the files before uploading them as a copy into the platform workspace, with no need to manually enter a server-side path.
- Clarified that browser directory import does not sync subsequent file changes on the user's machine; live watching of the original directory requires an admin to mount a server-side workspace.
- Directory import supports at most 2,500 files, 2 MiB per file and 100 MiB total; server-side streaming storage rejects immediately once the total limit is reached, instead of first buffering the oversized request entirely in memory.
- Removed the derived default health score for no-data scenarios; shows N/A when there is no feature/quality evidence, and missing evidence is never presented as a perfect score.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the actual event-stream connection state.
- Added regression tests verifying that sample projects are not auto-registered, Dashboard metrics come from the current repository, and the health score is not computed when there is no evidence.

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

## 2.7.0 — Feature integrity proofs, runtime contract gates and signed audit anchors

### Feature integrity proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/services, evidence validity periods and candidate Commits.
- Added Commit-bound feature integrity proofs linking the candidate Git Commit, contract digest, feature-profile version, Git Blob source-file fingerprints, per-case test results and runtime differentials.
- Proof records must be exactly associated with the `proof.generated` audit event; after a contract or feature-profile change, old proofs are retained as history and explicitly invalidated, and must not continue to serve as credentials for the current version.
- Risk waivers now require per-item confirmation by `findingId`; test failures, runtime regressions, Commit mismatches, stale evidence and incomplete source fingerprints are explicitly non-waivable.

### Runtime contract gates
- Feature contracts can independently set thresholds for Span error-rate increase, P95 latency increase and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; when sufficient business-outcome evidence is missing, the case enters manual review instead of being misclassified as stable.
- Sample, candidate Commit, service, environment, evidence freshness, version identity and latency-histogram integrity all participate in the gate.

### Audit-ledger hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-head anchor sidecar that detects tail-event deletion, ledger truncation, signature stripping and anchor rollback.
- After tampering is detected, verification operations do not rewrite anchors; contract and approval write operations continue to fail closed.
- Files and anchors are persisted with temp files, fsync, tightened permissions and atomic rename.

### Verification
- Added tests for runtime-threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log-tail truncation, signature stripping and independent-anchor deletion.
- Note: a lost or changed HMAC key makes signed ledgers unverifiable; this release does not provide automatic key rotation. High-assurance deployments should host the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart regression governance reliability and idempotency enhancements

### Additions and improvements
- Feature test-coverage statistics exclude disabled/not-yet-implemented cases, so unverified drafts no longer inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts retain the rule-generated result.
- Bounded the context size of a single model test-draft generation; anything beyond the limit continues with deterministic rule-based drafts.
- Test-draft approval uses stable test-case IDs, supporting duplicate requests and mid-way recovery without duplicate registration.
- Fix suggestions only accept "strong/highly related" evidence; for possible or insufficient evidence, manual root-cause investigation is required first.
- Fix tasks inherit the allowlisted verification commands of the affected features' enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task instead of creating duplicate task plans.
- The Dashboard shows the verification command used by the fix task and gates the suggestion entry on evidence strength.
- Added targeted tests for disabled-test coverage, model-draft pairing, duplicate approvals, evidence thresholds and command inheritance.

### Security boundaries
- Generated test code remains a draft awaiting review: it is never written to the repository or executed automatically.
- Any new test still requires precise per-case passes in an isolated Runner and Commit binding before it can be enabled.
- Low-confidence associations are never escalated into automatic fixes; all fixes still require human approval and must pass the standard task-plan approval again.

## v2.4.0 — Intelligent test generation, cross-feature regression correlation and controlled fixes

### Additions
- Added a smart regression-governance workbench integrating test-design drafts, cross-feature anomaly-correlation analysis and fix-task suggestions.
- Test-design drafts are generated from task-affected features, affected symbols, historical case-coverage gaps and runtime differential anomalies.
- An optional OpenAI-compatible model can assist in refining test preconditions, steps, assertions and code drafts; without a configured model, structured rule-based generation is used.
- Test-design drafts require human approval; approval only creates disabled feature-test records and separate test-implementation tasks, and never writes to the repository or executes generated code automatically.
- Added an explicit per-item verification entry point where the trusted Runner validates disabled test drafts; the platform only allows manual test enablement after the Runner returns the exact `testCaseId`, per-case `passed` status and Git Commit.
- Added cross-feature regression-correlation analysis combining static feature impact, runtime nested Spans, candidate Commits, service/environment consistency and historical per-case test failures.
- Clear regressions highly correlated across multiple evidence sources can freeze the related tasks and raise a severe alert requiring engineering-owner confirmation.
- Added fix-task suggestions with a human approval flow; approval only creates a regular task plan and reuses the existing closed loop of isolated Worktrees, verification Runner, human approval and Git security integration.
- Added persistent storage for engineering intelligence profiles and dedicated automated tests.

### Security boundaries
- Model-generated test code is always an unexecuted draft and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without precise per-case results and the corresponding Commit.
- Cross-feature analysis outputs "correlation degree", not a formal causal proof; low-evidence situations explicitly show insufficient evidence.
- Fix suggestions require human approval; after approval they still pass the standard task-plan approval and secure-development flows, and never auto-create secure worktrees or move the main branch.
- Regressions without sufficient runtime-correlation evidence are not root-caused by guessing, and no high-confidence freeze is triggered automatically.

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
