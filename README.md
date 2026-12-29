# AgentSteward

> **Agent-Native Software Engineering Observability and Governance Control Plane**

AgentSteward is an engineering-grade control plane for autonomous AI software development — built for teams that let agents write production code and refuse to let that become an ungoverned black box. It is **framework-agnostic**: any agent runtime (LangGraph, AutoGen, CrewAI, OpenAI Agents SDK, or a custom orchestrator) can plug in by reporting standard lifecycle events — tasks, tool calls, file writes, tests, and completion.

```
┌──────────────────────────────────────────────────────────────┐
│                    AgentSteward Control Plane                 │
├──────────────┬──────────────┬──────────────┬─────────────────┤
│  Structure   │   Behavior   │   Causality  │    Quality     │
│  Code Intel. │ Agent Tele.  │  Trace Graph │  Quality Intel.│
│  AST/module/ │ identity,    │ traceId/     │ builtin rules +│
│  symbol/call │ role, team,  │ spanId,      │ SARIF + test   │
│  graph,      │ task, tool,  │ parentSpan,  │ results →      │
│  hotspots    │ heartbeat    │ OTLP ingest  │ gate policy    │
├──────────────┴──────────────┴──────────────┴─────────────────┤
│        Governance Layer — Engineering Dashboard               │
│  live agents · real-time changes · arch hotspots · git state │
│  quality gates · audit ledger · health governance            │
└──────────────────────────────────────────────────────────────┘
```

---

## Why AgentSteward

AI coding agents are powerful and risky at the same time. Today most teams answer three questions days too late:

- **What is the agent actually doing?** — which files, which symbols, which tools, in what order?
- **Can I trust the changes?** — did the tests really run? is the code structurally sound? is the runtime behavior proven?
- **What happens when it goes wrong?** — what was touched, who approved it, what evidence exists?

AgentSteward turns these from "after the fact forensics" into **live, gated, auditable engineering process**. It does not try to be another coding agent or another CI/CD tool — it is the **governance layer between your agents and your repository**.

### Core value proposition

- **See everything agents do.** Five-layer observability (structure → behavior → causality → quality → governance) reconstructs the full picture of agent-driven development: not just "a file changed", but *which agent changed it, against which approved plan, through which tool, with what trace and what quality evidence*.
- **Gate before harm.** Code changes flow through a security workflow (baseline snapshot → isolated worktree → write leases → live drift audit → independent verification runner → human approval) that is **fail-closed by design**: without a trusted runner, nothing gets written.
- **Prove, don't claim.** Evidence is the currency: Git-commit-bound completeness proofs, HMAC-signed audit ledgers, per-test-case results, and runtime telemetry mapped to code symbols — never a dashboard that fakes data with placeholders.
- **Works with any agent.** No SDK lock-in, no framework rewrite. A lightweight, dependency-free client (`agentStewardClient.mjs`) or plain OTLP/HTTP JSON events are enough to onboard.

---

## Architecture strengths

### 1. Five-layer engineering model with explicit boundaries

| Layer | What it does | Honest boundary |
|---|---|---|
| **Structure** — Code Intelligence | TypeScript Compiler API extracts modules, files, functions/classes/interfaces, imports, call graph, and contract-reference graph | High-confidence for JS/TS/JSX/TSX; other languages use explicitly-labeled heuristic parsing; truncated indexes escalate risk instead of pretending completeness |
| **Behavior** — Agent Telemetry | Agent identity, role, team, task, tool, current file; heartbeats and parent/child agent relations | Attribution is only made when a unique agent candidate exists — concurrent agents are marked `ambiguous`, never guessed |
| **Causality** — Trace Graph | `traceId` / `spanId` / `parentSpanId` chains linking orchestration, delegation, tool calls, edits, and tests; OTLP/HTTP JSON ingest | Trace is the focus today; full Metrics/Logs collection is explicitly out of scope |
| **Quality** — Quality Intelligence | Built-in static rules + external SARIF 2.1.0 + test results merged into a project policy gate | The gate is a judgment API; CI/CD decides to block or release — AgentSteward never silently runs repository scripts |
| **Governance** — Dashboard | Live agents, real-time changes, arch hotspots, git workspace state, quality gates, audit ledger, health governance | All statistics come from real scanned/observed data; empty states are shown as empty |

### 2. Security workflow that is safe by construction

```
 intake → plan review → baseline verification → isolated git worktree
 → per-file write leases → live drift monitoring → change verification
 → integration candidate verification → human approval → promotion ref
```

- **Fail-closed baseline:** no trusted verification runner → no writes, ever. AgentSteward never executes repository test scripts inside its own process (they are arbitrary code); all verification is delegated to an isolated Runner with white-listed commands.
- **Isolated development:** each task gets its own git worktree + branch, declared `allowedPaths`, and a persistent 60-second per-file write lease. The main workspace is never touched by agents directly.
- **Live semantic audit:** optional LLM-based audit detects plan drift, unplanned deletions, and bypass writes; high/critical alerts freeze the task until a human acts.
- **Non-destructive recovery:** snapshots and verified rollback candidates are created as git refs and PRs — no `reset --hard`, no force-push, no silent branch moves.

### 3. Tamper-evident audit ledger

Every safety operation is appended to a hash-chained, SHA-256 signed audit ledger (`safety-audit/<projectId>.jsonl`). With `AGENTSTEWARD_AUDIT_HMAC_KEY` configured, entries carry HMAC-SHA256 signatures and independent anchor files. **Directly editing issues/policy/reports without touching the ledger is detected online** and locks further mutations — tampering is caught, not papered over.

### 4. Runtime evidence that maps code to behavior

OTel spans tagged with `code.filepath`, `code.function.name`, `vcs.revision`, `service.version` and feature/test IDs are mapped onto the static symbol graph and aggregated into hourly runtime evidence (up to 720 buckets). Feature-level before/after differential regression compares baseline vs candidate versions with:

- Git-commit-first candidate identification,
- same-hour watermark adjustment,
- bounded-latency histograms with explicit saturation handling,
- and per-test-case attribution — *no passing test result is ever claimed without exact `testCaseId` + commit evidence*.

### 5. Feature assets as a first-class engineering artifact

The feature registry treats **business features** (not directories) as the unit of analysis: feature profiles, versioned feature contracts, bound historical test cases, completeness proofs per candidate commit, risk waivers per individual finding — and health governance that persists a technical-debt ledger with state commitments bound to the audit chain.

---

## Vision (2026 and beyond)

AgentSteward is built to grow with the industry, not to solve a single point-in-time problem:

- **Polyglot indexing without overclaiming.** Tree-sitter and SCIP adapters are the documented route to native parsing/symbol indexing for Python, Go, Rust, Java and beyond — enabled per-language only after consistency testing; heuristic fallbacks stay explicitly labeled until then.
- **Real-time code-change supervision.** The release cadence is moving toward post-write, near-real-time supervision of isolated worktrees (v2.12+), with per-task snapshots and code-block-level risk protection — strengthening the loop between "agent writes" and "platform freezes".
- **From single-node to distributed trust.** The current state store (atomic JSON + in-process lease map) intentionally serves one API instance. The roadmap replaces it with transactional storage + distributed lease fencing + remote WORM audit replication, enabling multi-replica deployments without weakening guarantees.
- **Enterprise hardening.** Built-in RBAC/SSO, key management through Secret Manager/KMS, and external immutable audit storage are first-class targets — because a governance plane must itself be governable.
- **A reference point for AI-coding governance.** As agent-driven development becomes the norm, AgentSteward aims to be the de-facto standard boundary between autonomous agents and production repositories: observable, gated, auditable, and always honest about what it does and does not know.

---

## Quick start

Requirements: Node.js 20+.

```bash
cp .env.example .env          # set AGENT_API_TOKEN / ADMIN_API_TOKEN
npm install
npm run check && npm test
npm run dev                   # Dashboard http://localhost:5173  API :4174
```

Docker:

```bash
cp .env.example .env
mkdir -p data workspaces && sudo chown -R 1000:1000 data workspaces
# put repos to monitor into ./workspaces (mounted at /workspace)
docker compose up -d --build
# visit http://localhost:4174
```

Register a repository from the Dashboard (server-side directory path or browser folder upload), then integrate your agents:

```js
import { AgentStewardClient } from './examples/agent-hook/agentStewardClient.mjs';

const monitor = new AgentStewardClient({
  baseUrl: process.env.AGENTSTEWARD_URL,
  token: process.env.AGENT_API_TOKEN,
  projectId: process.env.AGENTSTEWARD_PROJECT_ID,
  agentId: 'orchestrator-01', agentName: 'Orchestrator', agentRole: 'planner'
});
await monitor.withSpan('implement-feature', async (ctx) => { /* agent work */ });
```

OpenTelemetry users can instead POST OTLP/HTTP JSON to `/api/otel/v1/traces` with `agentsteward.project_id` / `agentsteward.agent_id` attributes — no SDK required.

---

## Security & deployment notes

- **Never expose management APIs directly to the public internet.** Agent tokens protect agent/OTLP/test/SARIF intake only; production deployments must sit behind a reverse proxy with SSO/RBAC, TLS, and audit logging.
- **Verify runners and agents are isolated.** Agent containers should mount only the task worktree, run read-only rootfs as non-root, drop capabilities, and have restricted egress (see `examples/agent-container/`).
- **Keep the HMAC key stable and out of source control.** Rotating it intentionally locks old signed ledgers; back up anchor files to external immutable/WORM storage for high-assurance deployments.
- **Full integration protocol, API reference and per-release change notes**: see the sections below and `docs/CODE_INTELLIGENCE.md`.

---

## Repository layout

- `server/` — Express + WebSocket backend: intake, indexing, safety, quality, runtime evidence, assurance, health governance
- `src/` — React dashboard (9 workbenches: monitor, task planning, features, impact graph, runtime evidence, differential regression, smart regression, assurance, health governance)
- `examples/` — agent SDK, OTel code-evidence helper, isolated agent container, sample agent app, verification-runner contract
- `docs/` — deep-dive design notes

---

## Version history & deep-dive reference

Detailed per-release change notes follow. Key capabilities by release: **v4.8** own parsing & Agent cooperation (collaboration between local interface-entry analysis and an optional model — path evidence per entry at most 3 routes × ≤1,600 chars within first 100 lines of a direct implementation, snapshot-hash filtered, citation must stay inside the lines given by the request, two-round unique matches create implementation mappings, index v7) · **v4.7** UI-action-to-implementation tracing (JSX event-handler lookup via TypeScript symbols, one-hop XMLHttpRequest.open tracking with request-file retention, true/false branch pairing for ternary routes, call-position routing disambiguation, index v6) · **v4.6** business actions, state clues & function graph (local JSX entry analysis mapping onClick/onSubmit → request functions, control-flow evidence annotations, same-value dashed clues, viewport-paginated function page, 3-hop/64-target budgets) · **v4.5** platform business architecture engine (local-first provider model with STEWARD_PROVIDER=local/harness/chat adapters, self-analysis replay evidence, index cache v4) · **v4.4** feature entries & implementation evidence (AST-extracted user-visible entries from hooks/button text/conditional rendering, partial app/router route matching, shared-input dashed relations) · **v4.3** full-screen architecture workbench (edge-safe full-viewport canvas, five-level + technical-view switching with keyboard focus, discoverable popovers) · **v4.2** deep business semantics & dual-architecture mapping (per-block semantic extraction, cross-module induction, independent implementation review, L5 review results, shared index across feature/technical architectures) · **v4.1** source-based agent analysis (module lexicon / domain-name regexes / preset journey templates removed; manual registration and imports remain; optional DSH_SEND_SOURCE sends real source to the model) · **v4.0** five-layer architecture canvas (L1 systems → L2 domains → L3 features → L4/L5 continuation, React Flow + ELK Web Worker, importable semantic maps/edge tables) · **v3.1** business journeys, dependency matrix and validation evidence (left-to-right usage steps, matrix no-crossing layout, per-file/symbol drill-down, test-reference evidence) · **v3.0** feature architecture workbench (DeepSeek Harness integration via @deepseek-ai/dsh, local-first feature map, journey/relation/function drill-down) · **v2.28** upload optimization (multi-phase transfer metrics, batched+gzip code packages, backend/frontend sync) · **v2.27** usage journeys and feature drill-down (journey templates matched by feature name, step-wise up/downstream exploration, per-project saved orchestrations) · **v2.26** feature-to-implementation linkage (same-screen implementation paths, two-hop static call chains with line numbers, upload/index progress traceability) · **v2.25** feature topology view (browse by feature, inferred candidate responsibilities, up/downstream relations with examples) · **v2.24** single-canvas architecture navigation (full-viewport canvas, layer-by-layer expansion, bottom overlay panels, embedded global overview map) · **v2.23** graph drill-down layer by layer (global CytoScape graph + Dagre layout; node → directory → file → symbol) · **v2.22** linked architecture workbench (global graph with tool/directory/related-file/source views, one-way drill-down, viewport retention) · **v2.21** global module graph (top-level directory aggregation, click-through drill-down, cross-directory dependency tracing) · **v2.20** folder-confirm-to-upload flow (system picker confirms then uploads automatically, two-phase progress: transfer + index) · **v2.19** code architecture home page (pick a project folder on the canvas, upload and generate the architecture graph, module → file → dependencies drill-down) · **v2.18** stable incremental graph rendering, directed dependency evidence aggregation & searchable file drill-down · **v2.17** architecture-first workspace (Code Architecture as the default page) · **v2.16** progressive code-architecture parsing & interactive graph (Cytoscape.js, incremental SHA-256 parse cache) · **v2.15** index persistence & background startup · **v2.14** import-to-monitoring pipeline · **v2.12** real-time code-change supervision & code-block-level risk protection · **v2.9** continuous health governance with signed state commitments & online audit verification · **v2.7** feature completeness proof, runtime contract gate & HMAC-signed audit ledger · **v2.4/2.5** smart regression governance (test synthesis, cross-feature correlation, controlled repairs) · **v2.2** feature-level before/after delta regression · **v2.0** runtime behavior evidence (static graph + runtime + feature assets) · **v1.5–1.9** secure development loop, task pre-planning, function-level impact graph, type/contract reference graph · **1.x** five-layer foundation, OTel trace, SARIF/test intake, quality gate.

### v4.8 — Own Parsing and Agent Cooperation

- **Cooperation model**: the platform keeps the local interface-entry analysis and the Agent feature side by side. Default is fully local parsing (index format v7, rebuilds automatically); 4.5-era vendor selection env only matters when `STEWARD_SEND_SOURCE=true` is explicitly set with `STEWARD_PROVIDER=harness` + `DEEPSEEK_API_KEY`, or `STEWARD_PROVIDER=chat` + `STEWARD_CHAT_URL`/`STEWARD_CHAT_MODEL` (+ `STEWARD_CHAT_TOKEN` when the server requires it). Restart and re-import the project afterwards. Source snippets get only limited redaction — sensitive projects should use a trusted in-network model and strip sensitive content beforehand.
- **Path evidence and citations**: entry paths are capped at 3 routes per batch and 64 in total; each route and up to three direct implementations take at most 1,600 chars within the first 100 lines, filtered by snapshot hash. A citation must be inside the lines given by its request — citing a route or a shared function alone is not enough for independent business attribution. An implementation mapping is produced only when two rounds both cite the same direct-implementation source with a unique match. Click a business entry to see actions, interfaces and calls, then verify citations and open questions at the code implementation layer. Shared-implementation links collapse by default and can be expanded via the canvas branch button; analysis state can switch back to the local view.
- **Honesty bounds**: citation matching only verifies provenance; model generalization, scenario order and open questions still need manual verification. Empty functions and throw-only bodies are local structural signals and never prove a whole feature is missing; test records do not guarantee they match the current commit.
- **Replay**: `node scripts/path-audit.mjs ../AgentSteward-v4.7.0` reproduces `docs/replay48/audit.json`, checking only top-level `src` and `server` JS/TS/JSX files. Of 43 files: 13 UI entries, all 29 request sites construct path evidence, 15 marked partial sampling; quality & risk and agent-access entries have no matched request. The replay never calls a large model.

### v4.7 — UI-Action-to-Implementation Tracing

- **From interface action to implementation**: inside JSX, event-handler functions are located in the same file via TypeScript symbols, then a single hop of directly called `XMLHttpRequest.open` is traced with the actual request file retained. Path/method ternaries controlled by the same identifier are paired by true/false branch; multiple server routes on one line are separated by call position and same-file functions are included. Index format upgraded to v6 — old caches must rebuild.
- **Task-plan double view**: clicking a task plan on the function graph shows both the generated plan and its approval plan. Action nodes open source code; API nodes expand the call graph. API cards prioritize direct calls with low reuse inside the current module; full paths remain drillable. Shared implementations and same-value clues use dashed lines and do not represent execution order. Request-trace counts are not business completeness.
- **Replay evidence**: re-tested under Node 24 by running `node scripts/self-analysis.mjs ../AgentSteward-v4.6.0` against both versions; `docs/replay47` `before.json`/`after.json` correspond to the same 43 top-level JS/TS/JSX files of `src` and `server` (tests not recursed). Matched requests rose 22 → 29, associated concrete actions 10 → 16, deduplicated call targets 138 → 176, UI-association records 8 → 11. Quality & risk and agent-access entries still have no matched request. Static tracing reaches at most three hops; dynamic dispatch, indirect callbacks and runtime conditions still need manual review.

### v4.6 — Business Actions, State Clues and Function Graph

- **Local resolution by default**: keeps the 4.5 platform engine and optional model adapter. `npm ci`, `npm run build`, `npm start` under Node 24, old indexes rebuild automatically, no model credentials needed.
- **Entry analysis**: local JSX entry analysis adds same-component directly-bound `onClick`, form `onSubmit` and request-function mapping. Interface drill-down annotates control-flow evidence positions for conditional refusals, exceptions thrown, catches and property assignments. L4 expands a request to show direct call targets, evidence lines and source. Field init/compare use same-file/same-field/same-literal-value matching restricted to distinct requests and unique write candidates. The purple dashed "same-value clue" does not prove object identity or actual state transition and is not used for change propagation; historical tests stay distinct from static evidence.
- **Function page pagination**: viewport-paginated — wide screens show a central caller flanked by two target columns, narrow screens one-side layout, root node always visible. Static calls no longer misattribute injected callbacks to constructors. Each request: max 3 hops, 64 targets, 256 queue entries, total call-site budget 60,000. Dynamic functions, cross-file component binding, event buses and reflection may still be missed.
- **Same-source replay**: input is the previous release's 42 top-level JS/TS/JSX/TSX files; `node scripts/self-analysis.mjs ../AgentSteward-v4.5.0` writes `docs/replay46/result.json` against `baseline.json`; browser replay path: `REPLAY_ROOT=../AgentSteward-v4.5.0 STEWARD_PROVIDER=local CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py`. 13 UI entries, 22 matched requests and 8 cross-entry relations unchanged; 10 requests gained action locations; deduplicated targets 129 → 138, budget-reached records 7 → 0. Task acceptance/approval share a `status` same-value clue at `server/taskPlanner.js` lines 410/425; five unmatched entries still need review. Statistics are not implementation rate or acceptance.

### v4.5 — Platform Business Architecture Engine

- **Division of labor**: AgentSteward owns indexing, tracing, chunking, prompting, citation validation, relation filtering, feature consolidation, implementation review and visualization; the model only returns candidate JSON, structural analysis never calls a model. Third-party components such as the TypeScript compiler are still relied on; this release makes no exclusive-IP claim.
- **Provider model**: new deployments default to local mode; `STEWARD_PROVIDER=local` forces architecture models off (old configs too). `STEWARD_PROVIDER=harness` with `STEWARD_SEND_SOURCE=true` and `DEEPSEEK_API_KEY` opts into the optional Harness package (CLI calls live only in `server/harnessProvider.js`, loaded on demand; missing package fails model tasks but static graphs still work). `STEWARD_PROVIDER=chat` with `STEWARD_SEND_SOURCE=true`, `STEWARD_CHAT_URL` (full chat/completions URL), `STEWARD_CHAT_MODEL` and optional `STEWARD_CHAT_TOKEN` — HTTPS or loopback HTTP only, no redirects, 120 s timeout, 1 MiB response cap, no automatic vendor switching. Source, tests, docs, interfaces and call symbols may be sent; redaction does not guarantee removal of all sensitive data. Adapters only need `id` and `ask(prompt) → Promise<string>`, registered in `server/semanticProvider.js`, never chosen by the uploaded project. A pure-local install may delete `optionalDependencies.@deepseek-ai/dsh` in a separate build copy and regenerate the lockfile, but avoid disabling all optional deps globally (build platform packages must stay).
- **Verification**: `node scripts/self-analysis.mjs /path/to/AgentSteward-v4.4.0` replays the same 4.4 input; `docs/analysis` holds the two JSONs. New version: 13 entries, 22 request positions, 129 distinct call targets, 4 original relations plus 4 shared-implementation clues (shared implementation shows low-frequency methods used by both entries, without re-adding lines for already-associated pairs, and is not impact-propagation evidence). 3 hops/24 deduplicated targets max per request, 7 budget hits, call-site budget 60,000, 256 candidate queue; static matches prove neither execution nor completion.

### v4.4 — Feature Entries and Implementation Evidence

- **Entry extraction**: reuse of the full-screen canvas; agent inference is preferred when DSH is enabled and yields valid results, registration and import still work. Without such mappings, the TypeScript AST is reused to extract user-visible feature entries from `useState`, button text, conditional rendering and component definitions in the same JSX/TSX file; server matching supports partial app/router routes, static HTTP methods and path templates. Local mode uses no business-name lexicon and never executes uploaded programs.
- **Views**: the home page lists mapped features first; clicking a local UI entry shows the component/interface-handling graph, clicking a component opens business details, clicking an interface locates source. Solid lines are directed relations; purple dashed lines are shared input or shared interface and are not standalone change-propagation evidence. L1 local UI pages cap at 16 nodes, other graphs 12 per page, only intra-page edges shown; unclassified source stays in the technical view.
- **Bounds**: interface counts match request positions; static paths, historical cases and acceptance requirements are judged separately. Dynamic routes, cross-file components, route-mount prefixes, permissions, runtime state and business correctness need separate review; shared-input heuristics (same-file identifier) may misjudge. L5 events remain file-grained. Repos without recognizable entries still need agent/import/registration or they show structural patterns. Index cache version bumped; first start rebuilds.

### v4.3 — Full-Screen Architecture Workbench

- Global feature, technical and file/symbol drill-down canvases extend to the full browser viewport; floating tools no longer participate in canvas layout.
- Top-left: project entry, global return, directory/feature toggle and location query; left: five-level view and technical view switches, agent-analysis status and external graph import; top-right: governance view, re-parse, project access. Search, relation explanations, journey selection and filters pop on demand with keyboard focus, Escape and click-outside dismissal.
- Initial fit leaves safety margin for edge icons, pan/zoom still supported; drill-down keeps a hideable global overview and on-demand source/governance overlays. Inherits 4.2 parse and semantic-review mechanisms; agent inference algorithm unchanged.
- Validation entry: `CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py` exercises canvas size, icon interaction, technical-view drill-down and viewport-edge safety using real uploaded source; screenshots are structural mode without model credentials, not business-semantic inference results.

### v4.2 — Deep Business Semantics and Dual-Architecture Mapping

- **Pipeline**: still official DeepSeek Harness headless; there is **no built-in business-module lexicon**. Off by default; when enabled, source plus limited project docs and test source may be sent to the configured model service — confirm project authorization in an isolated instance. Simple redaction cannot guarantee removal of all sensitive data; a model's read-only access is not an OS sandbox.
- **Per-block semantic extraction**: blocks are cut by source hash and symbol boundaries, annotated with relevant calls, imports, static HTTP-interface clues and limited README/requirements/specification/architecture snippets as intent context. Each block outputs users, trigger conditions, inputs, business rules, state read/write changes, outputs, exceptions and technical responsibilities with source references validated. Cross-module induction then identifies business features and system domains with multiple scenarios, using function start/end lines and HTTP-request matches as association evidence; static calls do not prove runtime order and agent business paths remain unverified inferences. Induction input is cross-file polled summaries: at most 150,000 chars of block summaries and 800 clues; omitted blocks are never model-mapped.
- **Independent implementation review**: samples source and associated test files per feature, checking operations, rules, state and exception paths in order; output shows seen implementation paths, local gaps or checklists requiring further verification, anchored to actual text. Sampling caps: at most 24 features, 6 implementation blocks per feature, 14,000 chars and 3 related test-file heads at 3,500 chars. Checklist items and test-code citations must pass text location; missing citations and sampling misses enter "pending verification". Test-assertion existence is not treated as execution pass.
- **Shared index**: feature and technical architectures share the project index and path mapping. L1–L3 show actually analyzed feature domains, modules and operation paths; the top technical-architecture switch shows real directory aggregation and file dependencies with current-feature focusing; clicking a file enters the original file graph or returns to associated features. L4 adds business semantics and source snippets; L5 shows independent review results, reviewed block counts, historical registered cases and acceptance conditions. Analysis checklist counts are not completion percentages; real acceptance still needs corresponding requirements and execution evidence. Service batches review after read/induction phases (120 s per call, long overall); frontend shows phases, mapped blocks, reviewed features and exceptions. Results remain in-process cached.

### v4.1 — Source-Based Agent Analysis

- **Lexicon removed**: the module lexicon, domain-name regexes and preset journey templates are deleted. Manual registration and graph import still work. Without a configured model, only the real directories, files, symbols and index relations remain; legacy browser journeys with auto-generated names are no longer loaded.
- **Enabling source analysis (optional, gated)**: in an access-controlled isolated environment, after confirming the project source may be sent to the model service, set these environment variables and restart (Compose users set them in `.env` and recreate; never commit secrets):

  ```
  DSH_ARCHITECTURE=true
  DSH_SEND_SOURCE=true
  DEEPSEEK_API_KEY=<replace-with-key>
  DSH_MAX_BATCHES=48
  ```

  When enabled, opening an indexed project auto-invokes DeepSeek Harness and may incur cost. Real source, file paths and call information are sent to the model; simple redaction cannot guarantee removal of all sensitive data. The legacy metadata-only authorization no longer applies. Do not enable on projects without approval.
- **Two-phase analysis**: phase one checks the snapshot against the source-index hash and chunks by function/method start line, 160-line and ~6,000-char boundaries, extracting per-batch actions, processing logic and code text verbatim (results without matching source are dropped). Phase two infers system domains, features and optional operation order. Agent relation explanations must match the selected blocks' static evidence; L4 clicks an evidence back into the file. Model names and journeys remain inferences; multi-responsibility files can belong to multiple features, and governance events still match by file.
- **Budget and bounds**: ~24,000 chars per batch, at most 32 blocks, 48 batches by default (configurable 1–64) plus one summarization request; 120s timeout each. Snapshot mismatches, over-long single lines, tests, some non-code files and over-budget content may be skipped. Relation summarization uses at most 800 cross-block clues. The top bar shows mapped blocks vs. total candidates; incomplete mapping must not be treated as a full analysis. Large projects may hit the model context limit. Results are reused per project fingerprint in-process only.

### v4.0 — Five-Layer Architecture Canvas

- **Layered canvas**: run with Node 24.24.0 via `npm ci`, `npm run build`, `npm start` (frontend and backend upgrade together). After code import you land on L1; clicking a system domain enters L2, then selecting a feature enters L3. The top-level L4 and L5 reuse the current feature views. Click a dependency edge to verify its evidence.
- **Rendering**: L1 and L2 use React Flow with an ELK Web Worker — at most 12 nodes per page, and only same-page edges are drawn. L3's global relation graph lets you verify cross-page relations. L5 matches files against the current dashboard event window and traverses static dependencies in reverse with deduplication; potential impact does not imply an actual regression. Test cases are counted per current feature.
- **Data intake and boundaries**: the local index provides paths, definitions, calls, imports and HTTP static matches. Business registrations, external maps, optional DSH and local inference resolve attribution by priority. All layers share the same feature/evidence objects; after import only the current page and index version are valid. External analyses should come from the same commit — the platform matches file paths but does not verify the commit. Switching indexes or refreshing requires a re-import. DSH is off by default; once enabled, index readiness may trigger a model request first, and a later import cannot retract an already-issued request.
- **Top-right graph import** supports a single semantic map and a single edge table, replaced separately; file cap 32 MiB.

### v3.1 — Business Journeys, Dependency Matrix and Validation Evidence

- **Usage steps left-to-right**: the first screen shows usage steps from left to right; selecting a step shows the feature responsibility in the middle, consumers on the left and providers on the right, with a static call path at the bottom. Without journey evidence, selection follows features without forcing an order; unrecognized code is kept in separate groups. Selecting another feature or searching files/symbols locates implementations. Three items per side, paged.
- **Matrix layout without crossings**: the global relation graph uses a matrix to avoid edge crossings — rows use columns; the number is the deduplicated static or registered-evidence count, clickable to view sources; beyond 40 items, a row can be picked by consumer.
- **HTTP matching bounds**: covers only partial static literals of `fetch`, `axios`, `open` and `app/router` in JS/TS, inferred by matching request method, path and unique handler; it does not prove runtime routing, service prefixes, network connectivity or request success. Dynamic calls and unresolved languages may be missing.
- **Drill-down and evidence**: drill into implementations by file and symbol to reach source. A test reference means an import/call pointing at the implementation exists, not that the case ran; pass/fail come from the most recently recorded per-case results and cannot directly imply a requirement completion percentage. Unrelated files, missing test results and actual execution failures are shown separately. After an upgrade, the legacy architecture cache is invalidated and the first re-index runs; the optional 3.0 DSH inference is kept, sending metadata to the model only when enabled.

### v3.0 — Feature Architecture Workbench

- **Stack**: Node.js 24.24.0; `npm ci`, `npm run build`, `npm start`. Frontend and backend upgrade together. Uses the official pre-release `@deepseek-ai/dsh` 0.3.0-rc.4 package, dependency-pinned. The existing generic LLM settings are independent of this analyzer.
- **Local-first analysis by default**: clicking a usage step expands its implementation in place; clicking a relation shows static evidence; clicking a function enters the file graph and source. The global relation graph supports drag, zoom, focus and jump-back. Vertical order is inferred or manually orchestrated; horizontal arrows point from user to provider. Historical test results do not prove current business feature completeness.
- **Enabling DeepSeek Harness (optional)**: after confirming the model service may process project metadata, set `DSH_ARCHITECTURE=true` and `DEEPSEEK_API_KEY` in the service environment and restart. Compose can rebuild from `.env`. Opening an indexed project auto-starts analysis and incurs model cost; recommended only on access-controlled isolated instances — the pre-release agent's read-only mode is not a substitute for a system sandbox. Without configuration, no model credentials are needed.
- **Headless submission bounds**: up to 300 file relative paths, the first 8 symbol names per file and up to 500 dependency pairs are submitted over headless stdin; prompt contains no source bodies. Uses an isolated temp directory, read-only permissions, no interactive approval. Model suggestions are capped at 12 steps, accepting only whitelisted file numbers. Registered files take priority; the rest keep local inference. Coverage is limited and business attribution needs human confirmation. Requests are merged by project and fingerprint, memory-cached for 24 entries, at most two parallel tasks, 120s timeout; on model failure the local feature map still works and can be retried.

### v2.28 — Upload Optimization

- **Multi-phase transfer metrics**: progress is shown by files read, bytes actually sent and server-side write count, metered independently per stage.
- **Batched + gzip code packages**: from 64 files or 256 KiB onward, uploads merge into a code package; when `CompressionStream` is available, packages reaching 256 KiB are gzip-compressed. Small projects keep the multipart path.
- **Deployment note**: frontend and backend must be updated together; proxies must allow `application/x-agentsteward` and `Content-Encoding: gzip`, preserving the request body and encoding header.

### v2.27 — Usage Journeys and Feature Drill-Down

- **Journey templates by feature name**: feature names are matched against templates for change-review, trade fulfillment, user access and service request; suggestions appear only after at least two steps.
- **Step-wise exploration**: clicking a step shows its up/downstream dependencies; expanding internal implementation filters call paths by entry point, then clicking enters the file graph and source. Usage-journey arrows denote suggested order; static-call arrows denote code relationships.
- **Orchestration & persistence**: journeys are re-orderable via orchestration editing; results are saved per project in the current browser. Unmatched features remain reachable from the selector.

### v2.26 — Feature-to-Implementation Linkage

- **Same-screen linkage**: selecting a feature domain, center or up/downstream feature updates the implementation path on the same screen.
- **Two-hop call chains**: the bottom panel builds static call chains of at most two hops by file and qualified symbol name, annotating call-site line numbers; clicking a node enters the file graph. Cross-file hops are preferred; self-calls are omitted; when no call records exist, definition evidence is used. Uses the top 8,000 calls, mainly covering JS/TS; static paths only indicate possible call connections, not actual execution order.
- **Domain inference boundaries**: feature domains are inferred from registered names and built-in rules; historical test-case results do not equal current requirement completion rate.
- **Upload/index traceability**: upload shows browser transfer and server write counts echoed over WebSocket; the index stage shows file names, call analysis and quality progress, with a hint after 5 seconds without feedback. Custom-port deployments must add the actual frontend Origin to `CORS_ORIGINS`. Call analysis runs on a pre-warmed single background thread overlapping the first file parse; quality scanning reuses only hash-matched snapshots during indexing.

### v2.25 — Feature Topology

- **Browse by feature by default**: registered features map by file and symbol paths; the rest are inferred as candidate responsibilities via built-in domain vocabulary, directories, file names and symbols. Unmatched code is grouped separately; inferred responsibilities are navigation aids only. Business definitions and tests are maintained in the feature registry.
- **Up/downstream exploration**: select a central feature to view its up/downstream; clicking an edge shows up to 20 examples per category; clicking an implementation entry opens the script and call graph. The directory graph is switchable from the top-left.
- **Relation priority**: registered dependencies are shown first, then static calls and import dependencies. Shared files are not auto-attributed. Cross-file calls take the top 8,000 entries, currently based on the JS/TS call index; static dependencies do not prove runtime ordering.
- **Evidence boundaries**: implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered test cases and per-case results from the most recent 200 runs (tests may come from older versions). Unregistered tests do not mean there are no real tests. Candidate features require human confirmation; no business completion percentage is inferred.

### v2.24 — Single-Canvas Architecture Navigation

- **Full-viewport canvas**: once the project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Clicking modules, directories, files or symbols expands layer by layer within the current canvas.
- **Embedded global overview**: the bottom-left keeps the original global graph — hover to enlarge, click a node to switch modules, click the title to return to global; the overview can be hidden. A top path bar supports jumping.
- **Bottom overlay panels**: source, monitoring and task content open in bottom overlay panels, collapsed with Esc; the top-right selects features. The viewport may re-fit on size or topology changes; the old split-column description is superseded by this section.

### v2.23 — Layer-by-Layer Graph Drill-Down

- **Permanent global graph with Dagre layout**: the Cytoscape.js global graph stays resident; Dagre computes the directed layout of each drill-down layer. Clicking a global node enters the directory graph; clicking subdirectories, files and symbols walks deeper. Grey dashed edges denote containment, cyan solid edges denote dependencies, gold solid edges denote static calls or constructions.
- **Directory relations scoped to the layer**: only direct dependencies between the layer's child nodes are counted; opening a file allows cross-directory tracing. Clicking a cross-file symbol jumps to its defining file; clicking the current symbol shows the source definition line. The previous layer supports file-jump back; path buttons return directly to ancestor directories.
- **Bounded neighborhood**: at most 6 neighbors are shown per page, connected only to currently visible nodes; search covers all nodes of the layer, and paging/filtering changes visible edges.
- **Symbol view limits**: symbol views read by project, index fingerprint and file, returning at most 4,000 related calls; the TypeScript compiler analysis cap is 1,200 candidate files for JS/TS. Dynamic dispatch, reflection and unresolved targets may be missing; languages without call evidence still show existing symbols and file dependencies.

### v2.22 — Linked Architecture Workbench

- **Global graph always visible**: the architecture graph stays on screen while the top dropdown or navigation bar switches between linked views; the right side opens tools, directories, related files and source code (and below the fold on narrow screens).
- **Node drill-down with return path**: clicking a node drills into it; a tool label click returns. Details can be collapsed; fullscreen exits with Esc.
- **Viewport retention**: switching features keeps the graph coordinates; re-fit may occur on canvas resize, project switch or topology add/delete.
- **Evidence-aware highlighting**: orange marks indexed files explicitly matched by paths in the current tool records, deduplicated by path; the "current directory only" toggle narrows the scope; hovering arrows highlights direct dependencies. Records without paths, deleted files and unindexed files cannot be located — absence of a marker must not be read as "no risk".
- **Feature view linkage**: feature views react to tasks, events, scans and runtime evidence; intake and policy configuration stay in modals. Quality risk items jump to the source line (line numbers come from the most recent scan).

### v2.21 — Global Module Graph

- **Aggregation by top-level directory**: directed dependencies are aggregated by default; root-directory files form their own group. A single group enters automatically on first load.
- **Click-through drill-down**: clicking a directory drills down layer by layer (current layer shows only its internal relations); clicking a file traces direct cross-directory dependencies; path buttons navigate back, or search within the current layer.
- **Hover affordances**: hovering shows full names and in/out relations — gold for in-edges, cyan for out-edges.
- **Clarity-first default view** ensures legible font sizes; nodes beyond the canvas are reached by panning, search or fit-to-view. Fullscreen exits with Esc. Background module metrics still follow the indexed module definition and may differ from per-layer group counts.

### v2.20 — Folder-Confirm-to-Upload Flow

- **One flow for home and new-project modal**: after the system folder picker confirms, files are filtered and uploaded automatically; failed uploads can be retried.
- **Two-phase progress**: the progress page marks transfer and index phases separately — upload 100% means the request body has transferred; the server then builds the inventory, parses symbols, and generates dependencies plus the quality baseline. Parse percentage uses stage weights; call analysis shows JS/TS file counts processed.
- **Server-side write optimization**: directory-level create operations are coalesced, with up to 12 concurrent file writes; the first index reuses the just-written file inventory, while later rescans re-check the filesystem; the parser periodically yields the event loop.

### v2.19 — Code Architecture Home Page

- **Pick folder on the canvas**: on first entry, select a project directory in the canvas; after the system picker confirms and filtering results are reviewed, click "upload and generate architecture graph". Uploading to the current server starts indexing automatically — the directory preview appears first, then dependencies update. The browser keeps only the most recent project ID for selection restore; the upload is a project copy, later local changes are not auto-synced.
- **Module → file → dependency drill-down**: clicking a module picks a file from the right side to view directly/indirectly dependent files; arrows point from referencer to target; clicking a node keeps tracing. Up to 20 related files per page; relations come from the static index, so dynamic loads and unresolvable aliases may be missing. Per-project caps: 2,500 filtered files, 100 MB total, 2 MiB per file. Remove credentials before uploading.
- **Run**: `npm ci`, `npm run build`, `npm start` — default port 4174. For production configure access control, project directory allowlist, fixed tokens and a persistent data directory first.

### v2.18 — Stable Graph Rendering, Directed Evidence Aggregation and File Drill-Down

- **Stable incremental graph rendering**: the graph viewport and layout survive ordinary index updates; directed dependency evidence is aggregated with stable IDs, so edges do not flicker or re-wire on every refresh.
- **Searchable module drill-down**: module files can be searched and paginated; each file exposes its source parser, indexed symbols and file-level dependencies alongside an inline preview.
- **Stale source response guard**: the server refuses to serve stale file content after the index has advanced — combined with index revision checks, the Dashboard never shows outdated parser output as current.
- **Registration navigation aligned**: health version and registration navigation are aligned with the architecture-first workspace.

### v2.17 — Architecture-First Workspace

1. **Code Architecture as the default page**: AgentSteward now opens directly into the Code Architecture workspace; the real-time monitoring Dashboard remains available as a separate workspace view.
2. **Empty architecture canvas**: when no source is registered, the workspace shows a designed empty graph canvas with an explicit "no source connected" state, a contextual local-folder picker, a selected-folder summary and an import action.
3. **Dedicated architecture page**: real module/dependency topology, project metrics, a searchable module inspector, a module file list and an inline source preview.
4. **Upload-to-index flow preserved**: a successful import still opens the architecture indexing workspace immediately and the graph is progressively populated from actual parser output.

### v2.16 — Progressive Code Architecture Parsing and Interactive Graph

1. **Enter the parsing workbench immediately after upload**: after the project is written to disk, the upload API synchronously returns the project ID, the initial index status and a directory-level preview; the browser navigates immediately instead of waiting for the full AST, call graph and quality baseline.
2. **Graph first, deep indexing second**: first show the real module and file distribution, then progressively publish module import dependencies and function call/symbol reference graphs; the quality baseline is completed separately in the background.
3. **Observable parsing progress**: the page continuously shows the stage, percentage, processed/total files, module count, LOC, symbols, AST coverage, parse cache hits and syntax diagnostics; errors are displayed in the same workbench without clearing the already-generated graph.
4. **Interactive graph**: the initial architecture workbench uses Cytoscape.js 3.35.x, providing zoom, drag, fit-to-graph, node selection and upstream/downstream neighborhood focusing. Graph edges come only from real indexed relationships; dependencies are never fabricated for visual appeal.
5. **Incremental parse cache**: parsing results are cached by the file SHA-256 content hash; when a file is unchanged, its AST/symbol/import results are reused; changed files are re-parsed, and deleted files naturally disappear from the next generation of the cache. Source reads prefer to reuse the watcher snapshot.
6. **Open-source parser roadmap**: the current high-confidence AST is still produced by the TypeScript Compiler API for JS/TS/JSX/TSX; other languages keep low-confidence lightweight parsing. Tree-sitter and SCIP are designed as future pluggable parsing/indexing adapters; this release does not mark them as enabled.

See [`docs/CODE_INTELLIGENCE.md`](docs/CODE_INTELLIGENCE.md) for details.

### v2.15 — Index Persistence, Background Startup and Incremental Refresh

1. **Compressed index cache**: compute a SHA-256 fingerprint of the real code snapshot and persist modules, files, symbols, dependency edges and the quality baseline in gzip form; after a service restart, the cache is restored only when the current workspace content fingerprint matches exactly; if files have changed or the cache structure is abnormal, indexing runs again automatically.
2. **Startup decoupled from indexing**: before the HTTP service begins listening, only project metadata, file snapshots and file watchers are restored; AST/quality scans are no longer executed synchronously per project; after the service starts listening, existing projects are placed into the background index queue.
3. **Controlled concurrency**: project indexing concurrency is limited by a global Semaphore, 2 projects by default, adjustable via `INDEX_CONCURRENCY` (valid range 1–4), avoiding CPU/memory exhaustion when several large repositories run AST and quality scans simultaneously.
4. **Debounced change rebuild**: filesystem events mark the project index as queued; by default, consecutive writes within 900ms are merged before a new indexing round starts; if a code revision change is detected during indexing, the stale results are discarded and the run is retried, and an outdated READY is never published.
5. **Frontend incremental refresh experience**: Dashboard requests are deduplicated per project and index cycle; project switches or forced retries never reuse stale-cycle requests; the existing code monitoring view keeps displaying during the rebuild with the index stage and progress shown at the top, and the old data is replaced once the new topology is ready.

The index persistence directory is `.data/index-cache/`, and files are written with restricted permissions. Cache corruption, size overflow or fingerprint mismatch are all treated as cache misses and never cause project import failure. The default value of `INDEX_CONCURRENCY` is `2`.

### v2.14 — Index Pipeline from Code Import to Real-Time Monitoring

Browser directory import and server-side workspace registration both enter the same project indexing state machine. The core business pipeline is as follows:

1. **Select folder**: read the relative path through the browser directory picker, filtering hidden directories, dependency caches and oversized files; the upload preserves the project directory hierarchy.
2. **Persist project**: the server validates the relative path, file count, and per-file/total size limits, writes the files into a controlled workspace copy, and initializes the real-time file watcher baseline with the uploaded bytes.
3. **Start indexing**: after the server returns the project ID, a shared indexing task is queued in the background; multiple frontend requests join the same task and never build the AST repeatedly.
4. **Show progress**: the frontend polls the index status API and receives WebSocket events, displaying stages such as scanning files, parsing symbols, building module dependencies and establishing the quality baseline.
5. **Load monitoring page**: after the index reaches `ready`, the frontend requests the Dashboard, showing the real file list, modules, function/class symbols, lines of code, quality status and the module dependency topology; when no static dependencies are detected, this is stated explicitly and no fake connections are generated.
6. **Exception recovery**: on indexing failure, the specific stage and the error cause are kept and a forced retry is available; when indexing succeeded but loading Dashboard subsidiary data failed, only the monitoring view is reloaded and the code is not re-scanned.

#### Project Index API

| Method | Path | Description |
|---|---|---|
| POST | `/api/projects/upload` | Imports the browser-selected directory files; returns the project ID and the initial index status |
| GET | `/api/projects/:id/index-status` | Queries the index status, stage, progress, file count, module count, symbol count and dependency edge count |
| POST | `/api/projects/:id/index` | Starts indexing or forces a rebuild via `{ "force": true }` |
| GET | `/api/dashboard?projectId=...` | Reads real monitoring data, files and module topology after the index is ready |

`ready` means the code state and the module dependency index are available; if the quality baseline fails on its own, the unavailability reason is reported in the quality area but the real code architecture is not hidden. A single-file syntax/AST parse exception degrades to heuristic parsing with diagnostics preserved. The static topology is evidence based on parseable import/require/module-resolution; it is not equivalent to the complete runtime dependency graph.

### v2.12 — Real-Time Code Change Supervision and Code-Block-Level Risk Protection

The core object of AgentSteward supervision is the real code changes that agents make to the isolated work tree while executing development tasks. 2.12 adds before/after version snapshots and code symbol diff analysis on top of the existing task isolation and filesystem watching pipeline: it captures file additions/modifications/deletions, compares JS/TS AST symbols or heuristic symbols of other supported languages, and matches each change against the approved file and code block plan.

#### Real-Time Observation Contents

- **File level**: file additions, modifications and deletions in the work tree; file events are strictly distinguished from code symbol changes.
- **Code block level**: additions, modifications and deletions of symbols such as functions, classes, methods, interfaces, types, enums, constants and properties; line ranges and export attributes are shown where possible.
- **Plan alignment**: `modify/add/remove/refactor` denote explicit code block operations; `review` represents a candidate review point and is not treated as approved; changes that match no code block in the plan file are marked as unplanned.
- **Diff preview**: the Dashboard can expand the real added/deleted source lines. The preview saves only a limited number of lines and redacts common key/token assignments; if the source contains PEM private key markers, no preview is saved. The audit ledger keeps only summaries, symbol names and risk information — never the full source code.
- **Risk handling**: an unplanned whole-file deletion or exported-symbol deletion triggers a critical level and freezes the task; unplanned symbol deletions and public export signature changes trigger high-risk handling. The platform writes an audit event, creates an alert, and sends a pause suggestion to the orchestrator through the existing Agent control Webhook.

#### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/safety/changes?projectId=...&taskId=...&limit=100` | Queries real-time file/symbol-level change records in the task's isolated work tree |

#### Monitoring Boundary and Baseline Integrity

The watcher emits events after the filesystem write completes and a stability wait elapses — 250 ms by default. It is therefore **near-real-time post-hoc observation with fast freezing**, not kernel-level write interception; the first dangerous write may already have happened in the isolated work tree, but it cannot directly pollute the main workspace. The existing `/api/safety/guard/check` pre-write check should still be called by the Agent tool or the orchestrator. To enforce blocking before the first write, the Hook/tool gateway must subsequently become the Agent's only write entry point.

To bound memory usage, the initial snapshot captures at most 2,500 files, at most 2 MiB per file and 64 MiB of total content across the whole isolated work tree; therefore the first modification of an unplanned path also provides a real before/after Diff where possible, while the violation is still judged independently against the allowed scope. Files that never entered the snapshot explicitly show "previous baseline unavailable" at their first modification, instead of mistaking unknown content for a function deletion; after that file completes one valid snapshot, subsequent changes resume per-change comparison. Binary files are never parsed as text Diffs.

### v2.9 — Continuous Health Governance, Business State Commitment and Online Audit Verification

2.9 upgrades continuous health governance from manual scanning to an optional server-side periodic scan, and further strengthens the integrity verification of the governance ledger. The focus is on avoiding the blind spot where "audit events are untouched but the business issue ledger is directly rewritten", and on avoiding evidence gaps being mis-displayed as confirmed quality risks.

#### Continuous Health Scanning

- The "Continuous Health Governance" page of the Dashboard provides a manual full scan and shows whether automatic scanning is enabled.
- Server-side periodic scanning can be configured via `HEALTH_GOVERNANCE_SCAN_INTERVAL_MINUTES`; `0` disables it, and the valid enabling range is 15–1440 minutes. It is disabled by default, so that a high-frequency full re-scan is not triggered automatically before the repository scale has been assessed.
- The scheduled job scans projects in order; manual scans and scheduled scans share the same project-level in-flight Job, preventing concurrent duplicate architecture index builds for the same project.
- A scan refreshes the architecture index, but never executes repository scripts, modifies code or auto-closes issues. A failed scan only writes a server-side log and does not overwrite the previous successful report.
- Project scans are still coordinated within a single AgentSteward service process; multi-replica deployments must migrate to a shared queue/distributed task lock and cannot rely on an in-process Map for deduplication.

#### Business State Summary Bound to the Audit Chain

After every completed health governance state change, the platform computes a state summary of `schemaVersion/projectId/policy/latestReport/issues/scans` and writes it into the `health.state.committed` audit event. If `AGENTSTEWARD_AUDIT_HMAC_KEY` is enabled, the event also receives an HMAC-SHA256 signature. Startup verification, online verification and every subsequent pre-write check all confirm:

1. the previous hash of the audit event and the audit chain tail;
2. the HMAC signature format, signature value and the current key;
3. whether the independent audit header matches the last record;
4. whether the current issue ledger, policy, scan history and latest report match the most recent state summary.

Therefore directly editing `issues`, `policy` or `latestReport` without touching the audit events is also detected. After an anomaly is found, the platform locks the governance write operations of that project in the current service process, preserves the scene, and never automatically re-anchors or overwrites the anomalous files. The new `POST /api/health-governance/ledger/verify` allows manually triggering a re-read from disk and verification; the Dashboard top bar provides a "Verify audit ledger" action.

Historical records created before the upgrade have no state summary event and are marked `legacy-unverified`; they are never disguised as verified. After that project's first new-version governance write completes, subsequent states begin to bind summaries. When HMAC is not configured, the hash chain and state summaries are still verified, but without key-based authentication capability; higher-assurance deployments should still place the key in a Secret Manager/KMS and store backups in external immutable/WORM storage.

#### Health Conclusions and Technical Debt Lifecycle Corrections

- Only when there are low-confidence runtime observation gaps does the report stay `insufficient_evidence`; the presence of a single low-severity reminder does not escalate it to `attention`.
- When a closed issue or an issue "pending manual confirmation of abatement" reappears, it is reopened using its original stable ID, with `previousStatus=reopened` recorded.
- A feature proof that previously passed counts toward the current proof coverage only when the Git workspace is clean, the candidate Commit is non-empty and aligned with the current HEAD; proofs without a Commit remain historical evidence.
- HMAC format errors explicitly fail-closed, so an anomalous signature length never triggers an underlying `timingSafeEqual` exception.

#### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health-governance?projectId=...` | Queries the health report, issue ledger, audit status and scan plan status |
| POST | `/api/health-governance/scan` | Manually triggers a full health scan; shares the task with the same project's scheduled scan |
| POST | `/api/health-governance/ledger/verify` | Re-reads disk and verifies the audit chain, HMAC and business state summary |
| PATCH | `/api/health-governance/issues/:issueId` | Updates owner, handling status, review date and resolution evidence |
| PUT | `/api/health-governance/policy` | Updates the test/runtime evidence freshness policy |

The above endpoints are directly accessible in the default `AUTH_MODE=open` mode; to enable admin token validation, explicitly set `AUTH_MODE=token`.

### v2.7 — Feature Completeness Proof, Runtime Contract Gate and Signed Audit Ledger

2.7 upgrades the feature list into a versioned "feature contract" and generates precise Commit-bound completeness proofs once the Git integration candidate is produced. A proof binds the feature profile version, the contract summary, the Git Blob fingerprints of source files, per-test-case results, runtime deltas and integration Runner verification. If the contract or feature profile later changes, the original proof remains as historical evidence but is marked stale for the current version.

#### Feature Contract

Each feature can maintain:

- observable, judgment-able acceptance criteria, with evidence types of manual acceptance, historical tests or runtime behavior;
- historical test cases that must be executed, with per-case results;
- runtime services, deployment environments, minimum Span sample counts and evidence validity period;
- thresholds for Span error rate increase, P95 latency increase and business failure rate increase;
- whether the `agentsteward.outcome=success/failure` business outcome instrumentation is mandatory.

Runtime contracts are compared using the exact candidate Git Commit, service and environment. Metrics exceeding the feature thresholds are blocking items; when business instrumentation is explicitly required but the sample/coverage is insufficient, it can only be supplemented with evidence or reviewed manually. Runtime deltas still do not replace per-test-case functional tests on the isolated Runner.

#### Completeness Proof and Approval

- Every proof binds the candidate Commit, the feature profile version and the feature contract summary; each associated source file is verified via its Git Blob fingerprint.
- The proof summary and the corresponding `proof.generated` record in the ledger must both be checked, preventing modifications to only the proof JSON without a matching audit event.
- A feature must not be displayed as proven when its files are unmapped, the contract is stale, or the source fingerprints are incomplete.
- Risk waivers are confirmed per stable `findingId`; bulk release by the same risk code alone is not allowed.
- Explicitly failed tests, runtime regressions, candidate Commit mismatches, stale integration/manual/runtime evidence, incomplete source file fingerprints and corrupted audit ledgers are not waivable.
- A manual waiver only means an authorized owner explicitly accepts the specified evidence gap; it does not mean the tests passed and does not change the original proof conclusion.

#### HMAC-Signed Audit Ledger

Configure `AGENTSTEWARD_AUDIT_HMAC_KEY` (a random key of at least 32 bytes) in `.env` to sign newly written audit events with HMAC-SHA256 and maintain an independent ledger header anchor per project. The anchor is stored separately from the data JSON, making it possible to detect truncation of the event tail, stripping of the signature field, missing/rolled-back anchors and wrong keys. After tampering is detected, the platform locks subsequent contract changes and completeness approvals; verification operations never re-sign or overwrite anchors that already showed anomalies.

Configuration suggestion:

```bash
# Generate a random key of 32+ bytes; put it in a Secret Manager and do not commit it to Git
openssl rand -hex 32
```

Configure the generated value as the server-side `AGENTSTEWARD_AUDIT_HMAC_KEY`. The same key must be used on restart and disaster recovery; a lost or silently changed key makes the existing signed ledgers unverifiable. This version does not provide automatic key rotation; before rotating, an audited offline backup and migration plan must be executed.

**Security boundary**: HMAC with detached anchors prevents an attacker who can only modify a single ledger file from tampering/truncating it without a trace, but if the data directory and the key are both fully controlled at the same time, the platform itself cannot provide absolute tamper-proof guarantees. Higher-assurance deployments should host the HMAC key in a Secret Manager/KMS and periodically copy anchors to external immutable/WORM storage. Historical unsigned records are never rewritten to "signed"; after the key is enabled, new events are signed and the Dashboard shows the signature coverage ratio.

#### New APIs and Pages

The feature completeness workbench is managed via `GET /api/assurance`, `PUT /api/assurance/contracts/:featureId`, `POST /api/assurance/contracts/:featureId/attest`, `GET /api/assurance/proofs/:proofId` and `POST /api/assurance/ledger/verify`. The above endpoints require no admin token by default; they can be explicitly protected via `AUTH_MODE=token`. The Dashboard page shows the contract version, proof summary/ledger association, source fingerprint completeness, current/historical proof status, per-item evidence gaps, HMAC signature coverage and independent anchor status.

### v2.5 — Smart Regression Governance Reliability Enhancements

2.5, on top of test drafts, cross-feature anomaly correlation and controlled repairs, focuses on tightening the trustworthiness of test assets and the idempotency of governance operations.

- **Feature test coverage only counts enabled cases**: generated drafts that are to-be-implemented, unverified or disabled are never miscounted as existing test coverage; generating a new draft still fills the real coverage gaps.
- **Model drafts are paired precisely by `draftId`**: the same feature can generate multiple drafts at once — core behavior, symbol coverage, regression reproduction and so on; model results map to drafts by draft ID, avoiding several drafts being overwritten into a single test per `featureId`. Drafts without a reliable match keep the rule-generated version; ownership is never guessed.
- **Bounded model context**: a single model-assisted request passes at most 40 drafts/feature summaries; the excess keeps local rule drafts, avoiding overlong contexts and unbounded output.
- **Test approval idempotency**: test case IDs are stably derived from draft IDs. Repeated requests, or a service restart in the middle of "create task / register case / update draft", reuse the existing test case instead of creating duplicate coverage assets.
- **Test activation still requires precise evidence**: a test can only be enabled by a human after the target `testCaseId` passes case-by-case on the corresponding Git Commit; disabled drafts do not count toward existing coverage.
- **Repair suggestion evidence threshold**: only findings reaching "strong correlation" or "high correlation" may generate repair task suggestions; "possible correlation / insufficient evidence" can only enter manual root-cause investigation and must not be automatically converted into a repair task.
- **Repair commands inherit feature test configuration**: repair tasks prefer the whitelisted commands of the enabled tests of the affected feature (for example `pytest`); only when no usable configuration exists is the `npm test` default used; all commands are still re-whitelisted by the trusted Runner.
- **Repair approval idempotency**: re-approving a repair suggestion that already created a task returns the existing task instead of creating a duplicate task plan.

These enhancements never make model-generated code automatically written into the repository, nor do they lower the original isolation Worktree, Runner verification and human integration requirements.

### v2.4 — Smart Test Generation, Cross-Feature Regression Correlation and Controlled Repairs

2.4 adds a "Smart Regression Governance" workbench on top of feature-level runtime deltas, bringing test gaps, cross-feature anomaly correlation and repair tasks into a single human-controlled workflow.

#### Automated Test Design

The platform generates test design drafts by combining the affected features/symbols from task impact analysis, feature acceptance criteria, existing historical test coverage and the latest delta regression results. When no LLM is configured, structured rules generate the drafts; after a model API Key is configured, it can assist in enriching test names, preconditions, execution steps, assertions and reference code drafts.

Important boundary: model output is only a **test design pending review**; it is not written into the user's repository, not executed automatically, and not added automatically to the valid regression set. After human approval, the platform creates a feature test record that is disabled by default and establishes an independent "test implementation task" through the standard Task Planner. The Agent needs to implement the real test code in the isolated Worktree. After the test code is merged, the trusted Runner explicitly runs that case; the platform must receive the per-case `passed` result of the exact `testCaseId` and the corresponding Git Commit before an admin can enable that case. A whole `npm test` command exiting with code 0 without per-case attribution never auto-enables.

The file paths suggested by test drafts are references only; they do not imply an existing test file. The imports, Fixtures, assertions and test frameworks in the code drafts must be implemented by the Agent/engineer against the real project; the platform never treats templates as executable tests.

#### Cross-Feature Anomaly Correlation Analysis

Features in the `regression`, `watch` and `insufficient` records can enter correlation analysis. The correlation algorithm aggregates:

- the direct/indirect relationship between the feature and the task's changes in the static impact graph;
- whether a nested Span path exists between the changed symbols and the feature's symbols in the sampled OTel Traces;
- whether the candidate Git Commit matches the task's commit;
- whether the baseline/candidate come from the same service and deployment environment;
- whether the feature's precise historical tests show failures;
- whether the candidate run's error samples reach the minimum evidence threshold.

The analysis levels are high correlation, strong correlation, possible correlation and insufficient evidence. **These levels express correlation strength, not formal causation.** Shared services, dependencies, environments or traffic structures can cause co-movement. Only when a clear runtime regression appears and multiple evidence classes are highly correlated does the platform pause the correlated task and trigger a severe alert; low-confidence situations are never automatically blamed on the current task.

#### Controlled Repair Workflow

Analysis results can generate repair task suggestions listing the affected features, evidence, acceptance criteria and safety constraints. Only after the engineering owner approves does the platform create a new pending-review task plan through the existing Task Planner. A repair task still needs its code-block-level plan re-reviewed before an isolated Worktree is created; it never automatically modifies files, creates a writable workspace, merges, or moves the main branch.

#### New APIs

The following governance endpoints require no admin token by default (`AUTH_MODE=open`); after explicitly setting `AUTH_MODE=token`, they uniformly require the admin token:

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/engineering/intelligence?projectId=...` | Queries test drafts, causality analyses and repair suggestions |
| POST | `/api/engineering/tests/synthesize` | Generates test design drafts from task/delta records |
| POST | `/api/engineering/tests/:draftId/approve` | Human approves a test draft and creates a test implementation task |
| POST | `/api/engineering/tests/:draftId/verify` | Explicitly verifies the disabled test on an isolated Runner |
| POST | `/api/engineering/tests/:draftId/activate` | Enables a test after precise per-case results and Commit pass |
| POST | `/api/engineering/causality/analyze` | Analyzes cross-feature correlation between delta anomalies and task changes |
| POST | `/api/engineering/repairs/propose` | Generates repair task suggestions from correlation evidence |
| POST | `/api/engineering/repairs/:proposalId/approve` | Human approves and creates a regular task plan |

A `/api/engineering/tests/synthesize` request body can contain `projectId`, `taskId`, `comparisonId`. If a model API Key is configured, the model can help enrich the test drafts; even when `LLM_AUTO_ANALYZE` is not enabled, this endpoint calls the model with an independent prompt only when a Key already exists, and on failure falls back to local rule drafts and returns a warning.

#### New Dashboard

"Smart Regression Governance" is added to the left navigation, including:

- an automated test design workbench with code draft preview;
- test draft approval, independent implementation tasks, trusted Runner verification and activation status;
- cross-feature anomaly correlation scores, evidence items and confidence;
- repair task suggestions, human approval and new task plan links.

### v2.2 — Feature-Level Before/After Delta Regression: From Code Impact to Runtime Evidence

2.2 further strengthens version-aware feature delta regression on top of 2.1's runtime evidence. The platform can capture the pre-change baseline for affected features, recording Span counts, error counts, latency histograms, explicit business outcomes and historical test case states per feature/service/environment; after the candidate version is deployed to staging, Git Commit or `service.version` isolates and compares the new code's runtime data against the baseline. Delta results enter the task approval gate: clear historical case regressions and significant error-rate/business-failure-rate degradation with sufficient samples block the approval; insufficient samples, mixed versions, unattributed versions, test results that cannot be precisely attributed, or incomparable metrics go to manual review — "no problem observed" is never automatically equated with a clean pass.

#### Candidate Version Identification Priority

1. **Git Commit (preferred)**: read `vcs.revision`, `deployment.revision` or `service.commit` on the OTel Resource or Span. The task's commit SHA can be explicitly passed via the `candidateCommit` delta API parameter. Even when `service.version` is unchanged, different code commits under the same service version can be isolated.
2. **Service version**: when there is no Commit, the `candidateVersion` can be explicitly specified via `service.version`, or the unique new version that appeared after baseline capture is auto-detected.
3. **Manual review**: when multiple new Commits/service versions are mixed, only old versions are observed, versions/Commits are not reported, or the candidate cannot be uniquely identified, no automatic stable conclusion is produced.

The baseline also saves an hourly watermark snapshot. If the baseline and candidate observations fall in the same hourly bucket, the platform subtracts the Commit/version samples before the capture time, so old traffic is not mixed into the candidate version. If a user-explicitly-filled `service.version` equals the baseline's, the platform first looks for the unique new Commit that appeared after the baseline; if the new and old code still cannot be distinguished, it goes to manual review only. Spans with neither version nor Commit are separately marked as unattributed evidence; known old Commits are excluded even without `service.version` and are never mistaken for candidate traffic.

#### Metric Semantics and Safety Gate

- **Span error rate**: the proportion of OTel Spans with Error status; not equivalent to the business request failure rate.
- **Business success/failure rate**: compared only when applications explicitly report `agentsteward.outcome=success/failure` or `app.outcome` and the coverage reaches the threshold.
- **P50/P95**: approximated with finite-bound histograms. If the quantile falls into the highest overflow bucket (current upper bound 10 seconds), it only means "at least the bucket upper bound"; the platform requires manual review and never computes a fake latency stability figure from the lower bound value.
- **Sample threshold**: both the baseline and candidate samples must reach the configured thresholds. A single Span or a handful of sampled results cannot prove feature stability.
- **Historical tests**: a test that passed at baseline is attributed to the feature regression only after the candidate phase returns exact `testCaseId` results and a failure; a whole suite failing without per-case results is marked unattributed and requires review.
- **Conclusion boundary**: `stable` means no significant degradation was found under the current version identification, samples, window and metric thresholds; it is not an absolute proof of feature correctness. Runtime delta cannot replace historical functional regression on the isolated Runner.

The Dashboard's "Feature Delta Regression Center" supports capturing baselines, specifying candidate service versions/Commits, and viewing per-feature runtime metrics and test deltas. The endpoints are `POST /api/runtime/baselines/capture`, `POST /api/runtime/baselines/:baselineId/compare` and admin query endpoints; the compare endpoint accepts `candidateCommit` or `candidateVersion`.

### v2.0 — Runtime Behavior Evidence: Static Graph + Runtime Execution + Feature Assets

2.0 maps OTel code-level Spans to the static symbol graph, human-confirmed feature profiles and historical test cases, and persists them as hourly-aggregated runtime evidence (keeping at most the latest 720 hourly buckets). The Dashboard adds a "Runtime Evidence" page providing observation windows, activity time distribution, the full-feature runtime observation matrix, code symbol execution records, service versions, Agents, error Spans, associated tests and Trace parent/child Span nesting. Task planning and feature impact analysis also read this runtime evidence, helping identify high-frequency change paths and affected features. Affected-feature cards show the observed service versions, deployment environments and error Spans; if an affected feature already has error Spans in the baseline window, an "existing runtime error baseline" medium-risk hint is formed, requiring a before/after development comparison, but historical errors are never directly judged as defects of the current code.

#### OTel Code-Level Attributes

The platform receive endpoint is `POST /api/otel/v1/traces`, using `Authorization: Bearer <token>` (only required when `AUTH_MODE=token`). In addition to the standard OTLP Trace fields, applications are advised to set the following on active Spans:

| Attribute | Purpose | Requirement |
|---|---|---|
| `code.filepath` | Relative source file path within the repository | Strongly recommended; cross-checked against indexed files when mapping |
| `code.function.name` | Function/method identifier | Strongly recommended; used for precise code symbol mapping |
| `code.namespace` | Class, module or namespace | Optional; helps disambiguate same-name symbols |
| `code.lineno` | Code line number | Optional; assists line-range matching |
| `agentsteward.feature_id` | Registered feature ID | Optional; only IDs existing in the feature list are accepted |
| `test.case.id` | Registered historical test case ID | Optional; only IDs existing in the test library are accepted |
| `service.version` | The version of the observed service | Strongly recommended; supported as both a Span attribute and a Resource attribute |
| `vcs.revision` | The running Git Commit SHA | Preferred field for delta regression; supported as Span/Resource attribute; inject the actual commit SHA into every build |
| `deployment.environment.name` | Environment (dev/staging/prod, etc.) | Recommended; supported as a Span or Resource attribute |

A sample integration helper is at `examples/otel-runtime-evidence/agentStewardCodeEvidence.mjs`. Applications must install `@opentelemetry/api` themselves and call it on an active OTel Span:

```js
import { withCodeEvidence } from './agentStewardCodeEvidence.mjs';

export async function createInvoice(input) {
  return withCodeEvidence({
    filePath: 'src/invoice/service.ts',
    functionName: 'createInvoice',
    namespace: 'InvoiceService',
    line: 42,
    featureId: 'feat_invoice',
    testCaseId: 'tc_invoice_create',
    serviceCommit: process.env.GIT_SHA // Git Commit exactly matching the deployed binary
  }, async () => {
    // existing business logic
    return invoiceService.create(input);
  });
}
```

Report repository-relative paths; absolute paths are accepted only when the suffix uniquely matches an indexed file, and same-name files are never guessed; the event history keeps only relative paths or file names, and the original host paths are used only for in-memory matching at the current time, never written into event logs. `service.version`, `vcs.revision` and the deployment environment usually live on the OTel Resource, so the platform reads both Resource and Span attributes. Delta regression aligns candidate code by `vcs.revision` first; build/deploy pipelines should inject the actual Git SHA into the OTel Resource, or pass `serviceCommit` to set the attribute when using the Span-level helper. Event logs keep only the necessary whitelisted attributes; arbitrary OTel attributes (for example Authorization, SQL statements or raw absolute file paths) are never persisted. When the OTel SDK has no active Span, the sample helper returns `false` and never creates a Trace on its own.

#### Interpretation Boundaries of Runtime Evidence

- The feature matrix always lists every feature in the feature list. Features with no Spans in the current observation window show "no observation" instead of being hidden, marked unused or marked safe.
- A runtime Span proves that some observed execution happened in a specific environment, service version and sampling window; it is not test coverage, total business requests, a complete call graph, or a proof of feature correctness.
- Span parent/child relationships are runtime execution nesting evidence and are never confused with static language-level function call edges.
- When file paths, function names, namespaces and line numbers cannot be matched uniquely, the platform keeps the unmapped evidence and does not guess symbol ownership.
- Error-status Spans may come from expected exceptions, business rejections or upstream failures; Span error alone cannot be used to judge the code as defective.
- Hourly aggregation is currently used; the full raw OTLP Span history is not retained. For long-term raw Trace queries, an independent OTel Collector/Trace backend (for example Jaeger or Tempo) should be configured alongside; AgentSteward keeps the engineering evidence associated with features/symbols.

Runtime evidence query (no auth by default; optional token mode): `GET /api/runtime/evidence?projectId=<id>&windowHours=24`. `windowHours` supports 1–720. Task planning reads 24-hour runtime evidence in both the preliminary and final impact analysis; when a different window is needed for formal task policy, it should be extended through API configuration instead of treating runtime evidence as a fixed truth.

### v1.5 — Secure Development Loop: Isolate First, Then Verify, Then Approve

> The core goal is not to promise "absolute zero risk" (no single application can mathematically guarantee zero risk against any external program with write permission), but to confine risk inside the task isolation zone and place unbypassable verification and human approval gates before the main branch/official release. Production must enable the Agent write Hook, container/OS permission isolation and a trusted CI Runner at the same time.

#### 1. Workflow and State Machine

1. **Safety baseline**: the platform first captures a snapshot of the current work tree with a temporary `GIT_INDEX_FILE`, creating `refs/agentsteward/snapshots/<project>/<snapshot>`. It does not move user branches or modify the user's staging area. Non-ignored untracked files also enter the snapshot; Git-ignored files do not.
2. **Baseline verification**: an independent verification Runner runs whitelisted commands on the baseline snapshot. Only with `baselineVerification.status=passed` can the Agent pass the pre-write check. Without a Runner, without test commands, or on baseline failure, the task stays in `awaiting_baseline` / `frozen` and the Agent is not allowed to start writing.
3. **Isolated development**: each task creates an independent Git worktree and an `agentsteward/tasks/...` branch. `allowedPaths` must be declared; multi-agent sets can be limited to task members via `agentIds`. Every atomic file write by the SDK must pass `withWriteLease()` (or `assertWriteAllowed()` + `releaseWriteLease()`) beforehand; multiple files cannot be written consecutively after a single check. The write guard checks symlink paths; commit snapshots also check Git symlink/submodule objects and block integration when found.
4. **Real-time audit**: the platform watches both the task worktree and the original main workspace. Out-of-scope paths, hard-protected paths, deletions, post-commit drift and main-workspace bypass modifications trigger freezing, Dashboard alerts and orchestrator control Webhooks. The Agent can actively pull halt instructions with `getSafetyAlerts()`; high/severe alerts require stopping writes and waiting for manual handling. Tasks frozen by real-time semantic audit must first have the alert manually confirmed, and then an admin performs the unfreeze with a documented reason.
5. **Change verification**: on commit, an immutable commit snapshot is established, counting additions/deletions/renames, out-of-scope paths, mass deletions and interface changes, and running change tests on the independent Runner. Tests must pass or be present; otherwise the approval cannot proceed.
6. **Integration candidate verification**: the platform rehearses the target branch against the task commit with `git merge-tree --write-tree` to detect merge conflicts, then executes the third-stage integration tests on the candidate worktree. Only when all three stages — baseline, change and integration candidate — pass does the state enter `awaiting_approval`.
7. **Human approval**: the approver must fill in a review comment. The platform creates a two-parent Git integration commit and writes `refs/agentsteward/promotions/<project>/<task>`. **The main branch is never moved or released automatically**; the formal merge still goes through a controlled Pull Request/CI process.

#### 2. Version Snapshot, Recovery and Rollback Principles

- Checkpoints are retained as Git commit objects plus AgentSteward-specific refs. The user's original HEAD, branches and index are never changed by the safety snapshot flow.
- Snapshots contain tracked files and work tree content not ignored by `.gitignore`; ignored files (for example dependency caches, key files) do not enter snapshots. Do not commit keys to Git.
- "View recovery directory" creates a detached worktree based on the specified snapshot while the original workspace stays unchanged; the further "Prepare verified rollback" generates an independent recovery commit from the snapshot Tree + the current target branch HEAD, executes recovery verification on the trusted Runner, and on success writes `refs/agentsteward/recoveries/...`. That ref can be pushed as a recovery branch and a PR created; the platform never performs `reset --hard`, force-push, or auto-moves the main branch.
- After a task is rejected, the isolated work tree and evidence are kept for investigation; after fixes, the task can be restarted and re-submitted under human verification.
- Snapshot refs, task branches, commit snapshots and promotion refs all live in the same Git repository's ref namespace. Production must still back up the Git repository and `DATA_DIR`; remote mirrors and offline backups are recommended.

#### 3. Smart Audit and Alerting

After enabling "AI review on change", the task semantic audit hands the model the task description, acceptance criteria, allowed paths, the changed file list and a redacted Diff, requiring output on goal alignment (aligned/partial/drift/uncertain), potential regressions, affected existing features, missing acceptance items and suggested actions. Real-time watching is rate-limited per task, and a full audit runs at task submission. `drift`, `uncertain`, model-audit failure or critical risk blocks/freezes; `partial` and high risk enter manual review. Model judgment is a risk signal, not a correctness proof; the final decision still rests with isolated tests and human approval. Code and Diffs are passed to the model as untrusted inputs, and the model must not execute any instructions inside them; confirm the code egress policy before enabling.

| Risk | Platform action | Agent/Human handling |
|---|---|---|
| Write beyond the task scope | Pre-write 423 rejection; file watcher secondary detection | Agent stops writing; orchestrator re-plans or a human expands the task scope |
| Modifying keys, credentials, security policy or CI workflows | Hard-protected paths rejected/frozen directly | The Agent is not allowed to unlock by itself; an admin must handle it |
| Dependency manifests, database migrations, infrastructure changes | Allowed to propose within explicit scope, but flagged for high-risk dedicated review | Check lock files, forward/backward compatibility, deployment order and rollback paths |
| File deletion / mass deletion / interface changes | Risk analysis, diff review and test gate | Check callers, dependents, public interfaces and historical behavior |
| Modifying again after the review snapshot | Compare the commit snapshot with the current Tree; freeze the task | A full re-review must be submitted; approving the old snapshot is not allowed |
| Main workspace modified directly, bypassing isolation | Freeze the project's active tasks and generate a severe alert | Orchestrator pauses the Agent; a human confirms the source and establishes a new snapshot |
| Audit log hash chain broken | Dashboard shows the audit anomaly; locks approval/snapshot/recovery operations | Preserve the scene, let an admin investigate; never silently ignore or rewrite logs |

Safety operations are written to `DATA_DIR/safety-audit/<projectId>.jsonl`, each record containing the previous record's hash and its own SHA-256. Startup validates line by line; tampering, missing lines or a broken chain sets `auditIntegrity.valid=false` and locks safety operations. This mechanism detects common offline tampering, but cannot resist a high-privilege attacker who simultaneously controls the application host, the data directory and all backups; production is advised to sync audit copies to remote WORM/object-lock storage.

#### 4. Independent Verification Runner (Required for Production Safety)

AgentSteward **never executes `npm test`, `pytest` or other scripts from the repository inside the API process**, because project test scripts are essentially project code that can contain arbitrary behavior. Verification is synchronously delegated to an independent trusted Runner via `AGENT_VERIFICATION_RUNNER_URL`:

```dotenv
AGENT_VERIFICATION_RUNNER_URL=https://ci-runner.internal/agentsteward/verify
AGENT_VERIFICATION_RUNNER_TOKEN=<strong-random-token>
```

AgentSteward sends a JSON with a Bearer Token to that URL:

```json
{
  "projectId": "prj_xxxxxxxx",
  "taskId": "task_xxxxxxxx",
  "stage": "baseline | change | integration | recovery",
  "command": "npm test",
  "worktreePath": "/workspace/.agentsteward-worktrees/...",
  "commit": "<git-commit-sha>",
  "readOnlySource": true
}
```

The Runner returns:

```json
{
  "status": "passed",
  "runnerId": "isolated-ci-01",
  "output": "test suite passed"
}
```

`status` can only be `passed` or `failed`. The command must be on the platform whitelist; the Runner must also re-validate the command and must not trust the request fields directly. The Runner should share the same absolute work tree mount path as AgentSteward, or implement a secure Git fetch/checkout adapter; each run uses a one-shot container/sandbox, disables the default network, uses a read-only base image, limits CPU/memory/PID, drops Linux capabilities, and confines writable output to a temporary copy. Do not expose the Docker Socket to the Agent container. If no Runner is configured, tasks stop at the baseline verification state and `assertWriteAllowed()` fail-closed rejects all code writes.

The current Runner adapter already implements request, timeout, authentication, result normalization and stage distinction; the actual execution isolation, dependency pre-installation, test environment images and CI credentials are the responsibility of the enterprise trusted Runner. This is an intentional security boundary, not a missing local shell execution feature.

#### 5. Example OS Isolation for the Agent Runtime

`examples/agent-container/compose.yaml` provides an isolated runtime template: the container mounts only a single task worktree, never the main project directory, parent directories, the host home or the Docker Socket; the container rootfs is read-only, runs as a non-root user, drops all capabilities, and limits the process count, CPU and memory. The README in that directory explains the network egress policy and running conditions.

This step is the key to preventing agents from bypassing the SDK. The SDK write guard, file leases and real-time monitoring can only constrain cooperative tool calls; to prevent host-level bypass writes, the container mounts and OS permissions must make the main workspace simply invisible to the agent. Production should also restrict the agent's network egress via a Kubernetes NetworkPolicy, a controlled egress gateway or host firewall.

#### 6. New Safety Hooks for Agent Integration

```js
// Each file's every atomic write acquires its own lease; withWriteLease releases it in finally.
await agentSteward.withWriteLease({
  taskId: 'task_xxxxxxxx',
  filePath: 'src/features/audit/service.ts'
}, async ({ writeLease }) => {
  await actualAgentFileTool.write('src/features/audit/service.ts', patch);
});

// Periodically check alerts in the orchestration loop; pause the current Agent Run on critical/high
const safety = await agentSteward.getSafetyAlerts({ taskId: 'task_xxxxxxxx' });
if (safety.shouldPause) {
  throw new Error(safety.instruction);
}
```

Safety endpoints:

- `POST /api/safety/guard/check`: pre-write check for the Agent and request a 60-second exclusive lease on that file; HTTP 423 on rejection. The lease is persisted and enters the hash-chain audit.
- `POST /api/safety/guard/release`: the same Agent releases the file lock with the lease Token; a wrong owner or wrong Token is rejected.
- `GET /api/safety/agent/alerts?projectId=...&agentId=...&taskId=...`: reads the pending safety alerts of the current Agent/task.
- The pre-write check also blocks high/critical alerts of the current task that have not been human-confirmed; the Agent is allowed to continue only after human confirmation.
- Different Agents of the same task can modify different files in parallel; only one Agent can hold the lease on the same file at the same time. The lease is 60 seconds by default and must wrap short, single-file atomic write operations; the lock expires automatically on timeout or process crash.
- `POST /api/safety/tasks`: creates an isolated task (no auth by default; optional token mode).
- `POST /api/safety/tasks/:taskId/submit`: submits the diff and verification (no auth by default; optional token mode).
- `POST /api/safety/tasks/:taskId/approve`: human approval and promotion ref generation (no auth by default; optional token mode).
- `POST /api/safety/recovery`: creates a non-destructive recovery work tree (no auth by default; optional token mode).
- `POST /api/safety/recovery/prepare`: generates a Runner-verified standalone rollback candidate commit from the snapshot (requires a snapshot ID, target branch, whitelisted verification command and human reason; admin token).

**Important boundary:** semantic audit requires `LLM_AUTO_ANALYZE=true` and a configured model API Key; if enabled but the model is unavailable, safety tasks enter the audit-failure block. When disabled, this is explicitly displayed as not configured, and the process must rely on human review and automated tests; it never claims the model completed the audit. SDK Hooks are a cooperative protocol, not OS-level mandatory access control. If the Agent can still reach the main workspace, a host Shell, the Docker Socket or other uncontrolled file write channels, it can bypass the SDK. Production must mount only the task worktree into the Agent container and block main-workspace write permissions through filesystem permissions/container mount isolation; the main-workspace watcher serves only as a second bypass-detection layer and cannot replace permission isolation.

#### 7. Current Deployment Topology Boundary

In the current version, task state is persisted as atomic JSON files, and file leases use a single-process in-memory index with synchronous disk writes; it is suited for a **single AgentSteward API instance managing one or more projects**. Do not mount the same workspace directly to multiple independent API replicas and expect leases to auto-mutually-exclude across nodes. A production high-availability deployment should first upgrade leases to Redis/database atomic conditional writes (with fencing tokens), migrate task state to a transactional database, replicate audit logs asynchronously to remote WORM storage, and only then enable multiple replicas. The current version makes no claim of cross-instance distributed locking.

### 2. Platform Core Capabilities and Engineering Boundaries (v1.3 baseline)

This round, on top of v1.3, further strengthens the Dashboard's real-time situation semantics and multi-agent runtime: the activity pulse is counted by platform receive time, so long-running Spans are not wrongly excluded at their end; the current file carried by an online Agent heartbeat directly enters the architecture highlight; the final task state aggregates the latest received state. Workspace path validation rejects both cross-platform POSIX/Windows absolute paths and out-of-bounds paths; the data directory, imported sources and event logs adopt stricter local file permissions.

| Capability | v1.3 implementation | Engineering boundary |
|---|---|---|
| Dashboard overview | Six KPI categories, quality status, Git branches, AST coverage, activity pulse, architecture hotspots | Statistics cover only the events collected by the platform and the current project code |
| Semantic architecture | TypeScript Compiler API extracts JS/TS/JSX/TSX symbols, line ranges, imports and syntax diagnostics | Not a full type checker currently; Python/Go/Rust/Java etc. use heuristic parsing |
| Dependency impact | Cross-module relative import edges, dependents and module hotspots | tsconfig path aliases, the full build system and dynamic dependencies are not yet resolved |
| File watching | Chokidar watches add/modify/delete with real-time Diff and file location | Only observes regular files accessible under registered directories; ignores hidden directories and dependency build directories |
| Change attribution | Two-channel of Agent reports + filesystem facts; attribution only for a unique candidate, multi-agent concurrency marked ambiguous | Best practice is still reporting operationId/traceId in the Agent's file write Hook |
| Multi-agent Trace | Trace/Span/Parent Span tree, team and task association | Any Agent SDK must propagate the same traceId and parentSpanId |
| OpenTelemetry | OTLP/HTTP JSON Trace receive endpoint | Currently focused on Trace; a full Metrics/Logs Collector is not implemented |
| External quality scans | Imports SARIF 2.1.0, unifies error/warning/note severity | Scanners are still executed by CI/isolated Runner; the platform never executes untrusted code |
| Test feedback | Receives test count, failure count, duration, coverage and report links | Reported back via Agent Hook or CI; test commands never run in the API process |
| Quality gate | High-risk blocking, medium-risk budget, required tests and minimum coverage; policy persisted | Gate conclusions require CI/CD to explicitly call and execute pass/block |
| Persistence | Project event JSONL logs, test and SARIF result recovery, quality policy files | Single-node local persistence; production advised to migrate to PostgreSQL/ClickHouse |
| Engineering security | Agent Token, constant-time comparison, CORS/WS Origin validation, path whitelist, hidden file protection, request limits | The admin API has no built-in user auth/RBAC yet; production must enable SSO/RBAC behind a reverse proxy |

### 3. Dashboard Information Architecture

#### Top Situation Metrics

- Logical modules: the number of top-level logical modules and identifiable semantic symbols in the current codebase.
- Code scale: the number of manageable files and counted lines.
- Active agents: the number of Agents active within the last 45 seconds.
- 24H changes: code changes reported by Agents or confirmed by the filesystem; unattributed changes are counted separately.
- Collaboration chains: the number of task execution chains with a traceId recently.
- Quality risks: high/medium-risk items after merging built-in rules and external SARIF.

#### Code Structure and Changes

The module map forms the logical structure by directory. Each module carries the file count, LOC, symbol count, dependent modules and the currently active files. Selecting a module allows browsing files; selecting an activity event shows the corresponding Diff, line numbers, Agent, task, tool, change intent and risk analysis on the right.

Filesystem events are the source of truth for "what actually changed on disk"; Agent events are the context source for "who is executing what task". The two are auto-associated only when a unique Agent candidate exists for the same project, the same file and within a 15-second window; when multiple Agents hit simultaneously it is marked `ambiguous`, and responsibility is never guessed.

#### Multi-Agent Trace

It is recommended to treat one user request/software requirement as one Trace, and Agent Runs, Planner/Coder/Reviewer/Test Runner, tool invocations and key file operations as Spans. Child Agents inherit `traceId` and record the invocation relationship via `parentSpanId`. The Dashboard shows the Span tree, Agent count, execution time and failure status.

#### Quality Gate

Quality conclusions are aggregated:

- Built-in lightweight rules: `debugger`, `eval`, suspicious debug logs, TODO/FIXME, weak type constraints and overlong code lines.
- External SARIF: results such as Semgrep, CodeQL, ESLint SARIF and dependency security scans are recommended.
- Automated tests: CI/Agent reports pass/fail/error, test counts, coverage and duration.
- Project policy: whether high-risk issues block, the medium-risk budget, whether tests are required, and the minimum coverage.

**The gate is only a decision interface; it never automatically blocks commits or deployments.** CI/CD should request `/api/quality/gate/evaluate` before merging or releasing and decide whether to pass based on `gate.status`.

### 4. Startup and Deployment

Requires Node.js 20+ and npm.

#### Local Development

```bash
cp .env.example .env
# For local development WORKSPACE_ROOTS can be left empty first; safety tasks must configure AGENT_VERIFICATION_RUNNER_URL
npm install
npm run check
npm test
npm run dev
```

Development addresses:

- Web Dashboard: <http://localhost:5173>
- API: <http://localhost:4174/api/health>
- WebSocket: `ws://localhost:4174/ws`

Local development mode registers directories accessible to the backend process by default. Registering a server-side directory means the backend process can read the code files under that path that it has permission to read; register only trusted workspaces.

#### Docker Deployment

```bash
cp .env.example .env
# If `AUTH_MODE=token` is enabled, set AGENT_API_TOKEN to a random token generated by openssl rand -hex 32
mkdir -p data workspaces
# The container runs as the node user (UID 1000); ensure the data directory is writable on first deployment
sudo chown -R 1000:1000 data workspaces
# If an isolated Runner is configured, ensure its runtime identity can also read the task worktree; the Runner should use an independent read-only source snapshot / temporary write layer
# Configure AGENT_VERIFICATION_RUNNER_URL and AGENT_VERIFICATION_RUNNER_TOKEN in .env, otherwise safety tasks fail-closed at baseline verification
# For real-time watching of server-side original directories, mount the repositories to monitor into ./workspaces
# Docker Compose by default exposes the Dashboard only to the host 127.0.0.1:4174, and the default `AUTH_MODE=open` is convenient for feature acceptance
docker compose up -d --build
```

Access <http://localhost:4174>. The in-container workspace is mounted at `/workspace`; in production mode `WORKSPACE_ROOTS=/workspace`, allowing only that whitelisted directory or platform-managed import copies. Events, project metadata, quality policies and model configuration are kept in `./data`.

If external access is provided via Nginx/Traefik: do not expose the default open mode directly to the public internet; before public deployment explicitly enable `AUTH_MODE=token` and configure TLS, OIDC/SSO, RBAC, and access logs on the reverse proxy, and add the proxy domain to `CORS_ORIGINS`. In the default open mode, the admin API and Agent report Tokens are not validated; enabling `AUTH_MODE=token` uniformly validates the server-side token.

#### Console Access and Model Connection (2.16.0)

- Default `AUTH_MODE=open`: all Dashboard pages and platform admin APIs can be opened and operated directly, with no admin token popup.
- To enable admin API token validation in shared/public environments, set `AUTH_MODE=token` and configure `ADMIN_API_TOKEN`. For this round's development and testing, keeping the default open mode is recommended.
- In the default open mode, Agent/OTLP reporting also needs no Token, making it easy to verify the collection pipeline directly; after setting `AUTH_MODE=token`, token validation is uniformly enabled for the admin API and Agent/OTLP reporting.
- The model Base URL supports both `http://` and `https://`, connecting to local and intranet model services; whether an API Key is needed is decided by the model service itself.

### 5. Registering a Codebase

#### Local Directory Selection

In the console click "Register codebase" → "Browse local folder" and select the code repository through the system folder picker. The browser uploads the source and config files in the selected directory as a platform-managed workspace copy, after which the platform performs architecture parsing and continuous monitoring. To avoid uploading build artifacts and dependency caches, `.git`, `node_modules`, `dist`, `build`, hidden directories and so on are excluded; a single import is limited to 2,500 files and 100 MB.

**Important boundary:** the browser security model does not allow a web page to hand the absolute path of the user's computer directly to a remote service process, nor can it let a remote backend directly watch the original directory on the user's computer. Therefore the browser-picked mode monitors the uploaded copy and never auto-syncs subsequent local changes. If continuous watching of the original directory is required, mount the code repository on the host where the AgentSteward service runs and configure `WORKSPACE_ROOTS`; the server-side management mode is intended for deployment admins only and does not expose manual path input in the regular registration UI.

#### Browser Directory Import

After clicking "Browse local folder", select the repository with the system directory picker; the frontend first shows the filtered results, then uploads the relative paths and file contents into the platform workspace. Current limits: at most 2,500 files, 2 MiB per file, 100 MiB total. Files exceeding the limits, hidden directories, dependency caches and build artifacts are excluded at selection time; the server also re-enforces the file-count, per-file-size and total-size limits. The platform monitors the uploaded copy and does not auto-sync subsequent changes on the original computer.

### 6. Agent Integration

The platform does not require LangGraph, AutoGen, CrewAI, the OpenAI Agents SDK or a custom Runtime to use one framework. It is recommended to encapsulate collection in the unified Hook/Middleware layer of the Agent Runtime instead of having each Agent business logic implement it individually.

#### Standard Event API

`POST /api/agent/events`

```http
Authorization: Bearer <token> (only required when `AUTH_MODE=token`)
Content-Type: application/json
```

```json
{
  "projectId": "prj_xxxxxxxx",
  "agentId": "coder-01",
  "agentName": "Code Implementation Agent",
  "agentRole": "coder",
  "teamId": "delivery-swarm",
  "parentAgentId": "orchestrator-01",
  "traceId": "trace-20261128-001",
  "taskId": "run-001",
  "task": "Split the authentication logic and keep the API compatible",
  "action": "modify",
  "phase": "implementation",
  "status": "running",
  "filePath": "src/auth/service.ts",
  "lineStart": 42,
  "lineEnd": 68,
  "summary": "Extract token validation logic",
  "diff": "@@ -42,3 +42,8 @@\n- old code\n+ new code"
}
```

It is recommended to report at nodes such as task start, tool invocation, file write, Patch application, code commit, test start/end and task end. The heartbeat endpoint is `POST /api/agent/heartbeat`, recommended every 10–20 seconds.

#### Node.js Integration SDK

The example is in `examples/agent-hook/agentStewardClient.mjs`, has no third-party dependencies and supports:

- `report()`: generic events.
- `heartbeat()`: online status.
- `child()`: passes the trace/team/parent Agent Context to child Agents.
- `withSpan()`: records an Agent or tool execution, reporting a unified Span on completion.
- `reportTestResult()`: test result reporting.
- `reportSarif()`: external static scan result reporting.

```js
import { AgentStewardClient } from './agentStewardClient.mjs';

const monitor = new AgentStewardClient({
  baseUrl: process.env.AGENTSTEWARD_URL,
  token: process.env.AGENT_OBSERVABILITY_TOKEN,
  projectId: process.env.AGENTSTEWARD_PROJECT_ID,
  agentId: 'orchestrator-01',
  agentName: 'R&D Orchestrator',
  agentRole: 'planner',
  teamId: 'delivery-swarm'
});

await monitor.withSpan('implement-feature', async (context) => {
  const coder = context.child({
    agentId: 'coder-01', agentName: 'Coding Agent', agentRole: 'coder'
  });
  await coder.report({
    taskId: 'run-001', task: 'Implement the auth refactoring', action: 'modify',
    phase: 'implementation', status: 'running',
    filePath: 'src/auth/service.ts', summary: 'Split the authentication logic'
  });
});
```

`withSpan()` in the SDK is a convenient lightweight event wrapper. If the runtime environment already has an OpenTelemetry SDK, it is recommended to attach `agentsteward.project_id`, `agentsteward.agent_id`, `agentsteward.team_id`, `agentsteward.task_id` and other resource/Span attributes directly to OTEL Spans, and send them through an OTLP exporter.

### 8. OpenTelemetry Trace Integration

Receive endpoints:

- `POST /api/otel/v1/traces`
- Compatible alias: `POST /v1/traces`

Uses the OTLP/HTTP JSON format; the Header still needs `Authorization: Bearer <token>` (only required when `AUTH_MODE=token`). Provide at least the project ID in Resource or Span attributes:

- `agentsteward.project_id`
- `agentsteward.agent_id`
- `agentsteward.agent_name`
- `agentsteward.team_id`
- `agentsteward.task_id`
- Optional `agentsteward.tool_name`, `agentsteward.phase`, `code.filepath`

The platform converts OTLP Traces into unified Span records, preserving `traceId`, `spanId`, `parentSpanId`, status, time and duration. The current version only receives Traces; Metrics/Logs are not yet implemented as a full OTLP Collector.

### 9. Test and SARIF Quality Data

#### Test Result Reporting

`POST /api/quality/results`, requires the Agent Token:

```json
{
  "projectId": "prj_xxxxxxxx",
  "agentId": "test-agent-01",
  "traceId": "trace-20261128-001",
  "runId": "ci-4821",
  "suite": "auth integration tests",
  "command": "npm test",
  "status": "passed",
  "total": 128,
  "passed": 128,
  "failed": 0,
  "skipped": 0,
  "coverage": 86.4,
  "durationMs": 18231,
  "summary": "All auth integration tests passed"
}
```

#### SARIF 2.1.0 Import

`POST /api/quality/sarif`, requires the Agent Token:

```json
{
  "projectId": "prj_xxxxxxxx",
  "sarif": {
    "version": "2.1.0",
    "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
    "runs": []
  }
}
```

CI can upload the SARIF file content after Semgrep/CodeQL/ESLint scans finish. The platform unifies error→high, warning→medium, note→low, recording the rule ID, scanner, file location and problem description. An uploaded external scan report replaces the previous SARIF snapshot of that project; it is recommended that each CI scan upload once in full.

#### CI/CD Gate Invocation

- `GET /api/quality/policy?projectId=...`
- `PUT /api/quality/policy`: configures the project policy.
- `POST /api/quality/gate/evaluate`: gets the current quality gate conclusion.

Policy fields: `blockOnHigh`, `maxMedium`, `requireTests`, `minCoverage`. The gate result `status` is `passed`, `warning` or `failed`; CI/CD should map `failed` to a merge/release failure.

### 10. API List

| Method | Path | Purpose | Agent Token |
|---|---|---|---|
| GET | `/api/health` | Health and capability status | No |
| GET | `/api/projects` | Project list | No |
| POST | `/api/projects/register` | Registers a server-side directory | Yes (no auth by default; optional token mode) |
| POST | `/api/projects/upload` | Imports a local directory copy | No |
| GET | `/api/dashboard?projectId=...` | Full Dashboard data | No |
| GET | `/api/file?projectId=...&path=...` | Reads a regular code file in the project | No |
| POST | `/api/projects/:id/rescan` | Re-parses architecture and quality | No |
| GET/PUT | `/api/settings/llm` | LLM configuration | No |
| POST | `/api/settings/llm/test` | Model connectivity test | No |
| POST | `/api/analysis/inspect` | Triggers review of the specified event | No |
| POST | `/api/agent/events` | Agent events | Yes |
| POST | `/api/agent/heartbeat` | Agent heartbeat | Yes |
| POST | `/api/otel/v1/traces` | OTLP Trace | Yes |
| POST | `/api/quality/results` | Test results | Yes |
| POST | `/api/quality/sarif` | SARIF static scan results | Yes |
| GET/PUT | `/api/quality/policy` | Project gate policy | No |
| POST | `/api/quality/gate/evaluate` | Gate evaluation | No |
| GET | `/api/traces` | Query Traces | No |
| GET | `/api/integration` | Integration protocol description | No |
| WS | `/ws` | Real-time event push | Currently restricted by Origin; requires reverse proxy protection |

### 11. Local Verification and Limitations

```bash
npm run check
npm test
npm run build
```

The current semantic audit depends on a user-configured OpenAI-compatible model; when not enabled or unavailable, it is explicitly marked as not configured/failed, never disguised as passed. Built-in rules are used to quickly find obvious risks and do not replace full SAST, dependency vulnerability scanning, type checking and project tests. It is recommended to run ESLint/ruff/golangci-lint/CodeQL/Semgrep, tests, coverage and artifact security scans on an isolated CI Runner, then report back SARIF and Test Results.

The current project is a single-machine-runnable security governance prototype; safety tasks, Git snapshots, approval and recovery already have independent mechanisms; however, built-in enterprise SSO/RBAC, remote WORM audit storage, full distributed multi-instance consistency and cross-repository transactions are not yet provided. The Dashboard's ordinary query endpoints should also sit behind an authenticated admin network and must not be exposed directly to the public internet.

**Important security boundary:** the current version has no built-in admin login/RBAC. Do not expose the admin API directly to the public internet; bind it to localhost or place it behind a reverse proxy with SSO/RBAC. Agent report Tokens should use random strong keys and be isolated per environment; automatic AI review sends redacted Diffs/limited source snippets to the configured model vendor, so the code data egress policy must be confirmed before deployment.

### v1.6: Task Pre-Planning, Feature Asset List and Historical Regression Memory

v1.6, on top of the existing isolated Worktree, Git safety snapshots, drift audit, human approval and recovery candidates, adds the task-driven engineering governance pipeline of "task intake — planning — impact analysis — controlled execution — regression verification — actual integration".

#### 1. Task Intake and Code-Block-Level Development Plan

After receiving a development task, the Agent must first call `POST /api/agent/tasks/intake`, providing `projectId`, `agentId`, `description` and `acceptanceCriteria`. The plan is subsequently read via `GET /api/agent/tasks?projectId=...` with the Agent Token; the task plan list is no longer open to anonymous browsers, and reading from the console requires the Admin Token. The platform combines the existing code architecture, file/symbol index, import dependencies, feature profiles, historical test cases and redaction-protected source snippets, calling the configured OpenAI-compatible model to generate a structured plan.

The plan contains:

- the scope of existing file modifications/refactors/deletions, and the functions, classes, interfaces and logic code blocks to change within the files;
- new code files, the code blocks to be added and their responsibilities;
- the affected features' pre-development behavior, post-development behavior, and the feature add/modify/deprecate/unchanged list;
- related callers, module dependencies and data/API contract compatibility risks;
- affected historical tests, test coverage gaps, implementation steps and notes handed to the Agent.

Every plan file must list at least one named code block; every file write progress reported by the Agent must also name the corresponding symbol/code block, otherwise it is treated as an unauditable plan deviation and the task is frozen. Existing files and code symbols in the model plan are validated against the real-time architecture index. If the model is unavailable, the system generates a low-confidence structural candidate plan; such plans cannot be approved by default and must either have code block evidence supplemented by the Agent or be explicitly accepted by an admin with the reason recorded.

#### 2. Platform Impact Analysis and Approval

Based on feature profiles and historical test mapping, the platform computes directly affected features, dependency impact, feature changes, risk level and regression coverage. Only after the plan is approved is an isolated Worktree created by reusing the existing safety task module. The Agent can only work within the approved file scope and must pass file-level write leases and pre-write safety checks.

During development, file/code block progress reports from the Agent are continuously received while the Worktree file watcher catches unplanned file changes as a fallback. Unplanned files, unplanned symbols or semantic drift trigger a freeze and return a pause signal to the Agent orchestrator.

#### 3. Feature List and Historical Test Library

The feature list is a business behavior asset, not a simple directory listing. On the first scan the platform creates candidate feature domains per code module with the status "pending business confirmation"; subsequently added code modules are incrementally discovered and added to the candidate list, and auto-discovered domains can be supplemented with new files/symbols but never overwrite human-maintained business profiles. Engineering owners can maintain the feature name, business behavior description, responsible module, associated files, key symbols and acceptance criteria. Every edit produces version history.

Historical test cases can be associated with one or more features, recording the scenario, expected behavior, trusted test command, test filter, priority, enabled/disabled status and the latest execution result. Trusted commands are limited to `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `pnpm test`, `yarn test`, `pytest` and `python -m pytest`. Actual execution is done by the independent trusted Runner; repository scripts are never executed inside the AgentSteward API process.

A full-feature evaluation creates an immutable version snapshot and a temporary detached Worktree, and hands historical test cases to the Runner grouped by safe commands. The Runner can locate a single test in the project's test framework via `selector` and returns both aggregate results and per-case results. Without per-case evidence, the platform records only aggregate results and never fabricates that every feature passed.

#### 4. Feature List Updated Only After Actual Merge

Two states need to be distinguished:

- **Candidate commit approved:** the human review passed and AgentSteward generated a protected Git reference, but the target branch was not moved.
- **Verified and actually merged:** the PR/merge operation completed; after the admin fetches the target branch, the platform verifies that the target branch actually contains the approved changes (commit ancestry, or changed-file tree consistency).

Only the second state applies the feature list change proposals carried by the task and marks the task "verified and actually merged". This prevents features that have not really entered the target version from appearing early in the formal list.

#### 5. New APIs

| API | Purpose | Permission |
|---|---|---|
| `POST /api/agent/tasks/intake` | Agent receives a task and generates a plan | Agent Token |
| `GET /api/tasks?projectId=...` | Queries task plans | Admin Token (console) |
| `GET /api/agent/tasks?projectId=...` | Agent queries its own project task plans | Agent Token |
| `POST /api/tasks/intake` | Manual task intake | Admin Token |
| `POST /api/tasks/:taskId/approve-plan` | Human approves a plan and creates an isolated task | Admin Token |
| `POST /api/agent/tasks/:taskId/progress` | Reports task and code block progress | Agent Token |
| `POST /api/agent/tasks/:taskId/complete` | Submits the task for review | Agent Token |
| `GET /api/features?projectId=...` | Reads the feature list, test library and history | Project API |
| `POST /api/features` / `PUT /api/features/:featureId` | Creates or updates a feature profile | Admin Token |
| `POST /api/test-cases` | Registers historical test cases | Admin Token |
| `POST /api/test-cases/run` | Runs the full-feature regression | Admin Token |
| `POST /api/safety/tasks/:taskId/confirm-integrated` | Verifies the PR actually merged and applies the feature list changes | Admin Token |
| `POST /api/safety/tasks/:taskId/thaw` | Unfreezes after human alert confirmation and syncs the task planning state | Admin Token |

#### 6. Agent SDK Usage Example

```js
import { AgentStewardClient } from './agentStewardClient.mjs';

const scope = new AgentStewardClient({
  baseUrl: process.env.AGENTSTEWARD_URL,
  token: process.env.AGENT_API_TOKEN,
  projectId: process.env.AGENTSTEWARD_PROJECT_ID,
  agentId: 'feature-agent-01',
  agentName: 'Feature Development Agent'
});

// The task must be received before any code write
const intake = await scope.receiveTask({
  description: 'Add a user list filtering feature',
  acceptanceCriteria: 'Support filtering by status; existing pagination and permission isolation behavior must stay unchanged',
  externalTaskId: 'JIRA-1234',
  verificationCommand: 'npm test'
});

const plan = intake.task;
console.log(plan.impact, plan.noteToAgent, plan.plan.existingChanges);
// Agent must wait for the engineering owner's approval; do not create/write code files before approval.

const reviewedPlan = await scope.getTaskPlan(plan.id);
if (!reviewedPlan.safetyTaskId || !reviewedPlan.worktreePath) {
  throw new Error('Task plan not approved; coding is forbidden');
}
scope.bindApprovedTask({
  planningTaskId: reviewedPlan.id,
  safetyTaskId: reviewedPlan.safetyTaskId,
  worktreePath: reviewedPlan.worktreePath
});

await scope.reportTaskProgress({
  phase: 'implementation',
  filePath: 'src/users/list.ts',
  symbolName: 'filterUsers',
  action: 'modify',
  summary: 'Add status filtering per the approved plan'
});
// You must still use withWriteLease() and run the guard for every file before the actual write.
```

#### 7. Deployment Prerequisites

Besides v1.5's safety requirements, task planning additionally needs: a configured model service with automatic analysis enabled (otherwise only low-confidence structural candidates are generated); a configured independent trusted Runner; candidate feature domains from auto-discovery confirmed manually first; and historical tests recorded for key business features with feature–test mappings established. The feature list and test library are business assets accumulated over time; the first scan cannot automatically understand every business behavior.

More Runner request/response fields and per-test-case result examples are in `examples/verification-runner/README.md`.

### v1.7: Function-Level Impact Graph and Regression Propagation Analysis

v1.7, on top of task pre-planning, the feature list, historical regression memory and the secure development workflow, adds function/method-level change impact analysis, letting the platform propagate tracking from code modification points to callers, dependent files, feature assets and historical test cases.

#### 1. TypeScript Compiler API Call Graph

- Establish stable symbol identities for functions, classes, interfaces, class methods and class-property arrow functions (`relative/path.ts#Class.method`), recording code location, type and export attributes.
- Use the TypeScript TypeChecker to resolve direct calls, constructor calls and cross-file import aliases, forming `caller -> callee` call edges.
- Automatically read `baseUrl`, `paths`, `moduleResolution` and other tsconfig.json settings to resolve project path aliases such as `@/services/...`.
- Merge the module import relationships resolved by the Compiler API into the file dependency graph, keeping module architecture, file dependencies and the function call graph consistent.
- Never execute project code; explicitly report uncertainty for behavior that static analysis cannot prove, such as dynamic dispatch, reflection, dependency injection, plugin registration and string routes.

#### 2. Change Propagation and Risk Assessment

- Given input files, symbols or plan code blocks, identify the changed symbols and their direct/indirect callers, with a default maximum propagation depth of 6 hops.
- Trace potentially affected files in reverse along file import relationships and map them to human-maintained feature profiles.
- Associate historical tests based on feature priority and test priority; support binding by feature ID, file path, function/method symbol and Selector.
- For plan symbols that cannot be resolved, fall back conservatively to the file level and raise the risk level, so "symbol not found" is never misread as "no impact".
- Produce risk explanations and regression coverage for public export changes, wide caller impact, missing feature tests, unresolved call sites and index degradation.

#### 3. Task Pre-Planning Context Enhancement

When a task arrives, the platform first performs candidate retrieval of existing files/symbols against the requirement text, trims the call graph and file dependency subgraph around the candidate files, and then provides the LLM with:

- relevant source snippets, function/method signatures and stable symbol IDs;
- callers and callees around the candidate modification points;
- affected features, historical tests, risks and static analysis blind spots initially derived from the candidate files;
- feature profiles and test case priorities related to the candidate feature domains.

Plans proposed by the model still need source-symbol verification, impact analysis and human approval; the candidate impact preview cannot be directly treated as the final plan or proof of safety.

#### 4. API and Dashboard

- `POST /api/impact/analyze`: admin runs impact analysis on the specified files or symbols, returning affected functions, files, features, tests, risks and the propagation graph.
- The task planning page shows direct/indirect callers, affected features, historical tests and analysis degradation hints.
- The "Feature-Level Code Impact Graph" workbench provides file/symbol selection, impact propagation chains, affected files, risks and coverage gap display.
- The Agent task planning model context gains `likelyImpactPreview`, allowing the preliminary regression scope to be referenced before generating the formal plan.

#### 5. Analysis Boundaries and Launch Recommendations

The current high-confidence function call graph mainly covers JavaScript/TypeScript/JSX/TSX; other languages temporarily build lower-confidence structural graphs through lightweight symbol/import rules. Dynamic language features and runtime injection cannot be proven safe by a static call graph alone. Production use should progressively add native AST/LSP/compiler indexing for Python/Java/Go/Rust and other languages, and combine static analysis with test coverage, runtime Traces, API contract tests and human confirmation.

Large repositories have an index cap of 1,200 JS/TS files, and graph responses plus model context use bounded trimming; beyond the cap the platform explicitly degrades rather than disguising a partial index as a full graph. CI is recommended to periodically generate full index snapshots for the main branch and treat graph coverage/unresolved-call rate as quality metrics.

### v1.8: Type and Data Contract Reference Graph, Integrity Gate

v1.8 adds an independent symbol reference relationship layer on top of the function call propagation graph. This way, when a public interface, type alias, enum, property, config constant or Schema changes, the downstream code and feature tests that depend on these contracts can be tracked even when no function call occurs.

#### 1. Symbol Node Expansion

- Besides functions, classes and methods, the call graph nodes further index `interface`, `type`, `enum`, enum members, properties, module-level constants/variables and class property functions.
- Generate scoped stable identifiers for nested function helper code, for example `src/service.ts#UserService.load.normalize`, avoiding ID collisions among local functions with the same name in different methods.
- Plain local variables are not global cross-function nodes; local function helper code can be a scoped code block node, but is never incorrectly marked as a public export.
- Visibility of public exports and class/interface members is judged separately; `private` / `protected` members in exported classes and local declarations inside method bodies are never misidentified as public API.

#### 2. Two-Layer Dependency Relationships

- `callGraph.edges` keeps statically resolvable function calls and constructor calls, direction `caller -> callee`.
- `callGraph.referenceEdges` separately records symbol references for types, interfaces, enums, enum members, properties, constants and so on, direction likewise `referencer -> referenced symbol`.
- Import aliases are first resolved through the TypeChecker to the actual declaration; combined with tsconfig `baseUrl` / `paths` for module location.
- Impact analysis starts from the changed symbol and traverses both call edges and reference edges in reverse, counting direct/indirect callers and direct/indirect contract referencers separately, then maps feature profiles, files and historical tests.
- When a public type, interface, enum, constant or property is hit with downstream references, it is marked high risk and requires contract compatibility, serialization, API and historical regression tests.

#### 3. Index Boundaries and Integrity Protection

- The TypeScript Compiler API analyzes only the repository source files in the project scan list; declaration files under `node_modules` are never mistaken for the repository's own code nodes.
- External dependency calls and genuinely unresolvable call sites are counted separately, avoiding all third-party library calls being misreported as dynamic resolution failures.
- Uniformly record `truncated` when the caps on symbol nodes, call edges, reference edges and file dependency edges are hit. Once the index is truncated, impact analysis explicitly produces the high-risk `callgraph-index-truncated`, and a partial graph cannot be used as complete safety evidence.
- The task planning model uses a local subgraph around the task files, marked `contextTruncated`; the local preview only assists planning, and final task approval re-analyzes with the project's complete index.
- Dynamic dispatch, reflection, dependency injection, runtime registration, string routes, runtime monkey patching and compile macros may still exceed static indexing capabilities; the platform keeps the blind-spot hints and relies on runtime Traces, contract tests and human review for supplementary evidence.

#### 4. Dashboard and Task Planning

- The impact graph shows call relationship edges, contract reference edges, file dependency edges, affected features and historical regression cases.
- The task plan shows direct/indirect callers and type/contract referencers, distinguishing `contract-reference-impact` from ordinary file dependency impact.
- The health endpoint version updates to `1.8.0` (this version's capability baseline), and the capability list adds `contractReferenceGraph` and `typeAndConstantImpact`.

#### 5. Verification

This version adds Compiler API integration tests covering tsconfig path aliases, class method calls, public interface/type/enum/constant references, local helper function export identification, and propagation from contract changes to business features and historical tests. The full tests still need to run in an environment with the project dependencies installed; without packages such as `chokidar`, tests involving the real directory watching module cannot load due to missing dependencies.

### v1.9: Impact-Scope Evidence Refinement and Analysis Noise Governance

v1.9, based on v1.8's call graph and contract reference graph, further improves index quality and task-level risk evidence:

- Fix the AST symbol index boundaries: plain local data variables are no longer wrongly registered as standalone symbols; module-level variables, class members and local function-type helper blocks keep their stable identities.
- Record the caller symbol, file, line number, expression and call type for unresolved call sites, making it easy to locate dynamic dispatch, plugin registration, reflection and other static resolution blind spots.
- Task risk only counts unresolved call sites within the current impact propagation scope; the project total remains as an index health metric. While old indexes lack caller evidence, the conservative project-level risk policy continues until the index is rebuilt.
- The impact graph page adds an "unresolved call sites within impact scope" evidence panel, showing the specific file, line number, owning function and expression, useful for supplementing runtime Traces, contract tests or manual review.
- Unresolved call evidence itself also has an explicit count cap; once the cap is reached, the index is marked incomplete and triggers high risk, and task context trimming also checks whether relevant call sites got truncated.
- If the graph is truncated, a plan symbol cannot be located, or the parser is unavailable, a risk is still explicitly produced; an empty static analysis result is never treated as zero-impact proof.

#### Verification Notes

New regression tests cover plain local variable exclusion, local function block retention, unresolved call site filtering by impact scope, and dynamic calls in unrelated modules not inflating the current task's risk. The static call graph remains bounded static evidence and does not replace runtime tracing, testing and human approval.

---

## License

**AgentSteward License (MIT + Attribution & Commercial Terms)** — see the full
text in [`LICENSE`](LICENSE).

- **Personal / non-commercial use**: free.
- **Attribution**: any use of this code (personal or commercial) must state
  that the code originates from the **AgentSteward** project
  (https://github.com/shanhenianyuan/agentsteward) and retain the copyright
  notice.
- **Logo**: commercial products incorporating this Software must retain and
  display the AgentSteward logo.
- **Commercial threshold**: commercial deployments serving **more than 1,000
  people** must first obtain written commercial authorization from the
  project owner.

© 2026 shanhenianyuan.
