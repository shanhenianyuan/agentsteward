## 4.8.0 Self-contained parsing with Agent collaboration

Run npm ci, npm run build, npm start on Node 24. Index format is 7. Local parsing by default. Only set STEWARD_SEND_SOURCE=true when sending source code is permitted, and choose either STEWARD_PROVIDER=harness with DEEPSEEK_API_KEY, or STEWARD_PROVIDER=chat with STEWARD_CHAT_URL, STEWARD_CHAT_MODEL, and the STEWARD_CHAT_TOKEN required by the server. Import the project after restarting. Source fragments undergo limited desensitization; sensitive projects should use a trusted intranet model and scrub sensitive information beforehand.

The platform keeps the local UI entry and the Agent features. Entry paths are capped at 3 per batch and 64 in total; each route and up to three direct implementations take at most the first 100 lines, up to 1600 characters. Results are filtered by snapshot hash. Citations must fall within the lines supplied by the corresponding request; citing a route or a shared function alone is not enough to support independent business attribution. An implementation mapping is generated when the same direct implementation source is cited in two rounds and matches uniquely. Click a business entry to review operations, interfaces, and calls, then verify citations and open questions at the code implementation layer. Shared-implementation edges are collapsed by default and can be expanded via the canvas branch button. The analysis status can be switched back to the local view.

Citation matching only verifies provenance. Model generalizations, scenario ordering, and open questions still need verification. Empty functions and throw-only stubs are local structural signals and cannot be used to conclude that an entire feature is missing. Test records do not guarantee correspondence to the current commit.

Run node scripts/path-audit.mjs ../AgentSteward-v4.7.0 to reproduce docs/replay48/audit.json. Only the top-level JS/TS/JSX files under src and server are checked. Of the 43 files, 13 are UI entries, 29 requests can construct path evidence, and 15 are marked as partially sampled. Quality & risk and agent integration do not match requests. This replay did not call a large model.
## 4.7.0 Tracing from UI actions to implementations

In JSX, look up same-file event handlers along TypeScript symbols, trace one level of directly called XMLHttpRequest.open, and keep the actual request files. Pair path and method ternary expressions controlled by the same identifier along true/false branches. Distinguish multiple server routes on the same line by call site, including same-file functions. Index format upgraded to 6; old caches must be rebuilt.

In the feature graph, click a task plan to view the generated plan and the approved plan separately. Operation nodes open source code; interface nodes expand the call graph. Interface cards prioritize direct calls with less reuse within the current module, and full paths can be drilled into. Shared implementations and same-value clues use dashed lines and do not represent execution order. The number of tracked requests does not equal business completeness.

For re-testing, run node scripts/self-analysis.mjs ../AgentSteward-v4.6.0 on Node 24 for both versions. In docs/replay47, before.json and after.json correspond to the same 43 top-level JS/TS/JSX files under src and server, without recursing into test directories. Matched requests went from 22 to 29, requests tied to specific operations from 10 to 16, deduplicated call targets from 138 to 176, and UI association records from 8 to 11. Quality & risk and agent integration are still the two entries that do not match requests. Static tracing covers at most three levels; dynamic dispatch, indirect callbacks, and runtime conditions still require manual verification.
## 4.6.0 Business actions, state clues, and function graphs

Keeps the 4.5 platform engine and optional model adapters. Run npm ci, npm run build, npm start on Node 24. Old indexes rebuild automatically. Local parsing by default, with no model credentials required.

Local JSX entry analysis adds mappings for onClick and form onSubmit directly bound within the same component, plus request functions. When drilling into an interface, control-flow evidence annotates the locations of conditional rejection, exception throws, catches, and property assignments. Expand a request at L4 to view direct call targets, evidence lines, and source code. Field initialization and comparison use same-file, same-field, same-literal matching, restricted to different requests and unique write candidates. The purple dashed "same-value clue" does not prove that two objects are identical or that a state transition actually occurred, and is not used for change propagation. The distinction between historical tests and static evidence is preserved.

The function page is paginated by viewport: wide screens use a central caller with left/right target columns, narrow screens use a single-side layout, and the root node stays visible. Static calls exclude the error of attributing injected callbacks to constructors. Each request supports at most three levels, 64 targets, and 256 queue items, with a total call-site cap of 60000. This version raises the fixed budget but does not yet implement on-demand expansion across depths. Dynamic functions, cross-file component bindings, event buses, and reflection may still be missed.

### Same-source replay
Input is the 42 direct JS/TS/JSX/TSX files under src and server of the previous release AgentSteward-v4.5.0. Run node scripts/self-analysis.mjs ../AgentSteward-v4.5.0; the data lands in docs/replay46/result.json. The previous release's result for the same input is docs/replay46/baseline.json. Browser replay recursively imports both directories, including tests. Run REPLAY_ROOT=../AgentSteward-v4.5.0 STEWARD_PROVIDER=local CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py.

13 UI entries, 22 matched requests, and 8 cross-entry associations remain unchanged. 10 requests gain action localization. Deduplicated call targets are adjusted from 129 to 138, and records hitting the request-count or queue limits drop from 7 to 0. Task acceptance and approval share a same-value clue on the status field at lines 410 and 425 of server/taskPlanner.js. The 5 entries without a matched interface still need review. Statistics do not represent feature implementation rates or acceptance conclusions.

## 4.5.0 Platform business architecture engine

AgentSteward handles indexing, tracing, chunking, prompting, citation verification, relationship filtering, feature consolidation, implementation review, and visualization. The model only returns candidate JSON. Structural analysis does not call the model. The foundation still relies on third-party components such as the TypeScript compiler; this release does not make exclusivity or IP determinations.

### Running
Run npm ci, npm run build, npm start on Node 24. After the upgrade, index cache version 4 rebuilds automatically. In the historical release notes below, descriptions of hard DSH dependencies apply only to older versions.

- New deployments default to local mode. STEWARD_PROVIDER=local forcibly disables the architecture model, including legacy configuration. Compatibility with DSH_ARCHITECTURE and DSH_SEND_SOURCE is kept when the new variables are unset.
- STEWARD_PROVIDER=harness with STEWARD_SEND_SOURCE=true and DEEPSEEK_API_KEY selects the optional Harness package. CLI invocation exists only in server/harnessProvider.js and is loaded on demand. If the package is missing, model tasks fail but the static graph remains usable.
- STEWARD_PROVIDER=chat goes with STEWARD_SEND_SOURCE=true, STEWARD_CHAT_URL (the full chat/completions URL), STEWARD_CHAT_MODEL, and an optional STEWARD_CHAT_TOKEN. HTTPS or loopback HTTP only, no redirects, 120 seconds per call, and a response cap of 1 MiB. It never automatically switches to another provider. Before authorizing, review the service deployment and data-processing scope: source code, tests, documents, interfaces, and call symbols may be sent. Desensitization does not guarantee removal of all sensitive information.
- An adapter only needs to implement id and ask(prompt) returning Promise<string>. It is registered in server/semanticProvider.js and cannot be specified by an uploaded project. server/architect.js drives the analysis pipeline and source-code evidence checks. When no model is available, unregistered projects keep using local analysis. Existing manual mappings take priority. Restart the service after changing the configuration.
- For a purely local deployment that must not install Harness at all, run npm pkg delete optionalDependencies.@deepseek-ai/dsh in a separate build copy, regenerate the lock file, then install normally. Avoid globally disabling all optional dependencies so that build-tool platform packages are kept.

### Verification and boundaries
Run node scripts/self-analysis.mjs /path/to/AgentSteward-v4.4.0 with direct JS/TS/JSX/TSX files under src and server as input, excluding tests and examples. Two JSON files under docs/analysis hold the original-version and new-version replays of the same input. The original has no trace field, so a traced count of zero only means the original interface view did not provide paths. The new version has 13 entries, 22 request sites, and 129 distinct call targets. 4 original associations plus 4 shared-implementation clues. Shared implementations only show low-frequency methods used by both entries; entry pairs with existing associations are not given extra edges and are not used as impact-propagation evidence.

Click the task plan, then the accept-task interface, to inspect calls level by level and return. Click the current implementation to locate code. Each request has at most three levels and 24 deduplicated targets; 7 sites hit the cap. Call sites cap at 60000 and the candidate queue at 256. The first discovered path is kept; dynamic dispatch, same-file entries, reloads, dependency injection, and indirect routing may be missed or misattributed. Static matches do not prove actual execution or business completion. Projects without a suitable UI entry still rely on feature registration, import, or the semantic model. Model semantics and flow order still need review.

## 4.4.0 Feature entries and implementation evidence

Keeps the full-screen canvas. When DSH is enabled and returns valid results, agent inferences are shown first; registration and import still work. Without such mappings, the TypeScript AST is reused to extract user-visible feature entries from useState, button text, conditional rendering, and component definitions in the same JSX/TSX file. Server-side matching supports part of the app/router routes, static HTTP methods, and path templates. Local mode does not use a business-name vocabulary and does not execute uploaded programs.

The home page prioritizes features with mappings. Click a local UI entry to view the component and interface-processing graph, click a component for business details, and click an interface to locate source. Solid lines are directed relationships; purple dashed lines indicate shared input or shared interfaces. Shared relationships alone are not a basis for change-impact propagation. L1 local UI shows at most 16 nodes per page and other graphs 12 per page, with only in-page edges displayed. Uncategorized source can be viewed in the technical graph.

Interface counts tally matched request sites. Static paths, historical test cases, and requirements acceptance are judged separately. Dynamic routes, cross-file components, route mount prefixes, permissions, runtime state, and business correctness need separate verification. Shared input is judged by identifiers in the same file and may be misjudged. L5 events remain at file granularity. Repositories without recognizable entries still need the agent, import, or registration; otherwise structural patterns are shown. The index cache version was bumped, so a rebuild is needed on first startup.

## 4.3.0 Full-screen architecture workspace

- Expanded the canvas holding the global feature graph, technical graph, and file/symbol drill-down graphs to the full browser viewport; floating tools no longer participate in canvas layout.
- Top-left holds the project entry, global back, directory/feature toggle, and location search; the left side holds the five-level view and technical graph switch, agent analysis status, and external graph import. Top-right integrates the governance view, re-parse, and project onboarding. Search, relationship legend, flow selection, and filters all pop up on demand. Keyboard focus, Escape, and outside clicks collapse them.
- Initial fit leaves a safe margin for edge icons on the full graph, with pan and zoom still supported; drill-down keeps a hideable global thumbnail and on-demand source/governance overlays. Inherits the 4.2 parsing and semantic-review machinery; the agent inference algorithm is unchanged.
- Verification entry: `CHROMIUM=/path/to/chromium python scripts/canvas_smoke.py`, using the actually uploaded source of this project to verify canvas dimensions, icon interactions, technical-view drill-down, and viewport-edge safety margins. Screenshots are structural patterns without model credentials, not business-semantic inference results.

## 4.2.0 Deep business semantics and dual architecture mapping

The analysis pipeline still uses the official DeepSeek Harness headless. There is no built-in business-module vocabulary. See the next section for enabling; source code plus limited project docs and test source will be sent to the configured model service, so confirm project authorization in an isolated instance. Off by default. Simple desensitization cannot guarantee removal of all sensitive information, and the model's read-only permission is not an OS sandbox.

1. **Chunk-wise semantic extraction**: chunk by source hash and symbol boundaries, attaching relevant call, import, and static HTTP interface clues plus limited README/requirements/specification/architecture document excerpts as intent context. Each chunk outputs users, trigger conditions, inputs, business rules, state read/write changes, outputs, exceptions, and technical responsibilities, with source citations verified.
2. **Cross-module generalization**: identify business features and system domains from chunk semantics and locatable dependencies, supporting multiple business scenarios. Function-call start/end definition lines and HTTP request matches serve as association evidence. Static calls do not prove runtime order; agent business paths remain unverified inferences. Symbols not covered by source semantics keep an independent structural mapping. Generalization input uses cross-file polling summaries: up to 150000 characters of chunk summaries and 800 clues; omitted chunks are not accepted for model mapping.
3. **Independent implementation review**: re-sample source files and associated test files per feature, checking operations, rules, states, and exception paths in turn. Output seen implementation paths, local gaps, or checklist items needing further verification, anchored to the actual source text. Sampling defaults to at most 24 features, each with at most 6 implementation chunks, 14000 characters, and the first 3500 characters across up to 3 related test files. Checklist items and test-code citations must be located by text; missing citations and items not found by sampling both go into a to-verify state. Test assertion presence is not treated as passed execution.

Feature and technical architectures share the project index and path mapping. L1–L3 show the analyzed feature domains, modules, and operation paths. The top technical-architecture switch shows real directory aggregation and file dependencies and can focus directly associated files for the current feature. Clicking a file enters the original file graph or returns to the associated feature. L4 adds business semantics and source excerpts. L5 shows independent review results, reviewed input chunk counts, historical registered test cases, and acceptance criteria; the number of analysis checklist items is not a percentage of requirements completed, and real acceptance still needs matching requirements and execution evidence.

The server runs review batch by batch in addition to the original read and generalization phases; each call is still capped at 120 seconds, and the whole task can take a long time. The frontend shows the phase, mapped chunk count, reviewed feature count, and exceptions. Large projects are bounded by the configured batch count and model context; unmapped code can still use the static graph. The technical graph pages in 12-node pages showing in-page relationships; cross-page relationships can be seen via the existing dependency matrix or evidence drill-down. Analysis results remain an in-process cache.

## 4.1.0 Source-based agent analysis

Removed the module vocabulary, domain-name regexes, and preset usage paths. Manual registration and import still work. Without a configured model, only actual directories, files, symbols, and index relationships are kept. The legacy auto-named browser flow is no longer loaded.

In an access-controlled, isolated environment, confirm that sending project source to the model service is permitted, then configure the following environment variables and restart the service. Docker Compose users set them in .env and recreate the service. Never commit secrets to the repository.

    DSH_ARCHITECTURE=true
    DSH_SEND_SOURCE=true
    DEEPSEEK_API_KEY=replace-with-your-key
    DSH_MAX_BATCHES=48

Once enabled, opening an indexed project automatically calls DeepSeek Harness and may incur costs. Actual source code, file paths, and call information are sent to the model. Simple desensitization cannot guarantee removal of all sensitive data. Legacy approvals that only send metadata no longer apply. Do not enable it on projects without approval.

Phase one verifies snapshots by source index hash and chunks along function/method start lines, 160 lines, and about 6000 characters. Each batch extracts actions, handling logic, and verbatim code; results without a matching source excerpt are ignored. Phase two generalizes system domains, features, and optional operation order. Agent relationship explanations must match the static evidence of the selected chunk. Click an evidence line at L4 to return to the file. Model naming and flows remain inferences. Multi-responsibility files may belong to several features; governance events still match by file.

Each batch is about 24000 characters with at most 32 chunks; default is at most 48 batches, configurable 1–64, plus one generalization request. Each call times out at 120 seconds. Inconsistent snapshots, overlong single lines, tests and some non-code files, and over-budget content may go unanalyzed. Relationship generalization uses at most 800 cross-chunk clues. The top shows the mapped chunk count vs. the candidate total; incomplete mapping must not be treated as a full analysis. Large projects may hit the model context limit. Results are reused in-process only, keyed by project fingerprint.

## 4.0.0 Five-level architecture canvas

Run with npm ci, npm run build, npm start on Node 24.24.0; frontend and backend upgrade together. After importing code, enter L1, click a system domain for L2, then pick a feature for L3. Top-level L4 and L5 keep the current feature. Click a dependency edge to verify its basis. L1 and L2 use React Flow with the ELK Web Worker, at most 12 nodes per page, drawing only same-page edges. L3's global relationship graph can verify cross-page relationships. L5 matches files against the current dashboard event window and walks static dependencies backward with deduplication. Potential impact does not mean a regression occurred. Test cases are counted per current feature.

### Data ingestion and boundaries

The local index provides paths, definitions, calls, imports, and static HTTP matches. Business registration, external mappings, optional DSH, and local inference are attributed by priority. All levels share the same feature and evidence objects. Only the current page and index version are valid after import. External analysis should come from the same commit; the platform matches file paths but does not verify the commit. Switching indexes or refreshing requires re-import. DSH is off by default; once enabled, a ready index may fire model requests first, and importing afterward cannot undo requests already sent.

The top-right graph import accepts one semantic mapping and one edge table, each replacing respectively. File cap is 32 MiB.

* CodeBoarding's .codeboarding/analysis.json: reads components, key_entities[].reference_file, and components_relations' src_id, dst_id. Top-level domains are kept and files are assigned to the deepest component that matches first, middle layers are collapsed, and unmatched endpoints get no edges. No Python engine is started. See https://github.com/CodeBoarding/CodeBoarding .
* GitNexus requires exporting a JSON line array from an already-authorized standalone environment; the source and target fields are repository-relative file paths, with direction from user to provider. Results shaped like [{"source":"src/App.jsx","target":"src/FunctionMap.jsx"}] are accepted. Only external dependencies are marked; call counts are not inferred. GitNexus is not bundled; check https://github.com/nxpatterns/gitnexus/blob/main/LICENSE before use.
* Understand Anything references the layered-semantics mechanism and adapts a convention subset {"nodes":[{"id":"a","filePath":"src/App.jsx"}],"layers":[{"id":"ui","name":"interaction entries","nodeIds":["a"]}]}. Not a general version-compatibility promise. Its runtime is not introduced.
* Generic Tree-sitter, SCIP/LSP, and Sigma.js are not integrated. JS/TS keeps using the compiler; other language capabilities depend on existing parsers. L3 flows are inference or manual orchestration; no cross-language dynamic data-flow or control-flow reconstruction is done. DSH prompts cover only limited metadata.

Third-party frontend dependencies: @xyflow/react (MIT), elkjs (EPL-2.0 fork, unmodified, source https://github.com/kieler/elkjs ). Review the full transitive dependencies and commercial licenses yourself before release.

## v3.1.0 Business flows, dependencies, and verification evidence

The first screen shows usage steps left to right; selecting one shows feature responsibilities in the middle, with users on the left and providers on the right, and static call paths at the bottom. Without flow evidence, features are selected as-is and order is not forced. Unrecognized code is kept separately by directory. Choosing another feature or searching files/symbols locates implementations. Three items are shown on each side, with paging.

The global relationship graph uses a matrix to avoid crossing lines. Rows use columns; numbers are deduplicated static or registered evidence counts, clickable for sources. Above 40 items, a row can be selected by user. HTTP matching covers only some fetch, axios, open, and app/router static literals in JS/TS, inferred by matching request method, path, and a unique handler. It cannot prove runtime routing, service prefixes, network connectivity, or successful requests. Dynamic calls and unresolved languages may be missing.

Drilling into implementations enters source by file and symbol. A test reference indicates an import or call pointing at the implementation, not executed cases. Pass/fail comes from the most recently recorded per-case results and cannot be directly extrapolated to a requirement-completion percentage. Unassociated files, missing test results, and actual execution failures are shown separately. After the upgrade the old architecture cache is invalidated and the first run re-indexes. The optional DSH inference from 3.0 remains; metadata is sent to the model only when enabled.

## v3.0.0 Feature architecture workspace

Uses Node.js 24.24.0; run npm ci, npm run build, npm start. Frontend and backend upgrade together. The new release uses the official @deepseek-ai/dsh 0.3.0-rc.4 prerelease package with locked dependencies. The existing generic LLM settings are independent of this analyzer.

Local analysis by default. Click a usage step to expand its implementation in place, click a relationship to view static evidence, and click a function to enter the file graph and view source. The global relationship graph supports drag, zoom, focus, and jumping back to features. Vertical order is inference or manual orchestration; horizontal arrows point from user to provider. Historical test results cannot prove that the current business feature is complete.

### Enabling DeepSeek Harness

After confirming the model service may process project metadata, set DSH_ARCHITECTURE=true and DEEPSEEK_API_KEY in the service process environment and restart. Compose can rebuild after using .env. Opening an indexed project automatically starts analysis and incurs model costs. Only enable it on access-controlled isolated instances; the prerelease agent's read-only mode does not replace a system sandbox. No model credentials are needed when it is not configured.

The server submits via headless stdin up to 300 relative file paths, the first 8 symbol names per file, and up to 500 dependency pairs. Prompts do not contain source text. A dedicated temp directory with read-only permissions is used; interactive approval is forbidden. The model may suggest at most 12 steps and only accepts file numbers from the manifest. Registered files take priority; remaining files keep local inference. Coverage is limited, and business attribution needs manual confirmation. Requests are merged by project and fingerprint, with an in-memory cache of 24 items, at most two parallel tasks, and a 120-second timeout. If the model fails, the local feature graph can still be used and retried.

## v2.28.0 Upload optimizations

Progress shows file counts read, actual bytes sent, and server write counts in phases, each measured independently. From 64 files or 256 KiB, transfers are batched; when CompressionStream is supported, code packages reaching 256 KiB use gzip. Small projects keep using multipart. Update frontend and backend together; proxies must allow application/x-agentsteward and Content-Encoding gzip, keeping the request body and encoding headers.

## v2.27.0 Usage flows and feature drill-down

Feature names match templates for engineering change review, trade fulfillment, user access, and service requests; suggestions appear only with at least two steps. Click a step to view upstream/downstream dependencies, expand internal implementations to filter call paths by entry, then click through to the file graph and source. Usage-flow arrows show suggested order; static-call arrows show code relationships. Orchestration corrects the order, and results are saved per project in the current browser. Unmatched features remain reachable from the selector.

## v2.26.0 Feature and implementation linkage

Selecting a feature domain, center, or upstream/downstream feature updates implementation paths on the same screen. The bottom concatenates up to two hops of static calls by file and qualified symbol name with call-site line numbers; clicking a node enters the file graph. Cross-file calls take priority; self-calls are omitted. With no call records, definition evidence is the fallback. The first 8000 calls are used, mostly covering JS/TS. Static paths only show possible call connections, not actual execution order. Feature domains are inferred from registered names and built-in rules; historical case results do not equal the current requirements-completion rate.

Upload shows browser transfer and server write counts returned over WebSocket. The indexing phase shows file names, call-analysis and quality progress, with a wait hint after 5 seconds without new feedback. For custom-port deployments, add the actual frontend Origin to CORS_ORIGINS. Call analysis is handled by a single pre-warmed background thread, overlapping file parsing in the first pass. Quality scanning only reuses hash-matched snapshots during indexing.
## v2.25.0 Feature topology

Browsing defaults to features. Registered features map by file and symbol path; the rest infer candidate responsibilities from the built-in domain vocabulary, directories, file names, and symbols. Unmatched code is grouped separately. Inferred responsibilities are navigation only. Business definitions and tests can be maintained in the feature list. Select a center feature to view upstream/downstream, click an edge for up to 20 examples per type, and click an implementation entry to enter the script and call graph. The top-left switches to the directory graph.

Feature relationships show registered dependencies first, then static calls and import dependencies. Shared files are not auto-attributed. The first 8000 cross-file calls are taken, currently based on the JS/TS call index. Static dependencies do not prove runtime order. Implementation evidence comes from indexed files, definition counts, acceptance criteria, enabled registered test cases, and per-case results from the last 200 runs; tests may come from older versions. Untracked tests do not mean no actual tests exist. Candidate features need manual confirmation; business-completion percentages are not extrapolated.
## v2.24.0 Single-canvas architecture navigation

After a project loads, the canvas fills the browser viewport and the project menu is collapsed by default. Clicking a module, directory, file, or symbol expands level by level within the current canvas. The bottom-left keeps the original global graph: hover to zoom, click a node to switch modules, click the title to return to global. The overview can be hidden. The top breadcrumb supports jumps. Source, monitoring, tasks, and similar content open in a bottom overlay, collapsed with Esc, with a feature selector top-right. Layout may re-fit on viewport size or topology changes. This section supersedes the old two-column description.

## v2.23.0 Level-by-level graph drill-down

Cytoscape.js keeps the global graph resident; Dagre computes directed layouts for drill-down levels. Clicking a global node enters the directory graph; click subdirectories, files, and symbols in turn. Gray dashed lines mean containment, cyan solid lines mean dependencies, and gold solid lines mean static calls or constructions. Directory relationships only count direct dependencies among that level's child nodes; opening a file can trace across directories. Click a cross-file symbol to enter its definition file, or the current symbol to view the source definition line. The level above supports file-jump back; the breadcrumb button returns directly to the ancestor directory.

At most 6 neighbors per page, connecting only nodes visible on the current page. Search covers all nodes in the level; paging and filtering change visible edges. The symbol view reads by project, index fingerprint, and file, returning up to 4000 associated calls; the TypeScript compiler caps JS/TS analysis at 1200 candidate files. Dynamic dispatch, reflection, and unresolved targets may be missing. Languages without call evidence can still show existing symbols and file dependencies.

## v2.22.0 Architecture-linked workspace

The global graph stays visible. The top dropdown or navigation bar switches associated views; tools, directories, associated files, and source open on the right, expanding below on narrow screens. After drilling into a node, click the tool tab to return. Details can be collapsed; Esc exits fullscreen. Switching features keeps graph coordinates; layout may re-fit on canvas resize, project switch, or topology changes.

Orange marks indexed files explicitly path-matched in the current tool's records, deduplicated by path. The "current directory only" toggle narrows the scope. Hovering arrows highlights direct dependencies. Files without path records, deleted files, and unindexed files cannot be located; missing marks must not be read as no risk. The feature view links tasks, events, scans, and run evidence; onboarding and policy configuration still happen in modals. Quality-risk items can jump to source lines, with line numbers from the most recent scan.

## v2.21.0 Global module graph

Directed dependencies aggregate by top-level directory by default; root-directory files form separate groups. With only one group, it is entered automatically on first load. Click a directory to drill down level by level; the current level shows only intra-directory relationships. Click a file to trace cross-directory direct dependencies. Use the breadcrumb button to return or search nodes in the level. Hover shows the full name and in/out relationships, gold for in-edges, cyan for out-edges. The default clarity view prioritizes font size; nodes beyond the canvas are seen via pan, search, or fit-all. Esc exits fullscreen. The original index module metrics keep the backend module definition and may differ from per-level group counts.

## v2.20.0 Upload on folder confirmation

The home page and the new-project dialog share the same flow. After the system picker confirms, files are filtered and uploaded automatically; failures can be retried. The progress page labels transfer and indexing as two phases; 100% upload means the request body finished transferring, after which the server builds the manifest, parses symbols, and generates dependencies and the quality baseline. Parse percentage uses phase weights; call analysis shows processed JS/TS file counts.

The server merges create operations by directory, writing files with up to 12 concurrent streams. The first index reuses the just-written file manifest; later rescans still check the filesystem. The event loop yields periodically during parsing.

## v2.19.0 Code architecture home page

On first entry, pick a project directory in the canvas, confirm the filtered results, then click "Upload and generate architecture". After uploading to the current server, the index builds automatically; the directory preview shows first, then dependencies update. The browser only saves the ID of the most recently opened project to restore the selection. What is uploaded is a project copy; later changes in the original directory do not sync automatically.

Click a module, pick a file from the right, and view its direct dependencies and dependents. Arrows point from referrer to target; click nodes to keep tracing. At most 20 associated files per page. Relationships come from the static index; dynamic loads and unresolvable aliases may be missing. Per-project caps are 2500 filtered files, 100 MB, and 2 MiB per file. Remove credentials before uploading.

Run npm ci, npm run build, npm start. Default port 4174. For production, configure access control, a project-directory whitelist, a fixed token, and a persistent data directory first.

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

- The upload API returns a directory-level architecture preview as soon as the project is persisted; the frontend immediately switches to the code-parsing workspace instead of waiting for the full AST, call graph, and quality baseline before showing project structure.
- Added `GET /api/projects/:id/architecture-preview` and the `project.architecture.preview` WebSocket event; directory inventory, module dependencies, and symbol/call graphs update in phases.
- The new workspace shows live parse phase, percentage, file count, module count, lines of code, symbol count, AST coverage, cache hits, and syntax diagnostics; parse errors appear inside the workspace without covering the displayed graph.
- Integrated Cytoscape.js 3.35.x (MIT) as the first architecture workspace's network-graph renderer, supporting canvas drag, zoom, fit-all, node selection, and upstream/downstream neighborhood focus.
- Parse source in parallel with 8 workers by default (configurable via `CODE_PARSE_CONCURRENCY`, limited to 2–12); parse input reuses the watcher snapshot first, avoiding repeated sequential file reads after import.
- Added a per-file SHA-256 parse cache; incremental indexing re-parses only files whose content changed and naturally evicts stale cache entries for deleted files.
- Fixed the index progress going backwards when moving from AST parsing to module-dependency building; the first directory preview keeps the real line count.
- Stated Tree-sitter multi-language syntax parsing and SCIP semantic indexing as future pluggable integration targets; this release does not claim these language indexers are enabled. GitNexus is not bundled directly, avoiding bringing its PolyForm Noncommercial license into product dependencies.
- Verification boundary: server-side syntax and static-link checks ran; full dependency install/production build was affected by npm install timeouts in the current environment, so `npm install && npm run check && npm test && npm run build` must run in a standard deployment environment.

## v2.15.0 — Index persistence, background startup, and incremental refresh

- Added a compressed index cache: modules, files, symbols, dependency edges, and the quality baseline persist as gzip; before restore, the project ID, cache structure, and current workspace SHA-256 content fingerprint are validated; the index rebuilds automatically on cache invalidation.
- Removed the block that full AST/quality rescans of existing projects placed on HTTP server startup listening; project indexing is scheduled only after the service is available, avoiding long delays before the service port opens while large repositories index synchronously one by one.
- Added a global concurrency limit for cross-project indexing, default `INDEX_CONCURRENCY=2`, configurable in the 1–4 range.
- Mark the index as queued after file changes and debounce consecutive writes by 900ms by default; when a new revision is detected while indexing runs, retry automatically instead of marking stale results ready.
- Frontend Dashboard requests are isolated per project index cycle, preventing stale Promise reuse across project switches/forced retries; for loaded projects, the last valid monitoring view is kept during incremental indexing, with the refresh phase and progress shown on top.
- Added tests for disk-cache recovery, cache fingerprint invalidation, automatic incremental rebuild, and cross-project concurrency limits.
- Verification notes: `npm run check` passes; `npm test` passes 190 tests (the current constrained test environment uses temporary Chokidar/Diff test adapters); `npm run build` could not run because Vite is missing from the environment, so real OS file watching and full browser E2E still need verification in a deployment environment with project dependencies installed.

## v2.14.0 — Code import, index state machine, and real module topology end-to-end hardening

- Modeled project code indexing explicitly as an `idle → queued → indexing → ready/failed` state machine; added phase, progress, file count, module count, symbol count, dependency-edge count, and recoverable error info, exposed via `GET /api/projects/:id/index-status`.
- Added `POST /api/projects/:id/index` as the explicit start/forced-retry entry; frontend polling and WebSocket share the same state, the monitoring Dashboard is fetched only after the index is `ready`, and failures show the specific server-side reason.
- Upload/registration background onboarding no longer decides index success by calling the full Dashboard aggregation, preventing Git, governance-panel, or other side-module failures from being misreported as code-indexing failures.
- Security-governance metadata initialization degrades to a non-blocking side capability; its failure no longer makes a persisted project import return failure or blocks the core code index and real-time monitoring pages.
- When quality-baseline scanning fails, the real file manifest, code symbols, and module topology are kept, with the quality area showing the unavailability reason separately; a single source file's AST parse error degrades automatically to heuristic parsing so one bad file cannot make the whole repository unopenable.
- Optimized topology builds' path lookup and edge deduplication, removing repeated linear searches; the topology graph draws the index-generated module dependency edges directly and shows the real dependency count. With no static edges, it explicitly shows "no static dependencies detected" instead of fabricating links.
- Fixed error-page retry logic: when the index is ready but Dashboard aggregation fails, only the monitoring view reloads without forcing a full repository rescan; a `ready` event over WebSocket can trigger the Dashboard load directly.
- Added quality-baseline fault-isolation tests and expanded targeted checks for import, state polling, index recovery, topology edges, and UI retries.

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — Real-time code change supervision and code-block-level risk protection

- Before starting filesystem watching in each isolated Git Worktree, capture a prior content snapshot of the entire bounded worktree (not just approved paths) so unplanned path changes also show a real Diff where possible; every subsequent add, modify, and delete event is compared against the before/after versions.
- Added JS/TS AST and multi-language heuristic symbol-diff analysis that detects additions, modifications, and deletions of functions, classes, methods, interfaces, types, and module-level declarations.
- Code-block changes are compared against the approved plan, clearly distinguishing "planned operation", "candidate review point", "operation mismatch", and "unplanned code-block change", so candidate points are never mistaken for approved ones.
- Unplanned whole-file deletions or exported-symbol deletions escalate to critical and auto-freeze the task; any public exported-symbol deletion (even when planned) and export-signature changes freeze as high risk pending caller-compatibility verification; unplanned internal function/class deletions also trigger a high-risk freeze.
- Desensitized line-level source Diff previews are recorded; the Dashboard expands real added/deleted lines via a dedicated change-query endpoint instead of the task overview duplicating bulky Diffs; full file bodies are not written to the audit ledger, and no Diff preview is generated when PEM private-key content is detected.
- Added `GET /api/safety/changes` so the console and external governance components can read real-time change records; health checks report the new capability flag.
- Bounded prior-snapshot size (2 MiB per file, 64 MiB total, at most 2,500 files); binary files or files without a baseline never fabricate symbol-deletion conclusions and are explicitly flagged as having insufficient baseline.
- Added 21 targeted unit tests covering approved modifications, mistakenly deleted exported functions, planned deletions, candidate review points, export-signature changes, whole-file deletion, Python public-function deletion, and missing baselines.
- Note: the current watching is near-real-time observation and freezing after filesystem writes; atomic blocking before the first write would require an Agent write Hook/tool-gateway integration, and post-hoc watching must not be described as OS-level interception.

## 2.11.0
- Dashboard access is open by default: browsing pages, reading project data, and using platform admin APIs no longer require an admin token.
- The admin API token became explicitly optional: it is enabled only when `AUTH_MODE=token` is set.
- Model Base URL supports HTTP/HTTPS for connecting local and intranet model services; credentials and query parameters embedded in the URL remain forbidden.
- Removed the behavior of auto-popping the admin auth window when the task list is empty.
- Kept the service-to-service Token for the Agent reporting API, so that login-free platform pages are not mistaken for anonymous external Agent reporting.

## 2.11.0 — AgentSteward rebranding and real data governance

- Renamed the product, package name, Docker services/containers, SDK samples, API identifiers, event attributes, and Git security references uniformly to AgentSteward; removed the old product identity.
- First startup no longer auto-registers the sample repository; built-in Demo projects recognized in old data do not enter the project list either.
- Repository registration now uses the system folder picker; the frontend previews filtered files and uploads them as a platform workspace copy, with no manual server-side path entry.
- Clarified that browser directory import does not sync later file changes on the user's machine; real-time watching of the original directory requires an admin-mounted server workspace.
- Directory import supports at most 2,500 files, 2 MiB per file, and 100 MiB total; server-side streaming storage rejects immediately on reaching the total cap, avoiding buffering the entire over-limit request in memory.
- Removed the inferred default health index for no-data scenarios; N/A is shown when there is no feature/quality evidence, and missing evidence must not be displayed as a perfect score.
- The Dashboard shows a real empty state when there are no observed events; the footer connection status now reflects the event stream's actual connection state.
- Added regression tests verifying no auto-registration of sample projects, Dashboard metrics coming from the current repository, and no health index computed without evidence.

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

### Feature completeness proofs
- Added versioned feature contracts binding business acceptance criteria, enabled test cases, runtime environment/service, evidence validity, and candidate Commits.
- Added Commit-bound feature completeness proofs tying together the candidate Git Commit, contract digest, feature profile version, Git Blob source-file fingerprints, per-case test results, and runtime differentials.
- Proof records must be exactly associated with the `proof.generated` audit event; when the contract or feature profile changes, old proofs stay as history and are explicitly invalidated, no longer valid credentials for the current version.
- Risk waivers are now per-`findingId` confirmations; test failures, runtime regressions, Commit mismatches, stale evidence, and incomplete source fingerprints are explicitly non-waivable.

### Runtime contract gates
- Feature contracts can set independent thresholds for Span error-rate increase, P95 latency increase, and business failure-rate increase.
- Applications can be required to explicitly report `agentsteward.outcome=success/failure`; without sufficient business-outcome evidence, review is routed to humans instead of being mistaken for stable.
- Samples, candidate Commit, service, environment, evidence freshness, version identity, and latency-histogram completeness all participate in the gates.

### Audit ledger hardening
- Audit events support per-entry HMAC-SHA256 signing with `AGENTSTEWARD_AUDIT_HMAC_KEY` (key at least 32 bytes).
- Added an independent ledger-header anchor sidecar that detects event tail deletion, ledger truncation, signature stripping, and anchor rollback.
- After tampering is detected, verification operations do not rewrite anchors; contract and approval writes stay fail-closed.
- Files and anchors persist via temp files, fsync, tightened permissions, and atomic rename.

### Verification
- Added tests for runtime threshold blocking, mandatory business-outcome instrumentation, wrong HMAC keys, log tail truncation, signature stripping, and independent-anchor deletion.
- Note: losing or changing the HMAC key makes signed ledgers unverifiable; this release does not provide automatic key rotation. High-assurance deployments should host the key in a Secret Manager and periodically copy anchors to external immutable storage.

## v2.5.0 — Smart regression governance reliability and idempotency enhancements

### Additions and improvements
- Feature test coverage statistics exclude disabled/to-be-implemented cases, so unverified drafts cannot inflate coverage.
- Model-generated test drafts match precisely by `draftId`; unmatched drafts keep their rule-generated results.
- Bounded per-call model test-draft context size; the overflow continues with deterministic rule drafts.
- Test-draft approval uses stable test-case IDs, supporting repeated requests and mid-way recovery without duplicate registration.
- Fix suggestions only accept "strongly/highly associated" evidence; possible associations and insufficient evidence require manual root-cause investigation first.
- Fix tasks inherit the whitelist verification commands of the affected feature's enabled tests, supporting non-Node projects such as pytest.
- Re-approving a fix suggestion returns the existing task instead of duplicating the task plan.
- The Dashboard shows the verification command used by fix tasks and gates the suggestion entry on evidence strength.
- Added targeted tests for disabled-test coverage, model draft pairing, duplicate approval, evidence thresholds, and command inheritance.

### Security boundaries
- Generated test code remains unreviewed drafts: it is never auto-written to the repository and never auto-executed.
- Any new test still requires isolated Runner per-case passes and Commit binding before it can be enabled.
- Low-confidence associations are never escalated to auto-fixes; every fix still needs human approval and must go through standard task-plan approval again.

## v2.4.0 — Smart test generation, cross-feature regression linking, and controlled fixes

### Additions
- Added a smart regression governance workspace combining test-design drafts, cross-feature anomaly linking, and fix-task suggestions.
- Test-design drafts are generated from task-affected features, affected symbols, historical coverage gaps, and runtime-differential anomalies.
- Optional OpenAI-compatible models assist in refining test preconditions, steps, assertions, and code drafts; without a configured model, structured rules generate them.
- Test-design drafts require human approval; approval only creates disabled feature-test records and separate test-implementation tasks, never auto-writing to the repository or executing generated code.
- Added an explicit per-item verification entry for disabled test drafts on a trusted Runner; only after the Runner returns an exact `testCaseId`, per-case `passed`, and the Git Commit may the platform allow human-enabled tests.
- Added cross-feature regression linking that fuses static feature impact, runtime nested Spans, candidate Commit, service/environment consistency, and per-case historical test failures.
- Clearly regressed items with strong multi-evidence links can freeze the associated task and raise a critical alert requiring engineering-owner confirmation.
- Added fix-task suggestions and a human approval flow; approval only creates a regular task plan and keeps reusing the existing isolated Worktree, verification Runner, human approval, and Git security integration loop.
- Added persisted storage for the engineering intelligence profile and dedicated automated tests.

### Security boundaries
- Model-generated test code is always unexecuted drafts and is never written or run directly by the platform.
- Test cases are disabled by default; they cannot be enabled without exact per-case results and the matching Commit.
- Cross-feature analysis outputs "association strength", not formal causal proof; low-evidence cases explicitly show insufficient evidence.
- Fix suggestions require human approval and still pass through standard task-plan approval and secure development process afterward; no secure worktree is auto-created and the main branch is never moved automatically.
- Regressions without sufficient runtime-link evidence never have root causes guessed and never auto-trigger high-confidence freezes.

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
