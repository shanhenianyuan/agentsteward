## v2.23.0 — Layer-by-layer graph drill-down

Cytoscape.js keeps a resident global graph, and Dagre computes the directed layout of the drill-down layer. Clicking a global node enters the directory graph; successively click subdirectories, files, and symbols. Gray dashed lines represent containment, cyan solid lines represent dependencies, and gold solid lines represent static calls or construction. Directory relationships only count direct dependencies among the child nodes of that layer; opening a file allows cross-directory tracing. Click a cross-file symbol to enter its definition file, and click the current symbol to view the source definition line. The upper layer supports file-jump fallback, and the path buttons return directly to ancestor directories.

Each page displays at most 6 neighbors, connecting only nodes visible on the current page. Search covers all nodes in the layer; paging and filtering change the visible edges. The symbol view is read by project, index fingerprint, and file, returning at most 4000 related calls; the TypeScript compiler analyzes JS/TS with a limit of 1200 candidate files. Dynamically dispatched, reflected, and unresolved targets may be missing. Languages without call evidence can still show existing symbols and file dependencies.

## v2.22.0 — Architecture-linked workspace

The global graph remains visible. Switch related views via the top dropdown or the navigation bar; tools, directories, related files, and source code open on the right, and expand below on narrow screens. After drilling down by clicking a node, click the tool tab to go back. Details can be collapsed; press Esc to exit full screen. Switching features preserves the graph coordinates; the view may re-fit on canvas resizing, project switching, or topology additions/removals.

Orange marks indexed files whose explicit paths match entries in the current tool record; counts are deduplicated by path. The "current directory only" toggle narrows the scope. Hovering over an arrow highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; the absence of a marker must not be interpreted as no risk. The feature view is driven by task, event, scan, and runtime evidence; integration and policy configuration remain in the modal dialogs. Quality risk items can jump to source lines, using the line numbers of the most recent scan.

## v2.21.0 — Global module graph

By default, directed dependencies are aggregated by top-level directory, with root-directory files grouped independently. When there is only one group, it is entered automatically on first load. Click a directory to drill down layer by layer; the current layer shows only intra-directory relationships. Click a file to trace cross-directory direct dependencies. Go back with the path buttons or search nodes in the current layer. Hovering shows the full name and in/out relationships; gold marks incoming edges and cyan marks outgoing edges. The default clear view prioritizes font size; nodes beyond the canvas can be viewed by panning, searching, or fitting the whole graph. Press Esc to exit full screen. The original index-module metrics are still counted by the backend module scope and may differ from the per-layer group counts.

## v2.20.0 — Upload upon folder confirmation

The home page and the new-project modal use the same flow. After the system picker confirms the selection, files are filtered and uploaded automatically; failed uploads can be retried. The progress page labels the transfer and indexing phases separately: 100% upload means the request body has been fully transferred; afterwards the server builds the manifest, parses symbols, and generates dependencies and quality baselines. The parsing percentage uses phase weights, and call analysis shows the number of processed JS/TS files.

The server merges creation operations per directory and writes files with up to 12 concurrent workers. The first index reuses the just-written file manifest; rescanning always re-checks the file system. During parsing, the event loop is periodically yielded.

## v2.19.0 — Code architecture home

On first entry, select a project directory on the canvas and click "Upload and generate architecture graph" after confirming the filtered results. After uploading to the current server, indexing is established automatically: the directory preview appears first, then dependencies are updated. The browser only stores the ID of the most recently opened project to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synced automatically.

After clicking a module, choose a file on the right to view its direct dependencies and dependent files. Arrows point from the referrer to the target; click a node to keep tracing. Each page shows at most 20 related files. Relationships come from the static index; dynamically loaded modules and unresolvable aliases may be missing. Per-project limits are 2500 files after filtering, 100 MB total, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, and npm start. The default port is 4174. For production, configure access control, a project-directory whitelist, a fixed token, and a persistent data directory first.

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


## v2.16.0 — Progressive code architecture parsing and graph workspace

- The upload API returns a directory-level architecture preview right after the project is persisted; the frontend immediately switches to the code parsing workspace instead of waiting for the full AST, call graph, and quality baseline before showing the project structure.
- Added the `GET /api/projects/:id/architecture-preview` endpoint and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and symbol/call graphs update in phases.
- The new workspace shows the live parsing phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits, and syntax diagnostics; parsing errors are surfaced inside the workspace without covering the displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the network-graph renderer for the first architecture workspace, supporting canvas panning, zooming, fit-to-graph, node selection, and upstream/downstream neighborhood focus.
- Parses source code in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parse input reuses the watcher snapshot when possible to avoid re-reading files sequentially after import.
- Added a per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally evicts stale cache entries for deleted files.
- Fixed the progress regression when the index phase advances from AST parsing to module-dependency building; the first directory preview keeps real line counts.
- Explicitly positioned Tree-sitter multi-language syntax parsing and SCIP semantic indexing as future pluggable integration targets; this version does not claim to enable these language indexers. GitNexus is not bundled directly, to avoid pulling its PolyForm Noncommercial license into product dependencies.
- Verification boundary: server-side syntax and static-link checks were executed; a full dependency install/production build was affected by the current environment's npm install timeout and must be run in a standard deployment environment with `npm install && npm run check && npm test && npm run build`.

## v2.15.0 — Index persistence, background startup, and incremental refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and quality baselines are persisted with gzip, and the project ID, cache structure, and the current workspace's SHA-256 content fingerprint are validated before restore; the cache is re-indexed automatically when invalid.
- Removed the blocking of HTTP service startup listening by full AST/quality scans of existing projects; project indexing is scheduled after the service is available, avoiding large repositories being indexed synchronously one by one and leaving the service port unavailable.
- Added a global concurrency limit for cross-project indexing, defaulting to `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- After file changes, the index is marked as queued and consecutive writes are coalesced with a 900ms debounce by default; when a new revision is detected while indexing is running, it retries automatically instead of marking stale results as ready.
- Frontend Dashboard requests are isolated per project indexing cycle, preventing stale Promise reuse across project switches/forced retries; for already-loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh phase and progress shown at the top.
- Added tests for disk cache restore, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current constrained test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because Vite is missing from the environment; real OS file watching and full browser E2E still need to be verified in a deployment environment with project dependencies installed.

## v2.14.0 — End-to-end hardening of code import, the index state machine, and real module topology

- Explicitly modeled project code indexing as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency-edge count, and recoverable-error information, with real status exposed via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry point; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and index failures show the concrete server-side reason.
- The upload/registration background bootstrap no longer decides index success by calling the full Dashboard aggregate, preventing Git, governance-panel, or other auxiliary module failures from being misreported as code-index failures.
- Security-governance metadata initialization was demoted to a non-blocking auxiliary capability; its failure no longer makes the persisted project import API return an error or block the core code index and real-time monitoring page.
- When the quality-baseline scan fails, the real file manifest, code symbols, and module topology are kept, and the quality section shows its own unavailability reason; an AST parse error in a single source file degrades automatically to heuristic parsing so one failure cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology building, eliminating repeated linear searches; the topology graph draws the module dependency edges produced by the index directly and shows the real dependency count. When no static edges exist, it explicitly shows "no static dependencies detected" instead of fabricating connections.
- Fixed the error-page retry logic: when the index is ready but Dashboard aggregation fails, only the monitoring view is reloaded instead of force-rescanning the whole repository; receiving the `ready` WebSocket event can trigger Dashboard loading directly.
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

- Before starting file-system watching in each isolated Git worktree, capture a prior content snapshot of the entire bounded worktree (not just approved paths) so unplanned path changes can show real diffs wherever possible; compare before/after versions for every subsequent add, modify, and delete event.
- Added JS/TS AST and multi-language heuristic symbol diff analysis that identifies additions, modifications, and deletions of functions, classes, methods, interfaces, types, and module-level declarations.
- Cross-references code-block changes against the approval plan, explicitly distinguishing "planned operations", "candidate review points", "operation mismatches", and "unplanned code-block changes" so candidate points are not mistaken for already approved.
- Unplanned whole-file deletions or exported-symbol deletions are escalated to critical and automatically freeze the task; any public exported-symbol deletion (even if planned) and export signature changes freeze as high risk pending caller-compatibility verification; unplanned deletions of internal functions/classes also trigger high-risk freezes.
- Records redacted, line-level source Diff previews; the Dashboard expands real added/deleted lines through a dedicated change-query endpoint, and task overviews do not carry large diffs redundantly; full file bodies are not written to the audit ledger, and Diff previews are not generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` so the console and external governance components can read live change records; the health check reports the new capability flag.
- Limited prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files without a baseline never fabricate symbol-deletion conclusions and are explicitly flagged as having insufficient baselines.
- Added 21 targeted unit tests covering edge cases such as approved modifications, accidentally deleted exported functions, planned deletions, candidate review points, export signature changes, whole-file deletions, Python public function deletions, and missing baselines.
- Note: current watching is near-real-time observation and freezing after filesystem writes; atomic prevention before the first write still requires an Agent write-hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data, and using platform management APIs no longer require an admin token.
- The management API token became explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- The model Base URL supports HTTP/HTTPS to ease connecting local and intranet model services; embedding account passwords or query parameters in the URL remains forbidden.
- Removed the behavior of automatically popping up the admin authentication dialog when the task list is empty.
- Retained the inter-service token for the Agent reporting endpoint, so login-free platform pages are not mistaken for external Agent reporting needing no identity.

## 2.11.0 — AgentSteward brand upgrade and real data governance

- Renamed the product, package names, Docker services/containers, SDK examples, API identifiers, event attributes, and Git security references uniformly to AgentSteward; removed the old product branding.
- First startup no longer auto-registers an example repository; built-in Demo projects recognized in old data do not enter the project list either.
- Repository registration now uses the system folder picker: the frontend previews and filters files, then uploads them as a copy in the platform workspace; no need to type a server-side path manually.
- Clarified that browser directory imports do not sync later file changes on the user's computer; real-time watching of the original directory requires an administrator-mounted server-side workspace.
- Directory import supports at most 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately when the total limit is reached, avoiding buffering an over-limit request in memory.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence must not be presented as a perfect score.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the event stream's actual connection state.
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

## 2.7.0 — Feature completeness proofs, runtime contract gates, and signed audit anchors

### Feature completeness proof
- Added a versioned feature contract binding business acceptance criteria, enabled test cases, runtime environment/services, evidence validity period, and candidate Commit.
- Added a Commit-bound feature completeness proof associating the candidate Git Commit, contract digest, feature profile version, Git Blob source-file fingerprints, per-case test results, and runtime differential.
- Proof records must be precisely associated with the `proof.generated` audit event; after contract or feature-profile changes, old proofs remain as historical records and are explicitly invalidated, and must not serve as credentials for the current version.
- Risk exemptions now require per-`findingId` confirmation; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly not exemptable.

### Runtime contract gates
- Feature contracts can independently set thresholds for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; when sufficient business-outcome evidence is missing, the case goes to manual review instead of being mistaken for stable.
- Samples, candidate Commit, service, environment, evidence freshness, version identity, and latency-histogram completeness all take part in the gate.

### Audit ledger hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar that detects event tail deletion, ledger truncation, signature stripping, and anchor rollback.
- After tampering is detected, verification operations do not rewrite anchors; contract and approval writes remain fail-closed.
- Files and anchors are persisted using temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log tail truncation, signature stripping, and independent anchor deletion.
- Note: losing or changing the HMAC key makes signed ledgers unverifiable; this version does not provide automatic key rotation. High-assurance deployments should store the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart regression governance reliability and idempotency enhancements

### Additions and optimizations
- Feature test coverage statistics exclude disabled/not-yet-implemented cases so unverified drafts do not inflate coverage.
- Multiple model-generated test drafts are matched precisely by `draftId`; unmatched drafts keep the rule-generated results.
- Limited the context size of a single model test draft; beyond the limit, deterministic rule drafts continue to be used.
- Test draft approval uses stable test-case IDs, supporting repeated requests and mid-way recovery without duplicate registration.
- Fix suggestions accept only "strong/highly related" evidence; for possible correlation or insufficient evidence, manual root-cause investigation is required first.
- Fix tasks inherit the whitelisted verification commands of the enabled tests of the affected feature, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task, avoiding duplicate task-plan creation.
- The Dashboard shows the verification command used by fix tasks and controls the suggestion entry point by evidence strength.
- Added targeted tests for disabled-test coverage, model draft pairing, duplicate approval, evidence thresholds, and command inheritance.

### Safety boundary
- Generated test code remains drafts awaiting review; it is not written to the repository or executed automatically.
- Any new test still requires the isolated Runner to pass every case exactly and the Commit binding before it can be enabled.
- Low-confidence correlations are never escalated to automatic fixes; all fixes still require human approval and must go through standard task-plan approval again.

## v2.4.0 — Smart test generation, cross-feature regression correlation, and controlled fixes

### Additions
- Added a smart regression governance workspace integrating test design drafts, cross-feature anomaly correlation analysis, and fix-task suggestions.
- Test design drafts are generated from the feature affected by the task, affected symbols, historical test-case coverage gaps, and runtime differential anomalies.
- An optional OpenAI-compatible model can help complete test preconditions, steps, assertions, and code drafts; when no model is configured, structured rules generate them.
- Test design drafts require human approval; approval only creates disabled feature-test records and separate test-implementation tasks, never auto-writes to the repository or executes generated code.
- Added an explicit per-item verification entry where the trusted Runner validates disabled test drafts; only after the Runner returns the exact `testCaseId`, per-case `passed`, and the Git Commit may the platform allow manual test enablement.
- Added cross-feature regression correlation analysis combining static feature impact, runtime nested Spans, candidate Commit, service/environment consistency, and historical per-case test failures.
- For clear regressions highly correlated across multiple evidence sources, the related tasks can be frozen and a severe alert generated, requiring engineering-owner confirmation.
- Added fix-task suggestions and a human approval flow; approval only creates a regular task plan, reusing the existing closed loop of isolated worktrees, verification Runner, human approval, and Git security integration.
- Added persisted storage for the engineering intelligence profile and targeted automated tests.

### Safety boundary
- Model-generated test code is always unexecuted drafts and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the corresponding Commit.
- Cross-feature analysis outputs a "degree of correlation", not a claim of formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require human approval; after approval they must still pass standard task-plan approval and the secure development flow, and no security worktree is created or main branch moved automatically.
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
