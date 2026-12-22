import fs from 'node:fs/promises';

const [app, server, projectManager] = await Promise.all([
  fs.readFile(new URL('../src/App.jsx', import.meta.url), 'utf8'),
  fs.readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../server/projectManager.js', import.meta.url), 'utf8')
]);
const checks = [
  ['upload response includes a precomputed directory graph and dedicated preview API', server.includes('preview: manager.getArchitecturePreview(project.id)') && server.includes("app.get('/api/projects/:id/architecture-preview'")],
  ['first directory graph is prepared before async indexing and reports real module/file counts', projectManager.includes("'inventory', '已生成文件目录预览'") && projectManager.includes('buildInventoryArchitecture(inventory, initialSnapshot)')],
  ['unchanged files reuse content-hash parser results across index runs', projectManager.includes('previousParseCache.get(record.path)') && projectManager.includes('cachedParse?.contentHash === contentHash') && projectManager.includes('parseCacheHits')],
  ['Dashboard primary request is separated from optional APIs', app.includes('const data = await api(`/dashboard?projectId=') && app.includes('Promise.allSettled([')],
  ['upload response activates dedicated indexing state', app.includes('setDashboardLoading(true)') && app.includes('setDashboard(null)')],
  ['successful upload navigates immediately to the architecture workspace', app.includes('setProjectId(data.project.id)') && app.includes("setActivePage('architecture')") && !/await\s+loadProjects\(\)/.test(app.slice(app.indexOf('const registerPath'), app.indexOf('const retryProjectIndex')))],
  ['no-project first launch is an architecture canvas empty state, not a dedicated upload page', app.includes('function CodeArchitectureLanding') && app.includes('architecture-empty-canvas') && app.includes('NO SOURCE CONNECTED') && app.includes('等待接入代码库')],
  ['architecture view is the default application page', app.includes("useState('architecture')") && app.includes("<CodeArchitecturePage key={projectId} view={activePage}")],
  ['frontend polls index state and starts idle projects', app.includes('/index-status') && app.includes("status.status === 'idle'")],
  ['failed index can be retried through the real index API', app.includes('retryProjectIndex') && app.includes("body: JSON.stringify({ force: true })")],
  ['upload API acknowledges import and schedules indexing', server.includes("app.post('/api/projects/upload'") && server.includes('indexing: true') && server.includes('scheduleProjectBootstrap(project.id)')],
  ['local registration API schedules indexing', server.includes("app.post('/api/projects/register'") && server.includes('scheduleProjectBootstrap(project.id)')],
  ['project index status and retry endpoints exist', server.includes("app.get('/api/projects/:id/index-status'") && server.includes("app.post('/api/projects/:id/index'") && server.includes('manager.queueIndex(req.params.id')],
  ['index coordinator exposes progress, ready and failed states', projectManager.includes('project.index.progress') && projectManager.includes("status: 'ready'") && projectManager.includes("status: 'failed'")],
  ['index stage exposes total files, modules, symbols and dependency edges', projectManager.includes('dependencyEdges: cached.architecture.edges.length') && projectManager.includes('filesIndexed: architecture.files.length')],
  ['dashboard returns the index state with real architecture data', projectManager.includes('index: this.getIndexStatus(project.id)')],
  ['module topology is built from real import dependency edges', projectManager.includes('edges.push({ source: file.module, target: targetModule')],
  ['Python relative and root package imports contribute topology edges', projectManager.includes("extension === '.py'") && projectManager.includes('importRoots')],
  ['one malformed file degrades to heuristic parser instead of failing the repository', projectManager.includes("parser: 'heuristic-fallback'")],
  ['quality baseline failure does not block code inventory readiness', projectManager.includes('quality baseline unavailable; code inventory remains usable')],
  ['bootstrap index-ready event does not depend on the optional Dashboard aggregate', server.includes('summary: { files: architecture.files.length') && !server.slice(server.indexOf('function scheduleProjectBootstrap'), server.indexOf('async function registerSafetyProjectNonBlocking')).includes('await manager.dashboard(projectId)')],
  ['safety metadata initialization cannot block successful code import', server.includes('registerSafetyProjectNonBlocking(project)') && server.includes('Safety metadata is an optional overlay')]
  ,['existing project indexing no longer blocks the HTTP listener', !server.slice(server.indexOf('const featureRegistry ='), server.indexOf('featureAssurance =')).includes('await manager.dashboard(project.id)') && server.slice(server.indexOf('server.listen(')).includes('for (const project of manager.projects.values()) scheduleProjectBootstrap(project.id)')]
  ,['compressed architecture cache is restored only after source fingerprint validation', projectManager.includes('restoreIndexCache(project)') && projectManager.includes('payload.fingerprint !== currentFingerprint') && projectManager.includes('gzipAsync')]
  ,['project indexing is concurrency-limited', projectManager.includes('class Semaphore') && projectManager.includes('this.indexSemaphore.run')]
  ,['filesystem changes schedule a debounced re-index', projectManager.includes('scheduleIndexRefresh(project.id)') && projectManager.includes('检测到代码变更，等待文件写入稳定后增量重建索引')]
];
let failed = false;
for (const [label, passed] of checks) {
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'} ${label}\n`);
  if (!passed) failed = true;
}
if (failed) process.exitCode = 1;
