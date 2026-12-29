## 4.7.0 From UI action tracing to implementation

In JSX, walk TypeScript symbols to find same-file event handlers, trace one level of directly called XMLHttpRequest.open, and preserve the actual requested files. Pair the path and method ternary expressions controlled by the same identifier into true/false branches. Use call-site positions to distinguish multiple server routes on the same line and include same-file functions. Index format upgraded to 6; old caches need rebuilding.

In the function graph, click a task plan to view the generation plan and the approval plan separately. Operation nodes open the source code; interface nodes expand the call graph. Interface cards prioritize the direct, less-reused calls within the current module, with full paths drillable. Shared implementations and same-value clues use dashed lines and do not represent execution order. The number of traced requests does not equal business completeness.

Retested with Node 24, running node scripts/self-analysis.mjs ../AgentSteward-v4.6.0 against the two versions separately. In docs/replay47, before.json and after.json correspond to the same 43 top-level JS/TS/JSX files under src and server, without recursing into test directories. Matched requests rose from 22 to 29, requests associated with concrete actions from 10 to 16, deduplicated call targets from 138 to 176, and UI association records from 8 to 11. Two entries — quality & risk and agent integration — still have unmatched requests. Static tracing reaches at most three levels; dynamic dispatch, indirect callbacks and runtime conditions still require manual verification.
## 4.6.0 Business actions, state clues and function graph

Keeps the 4.5 platform engine and optional model adapters. Run npm ci, npm run build and npm start under Node 24. Old indexes rebuild automatically. Local resolution is the default; no model credentials required.

Local JSX entry analysis adds mapping of directly bound onClick handlers, form onSubmit handlers and request functions within the same component. When drilling into an interface, control-flow evidence annotates the positions of conditional rejection, exception throws, catches and property assignments. L4 expands a request to show direct call targets, evidence lines and source code. Field initialization and comparison use same-file, same-field, same-literal matching, restricted to different requests and unique write candidates. Purple dashed "same-value clues" do not prove that two objects are identical or that a state transition actually occurred, and are not used for change propagation. The distinction between historical tests and static evidence is preserved.

The function page paginates by viewport: wide screens use a central caller with two side columns of targets, narrow screens arrange on one side, and the root node stays visible. Static call resolution excludes the error of attributing injected callbacks to the constructor. Each request is limited to three levels, 64 targets and 256 queue items, with a total call-site cap of 60000. This version raises the fixed budget but does not yet offer on-demand expansion across depths. Dynamic functions, cross-file component bindings, event buses and reflection may still be missed.

### Same-source replay
Input is the 42 top-level JS/TS/JSX/TSX files under src and server of the previous AgentSteward-v4.5.0. Run node scripts/self-analysis.mjs ../AgentSteward-v4.5.0; data lands in docs/replay46/result.json. The previous version's results for the same input are in docs/replay46/baseline.json. Browser replay imports both directories recursively, including tests. Run REPLAY_ROOT=../AgentSteward-v4.5.0 STEWARD_PROVIDER=local CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py.

13 UI entries, 22 matched requests and 8 cross-entry associations remain unchanged. 10 requests gained action localization. Deduplicated call targets were adjusted from 129 to 138; records hitting the request-count or queue limits dropped from 7 to 0. Task acceptance and approval share a status-field same-value clue at server/taskPlanner.js lines 410 and 425. The 5 entries whose interfaces remain unmatched still need review. Statistics do not represent feature implementation rates or acceptance conclusions.

## 4.5.0 Platform business architecture engine

AgentSteward handles indexing, tracing, chunking, prompting, reference verification, relation filtering, feature consolidation, implementation review and visualization. The model only returns candidate JSON. Structural analysis does not call the model. The stack still relies on third-party components such as the TypeScript compiler; this version makes no exclusive-IP assertions.

### Running
Run npm ci, npm run build and npm start under Node 24. After upgrade, index cache version 4 rebuilds automatically. The DSH hard-dependency description in the historical version notes below applies only to old versions.

- New deployments default to local mode. STEWARD_PROVIDER=local forcibly disables the architecture model, including legacy configuration. Compatibility with DSH_ARCHITECTURE and DSH_SEND_SOURCE is preserved when the new variables are not set.
- STEWARD_PROVIDER=harness combined with STEWARD_SEND_SOURCE=true and DEEPSEEK_API_KEY selects the optional Harness package. CLI invocation exists only in server/harnessProvider.js and loads on demand. When the package is missing, model tasks fail but the static graph remains usable.
- STEWARD_PROVIDER=chat combined with STEWARD_SEND_SOURCE=true, STEWARD_CHAT_URL (a full chat/completions URL), STEWARD_CHAT_MODEL and optional STEWARD_CHAT_TOKEN. Only HTTPS or loopback HTTP, no redirects, 120 seconds per call and a 1 MiB response cap. Will not automatically switch to another provider. Before authorizing, review service deployment and data-processing scope: source code, tests, docs, interfaces and call symbols may be sent. Sanitization does not guarantee removal of all sensitive information.
- An adapter only needs to implement id and ask(prompt) returning Promise<string>. It is registered in server/semanticProvider.js and cannot be specified by an uploaded project. server/architect.js owns the analysis flow and source-evidence checks. Projects without an existing mapping keep using local analysis when the model is unavailable. Existing manual mappings take priority. Restart the service after switching configuration.
- For a pure local deployment that must not install Harness at all, in a separate build copy run npm pkg delete optionalDependencies.@deepseek-ai/dsh first, regenerate the lockfile, then install normally. Avoid globally disabling all optional dependencies so platform build-tool packages are kept.

### Verification and boundaries
Run node scripts/self-analysis.mjs /path/to/AgentSteward-v4.4.0; the input is the top-level JS/TS/JSX/TSX files under src and server, excluding tests and examples. Two JSON files under docs/analysis store the original-version and new-version replays of the same input. The original has no trace field, so a zero traced count only means the original interface view did not provide paths. The new version has 13 entries, 22 request locations and 129 distinct call targets. 4 original associations plus 4 shared-implementation clues. Shared implementations only show low-frequency methods used by both entries; entry pairs with existing associations do not get duplicate lines and are not treated as impact-propagation evidence.

Click a task plan, then the accept-task interface, to view calls layer by layer and return. Click the current implementation to locate code. Each request is limited to three levels and 24 deduplicated targets; 7 places hit the limit. Call sites cap at 60000 and the candidate queue at 256. The first discovered path is kept; dynamic dispatch, same-file entries, overloads, dependency injection and indirect routing may be missed or mismatched. Static matching does not prove actual execution or business completion. Projects without a matching UI entry still rely on feature registration, import or the semantic model. Model semantics and flow order still need review.

## 4.4.0 Feature entries and implementation evidence

Keeps the full-screen canvas. When DSH is enabled and returns valid results, agent inferences are shown first; registration and import remain available. Without those mappings, the TypeScript AST is reused to extract user-visible feature entries from useState, button text, conditional rendering and component definitions in the same JSX/TSX files. Server-side matching supports partial app/router routes, static HTTP methods and path templates. Local mode does not use a business-name vocabulary and does not execute uploaded programs.

The home page prioritizes features that have mappings. Click a local UI entry to see the component and interface-handling graph; click a component to enter business details, and click an interface to locate source code. Solid lines are directed relations; purple dashed lines indicate shared input or a shared interface. Shared relations alone are not evidence for change-impact propagation. L1 local UI shows at most 16 nodes per page, other graphs 12 per page, with only in-page edges displayed. Unclassified source remains viewable in the technical graph.

Interface counts tally matched request positions. Static paths, historical test cases and requirement acceptance are judged separately. Dynamic routes, cross-file components, route-mount prefixes, permissions, runtime state and business correctness require separate verification. Shared input is judged by identifiers in the same file and may be misjudged. L5 events remain at file granularity. Repositories without recognizable entries still need the agent, import or registration; otherwise a structural pattern is shown. The index cache version was upgraded; first startup requires rebuilding.

## 4.3.0 Full-screen architecture workbench

- Expanded the canvas of the global feature graph, the technical graph and file/symbol drill-down views to the full browser viewport; floating tools no longer participate in canvas layout.
- Top-left hosts the project entry, global back, directory/feature toggle and position lookup; the left side hosts the five-level view and technical-graph toggles, agent-analysis status and external graph import. Top-right integrates governance view, re-parse and project onboarding. Search, relation legend, flow selection and filters all pop up on demand. Keyboard focus, Escape and outside clicks collapse them.
- The initial fit-to-graph leaves a safe margin for edge icons while still supporting pan and zoom; drill-down keeps a hideable global thumbnail and on-demand source/governance overlays. Inherits 4.2's parsing and semantic review mechanisms; the agent inference algorithm is unchanged.
- Verification entry: `CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py`, using the really-uploaded source of this project to verify canvas dimensions, icon interactions, technical-view drill-down and viewport-edge safety margins. Screenshots show the structural pattern without model credentials, not business-semantic inference results.

## 4.2.0 Deep business semantics and dual-architecture mapping

The analysis pipeline still uses the official DeepSeek Harness headless mode. There is no built-in business-module vocabulary. Enablement is described in the next section; source code, limited project documentation and test sources are sent to the configured model service, so confirm project authorization in an isolated instance. Off by default. Simple sanitization cannot guarantee removal of all sensitive information, and the model's read-only permission is not an OS sandbox.

1. **Per-chunk semantic extraction**: chunk by source hash and symbol boundaries, attaching related call, import and HTTP static-interface clues, plus limited README/requirements/specification/architecture document excerpts as intent context. Each chunk outputs users, trigger conditions, inputs, business rules, state read/write changes, outputs, exceptions and technical responsibilities, with source references validated.
2. **Cross-module induction**: identify business features and system domains from per-chunk semantics and locatable dependencies, supporting multiple business scenarios. Function-call start/end definition lines and HTTP request matches serve as association evidence. Static calls do not prove runtime order; agent business paths remain inferences to verify. Symbols not covered by source semantics keep an independent structural mapping. Induction input uses cross-file polling summaries — up to 150000 characters of chunk summaries and 800 clues; omitted chunks are not accepted for model mapping.
3. **Independent implementation review**: resample source code and related test files per feature, checking operations, rules, states and exception paths in turn. Outputs seen implementation paths, partial gaps or check items needing further verification, located to the actual original text. Sampling defaults to at most 24 features, 6 implementation chunks and 14000 characters per feature, plus 3500 characters total from the beginnings of up to 3 related test files. Check items and test code references must be located by text; missing references and items not found by sampling enter a to-be-verified state. The existence of test assertions is not treated as passing execution.

Feature and technical architectures share the project index and path mapping. L1–L3 show the actually analyzed feature domains, modules and operation paths. The technical-architecture toggle at the top shows real directory aggregation and file dependencies, and can focus on files directly related to the current feature. Clicking a file enters the original file graph or returns to the related feature. L4 adds business semantics and source snippets. L5 shows independent review results, reviewed input chunk counts, historical registered cases and acceptance criteria; the number of analyzed check items is not a percentage of requirement completion — real acceptance still needs matching requirements and execution evidence.

The server runs review in batches in addition to the original read and induction stages; a single call is still capped at 120 seconds, and the whole task may take a while. The frontend shows the stage, mapped chunk counts, reviewed feature counts and exceptions. Large projects are limited by the configured batch count and model context; unmapped code can still use the static graph. The technical graph paginates at 12 nodes for in-page relations; cross-page relations are viewable via the existing dependency matrix or evidence drill-down. Analysis results remain an in-process cache.

## 4.1.0 Source-based agent analysis

Removed the module vocabulary, domain-name regexes and preset usage paths. Manual registration and import remain available. Without a configured model, only the actual directories, files, symbols and index relations are kept. The old auto-named browser flows are no longer loaded.

In an isolated environment with access control, after confirming the project source may be sent to the model service, configure the following environment variables and restart the service. Docker Compose users set them in .env and recreate the services. Do not commit secrets to the repository.

    DSH_ARCHITECTURE=true
    DSH_SEND_SOURCE=true
    DEEPSEEK_API_KEY=replace_with_your_key
    DSH_MAX_BATCHES=48

Once enabled, opening an indexed project automatically invokes DeepSeek Harness, which may incur costs. Actual source code, file paths and call information are sent to the model. Simple sanitization cannot guarantee removal of all sensitive data. The old metadata-only authorization does not apply. Do not enable on projects without approval.

Phase one checks snapshots against the source-index hash and chunks by function/method start lines, 160 lines and roughly 6000-character boundaries. Each batch extracts actions, handling logic and verbatim code; results without a matching verbatim excerpt are dropped. Phase two induces system domains, features and optional operation order. Agent relation explanations must match the static evidence of the selected chunks. L4 clicks on evidence return to the file. Model names and flows remain inferences. Multi-responsibility files can belong to multiple features; governance events are still matched per file.

Each batch is about 24000 characters and at most 32 chunks, defaulting to at most 48 batches, configurable 1–64, plus one induction request. Each call times out at 120 seconds. Snapshot mismatches, overlong single lines, tests, some non-code files and over-budget content may go unanalyzed. Relation induction uses at most 800 cross-chunk clues. The top shows mapped chunk counts and candidate totals; incomplete mapping must not be treated as full analysis. Large projects may hit the model context limit. Results are reused only in-process, keyed by project fingerprint.

## 4.0.0 Five-layer architecture canvas

Run with npm ci, npm run build and npm start under Node 24.24.0; frontend and backend upgrade together. After importing code, enter L1, click a system domain to reach L2, then select a feature to reach L3. Top-level L4 and L5 follow the current feature. Click a dependency edge to check its evidence. L1 and L2 use React Flow with the ELK Web Worker, at most 12 nodes per page and only same-page edges are drawn. The L3 global relation graph can verify cross-page relations. L5 matches files against the current dashboard event window and traverses static dependencies backward with deduplication. Potential impact does not mean a regression occurred. Test cases are counted per current feature.

### Data ingestion and boundaries

The local index provides paths, definitions, calls, imports and HTTP static matches. Business registration, external mappings, optional DSH and local inference are attributed by priority. All layers use the same feature and evidence objects. After import, only the current page and index version are valid. External analysis should come from the same commit; the platform matches file paths but does not verify the commit. Switching indexes or refreshing requires re-import. DSH is off by default; once enabled, a ready index may trigger model requests first, and a later import cannot retract requests already sent.

The top-right graph import supports one semantic mapping and one edge table, each replacing its counterpart. File limit 32 MiB.

* CodeBoarding's .codeboarding/analysis.json, reading components, key_entities[].reference_file and components_relations' src_id, dst_id. Top-level domains are kept and files are preferentially assigned to the deepest first-matching component; intermediate layers are compressed and unmatched endpoints get no edge. No Python engine is started. See https://github.com/CodeBoarding/CodeBoarding .
* GitNexus needs an already-authorized standalone environment exporting a JSON line array; the source and target fields are repository-relative file paths, with direction from consumer to provider. Results shaped like [{"source":"src/App.jsx","target":"src/FunctionMap.jsx"}] are accepted. Only external dependencies are annotated; call counts are not inferred. GitNexus is not bundled — check https://github.com/nxpatterns/gitnexus/blob/main/LICENSE before use.
* Understand Anything's layered-semantics mechanism informs the adaption convention subset {"nodes":[{"id":"a","filePath":"src/App.jsx"}],"layers":[{"id":"ui","name":"interaction entry","nodeIds":["a"]}]}. Not a general version-compatibility promise. Its runtime is not introduced.
* Generic Tree-sitter, SCIP/LSP and Sigma.js are not integrated. JS/TS keep using the compiler; other language capability depends on the existing parsers. L3 flows are inference or manual orchestration; no cross-language dynamic data-flow or control-flow reconstruction is performed. DSH prompts cover only limited metadata.

Third-party frontend dependencies: @xyflow/react (MIT), elkjs (EPL-2.0 fork, unmodified, source https://github.com/kieler/elkjs ). Review the full transitive dependencies and commercial licenses yourself before releasing.

## v3.1.0 Business flows, dependencies and verification evidence

The first screen shows usage steps from left to right; selecting one shows the feature's responsibility in the middle, with consumers and providers on the left and right and static call paths at the bottom. Without flow evidence, features are selected by name without forcing an order. Unrecognized code is kept separately by directory. Selecting another feature or searching files and symbols locates implementations. Three items are shown on each side, paged when needed.

The global relation graph uses a matrix to avoid crossing lines. Rows are consumers and columns are used items; numbers are deduplicated counts of static or registered evidence, clickable for sources. Above 40 items, a row can be selected per consumer. HTTP matching covers only some static literals of fetch, axios, open and app/router in JS/TS, inferred via identical request method, path and a unique handler. It cannot prove runtime routing, service prefixes, network connectivity or request success. Dynamic calls and unresolved languages may be missing.

Drilling into an implementation enters source by file and symbol. Test references indicate an import or call pointing at the implementation, not case execution. Pass/fail comes from the most recently recorded per-case results and cannot directly yield a requirement completion percentage. Unrelated files, missing test results and actual execution failures are shown separately. After upgrade, old architecture caches are invalidated and the first run re-indexes. The optional 3.0 DSH inference is kept; metadata is sent to the model only when enabled.

## v3.0.0 Feature architecture workbench

Use Node.js 24.24.0 and run npm ci, npm run build and npm start. Frontend and backend upgrade together. The new version uses the official @deepseek-ai/dsh 0.3.0-rc.4 prerelease package with pinned dependencies. The existing generic LLM settings and this analyzer are independent of each other.

Local analysis by default. Click a usage step to expand its implementation in place, click a relation to see static evidence, and click a function to enter the file graph and view source. The global relation graph supports drag, zoom, focus and jumping back to a feature. The vertical order is inference or manual orchestration; horizontal arrows point from consumers to providers. Historical test results cannot prove current business features are complete.

### Enabling DeepSeek Harness

After confirming the model service may process project metadata, configure DSH_ARCHITECTURE=true and DEEPSEEK_API_KEY in the service process environment and restart. Compose can use .env and rebuild. Opening an indexed project automatically starts analysis and incurs model costs. It is recommended to enable only in isolated instances with access control; the prerelease agent's read-only mode is not a replacement for a system sandbox. Without configuration, no model credentials are needed.

The server submits via headless stdin the relative paths of up to 300 files, the first 8 symbol names per file and up to 500 dependency pairs. The prompt does not include source bodies. A dedicated temp directory with read-only permissions is used and interactive approval is forbidden. The model may suggest at most 12 steps and only file numbers from the manifest are accepted. Registered files take priority; remaining files keep local inference. Coverage is limited and business attribution needs manual confirmation. Requests are merged per project and fingerprint, cached in memory for 24 entries, at most two parallel tasks, 120-second timeout. If the model fails, the local feature graph remains usable and retry is possible.

## v2.28.0 Upload optimization

Phase display by read file count, actual bytes sent and server-side write count, each phase measured independently. Transfers merge from 64 files or 256 KiB onward; code bundles reaching 256 KiB use gzip when CompressionStream is supported. Small projects keep multipart. Update frontend and backend together; proxies must allow application/x-agentsteward and Content-Encoding gzip and preserve the request body and encoding headers.

## v2.27.0 Usage flows and feature drill-down

Match engineering-change review, transaction fulfillment, user access and service-request templates by feature name; suggestions show only with at least two steps. Click a step to see upstream/downstream dependencies; expanding an internal implementation filters call paths by entry, then click through to the file graph and source. Usage-flow arrows indicate the suggested order; static-call arrows indicate code relations. Order is corrected via orchestrated flows, and results are saved per project in the current browser. Unmatched features remain accessible from the selector.

## v2.26.0 Feature-implementation linkage

Selecting a feature domain, center or upstream/downstream feature updates the implementation path on the same screen. The bottom assembles up to two hops of static calls by file and qualified symbol name with call-site line numbers; clicking a node enters the file graph. Cross-file calls are preferred; self-calls are omitted. Without call records, it falls back to definition evidence. The top 8000 calls are used, mainly covering JS/TS. Static paths only represent possible call connections, not actual execution order. Feature domains are inferred from registered names and built-in rules; historical test results do not equal the current requirement completion rate.

Upload shows browser transfer and the server write count echoed via WebSocket. The indexing phase shows file-name, call-analysis and quality progress; after 5 seconds without new feedback it reports the elapsed wait. For custom-port deployments, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single prewarmed background thread whose first round overlaps file parsing. During indexing, quality scanning reuses only hash-matched snapshots.
## v2.25.0 Feature topology

Browse by feature by default. Registered features map by file and symbol path; the rest infer candidate responsibilities via the built-in domain vocabulary, directories, file names and symbols. Unmatched code is grouped separately. Inferred responsibilities are navigation-only. The feature list can maintain business definitions and tests. Select a center feature to see upstream/downstream, click an edge for up to 20 examples per category, and click an implementation entry to enter the script and call graph. The top-left toggles the directory graph.

Feature relations show registered dependencies first, then static calls and import dependencies. Shared files are not auto-attributed. Cross-file calls take the top 8000, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered cases and per-case results from the last 200 runs; tests may come from older versions. Unregistered tests do not mean tests do not exist. Candidate features need manual confirmation; no business completion percentage is extrapolated.
## v2.24.0 Single-canvas architecture navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Clicking modules, directories, files or symbols expands layer by layer within the current canvas. The original global graph stays in the bottom-left, zooming on hover; clicking a node switches modules and clicking the title returns to the global view. The overview can be hidden. The top path bar supports jumps. Source, monitoring, tasks and similar content open in a bottom overlay, collapsed with Esc; the top-right selects features. Re-layout may occur on viewport-size or topology changes. For two-column behavior, this section supersedes older notes.

## v2.23.0 Layer-by-layer graph drill-down

Cytoscape.js keeps a resident global graph; Dagre computes directed layouts for drill-down layers. Clicking a global node enters the directory graph; click subdirectories, files and symbols in turn. Gray dashed lines mean containment, cyan solid lines mean dependencies and gold solid lines mean static calls or construction. Directory relations only count direct dependencies among that layer's child nodes; opening a file can trace across directories. Clicking a cross-file symbol enters its definition file; clicking the current symbol shows the source definition line. The parent layer supports file-jump fallback, and the path buttons return directly to ancestor directories.

Each page shows at most 6 neighbors, connected only to currently visible nodes on the page. Search covers all nodes in the layer; pagination and filtering change visible edges. The symbol view reads by project, index fingerprint and file, returning at most 4000 related calls; the TypeScript compiler's JS/TS analysis cap is 1200 candidate files. Dynamic dispatch, reflection and unresolved targets may be missing. Languages without call evidence can still display existing symbols and file dependencies.

## v2.22.0 Architecture linkage workbench

The global graph stays visible. The top dropdown or nav bar switches linked views; the right side opens tools, directories, related files and source, expanding below on narrow screens. After drilling into a node, the tool tab returns. Details can collapse; fullscreen exits with Esc. Switching features keeps graph coordinates; re-layout may occur on canvas-size changes, project switches and topology additions/removals.

Orange marks indexed files matching an explicit path in the current tool's records, deduplicated by path. The "current directory only" toggle narrows scope. Hover arrows highlight direct dependencies. Files without path records, deleted files and unindexed files cannot be located; a missing marker must not be read as no risk. The feature view is driven by task, event, scan and run evidence; onboarding and policy configuration still happen in modals. Quality-risk items jump to source lines; line numbers follow the most recent scan.

## v2.21.0 Global module graph

By default, aggregates directed dependencies by top-level directory; root-directory files group separately. With only one group, it enters that group automatically on first load. Click a directory to drill down layer by layer; the current layer shows only intra-directory relations. Click a file to trace cross-directory direct dependencies. Use the path buttons or search this layer's nodes to return. Hover shows the full name and in/out relations — gold for in-edges, cyan for out-edges. The default clarity view prioritizes font size; nodes beyond the canvas are reached by panning, searching or fit-to-graph. Fullscreen exits with Esc. The original index module metrics keep the backend module definition, which may differ from per-layer group counts.

## v2.20.0 Folder confirm-and-upload

The home page and the new-project dialog share the same flow. After the system picker confirms, files are filtered and uploaded automatically; failed uploads can retry. The progress page marks transfer and indexing as separate phases; 100% upload means the request body finished transferring, after which the server builds the manifest, parses symbols and generates dependencies and the quality baseline. Parse percentage uses phase weights; call analysis shows the count of processed JS/TS files.

The server merges create operations per directory with up to 12 concurrent file writers. First indexing reuses the just-written file manifest; later rescans still check the filesystem. The event loop yields periodically during parsing.

## v2.19.0 Code architecture home page

On first entry, choose a project directory in the canvas, confirm the filtered result and click "Upload and generate architecture graph". After uploading to the current server, the index is built automatically; the directory preview appears first, then dependencies update. The browser only stores the most recently opened project ID to restore the selection. What is uploaded is a copy of the project; later changes to the original directory are not synced automatically.

Click a module, then pick a file from the right to see its direct dependencies and dependents. Arrows point from the referrer to the target; clicking nodes continues tracing. At most 20 related files per page. Relations come from the static index; dynamic loading and unresolvable aliases may be missing. A single project caps at 2500 filtered files, 100 MB total and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build and npm start. Default port 4174. For production, configure access control, a project-directory allowlist, a fixed token and a persistent data directory first.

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

- The upload API returns a directory-level architecture preview right after project persistence; the frontend switches immediately to the code parsing workbench instead of waiting for the full AST, call graph and quality baseline before showing project structure.
- Added `GET /api/projects/:id/architecture-preview` and a `project.architecture.preview` WebSocket event; directory inventory, module dependencies and the symbol/call graph update in phases.
- The new workbench shows live parsing phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits and syntax diagnostics; parse errors render inside the workbench without covering the displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the first architecture workbench's graph renderer, supporting canvas drag, zoom, fit-to-graph, node selection and upstream/downstream neighborhood focus.
- Parse source in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, range 2–12); parse input prefers reusing watcher snapshots to avoid sequential re-reads after import.
- Added per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally evicts cache entries for deleted files.
- Fixed the progress regression when the indexing phase jumps from AST parsing to module-dependency building; the first directory preview keeps real line counts.
- Tree-sitter multilingual syntax parsing and SCIP semantic indexing are explicitly future plug-in integration targets; this version does not claim these language indexers are enabled. GitNexus is not bundled directly, avoiding its PolyForm Noncommercial license in product dependencies.
- Verification boundary: server-side syntax and static-link checks pass; full dependency install/production build is affected by npm install timeouts in the current environment and must be run as `npm install && npm run check && npm test && npm run build` in a standard deployment environment.

## v2.15.0 — Index persistence, background startup and incremental refresh

- Added compressed index cache: modules, files, symbols, dependency edges and the quality baseline persist as gzip, validating the project ID, cache structure and current worktree SHA-256 content fingerprint before restore; a stale cache triggers automatic re-indexing.
- Removed the block that full AST/quality rescans of existing projects put on HTTP listener startup; project indexing is scheduled after the service is available, so large repositories no longer keep the port unusable while synchronously indexing one by one.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable within 1–4.
- Marks the index as queued after file changes and debounces consecutive writes by a default 900ms; if a new revision is detected while indexing runs, it retries automatically instead of marking stale results as ready.
- Frontend Dashboard requests are isolated per project index cycle, preventing stale Promise reuse across project switches/forced retries; for loaded projects, the last valid monitoring view is kept during incremental indexing with the refresh phase and progress shown on top.
- Added tests for disk-cache restore, cache fingerprint invalidation, automatic incremental rebuild and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 cases (the current constrained test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because the environment lacks Vite, so real OS file watching and full browser E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — Code import, index state machine and real module topology end-to-end hardening

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency edge count and recoverable error info, exposed as real state via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and failures show the exact server-side reason.
- Upload/registration background bootstrapping no longer decides index success by calling the full Dashboard aggregation, so failures in Git, the governance panel or other auxiliary modules are not misreported as code-index failures.
- Safety-governance metadata initialization degrades to a non-blocking auxiliary capability; its failure no longer fails persisted project imports nor blocks core code indexing and the live monitoring page.
- When quality-baseline scanning fails, the real file manifest, code symbols and module topology are kept, with the quality section showing its own unavailable reason; an AST parse failure in a single source file degrades automatically to heuristic parsing so one anomaly cannot make the whole repository unopenable.
- Optimized path lookup and edge deduplication in topology building, eliminating repeated linear scans; the topology graph draws the index-generated module dependency edges directly and shows real dependency counts. With no static edges, "no static dependencies recognized" is shown explicitly instead of fabricating links.
- Fixed the error-page retry logic: when the index is ready but Dashboard aggregation failed, only the monitoring view reloads without forcing a full repository rescan; a `ready` WebSocket event can trigger the Dashboard load directly.
- Added quality-baseline fault-isolation tests and extended dedicated checks for import, state polling, index recovery, topology edges and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-time code change supervision and block-level risk protection

- Before starting filesystem watching in each isolated Git Worktree, capture a prior content snapshot of the entire bounded worktree (not just approved paths), so unplanned path changes also show real Diffs where possible; subsequent create, modify and delete events are compared version by version.
- Added JS/TS AST and multilingual heuristic symbol-diff analysis, recognizing additions, modifications and deletions of functions, classes, methods, interfaces, types and module-level declarations.
- Code-block changes are checked against the approved plan, clearly separating "planned operation", "candidate review point", "operation mismatch" and "unplanned code-block change" so candidate points are not mistaken for already-approved.
- Unplanned whole-file deletion or exported-symbol deletion escalates to critical and freezes the task automatically; any public exported-symbol deletion (even if planned) and export signature changes freeze as high risk pending caller-compatibility review; unplanned internal function/class deletions also trigger a high-risk freeze.
- Sanitized source line-level Diff previews are recorded; the Dashboard expands real added/deleted lines through a dedicated change-query API, and the task overview no longer carries bulky Diffs; full file bodies are never written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` for the console and external governance components to read live change records; the health check reports the new capability flag.
- Bounded the prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); files that are binary or lack a baseline do not fabricate symbol-deletion conclusions and are explicitly marked as insufficient baseline.
- Added 21 dedicated unit tests covering approved modifications, accidental deletion of exported functions, planned deletions, candidate review points, export signature changes, whole-file deletion, Python public-function deletion and missing baselines.
- Note: current watching is near-real-time observation and freezing after filesystem writes; atomic pre-write prevention still requires Agent write Hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard is open by default: browsing pages, reading project data and using platform management APIs no longer require an admin token.
- The management API token is now explicitly optional: enabled only when `AUTH_MODE=token` is set.
- Model Base URL supports HTTP/HTTPS for local and intranet model services; embedded credentials and query parameters in URLs remain forbidden.
- Removed the behavior that automatically popped the admin auth window when the task list is empty.
- Kept an inter-service Token for the Agent report API, so anonymous platform browsing is not mistaken for external Agent reporting needing no identity.

## 2.11.0 — AgentSteward rebranding and honest data governance

- Renamed the product, package name, Docker services/containers, SDK examples, API identifiers, event attributes and Git safety references to AgentSteward; removed the old product identity.
- First startup no longer auto-registers a sample repository; built-in Demo projects recognized in old data are also excluded from the project list.
- Repository registration now uses a system folder picker; the frontend previews and filters files before uploading a platform workspace copy, with no manual server path entry.
- Clarified that browser directory imports do not sync later file changes on the user's machine; real-time watching of the original directory requires an admin-mounted server workspace.
- Directory import supports at most 2,500 files, 2 MiB per file and 100 MiB total; server-side streaming storage rejects immediately at the total limit instead of buffering the whole oversized request in memory first.
- Removed the extrapolated default health index for empty-data scenarios; N/A is shown without feature/quality evidence, and missing evidence must not be presented as a perfect score.
- The Dashboard shows a real empty state with no observed events; the footer connection status now reflects the actual event-stream connection state.
- Added regression tests verifying no automatic sample-project registration, Dashboard metrics come from the current repository, and no health index is computed without evidence.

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

## 2.7.0 — Feature completeness proofs, runtime contract gating and signed audit anchors

### Feature completeness proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity and candidate Commits.
- Added Commit-bound feature completeness proofs linking candidate Git Commits, contract summaries, feature-profile versions, Git Blob source-file fingerprints, per-case test results and runtime differentials.
- Proof records must associate exactly with the `proof.generated` audit event; after contract or feature-profile changes, old proofs are kept as history and explicitly invalidated, no longer valid as current-version credentials.
- Risk waivers now require per-`findingId` confirmation; test failures, runtime regressions, Commit mismatches, stale evidence and incomplete source fingerprints are explicitly non-waivable.

### Runtime contract gating
- Feature contracts can independently set thresholds for Span error-rate increases, P95 latency increases and business failure-rate increases.
- Apps can be required to explicitly report `agentsteward.outcome=success/failure`; insufficient business-outcome evidence routes to human review instead of being mistakenly declared stable.
- Samples, candidate Commits, service, environment, evidence freshness, version identity and latency-histogram integrity all participate in gating.

### Audit ledger hardening
- Audit events support per-entry HMAC-SHA256 signing via `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar detecting tail-event deletion, ledger truncation, signature stripping and anchor rollback.
- Verification operations do not rewrite anchors after tampering is detected; contract and approval writes remain fail-closed.
- Files and anchors persist via temp files, fsync, tightened permissions and atomic rename.

### Verification
- Added tests for runtime-threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log tail truncation, signature stripping and independent anchor deletion.
- Note: a lost or changed HMAC key makes signed ledgers unverifiable; this version does not provide automatic key rotation. Higher-grade deployments should hold keys in a Secret Manager and copy anchors periodically to external immutable storage.

## v2.5.0 — Smart regression governance reliability and idempotency hardening

### Additions and optimizations
- Feature test-coverage statistics exclude disabled/pending cases so unverified drafts do not inflate coverage.
- Multiple model-generated test drafts match precisely via `draftId`; unmatched drafts keep their rule-generated results.
- Bounded the per-call context size for model test drafts; overflow continues with deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting repeated requests and mid-flight recovery without duplicate registration.
- Fix suggestions accept only "stronger/highly related" evidence; possible relation and insufficient evidence require manual root-cause investigation first.
- Fix tasks inherit the allowlisted verification command of the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task instead of duplicating task plans.
- The Dashboard shows the verification command used by fix tasks and gates suggestion entries by evidence strength.
- Added dedicated tests for disabled-test coverage, model draft pairing, duplicate approval, evidence thresholds and command inheritance.

### Safety boundaries
- Generated test code remains review-pending drafts: no automatic repository writes, no automatic execution.
- Any new test still needs exact per-case passes from an isolated Runner and Commit binding before it can be enabled.
- Low-confidence associations are not escalated into automatic fixes; all fixes still need human approval and must pass the standard task-plan approval again.

## v2.4.0 — Smart test generation, cross-feature regression association and controlled fixes

### Additions
- Added a smart regression governance workbench integrating test-design drafts, cross-feature anomaly association analysis and fix-task suggestions.
- Test-design drafts are generated from task-affected features, affected symbols, historical case coverage gaps and runtime differential anomalies.
- Optional OpenAI-compatible models assist in refining test preconditions, steps, assertions and code drafts; without a configured model, structured rule generation is used.
- Test-design drafts require human approval; approval only creates disabled feature-test records and separate test-implementation tasks — never automatic repository writes or execution of generated code.
- Added an explicit single-case verification entry for disabled test drafts via a trusted Runner; only after the Runner returns an exact `testCaseId`, per-case `passed` and a Git Commit may the platform allow manual test enabling.
- Added cross-feature regression association analysis combining static feature impact, runtime nested Spans, candidate Commits, service/environment consistency and historical per-case test failures.
- Clear regressions with high multi-evidence association can freeze related tasks and raise a severe alert requiring engineering-owner confirmation.
- Added fix-task suggestions with a human approval flow; approval only creates ordinary task plans, reusing the existing isolated Worktree, verification Runner, human approval and Git safety integration loop.
- Added persistent storage for engineering intelligence profiles and dedicated automated tests.

### Safety boundaries
- Model-generated test code is always unexecuted draft code, never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the matching Commit.
- Cross-feature analysis outputs "association strength", not formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions must be human-approved; approval still requires the standard task-plan approval and secure development process — no automatic safe-worktree creation or main-branch moves.
- Regressions lacking runtime association evidence get no root-cause guesses and never trigger automatic high-confidence freezes.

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
