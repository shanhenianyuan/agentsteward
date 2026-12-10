# Code Intelligence and Progressive Architecture Visualization

## 1. Experience contract

A successful upload is the project-ingest acknowledgement, not the end of the user's interaction. The browser must immediately navigate to the project analysis workspace after the server has persisted the project and its upload snapshot. The first graph is a truthful directory/module inventory; deeper analysis enriches the same workspace in place.

The UI must not wait for the complete AST index, function call graph, quality baseline, Git summary, or optional governance APIs before rendering the first architecture view.

## 2. Progressive indexing pipeline

| Stage | Output | User-visible behavior |
|---|---|---|
| Upload acknowledgement | Project ID, initial index state, directory preview | Navigate to the analysis workspace immediately |
| Inventory | Real files, top-level modules, file counts, LOC estimate, language and path examples | Render a module overview without waiting for AST parsing |
| Source parsing | Symbols, imports, parser diagnostics | Update file counts and parsing progress while preserving the inventory graph |
| Module dependency topology | Resolved project-local import edges and dependency direction | Replace the directory overview with the real module dependency graph |
| Symbol/call graph | TypeScript/JavaScript call and reference evidence | Enrich node details and relationship metrics |
| Quality baseline | Findings and quality state | Finish the index; quality failure does not erase the usable code graph |

The upload route returns `preview` along with the project identity and index status. `GET /api/projects/:id/architecture-preview` provides the same preview for a page refresh. The server also emits `project.architecture.preview` WebSocket events when an analysis stage publishes a newer graph.

The browser combines an initial preview fetch, index-status polling and WebSocket updates. When a project is re-indexed, the last valid preview remains visible until a newer graph replaces it. Index or Dashboard errors are rendered inside the same workspace instead of replacing the graph with a separate blocking error screen.

## 3. Performance strategy

- Upload bytes are reused as the first watcher snapshot, avoiding another sequential read of every uploaded file before the server responds.
- The initial directory graph is computed from the in-memory snapshot and returned before full code indexing finishes.
- Files are parsed concurrently. `CODE_PARSE_CONCURRENCY` defaults to 8 and is clamped to 2–12 workers.
- Unchanged file parse results are reused by SHA-256 content hash. A changed file is reparsed; unchanged files keep their prior parser output. Removed files disappear from the next cache generation.
- The watcher snapshot is reused as parser input, avoiding redundant disk reads for files already captured by the file watcher.
- Module dependency edges are published before the potentially more expensive function/call graph and quality-baseline stages.
- `INDEX_CONCURRENCY` continues to limit how many separate projects are indexed simultaneously.

## 4. Visualization engine

The progressive architecture workspace uses **Cytoscape.js 3.35.x** (MIT) as its graph renderer. It provides canvas-backed graph rendering, pan/zoom, node selection, neighborhood focus, graph layout and large-graph navigation controls. The existing dashboard architecture renderer remains available for the compact overview; the new first-load workspace uses Cytoscape for the project-wide topology canvas.

The graph is built only from modules and dependency edges emitted by the server index. It does not synthesize edges to make a graph look connected. When the parser finds no project-local dependency edge, the graph shows the real disconnected module set.

## 5. Parser and indexer strategy

The current stable parser coverage is deliberately explicit:

- JavaScript / TypeScript / JSX / TSX: TypeScript Compiler API for AST symbols and imports, plus the existing TypeScript call/reference graph.
- Other configured languages: current lightweight syntax/regex-based extraction. Those results carry lower confidence and must not be represented as equivalent to a compiler/LSP-grade semantic index.

Recommended pluggable expansion path:

1. **Tree-sitter** as a syntax front-end for multi-language concrete syntax trees, tolerant parsing and incremental reparsing. Keep grammar packages optional and version-pinned; only enable a language after parser fixtures and malformed-source tests pass.
2. **SCIP** as a language-neutral symbol/index interchange format. Add adapters for `scip-typescript`, `scip-python`, `scip-java`, `scip-clang`, `rust-analyzer` and other indexers when those tools are installed and explicitly enabled. SCIP is an index protocol, not a parser by itself.
3. Retain TypeScript Compiler API as the authoritative JS/TS implementation until an alternate indexer passes parity tests for symbol identity, path aliases, exports, references and call edges.
4. Merge static indexer evidence with Agent telemetry and runtime traces as separate edge classes; do not conflate observed runtime calls with compile-time dependencies.

Tree-sitter and SCIP adapters are integration targets, not falsely claimed as enabled in this release. The adapter boundary should return normalized file, symbol, reference, diagnostic and relationship records with provenance, confidence and indexer version.

## 6. Licensing and supply-chain constraints

- Cytoscape.js core: MIT; included as the active graph-renderer dependency.
- Tree-sitter and the Node.js bindings: MIT; use only pinned grammars with verified licenses and provenance.
- SCIP protocol: Apache-2.0; each separate language indexer must be checked independently for license, binary provenance and version.
- GitNexus is not bundled: its current public repository uses PolyForm Noncommercial terms, which are not a safe default for a commercial product dependency. Its graph concepts can inform architecture design, but embedding/forking requires a separate legal review.

## 7. Accuracy boundaries

Static import resolution is evidence of source-level relationships, not proof of runtime reachability. Dynamic imports, reflection, dependency injection, generated code, macros, runtime registration and external services can escape static resolution. Parser coverage, diagnostics, unresolved relationships and indexer provenance must stay visible. Runtime call evidence remains a separate signal.
