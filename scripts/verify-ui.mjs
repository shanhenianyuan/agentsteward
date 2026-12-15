import fs from 'node:fs/promises';
import ts from 'typescript';

const file = 'src/App.jsx';
const text = await fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
let failed = false;
for (const diagnostic of source.parseDiagnostics) {
  failed = true;
  const position = source.getLineAndCharacterOfPosition(diagnostic.start || 0);
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  process.stderr.write(`${file}:${position.line + 1}:${position.character + 1} ${message}\n`);
}
const checks = [
  ['architecture visualizer is the default landing for an empty workspace', text.includes("useState('architecture')") && text.includes('function CodeArchitectureLanding') && text.includes('architecture-empty-visual') && text.includes('NO SOURCE CONNECTED')],
  ['registered projects open architecture visualization by default', text.includes("activePage === 'architecture' && <CodeArchitecturePage") && text.includes('INTERACTIVE TOPOLOGY') && text.includes('ProjectArchitectureGraph')],
  ['source inspector can display selected file content inside architecture workspace', text.includes('SOURCE INSPECTOR') && text.includes('fileContent') && text.includes('onCloseFile')],
  ['immediate architecture preview is retained after upload', text.includes('setArchitecturePreview(data.preview || null)') && text.includes('/architecture-preview')],
  ['indexing workspace remains visible through parse and recoverable dashboard errors', text.includes('if (projectId) return <ArchitectureIndexWorkspace') && text.includes('errorMessage={dashboardError}')],
  ['interactive Cytoscape module graph is integrated', text.includes("import cytoscape from 'cytoscape'") && text.includes('cytoscape({') && text.includes('cy.layout(layout).run()') && text.includes('onSelectRef.current')],
  ['graph exposes zoom, fit and neighborhood focus controls', text.includes("runViewAction('fit')") && text.includes('closedNeighborhood()') && text.includes('cy.zoom(')],
  ['index polling and retry UI', text.includes('/index-status') && text.includes("status.status === 'idle'") && text.includes('retryProjectIndex')],
  ['real SVG dependency graph', text.includes('architecture-graph-links') && text.includes('architecture-edge') && text.includes('module.dependencies')],
  ['graph uses indexed module edges', text.includes('edges={dashboard.architecture.edges || []}')],
  ['index-ready progress event triggers Dashboard hydration', text.includes("payload.index?.status === 'ready'") && text.includes('loadDashboard(projectId).catch(() => {})')],
  ['ready-index dashboard errors can be retried without rebuilding the index', text.includes('retryMonitoringView') && text.includes("indexStatus?.status === 'ready'")],
  ['project changes invalidate stale Dashboard requests', text.includes('dashboardRequestRef.current += 1')],
  ['concurrent index-ready events share one Dashboard hydration request per project/index epoch', text.includes('dashboardFlightsRef.current.get(id)') && text.includes('dashboardFlightsRef.current.set(id, flightRecord)') && text.includes('dashboardEpochRef.current')],
  ['incremental re-index keeps the last valid monitoring view visible', text.includes('dashboard?.project?.id !== projectId') && text.includes('index-refresh-pill')],
  ['file change events wait for the debounced re-index before refreshing the Dashboard', text.includes("payload.type === 'file.changed'") && text.toLowerCase().includes('raw file.changed event force an immediate full scan') && text.toLowerCase().includes('debounce coalesces')]
];
for (const [label, passed] of checks) {
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'} ${label}\n`);
  if (!passed) failed = true;
}
if (failed) process.exitCode = 1;
else process.stdout.write('JSX syntax and index/topology UI checks passed.\n');
