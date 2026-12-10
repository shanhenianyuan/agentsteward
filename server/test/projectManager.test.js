import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectManager } from '../projectManager.js';

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-project-manager-'));
}

test('startup does not auto-register the bundled sample project', async (t) => {
  const dataDir = await temporaryDirectory();
  const sampleDir = await temporaryDirectory();
  await fs.writeFile(path.join(sampleDir, 'sample.js'), 'export const example = true;\n');
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(sampleDir, { recursive: true, force: true });
  });

  // An old caller may still pass a sample path; init deliberately ignores it.
  await manager.init(sampleDir);
  assert.equal(manager.listProjects().length, 0);
});

test('dashboard summary is built from the selected repository and does not invent a quality score', async (t) => {
  const dataDir = await temporaryDirectory();
  const repoDir = await temporaryDirectory();
  await fs.writeFile(path.join(repoDir, 'index.js'), 'export function hello() { return "world"; }\n');
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(repoDir, { recursive: true, force: true });
  });

  await manager.init();
  const project = await manager.registerPath('真实仓库', repoDir);
  const dashboard = await manager.dashboard(project.id);
  assert.equal(dashboard.summary.files, 1);
  assert.equal(dashboard.summary.modules, 1);
  assert.equal(dashboard.summary.activeAgents, 0);
  assert.equal(dashboard.summary.traceCount, 0);
  assert.equal(Object.hasOwn(dashboard.summary, 'qualityScore'), false);
});


test('uploaded code is indexed into the first monitoring dashboard with paths preserved', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const files = [
    { originalname: 'index.js', relativePath: 'src/index.js', size: Buffer.byteLength('export function boot() { return true; }\n'), buffer: Buffer.from('export function boot() { return true; }\n') },
    { originalname: 'package.json', relativePath: 'package.json', size: Buffer.byteLength('{"name":"uploaded-app"}\n'), buffer: Buffer.from('{"name":"uploaded-app"}\n') },
    { originalname: 'Dockerfile', relativePath: 'Dockerfile', size: Buffer.byteLength('FROM node:22\n'), buffer: Buffer.from('FROM node:22\n') }
  ];
  const project = await manager.registerUpload('上传测试项目', files);
  const dashboard = await manager.dashboard(project.id);

  assert.equal(dashboard.project.id, project.id);
  assert.equal(dashboard.project.name, '上传测试项目');
  assert.ok(dashboard.architecture.files.some((file) => file.path === 'src/index.js'));
  assert.ok(dashboard.architecture.files.some((file) => file.path === 'package.json'));
  assert.ok(dashboard.architecture.files.some((file) => file.path === 'Dockerfile'));
  assert.equal(dashboard.summary.files, 3);
  assert.ok(dashboard.architecture.files.find((file) => file.path === 'src/index.js').symbols.some((symbol) => symbol.name === 'boot'));
  assert.equal(manager.snapshots.get(project.id)?.get('src/index.js'), 'export function boot() { return true; }\n');
  assert.equal(manager.snapshots.get(project.id)?.get('Dockerfile'), 'FROM node:22\n');
});

test('extensionless code and build files remain in the real-time change watch path', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const initial = Buffer.from('FROM node:22\n');
  const project = await manager.registerUpload('配置文件监控', [
    { originalname: 'Dockerfile', relativePath: 'Dockerfile', size: initial.length, buffer: initial }
  ]);
  const dockerfile = path.join(project.path, 'Dockerfile');
  await fs.writeFile(dockerfile, 'FROM node:22-alpine\n');
  await manager.handleFsChange(project, dockerfile, '修改');

  const observed = manager.eventsByProject.get(project.id)?.find((event) => event.type === 'code.change' && event.filePath === 'Dockerfile');
  assert.ok(observed, 'extensionless Dockerfile changes should be recorded');
  assert.match(observed.patch, /node:22-alpine/);
});

test('upload rejects an archive that contains no supported source or configuration files', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  await assert.rejects(
    manager.registerUpload('空项目', [
      { originalname: 'photo.png', relativePath: 'assets/photo.png', size: 4, buffer: Buffer.from('test') },
      { originalname: 'ignored.js', relativePath: 'node_modules/pkg/ignored.js', size: 4, buffer: Buffer.from('test') }
    ]),
    /没有找到可监控的代码或配置文件/
  );
  assert.equal(manager.listProjects().length, 0);
});


test('concurrent dashboard requests share one in-flight source indexing job', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const buffer = Buffer.from('export function run() { return 1; }\n');
  const project = await manager.registerUpload('并发索引项目', [
    { originalname: 'index.js', relativePath: 'src/index.js', size: buffer.length, buffer }
  ]);
  let analysisCalls = 0;
  const architecture = {
    modules: [], files: [], lines: 0, symbols: 0, edges: [],
    callGraphSummary: { nodes: 0, edges: 0 }, hotspots: [],
    parserCoverage: { totalSourceFiles: 0, astFiles: 0 }, parseErrors: 0
  };
  manager.analyzeProject = async () => {
    analysisCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    return architecture;
  };
  manager.scanQuality = async () => ({ critical: 0, warnings: 0, total: 0, issues: [], source: 'heuristic' });

  const dashboards = await Promise.all(Array.from({ length: 6 }, () => manager.dashboard(project.id)));
  assert.equal(analysisCalls, 1);
  assert.equal(dashboards.length, 6);
  assert.ok(dashboards.every((dashboard) => dashboard.project.id === project.id));
});

test('uploaded project indexing exposes a live state and builds real module dependency topology', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const sourceFiles = [
    { relativePath: 'src/api/client.js', content: 'export function createClient() { return true; }\n' },
    { relativePath: 'src/services/user.js', content: "import { createClient } from '../api/client.js';\nexport function loadUser() { return createClient(); }\n" },
    { relativePath: 'src/pages/home.jsx', content: "import { loadUser } from '../services/user.js';\nexport const Home = () => loadUser();\n" }
  ];
  const project = await manager.registerUpload('拓扑测试项目', sourceFiles.map((item) => ({
    originalname: path.basename(item.relativePath), relativePath: item.relativePath,
    size: Buffer.byteLength(item.content), buffer: Buffer.from(item.content)
  })));

  const initial = manager.getIndexStatus(project.id);
  assert.equal(initial.status, 'queued');
  manager.queueIndex(project.id);
  assert.ok(['queued', 'indexing'].includes(manager.getIndexStatus(project.id).status));
  const indexed = await manager.ensureIndexed(project.id);
  const status = manager.getIndexStatus(project.id);
  assert.equal(status.status, 'ready');
  assert.equal(status.filesIndexed, 3);
  assert.ok(status.modules >= 3);
  assert.ok(status.dependencyEdges >= 2);
  assert.ok(indexed.architecture.edges.some((edge) => edge.source === 'src/services' && edge.target === 'src/api'));
  assert.ok(indexed.architecture.edges.some((edge) => edge.source === 'src/pages' && edge.target === 'src/services'));
  const dashboard = await manager.dashboard(project.id);
  assert.equal(dashboard.index.status, 'ready');
  assert.equal(dashboard.summary.files, 3);
});

test('index errors are exposed as a failed state and a subsequent retry can recover', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const buffer = Buffer.from('export function retryable() { return true; }\n');
  const project = await manager.registerUpload('索引恢复项目', [
    { originalname: 'index.js', relativePath: 'src/index.js', size: buffer.length, buffer }
  ]);
  const analyze = manager.analyzeProject.bind(manager);
  manager.analyzeProject = async () => { throw new Error('fixture parser failure'); };
  await assert.rejects(manager.ensureIndexed(project.id), /fixture parser failure/);
  assert.equal(manager.getIndexStatus(project.id).status, 'failed');
  assert.match(manager.getIndexStatus(project.id).error, /fixture parser failure/);

  manager.analyzeProject = analyze;
  manager.queueIndex(project.id, { force: true });
  await manager.ensureIndexed(project.id);
  assert.equal(manager.getIndexStatus(project.id).status, 'ready');
});

test('quality baseline failure does not block the real code inventory and module topology', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({
    dataDir, broadcast: () => {},
    logger: { warn: () => {}, error: () => {}, info: () => {} }
  });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const content = 'export function stableFeature() { return true; }\n';
  const project = await manager.registerUpload('质量服务故障隔离', [
    { originalname: 'index.js', relativePath: 'src/index.js', size: Buffer.byteLength(content), buffer: Buffer.from(content) }
  ]);
  manager.scanQuality = async () => { throw new Error('quality scanner unavailable'); };

  const dashboard = await manager.dashboard(project.id);
  assert.equal(dashboard.index.status, 'ready');
  assert.equal(dashboard.summary.files, 1);
  assert.ok(dashboard.architecture.files.some((file) => file.path === 'src/index.js'));
  assert.equal(dashboard.quality.source, 'unavailable');
  assert.match(dashboard.quality.error, /quality scanner unavailable/);
});

test('Python relative and repository-root imports become real module topology edges', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const files = [
    { relativePath: 'src/core/metrics.py', content: 'def collect_metrics():\n    return 1\n' },
    { relativePath: 'src/services/report.py', content: 'from ..core.metrics import collect_metrics\n\ndef build_report():\n    return collect_metrics()\n' },
    { relativePath: 'src/api/routes.py', content: 'from src.services.report import build_report\n\ndef get_report():\n    return build_report()\n' }
  ];
  const project = await manager.registerUpload('Python 模块拓扑', files.map((item) => ({
    originalname: path.basename(item.relativePath), relativePath: item.relativePath,
    size: Buffer.byteLength(item.content), buffer: Buffer.from(item.content)
  })));
  const indexed = await manager.ensureIndexed(project.id);

  assert.ok(indexed.architecture.edges.some((edge) => edge.source === 'src/services' && edge.target === 'src/core'));
  assert.ok(indexed.architecture.edges.some((edge) => edge.source === 'src/api' && edge.target === 'src/services'));
});

test('validated disk index cache restores after restart and is invalidated by real code changes', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  let restoredManager;
  t.after(async () => {
    await manager.close();
    await restoredManager?.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const firstContent = 'export function originalFeature() { return true; }\n';
  const project = await manager.registerUpload('索引缓存恢复项目', [
    { originalname: 'index.js', relativePath: 'src/index.js', size: Buffer.byteLength(firstContent), buffer: Buffer.from(firstContent) }
  ]);
  await manager.ensureIndexed(project.id);
  assert.equal(manager.getIndexStatus(project.id).status, 'ready');
  await fs.access(manager.indexCacheFile(project.id));
  await manager.close();

  restoredManager = new ProjectManager({ dataDir, broadcast: () => {} });
  await restoredManager.init();
  assert.equal(restoredManager.getIndexStatus(project.id).status, 'ready');
  assert.equal(restoredManager.getIndexStatus(project.id).cacheSource, 'disk');
  let analysisCalls = 0;
  const originalAnalyze = restoredManager.analyzeProject.bind(restoredManager);
  restoredManager.analyzeProject = async (...args) => {
    analysisCalls += 1;
    return originalAnalyze(...args);
  };
  const restoredDashboard = await restoredManager.dashboard(project.id);
  assert.equal(restoredDashboard.index.status, 'ready');
  assert.ok(restoredDashboard.architecture.files.some((file) => file.path === 'src/index.js'));
  assert.equal(analysisCalls, 0, 'a matching disk cache should avoid re-running the AST indexer');

  const changedContent = 'export function replacementFeature() { return true; }\n';
  const changedPath = path.join(project.path, 'src/index.js');
  await fs.writeFile(changedPath, changedContent);
  await restoredManager.handleFsChange(restoredManager.getProject(project.id), changedPath, '修改');
  assert.equal(restoredManager.getIndexStatus(project.id).status, 'queued');

  const deadline = Date.now() + 7000;
  while (Date.now() < deadline && restoredManager.getIndexStatus(project.id).status !== 'ready') {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(restoredManager.getIndexStatus(project.id).status, 'ready');
  const refreshed = await restoredManager.dashboard(project.id);
  const symbols = refreshed.architecture.files.find((file) => file.path === 'src/index.js').symbols;
  assert.ok(symbols.some((symbol) => symbol.name === 'replacementFeature'));
  assert.ok(!symbols.some((symbol) => symbol.name === 'originalFeature'));
});

test('index analysis is globally concurrency limited across multiple projects', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const makeProject = async (name) => {
    const content = `export function ${name}() { return true; }\n`;
    return manager.registerUpload(name, [
      { originalname: 'index.js', relativePath: 'src/index.js', size: Buffer.byteLength(content), buffer: Buffer.from(content) }
    ]);
  };
  const projects = await Promise.all([makeProject('workerOne'), makeProject('workerTwo'), makeProject('workerThree')]);
  const originalAnalyze = manager.analyzeProject.bind(manager);
  let active = 0;
  let maxActive = 0;
  manager.analyzeProject = async (...args) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return await originalAnalyze(...args);
    } finally { active -= 1; }
  };

  await Promise.all(projects.map((project) => manager.ensureIndexed(project.id)));
  assert.ok(maxActive <= 2, `expected at most 2 concurrent scans, got ${maxActive}`);
  assert.ok(projects.every((project) => manager.getIndexStatus(project.id).status === 'ready'));
});

test('uploaded projects expose an immediate directory architecture preview before full indexing', async (t) => {
  const dataDir = await temporaryDirectory();
  const events = [];
  const manager = new ProjectManager({ dataDir, broadcast: (event) => events.push(event) });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const files = [
    { originalname: 'main.ts', relativePath: 'src/api/main.ts', size: 42, buffer: Buffer.from('export function main() { return true; }\n') },
    { originalname: 'service.ts', relativePath: 'src/services/service.ts', size: 44, buffer: Buffer.from('export function service() { return 1; }\n') },
    { originalname: 'package.json', relativePath: 'package.json', size: 18, buffer: Buffer.from('{"name":"preview"}\n') }
  ];
  const project = await manager.registerUpload('渐进图谱项目', files);
  const preview = manager.getArchitecturePreview(project.id);
  const index = manager.getIndexStatus(project.id);

  assert.equal(preview.level, 'inventory');
  assert.equal(preview.summary.files, 3);
  assert.ok(preview.summary.modules >= 2);
  assert.ok(preview.summary.lines > 0);
  assert.ok(preview.architecture.modules.some((module) => module.name === 'src/api'));
  assert.equal(index.status, 'queued');
  assert.equal(index.totalFiles, 3);
  assert.ok(events.some((event) => event.type === 'project.architecture.preview' && event.projectId === project.id));
});

test('per-file parser cache reuses unchanged source analysis across index revisions', async (t) => {
  const dataDir = await temporaryDirectory();
  const manager = new ProjectManager({ dataDir, broadcast: () => {} });
  t.after(async () => {
    await manager.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await manager.init();
  const sourceA = Buffer.from('export function alpha() { return 1; }\n');
  const sourceB = Buffer.from('export function beta() { return 2; }\n');
  const project = await manager.registerUpload('解析缓存项目', [
    { originalname: 'alpha.ts', relativePath: 'src/alpha.ts', size: sourceA.length, buffer: sourceA },
    { originalname: 'beta.ts', relativePath: 'src/beta.ts', size: sourceB.length, buffer: sourceB }
  ]);

  const first = await manager.analyzeProject(project);
  const second = await manager.analyzeProject(project);
  assert.equal(first.parseCache.hits, 0);
  assert.equal(first.parseCache.misses, 2);
  assert.equal(second.parseCache.hits, 2);
  assert.equal(second.parseCache.misses, 0);
});
