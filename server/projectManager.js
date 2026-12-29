import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createPatch } from 'diff';
import chokidar from 'chokidar';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { parseCodeFile, parserAvailability, buildTypeScriptCallGraph } from './codeIntelligence.js';
import { summarizeTraceEvents } from './telemetry.js';
import { evaluateQualityGate, normalizeTestResult, normalizeQualityPolicy, normalizeSarifReport, DEFAULT_QUALITY_POLICY } from './qualityPolicy.js';

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.next', '.nuxt', '.output',
  'coverage', '.venv', 'venv', '__pycache__', '.idea', '.vscode', '.turbo'
]);
const SECURITY_SENSITIVE_HIDDEN_DIRS = new Set(['.github', '.husky', '.config', '.aws', '.ssh']);
const CODE_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java',
  '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb',
  '.vue', '.svelte', '.sql', '.sh', '.yaml', '.yml', '.json', '.html', '.css',
  '.scss', '.md', '.toml', '.xml', '.proto', '.graphql', '.gql', '.dockerfile'
]);
const SOURCE_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java',
  '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb',
  '.vue', '.svelte'
]);
const MAX_FILE_SIZE = 2 * 1024 * 1024;
const MAX_FILES = 4000;
const MAX_INDEX_CACHE_BYTES = 96 * 1024 * 1024;
const MAX_INDEX_CACHE_COMPRESSED_BYTES = 64 * 1024 * 1024;
const SPECIAL_CODE_FILES = new Set(['dockerfile', 'makefile', 'procfile', 'license', 'justfile', 'cmakelists.txt']);
function isSupportedCodeFile(filePath) {
  return CODE_EXTENSIONS.has(path.extname(filePath).toLowerCase()) || SPECIAL_CODE_FILES.has(path.posix.basename(filePath).toLowerCase());
}

function fingerprintSnapshot(snapshot) {
  const hash = crypto.createHash('sha256');
  for (const [relative, content] of [...snapshot.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(relative);
    hash.update('\0');
    hash.update(String(content));
    hash.update('\0');
  }
  return hash.digest('hex');
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(items.length, Math.max(1, limit)) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

class Semaphore {
  constructor(limit = 2) {
    this.limit = Math.max(1, Math.min(4, Math.floor(limit) || 2));
    this.active = 0;
    this.waiters = [];
  }

  async run(task) {
    if (this.active >= this.limit) await new Promise((resolve) => this.waiters.push(resolve));
    this.active += 1;
    try { return await task(); }
    finally {
      this.active -= 1;
      this.waiters.shift()?.();
    }
  }
}

function redactPatchSecrets(value) {
  return String(value || '')
    .replace(/((?:api[_-]?key|(?:access[_-]?)?token|authorization|secret|password|credential)\s*[:=]\s*)(["']?)[^\s"',;]+/gi, '$1$2[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
}

function redactStructured(value, depth = 0) {
  if (depth > 8) return '[MAX_DEPTH]';
  if (typeof value === 'string') return redactPatchSecrets(value).slice(0, 20_000);
  if (Array.isArray(value)) return value.slice(0, 1000).map((item) => redactStructured(item, depth + 1));
  if (value && typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value).slice(0, 500)) {
      if (/(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|secret|password|credential|^token$)/i.test(key)) output[key] = '[REDACTED]';
      else output[key] = redactStructured(item, depth + 1);
    }
    return output;
  }
  return value;
}

function compactObject(value, maxBytes = 24_000) {
  if (value == null) return null;
  try {
    const text = JSON.stringify(value);
    if (Buffer.byteLength(text) <= maxBytes) return redactStructured(JSON.parse(text));
    return { truncated: true, preview: redactPatchSecrets(text.slice(0, Math.max(0, maxBytes - 64))) };
  } catch { return null; }
}

function isPrivatePath(relative) {
  return relative.split('/').some((part) => part.startsWith('.') || IGNORED_DIRS.has(part));
}

function id(prefix = 'p') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function cleanRelativePath(value) {
  const raw = String(value || '').replaceAll('\\', '/');
  // Reject drive-qualified paths before normalization (C:/../x must not become workspace-relative).
  if (/^[a-zA-Z]:/.test(raw)) throw new Error('非法文件路径');
  const normalized = path.posix.normalize(raw);
  // Reject POSIX roots, UNC paths and traversal on every host OS.
  if (normalized.startsWith('../') || normalized === '..' || path.posix.isAbsolute(normalized)) {
    throw new Error('非法文件路径');
  }
  return normalized.replace(/^\.\//, '');
}

function relativeWithinRoot(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (!relative) return '';
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/');
}

function topModule(filePath) {
  const segments = filePath.split('/').filter(Boolean);
  if (segments.length >= 3) return `${segments[0]}/${segments[1]}`;
  return segments.length > 1 ? segments[0] : '根目录';
}

function languageOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.js': 'JavaScript', '.jsx': 'React JSX', '.ts': 'TypeScript', '.tsx': 'React TSX',
    '.py': 'Python', '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.kt': 'Kotlin',
    '.swift': 'Swift', '.c': 'C', '.cc': 'C++', '.cpp': 'C++', '.h': 'C/C++ Header',
    '.hpp': 'C++ Header', '.cs': 'C#', '.php': 'PHP', '.rb': 'Ruby', '.vue': 'Vue',
    '.svelte': 'Svelte', '.sql': 'SQL', '.sh': 'Shell', '.json': 'JSON', '.yaml': 'YAML',
    '.yml': 'YAML', '.md': 'Markdown', '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS'
  };
  return map[ext] || (ext.slice(1).toUpperCase() || 'TEXT');
}

function buildInventoryArchitecture(entries, contentByPath = null) {
  const moduleMap = new Map();
  let lines = 0;
  for (const entry of entries || []) {
    const filePath = String(entry.path || '');
    if (!filePath) continue;
    const moduleName = topModule(filePath);
    const content = contentByPath?.get?.(filePath);
    const lineCount = content == null ? Number(entry.lines || 0) : String(content).split(/\r?\n/).length;
    const ext = path.extname(filePath).toLowerCase();
    if (!['.md', '.txt', '.svg'].includes(ext)) lines += lineCount;
    if (!moduleMap.has(moduleName)) moduleMap.set(moduleName, {
      id: `mod:${moduleName}`, name: moduleName, path: moduleName === '根目录' ? '/' : moduleName,
      fileCount: 0, lines: 0, files: [], dependencies: [], incomingDependencies: 0,
      usedBy: [], symbolCount: 0, exportedSymbols: 0
    });
    const module = moduleMap.get(moduleName);
    module.fileCount += 1;
    module.lines += lineCount;
    // The preview is a navigation scaffold, not a full file inventory payload.
    // Keep enough paths for representative drill-down without flooding the websocket.
    if (module.files.length < 80) module.files.push({
      path: filePath, language: languageOf(filePath), lines: lineCount,
      size: Number(entry.size || Buffer.byteLength(String(content || ''))), symbols: 0, exports: 0
    });
  }
  const modules = [...moduleMap.values()].map((module) => ({
    ...module, files: module.files.sort((a, b) => a.path.localeCompare(b.path))
  })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    modules, files: [], edges: [], fileEdges: [], activeFiles: [], lines, symbols: 0, parseErrors: 0,
    parserCoverage: { astFiles: 0, totalSourceFiles: 0 },
    callGraphSummary: { available: false, nodes: 0, edges: 0, referenceEdges: 0, unresolvedCalls: 0, parser: 'pending' },
    hotspots: modules.map((module) => ({ name: module.name, score: module.fileCount, incoming: 0, files: module.fileCount })).sort((a, b) => b.score - a.score).slice(0, 8)
  };
}

function extractSymbols(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  const symbols = [];
  const lines = content.split(/\r?\n/);
  const patterns = [];
  if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].includes(ext)) {
    patterns.push(
      { type: 'function', re: /^\s*(?:export\s+)?(?:async\s+)?function\s+([\w$]+)/ },
      { type: 'class', re: /^\s*(?:export\s+)?class\s+([\w$]+)/ },
      { type: 'type', re: /^\s*(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/ },
      { type: 'function', re: /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/ }
    );
  } else if (ext === '.py') {
    patterns.push(
      { type: 'class', re: /^\s*class\s+([\w]+)/ },
      { type: 'function', re: /^\s*(?:async\s+)?def\s+([\w]+)/ }
    );
  } else if (ext === '.go') {
    patterns.push({ type: 'function', re: /^\s*func\s+(?:\([^)]*\)\s*)?([\w]+)/ });
  } else if (ext === '.rs') {
    patterns.push(
      { type: 'struct', re: /^\s*(?:pub\s+)?struct\s+([\w]+)/ },
      { type: 'function', re: /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([\w]+)/ },
      { type: 'enum', re: /^\s*(?:pub\s+)?enum\s+([\w]+)/ }
    );
  } else if (['.java', '.kt', '.cs'].includes(ext)) {
    patterns.push(
      { type: 'class', re: /^\s*(?:public|private|protected|abstract|sealed|static|internal|open|final|data|\s)*\s*class\s+([\w]+)/ },
      { type: 'interface', re: /^\s*(?:public|private|protected|internal|\s)*\s*interface\s+([\w]+)/ }
    );
  }
  for (let index = 0; index < lines.length; index += 1) {
    for (const pattern of patterns) {
      const match = lines[index].match(pattern.re);
      if (match) symbols.push({ name: match[1], type: pattern.type, line: index + 1 });
    }
  }
  return symbols.slice(0, 160);
}

function extractImports(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  const imports = [];
  let match;
  if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte'].includes(ext)) {
    const re = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|require\s*\()\s*['"]([^'"]+)['"]/g;
    while ((match = re.exec(content))) imports.push(match[1]);
  } else if (ext === '.py') {
    const re = /^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm;
    while ((match = re.exec(content))) imports.push(match[1] || match[2]);
  } else if (ext === '.go') {
    const re = /^\s*import\s+(?:\w+\s+)?"([^"]+)"/gm;
    while ((match = re.exec(content))) imports.push(match[1]);
  }
  return [...new Set(imports)].slice(0, 100);
}

async function walkDirectory(root, relative = '', files = []) {
  if (files.length >= MAX_FILES) return files;
  const absolute = path.resolve(root, relative);
  if (relativeWithinRoot(root, absolute) === null) return files;
  let entries;
  try {
    const directoryStat = await fs.lstat(absolute);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) return files;
    const canonical = await fs.realpath(absolute);
    if (relativeWithinRoot(root, canonical) === null) return files;
    entries = await fs.readdir(absolute, { withFileTypes: true });
  } catch { return files; }
  for (const entry of entries) {
    if (files.length >= MAX_FILES) break;
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
    const rel = path.posix.join(relative.split(path.sep).join('/'), entry.name);
    if (entry.isDirectory()) {
      await walkDirectory(root, rel, files);
    } else if (entry.isFile() && isSupportedCodeFile(entry.name)) {
      const full = path.resolve(root, rel);
      try {
        const linkStat = await fs.lstat(full);
        if (!linkStat.isFile() || linkStat.isSymbolicLink()) continue;
        const canonical = await fs.realpath(full);
        const canonicalRelative = relativeWithinRoot(root, canonical);
        if (canonicalRelative === null || !canonicalRelative || isPrivatePath(canonicalRelative)) continue;
        if (linkStat.size <= MAX_FILE_SIZE) files.push({ path: rel, fullPath: full, size: linkStat.size, mtime: linkStat.mtimeMs });
      } catch { /* file may disappear during scan */ }
    }
  }
  return files;
}

async function readWorkspaceText(root, relative) {
  const safe = cleanRelativePath(relative);
  const full = path.resolve(root, safe);
  const lexicalRelative = relativeWithinRoot(root, full);
  if (!safe || !lexicalRelative || isPrivatePath(safe)) throw new Error('文件路径越界或属于受保护文件');
  const linkStat = await fs.lstat(full);
  if (!linkStat.isFile() || linkStat.isSymbolicLink() || linkStat.size > MAX_FILE_SIZE) throw new Error('文件不存在、类型不安全或超过读取大小限制');
  const real = await fs.realpath(full);
  const realRelative = relativeWithinRoot(root, real);
  if (!realRelative) throw new Error('文件解析路径越界或包含符号链接');
  if (isPrivatePath(realRelative)) throw new Error('文件实际目标属于受保护目录');
  return await fs.readFile(real, 'utf8');
}

export class ProjectManager {
  constructor({ dataDir, broadcast, inspectChange, eventStore, allowedRoots = [], logger = console }) {
    this.dataDir = dataDir;
    this.indexCacheDir = path.join(dataDir, 'index-cache');
    this.broadcast = broadcast;
    this.safetyManager = null;
    this.inspectChange = inspectChange;
    this.eventStore = eventStore;
    this.allowedRoots = allowedRoots.map((root) => path.resolve(root));
    this.logger = logger;
    this.projects = new Map();
    this.watchers = new Map();
    this.snapshots = new Map();
    this.events = [];
    this.eventsByProject = new Map();
    this.agentStates = new Map();
    this.changeTimers = new Map();
    this.testRuns = new Map();
    this.qualityPolicies = new Map();
    this.externalFindings = new Map();
    this.projectRevisions = new Map();
    this.codeRevisions = new Map();
    this.indexCache = new Map();
    this.indexJobs = new Map();
    this.indexStates = new Map();
    this.indexPreviews = new Map();
    this.fileParseCache = new Map();
    this.indexSemaphore = new Semaphore(process.env.INDEX_CONCURRENCY || 2);
    this.indexDebounceTimers = new Map();
    this.gitCache = new Map();
    this.eventsSinceCompaction = new Map();
    this.dashboardCache = new Map();
  }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await fs.chmod(this.dataDir, 0o700).catch(() => {});
    await fs.mkdir(this.indexCacheDir, { recursive: true, mode: 0o700 });
    await fs.chmod(this.indexCacheDir, 0o700).catch(() => {});
    this.allowedRoots = (await Promise.all(this.allowedRoots.map((root) => fs.realpath(root).catch(() => null)))).filter(Boolean);
    await this.eventStore?.init();
    const metaPath = path.join(this.dataDir, 'projects.json');
    try {
      const saved = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      for (const project of saved) {
        // Remove the historical auto-registered sample project during upgrade; it is not user telemetry.
        const legacySample = project?.source === '示例项目'
          || project?.name === 'Demo Agent Application'
          || path.basename(String(project?.path || '').replaceAll('\\', '/')) === 'sample-agent-app';
        if (legacySample) continue;
        try {
          const realPath = await fs.realpath(project.path);
          if (this.allowedRoots.length) {
            const allowed = this.allowedRoots.some((root) => realPath === root || realPath.startsWith(`${root}${path.sep}`));
            const isManagedUpload = realPath.startsWith(`${path.resolve(this.dataDir, 'uploads')}${path.sep}`);
            if (!allowed && !isManagedUpload) continue;
          }
          this.projects.set(project.id, { ...project, path: realPath });
        } catch { /* stale path */ }
      }
    } catch { /* no previous project metadata */ }

    try {
      const policies = JSON.parse(await fs.readFile(path.join(this.dataDir, 'quality-policies.json'), 'utf8'));
      for (const [projectId, policy] of Object.entries(policies || {})) {
        if (this.projects.has(projectId)) this.qualityPolicies.set(projectId, normalizeQualityPolicy(policy));
      }
    } catch { /* quality policies are optional */ }

    for (const project of this.projects.values()) {
      try {
        const reportPath = path.join(this.dataDir, 'quality', `${project.id}.json`);
        const report = JSON.parse(await fs.readFile(reportPath, 'utf8'));
        this.externalFindings.set(project.id, report);
      } catch { /* no external scanner snapshot yet */ }
      if (this.eventStore) {
        const restored = await this.eventStore.load(project.id).catch((error) => { this.logger.warn('Event journal recovery failed:', error.message); return []; });
        this.events.push(...restored);
        this.eventsByProject.set(project.id, restored.slice(0, this.eventStore.maxEvents || 3000));
        if (restored.length >= (this.eventStore.maxEvents || 3000)) await this.eventStore.compact(project.id, restored);
        for (const event of [...restored].reverse()) {
          if (event.agentId && ['agent', 'otel'].includes(event.source)) this.restoreAgentState(event);
          if (event.type === 'quality.test' && event.testResult) {
            const runs = this.testRuns.get(project.id) || [];
            runs.unshift(event.testResult); this.testRuns.set(project.id, runs.slice(0, 100));
          }
          if (event.type === 'quality.scan' && event.scanResult && !this.externalFindings.has(project.id)) this.externalFindings.set(project.id, event.scanResult); 
        }
      }
      await this.startWatching(project);
      const restored = await this.restoreIndexCache(project);
      if (restored) {
        const cachedArchitecture = this.indexCache.get(project.id)?.architecture;
        if (cachedArchitecture) this.setArchitecturePreview(project.id, cachedArchitecture, 'symbol-call-graph', '已恢复并校验完整代码架构缓存');
        const restoredParses = new Map();
        for (const file of cachedArchitecture?.files || []) {
          if (!file.contentHash || !file.symbols || !file.imports) continue;
          restoredParses.set(file.path, {
            contentHash: file.contentHash,
            parsed: { parser: file.parser, confidence: file.parserConfidence, symbols: file.symbols, imports: file.imports, diagnostics: file.diagnostics || [] }
          });
        }
        if (restoredParses.size) this.fileParseCache.set(project.id, restoredParses);
      }
      if (!restored) {
        const snapshot = this.snapshots.get(project.id) || new Map();
        const inventory = [...snapshot.entries()].map(([filePath, content]) => ({ path: filePath, size: Buffer.byteLength(content), lines: content.split(/\r?\n/).length }));
        this.setArchitecturePreview(project.id, buildInventoryArchitecture(inventory, snapshot), 'inventory', '已生成文件目录预览');
        const revision = this.codeRevisions.get(project.id) || 1;
        this.indexStates.set(project.id, {
          projectId: project.id, revision, status: 'queued', stage: '启动后需要重新验证代码索引',
          progress: 0, filesIndexed: 0, totalFiles: this.snapshots.get(project.id)?.size || 0,
          error: null, updatedAt: new Date().toISOString(), cacheSource: 'none'
        });
      }
    }
    this.events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    this.events = this.events.slice(0, 5000);
    await this.persistProjects();
  }

  async persistProjects() {
    const list = [...this.projects.values()].map(({ id: projectId, name, path: root, source, createdAt }) => ({
      id: projectId, name, path: root, source, createdAt
    }));
    const target = path.join(this.dataDir, 'projects.json');
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(list, null, 2), { mode: 0o600 });
    await fs.rename(temporary, target);
  }

  async registerPath(name, inputPath, source = '本地目录') {
    const root = await fs.realpath(path.resolve(inputPath));
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) throw new Error('所选路径不是目录');
    if (this.allowedRoots.length && !this.allowedRoots.some((allowed) => root === allowed || root.startsWith(`${allowed}${path.sep}`))) throw new Error('该代码目录不在 WORKSPACE_ROOTS 允许范围内');
    const project = {
      id: id('prj'), name: String(name || path.basename(root)).slice(0, 80),
      path: root, source, createdAt: new Date().toISOString()
    };
    this.projects.set(project.id, project);
    this.projectRevisions.set(project.id, 1);
    this.codeRevisions.set(project.id, 1);
    await this.startWatching(project);
    const snapshot = this.snapshots.get(project.id) || new Map();
    const inventory = [...snapshot.entries()].map(([filePath, content]) => ({ path: filePath, size: Buffer.byteLength(content), lines: content.split(/\r?\n/).length }));
    this.setArchitecturePreview(project.id, buildInventoryArchitecture(inventory, snapshot), 'inventory', '已生成文件目录预览');
    this.indexStates.set(project.id, { projectId: project.id, revision: 1, status: 'idle', stage: '文件目录已就绪，等待代码解析', progress: 2, filesIndexed: 0, totalFiles: snapshot.size, updatedAt: new Date().toISOString() });
    await this.persistProjects();
    this.broadcast({ type: 'project.registered', project: { id: project.id, name: project.name, source: project.source, createdAt: project.createdAt } });
    return project;
  }

  async registerUpload(name, files, report = ()=>{}) {
    let written=0;
    const projectId = id('prj');
    const root = path.join(this.dataDir, 'uploads', projectId);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    await fs.chmod(root, 0o700).catch(() => {});
    const writes = new Map();
    const initialSnapshot = new Map();
    for (const file of files) {
      const relative = cleanRelativePath(file.relativePath || file.originalname);
      if (!relative || relative === '.' || relative.split('/').some((segment) => segment.startsWith('.') || IGNORED_DIRS.has(segment))) continue;
      if (file.size > MAX_FILE_SIZE || !isSupportedCodeFile(relative)) continue;
      const destination = path.resolve(root, relative);
      if (!destination.startsWith(root + path.sep)) continue;
      writes.set(relative, { destination, buffer: file.buffer });
    }
    const directories = new Map();
    const records = [];
    let failure;
    await mapLimit([...writes], 12, async ([relative, { destination, buffer }], index) => {
      if (failure) return;
      try {
        const dir = path.dirname(destination);
        if (!directories.has(dir)) directories.set(dir, fs.mkdir(dir, { recursive: true, mode: 0o700 }));
        await directories.get(dir);
        await fs.writeFile(destination, buffer, { flag: 'wx', mode: 0o600 });
        records[index] = { path: relative, size: buffer.length, mtime: Date.now() };
        written++;
        if(written===writes.size||written%25===0)report(written,writes.size);
      } catch (error) { failure = error; }
    });
    if (failure) {
      await fs.rm(root, { recursive: true, force: true });
      throw failure;
    }
    for (const [relative, { buffer }] of writes) initialSnapshot.set(relative, buffer.toString('utf8'));
    const importedFiles = initialSnapshot.size;
    if (!importedFiles) {
      await fs.rm(root, { recursive: true, force: true });
      throw new Error('上传已接收，但没有找到可监控的代码或配置文件；请确认文件后缀或排除规则');
    }
    const project = {
      id: projectId,
      name: String(name || 'Imported workspace').slice(0, 80),
      path: root,
      source: '本地文件夹选择导入（平台工作区副本）',
      createdAt: new Date().toISOString()
    };
    this.projects.set(project.id, project);
    this.projectRevisions.set(project.id, 1);
    this.codeRevisions.set(project.id, 1);
    // Reuse the bytes already received from the browser as the initial watcher
    // baseline. This avoids a second sequential disk read of every imported file
    // before the upload endpoint can acknowledge the project.
    await this.startWatching(project, initialSnapshot);
    this.firstInventory ??= new WeakMap();
    this.firstInventory.set(project, records);
    this.indexStates.set(project.id, { projectId: project.id, revision: 1, status: 'queued', stage: '文件已导入，正在快速构建模块视图', progress: 3, filesIndexed: 0, totalFiles: initialSnapshot.size, updatedAt: new Date().toISOString() });
    const inventory = [...initialSnapshot.entries()].map(([filePath, content]) => ({ path: filePath, size: Buffer.byteLength(content), lines: content.split(/\r?\n/).length }));
    this.setArchitecturePreview(project.id, buildInventoryArchitecture(inventory, initialSnapshot), 'inventory', '已生成文件目录预览');
    await this.persistProjects();
    this.broadcast({ type: 'project.registered', project: { id: project.id, name: project.name, source: project.source, createdAt: project.createdAt } });
    return project;
  }

  getProject(projectId) {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('项目不存在');
    return project;
  }

  listProjects() {
    return [...this.projects.values()].map((project) => ({
      id: project.id, name: project.name, source: project.source,
      createdAt: project.createdAt
    }));
  }

  async startWatching(project, initialSnapshot = null) {
    if (this.watchers.has(project.id)) return;
    const snapshot = initialSnapshot instanceof Map ? new Map(initialSnapshot) : new Map();
    if (!(initialSnapshot instanceof Map)) {
      const files = await walkDirectory(project.path);
      await mapLimit(files, 12, async (file) => {
        try { snapshot.set(file.path, await readWorkspaceText(project.path, file.path)); }
        catch { /* skip unreadable or unsafe file */ }
      });
    }
    this.snapshots.set(project.id, snapshot);
    if (!this.codeRevisions.has(project.id)) this.codeRevisions.set(project.id, 1);
    const watcher = chokidar.watch(project.path, {
      ignored: (candidate) => {
        const rel = path.relative(project.path, candidate).split(path.sep);
        return rel.some((part) => IGNORED_DIRS.has(part)) || rel.some((part, index) => part.startsWith('.') && index < rel.length - 1 && !SECURITY_SENSITIVE_HIDDEN_DIRS.has(part));
      },
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 220, pollInterval: 80 },
      persistent: true, followSymlinks: false
    });
    watcher.on('add', (file) => this.handleFsChange(project, file, '新增'));
    watcher.on('change', (file) => this.handleFsChange(project, file, '修改'));
    watcher.on('unlink', (file) => this.handleFsChange(project, file, '删除'));
    watcher.on('error', (error) => this.logger.error('Watcher error:', error));
    this.watchers.set(project.id, watcher);
  }

  async handleFsChange(project, absolutePath, action) {
    const relative = path.relative(project.path, absolutePath).split(path.sep).join('/');
    if (!relative || relative === '..' || relative.startsWith('../')) return;
    // Security monitoring is broader than code indexing: observe dotfiles and config/manifests
    // before filtering the source files used to build the architecture view.
    this.safetyManager?.observePrimaryWorkspaceChange({ project, event: { filePath: relative, action } })
      .catch((error) => this.logger.warn('Safety workspace audit failed:', error.message));
    const hiddenDirectory = relative.split('/').slice(0, -1).some((part) => part.startsWith('.') && !SECURITY_SENSITIVE_HIDDEN_DIRS.has(part));
    if (hiddenDirectory || !isSupportedCodeFile(relative)) return;
    const snapshot = this.snapshots.get(project.id) || new Map();
    const previous = snapshot.get(relative) || '';
    let current = '';
    if (action !== '删除') {
      try {
        current = await readWorkspaceText(project.path, relative);
        snapshot.set(relative, current);
      } catch { return; }
    } else snapshot.delete(relative);
    this.snapshots.set(project.id, snapshot);
    const revision = (this.codeRevisions.get(project.id) || 0) + 1;
    this.codeRevisions.set(project.id, revision);
    this.indexCache.delete(project.id);
    this.setIndexState(project.id, {
      revision, status: 'queued', stage: '检测到代码变更，等待文件写入稳定后增量重建索引',
      progress: 0, filesIndexed: 0, totalFiles: snapshot.size, error: null,
      cacheSource: 'stale', updatedAt: new Date().toISOString()
    });
    // Remove the old disk snapshot immediately; the debounce below will build
    // one fresh architecture baseline after a burst of file writes settles.
    fs.rm(this.indexCacheFile(project.id), { force: true }).catch((error) => this.logger.warn(`[index:${project.id}] 删除旧索引缓存失败：${error.message}`));
    this.scheduleIndexRefresh(project.id);
    const patch = createPatch(relative, previous, current, 'before', 'after', { context: 3 });
    const recentCandidates = (this.eventsByProject.get(project.id) || []).filter((item) =>
      item.projectId === project.id && ['agent', 'otel'].includes(item.source) && item.filePath === relative &&
      Date.now() - new Date(item.receivedAt || item.timestamp).getTime() >= 0 && Date.now() - new Date(item.receivedAt || item.timestamp).getTime() < 15_000
    );
    const candidateAgents = new Set(recentCandidates.map((item) => item.agentId).filter(Boolean));
    const uniqueAgentId = candidateAgents.size === 1 ? candidateAgents.values().next().value : null;
    const contextKeys = new Set(recentCandidates.filter((item) => item.agentId === uniqueAgentId).map((item) => `${item.taskId || item.runId || item.traceId || item.operationId || 'default-context'}`));
    const contextIsUnique = contextKeys.size <= 1;
    const recentAgentEvent = uniqueAgentId && contextIsUnique
      ? recentCandidates.filter((item) => item.agentId === uniqueAgentId).sort((a, b) => Date.parse(b.receivedAt || b.timestamp) - Date.parse(a.receivedAt || a.timestamp))[0] || null
      : null;
    const ambiguousAttribution = candidateAgents.size > 1 || (uniqueAgentId && !contextIsUnique);
    const safePatch = redactPatchSecrets(patch);
    const event = this.addEvent({
      projectId: project.id,
      source: 'filesystem', type: 'code.change',
      agentId: recentAgentEvent?.agentId,
      agentName: recentAgentEvent?.agentName,
      taskId: recentAgentEvent?.taskId,
      runId: recentAgentEvent?.runId, traceId: recentAgentEvent?.traceId,
      teamId: recentAgentEvent?.teamId, parentAgentId: recentAgentEvent?.parentAgentId,
      operationId: recentAgentEvent?.operationId, task: recentAgentEvent?.task,
      action,
      filePath: relative,
      summary: recentAgentEvent
        ? `文件系统确认变更：${recentAgentEvent.agentName || recentAgentEvent.agentId} · ${action}`
        : (ambiguousAttribution ? `检测到并发智能体修改：${action}` : (action === '删除' ? '文件从工作区移除' : `${action}代码文件`)),
      description: recentAgentEvent
        ? '同一项目与文件路径的近期 Agent 身份及任务上下文唯一，已进行时间窗口关联'
        : ambiguousAttribution ? '同一时间窗口内存在多个智能体或多个任务上下文，无法安全归因' : '检测到文件系统变更，尚未关联到具体智能体任务',
      patch: safePatch,
      content: '',
      attribution: recentAgentEvent ? 'agent-correlated' : ambiguousAttribution ? 'ambiguous' : 'unattributed',
      status: 'observed',
      attributes: { correlation: recentAgentEvent ? 'unique-agent-task-file-time-window' : ambiguousAttribution ? 'ambiguous-agent-or-task-candidates' : 'none', candidateAgentIds: [...candidateAgents], candidateContextCount: contextKeys.size }
    });
    this.broadcast({ type: 'file.changed', event });
    const timerKey = `${project.id}:${relative}`;
    clearTimeout(this.changeTimers.get(timerKey));
    this.changeTimers.set(timerKey, setTimeout(async () => {
      try {
        const analysis = await this.inspectChange?.({ project, event, patch, content: current });
        if (analysis) {
          event.analysis = analysis;
          this.eventStore?.append(event.projectId, event).catch((error) => this.logger.warn('Analysis persistence failed:', error.message));
          this.broadcast({ type: 'event.analysis', eventId: event.id, analysis });
        }
      } catch (error) { this.logger.warn('Change inspection failed:', error.message); }
      this.changeTimers.delete(timerKey);
    }, 1000));
  }

  restoreAgentState(event) {
    if (!event.agentId) return;
    this.agentStates.set(`${event.projectId}:${event.agentId}`, {
      projectId: event.projectId, id: event.agentId,
      name: event.agentName || event.agentId, role: event.agentRole,
      teamId: event.teamId, parentAgentId: event.parentAgentId,
      traceId: event.traceId, taskId: event.taskId, task: event.task,
      status: event.status, lastSeen: event.receivedAt || event.timestamp,
      currentFile: event.filePath, currentAction: event.action, phase: event.phase
    });
  }

  addEvent(data) {
    const event = {
      id: String(data.id || id('evt')).slice(0, 120), timestamp: data.timestamp && Number.isFinite(Date.parse(data.timestamp)) ? new Date(data.timestamp).toISOString() : new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      projectId: data.projectId, type: String(data.type || 'agent.event').slice(0, 80), source: data.source || 'agent',
      agentId: data.agentId ? String(data.agentId).slice(0, 160) : null, agentName: data.agentName ? String(data.agentName).slice(0, 160) : null,
      agentRole: data.agentRole || data.role || null,
      teamId: data.teamId ? String(data.teamId).slice(0, 160) : null, traceId: data.traceId ? String(data.traceId).slice(0, 160) : null,
      spanId: data.spanId ? String(data.spanId).slice(0, 160) : null, parentSpanId: data.parentSpanId ? String(data.parentSpanId).slice(0, 160) : null,
      parentAgentId: data.parentAgentId ? String(data.parentAgentId).slice(0, 160) : null, toolName: data.toolName ? String(data.toolName).slice(0, 160) : null,
      taskId: data.taskId ? String(data.taskId).slice(0, 160) : null, runId: data.runId ? String(data.runId).slice(0, 160) : null, task: data.task ? redactPatchSecrets(String(data.task).slice(0, 2000)) : null,
      metrics: compactObject(data.metrics, 8000), attributes: compactObject(data.attributes, 12000),
      durationMs: data.durationMs ?? null, operationId: data.operationId || null,
      commitSha: data.commitSha || null,
      action: String(data.action || '修改').slice(0, 80), phase: String(data.phase || 'implementation').slice(0, 80),
      status: String(data.status || 'running').slice(0, 40), filePath: data.filePath ? String(data.filePath).slice(0, 1000) : null,
      lineStart: data.lineStart ?? null, lineEnd: data.lineEnd ?? null,
      summary: redactPatchSecrets(String(data.summary || '收到智能体活动事件').slice(0, 2000)), description: redactPatchSecrets(String(data.description || '').slice(0, 8000)),
      patch: redactPatchSecrets(String(data.patch || data.diff || '').slice(0, 80_000)), content: '',
      attribution: data.attribution || (data.agentId ? 'agent' : 'unattributed'),
      analysis: compactObject(data.analysis, 24000), risk: data.risk || '待评估',
      testResult: compactObject(data.testResult, 12000), scanResult: compactObject(data.scanResult, 32000), gate: compactObject(data.gate, 8000)
    };
    this.events.unshift(event);
    if (this.events.length > 5000) this.events.length = 5000;
    const projectEvents = this.eventsByProject.get(event.projectId) || [];
    projectEvents.unshift(event);
    const retention = this.eventStore?.maxEvents || 3000;
    if (projectEvents.length > retention) projectEvents.length = retention;
    this.eventsByProject.set(event.projectId, projectEvents);
    if (event.agentId && ['agent', 'otel'].includes(event.source)) this.restoreAgentState(event);
    this.projectRevisions.set(event.projectId, (this.projectRevisions.get(event.projectId) || 0) + 1);
    this.dashboardCache.delete(event.projectId);
    if (this.eventStore) {
      this.eventStore.append(event.projectId, event).catch((error) => this.logger.warn('Event persistence failed:', error.message));
      const sinceCompaction = (this.eventsSinceCompaction.get(event.projectId) || 0) + 1;
      if (projectEvents.length >= Math.min(2800, retention) && sinceCompaction >= 250) {
        this.eventsSinceCompaction.set(event.projectId, 0);
        this.eventStore.compact(event.projectId, projectEvents).catch((error) => this.logger.warn('Event compaction failed:', error.message));
      } else this.eventsSinceCompaction.set(event.projectId, sinceCompaction);
    }
    return event;
  }

  recordAgentHeartbeat(payload) {
    const project = this.getProject(payload.projectId);
    const rawPath = payload.filePath ? String(payload.filePath) : '';
    const relative = rawPath ? cleanRelativePath(rawPath) : null;
    if (relative && (path.isAbsolute(rawPath) || !relative || isPrivatePath(relative))) throw new Error('心跳中的文件路径必须是工作区内的相对普通文件路径');
    if (relative) {
      const full = path.resolve(project.path, relative);
      if (full === project.path || !full.startsWith(`${project.path}${path.sep}`)) throw new Error('心跳文件路径越界');
    }
    const validStatuses = new Set(['running', 'working', 'active', 'idle', 'completed', 'failed']);
    const agent = {
      projectId: project.id,
      id: String(payload.agentId || '').slice(0, 160),
      name: redactPatchSecrets(String(payload.agentName || payload.agentId || 'Agent').slice(0, 160)),
      task: payload.task ? redactPatchSecrets(String(payload.task).slice(0, 2000)) : null,
      status: validStatuses.has(payload.status) ? payload.status : 'running',
      role: payload.agentRole || payload.role ? redactPatchSecrets(String(payload.agentRole || payload.role).slice(0, 120)) : null,
      teamId: payload.teamId ? String(payload.teamId).slice(0, 160) : null,
      parentAgentId: payload.parentAgentId ? String(payload.parentAgentId).slice(0, 160) : null,
      traceId: payload.traceId ? String(payload.traceId).slice(0, 160) : null,
      taskId: payload.taskId ? String(payload.taskId).slice(0, 160) : null,
      lastSeen: new Date().toISOString(),
      currentFile: relative,
      currentAction: '心跳',
      phase: 'heartbeat'
    };
    if (!agent.id) throw new Error('agentId 必填');
    this.agentStates.set(`${project.id}:${agent.id}`, agent);
    this.broadcast({ type: 'agent.heartbeat', agent });
    return agent;
  }

  recordAgentEvent(payload) {
    const project = this.getProject(payload.projectId);
    const relative = payload.filePath ? cleanRelativePath(payload.filePath) : null;
    if (relative && (relative.startsWith('..') || isPrivatePath(relative))) throw new Error('非法或受保护的文件路径');
    let content = '';
    if (relative) {
      const full = path.resolve(project.path, relative);
      if (full === project.path || !full.startsWith(project.path + path.sep)) throw new Error('文件路径越界');
      try {
        const linkStat = fsSync.lstatSync(full);
        if (linkStat.isSymbolicLink() || !linkStat.isFile()) throw new Error('智能体事件不能引用符号链接或非普通文件');
        const real = fsSync.realpathSync(full);
        if (!real.startsWith(project.path + path.sep)) throw new Error('文件符号链接指向了项目目录之外');
        const realRelative = path.relative(project.path, real).split(path.sep).join('/');
        if (isPrivatePath(realRelative)) throw new Error('文件实际目标属于受保护目录');
        content = requireReadFileSync(real);
      } catch (error) { if (error.code !== 'ENOENT') throw error; /* file may not have been flushed yet */ }
    }
    const event = this.addEvent({
      ...payload,
      projectId: project.id,
      source: 'agent', type: payload.type || 'agent.event',
      filePath: relative,
      content,
      attribution: 'agent',
      summary: payload.summary || payload.description || `${payload.agentName || payload.agentId || '智能体'}正在${payload.action || '修改'}代码`
    });
    this.broadcast({ type: 'agent.event', event });
    return event;
  }

  recordOtelSpan(payload) {
    const project = this.getProject(payload.projectId);
    const event = this.addEvent({
      ...payload, projectId: project.id, source: 'otel', type: 'trace.span',
      action: payload.action || '执行',
      summary: payload.summary || `Span · ${payload.task || payload.toolName || payload.spanId}`,
      attribution: payload.agentId ? 'otel-agent' : 'otel-service'
    });
    this.broadcast({ type: 'trace.span', event });
    return event;
  }

  recordTestResult(payload) {
    const project = this.getProject(payload.projectId);
    const result = normalizeTestResult(payload);
    result.projectId = project.id;
    const runs = this.testRuns.get(project.id) || [];
    runs.unshift(result);
    this.testRuns.set(project.id, runs.slice(0, 100));
    const event = this.addEvent({
      projectId: project.id, type: 'quality.test', source: 'quality',
      agentId: result.agentId, traceId: result.traceId, taskId: result.runId,
      action: '测试', phase: 'testing', status: result.status,
      summary: `${result.suite} · ${result.status}`, description: result.summary,
      testResult: result, durationMs: result.durationMs
    });
    this.broadcast({ type: 'quality.test', event, testResult: result });
    return result;
  }

  async setQualityPolicy(projectId, policy = {}) {
    this.getProject(projectId);
    const current = this.qualityPolicies.get(projectId) || DEFAULT_QUALITY_POLICY;
    const next = normalizeQualityPolicy(policy, current);
    this.qualityPolicies.set(projectId, next);
    await this.persistQualityPolicies();
    return next;
  }

  async persistQualityPolicies() {
    const data = Object.fromEntries(this.qualityPolicies.entries());
    const target = path.join(this.dataDir, 'quality-policies.json');
    const temporary = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(temporary, target);
  }

  async recordSarifReport(projectId, payload) {
    const project = this.getProject(projectId);
    const normalized = normalizeSarifReport(payload, { projectId: project.id });
    for (const finding of normalized.findings) {
      finding.title = redactPatchSecrets(finding.title);
      finding.message = redactPatchSecrets(finding.message);
      finding.advice = redactPatchSecrets(finding.advice);
      if (finding.filePath) {
        let relative = finding.filePath.replace(/^file:\/\//, '').replaceAll('\\', '/');
        try { relative = decodeURIComponent(relative); } catch { relative = ''; }
        if (/^[a-zA-Z]:\//.test(relative) || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(relative)) { finding.filePath = ''; continue; }
        if (path.isAbsolute(relative)) relative = path.relative(project.path, relative).split(path.sep).join('/');
        try {
          relative = cleanRelativePath(relative);
          const full = path.resolve(project.path, relative);
          if (!relative || relative === '.' || isPrivatePath(relative) || full === project.path || !full.startsWith(`${project.path}${path.sep}`)) finding.filePath = '';
          else finding.filePath = relative;
        } catch { finding.filePath = ''; }
      }
    }
    const previous = this.externalFindings.get(project.id);
    const report = { ...normalized, previousScanAt: previous?.timestamp || null };
    this.externalFindings.set(project.id, report);
    const qualityDir = path.join(this.dataDir, 'quality');
    await fs.mkdir(qualityDir, { recursive: true, mode: 0o700 });
    const reportPath = path.join(qualityDir, `${project.id}.json`);
    const temporary = `${reportPath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(report), { mode: 0o600 });
    await fs.chmod(temporary, 0o600);
    await fs.rename(temporary, reportPath);
    const event = this.addEvent({
      projectId: project.id, type: 'quality.scan', source: 'quality', action: '扫描', phase: 'review', status: 'completed',
      summary: `${normalized.scanners.join(', ') || '外部扫描器'} · 发现 ${normalized.total} 项`,
      description: `SARIF 导入：高危 ${normalized.counts.high || 0}，中危 ${normalized.counts.medium || 0}，低危 ${normalized.counts.low || 0}`,
      scanResult: { projectId: project.id, scanners: report.scanners, counts: report.counts, total: report.total, timestamp: report.timestamp, previousScanAt: report.previousScanAt }
    });
    this.broadcast({ type: 'quality.scan', event, scanResult: { ...report, findings: undefined } });
    return report;
  }

  indexCacheFile(projectId) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(String(projectId || ''))) throw new Error('项目 ID 无效');
    return path.join(this.indexCacheDir, `${projectId}.json.gz`);
  }

  async restoreIndexCache(project) {
    const file = this.indexCacheFile(project.id);
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_INDEX_CACHE_COMPRESSED_BYTES) {
        this.logger.warn(`[index:${project.id}] 忽略超出缓存大小限制的索引缓存`);
        return false;
      }
      const compressed = await fs.readFile(file);
      const raw = await gunzipAsync(compressed, { maxOutputLength: MAX_INDEX_CACHE_BYTES });
      const payload = JSON.parse(raw.toString('utf8'));
      if (payload?.schemaVersion !== 6 || payload.projectId !== project.id || !payload.architecture || !payload.quality) return false;
      const snapshot = this.snapshots.get(project.id) || new Map();
      const currentFingerprint = fingerprintSnapshot(snapshot);
      if (!payload.fingerprint || payload.fingerprint !== currentFingerprint) return false;
      const revision = this.codeRevisions.get(project.id) || 1;
      const indexed = {
        revision,
        updatedAt: Number(payload.updatedAt) || Date.now(),
        fingerprint: currentFingerprint,
        architecture: payload.architecture,
        quality: payload.quality,
        cacheSource: 'disk'
      };
      if (!Array.isArray(indexed.architecture.files) || !Array.isArray(indexed.architecture.modules) || !Array.isArray(indexed.architecture.edges)) return false;
      this.indexCache.set(project.id, indexed);
      this.indexStates.set(project.id, {
        projectId: project.id, revision, status: 'ready', stage: '已恢复并校验本地代码索引缓存', progress: 100,
        filesIndexed: indexed.architecture.files.length, totalFiles: indexed.architecture.files.length,
        modules: indexed.architecture.modules.length, symbols: indexed.architecture.symbols || 0,
        dependencyEdges: indexed.architecture.edges.length, error: null,
        updatedAt: new Date(indexed.updatedAt).toISOString(), completedAt: new Date(indexed.updatedAt).toISOString(),
        cacheSource: 'disk', fingerprint: currentFingerprint
      });
      return true;
    } catch (error) {
      if (error.code !== 'ENOENT') this.logger.warn(`[index:${project.id}] 索引缓存无法恢复，将重新构建：${String(error.message || error).slice(0, 240)}`);
      return false;
    }
  }

  async persistIndexCache(project, indexed) {
    const payload = {
      schemaVersion: 6, projectId: project.id, fingerprint: indexed.fingerprint,
      updatedAt: indexed.updatedAt, architecture: indexed.architecture, quality: indexed.quality
    };
    const serialized = Buffer.from(JSON.stringify(payload));
    if (serialized.length > MAX_INDEX_CACHE_BYTES) {
      this.logger.warn(`[index:${project.id}] 索引缓存超过 ${MAX_INDEX_CACHE_BYTES} bytes，上次索引仅保留在内存中`);
      return false;
    }
    const compressed = await gzipAsync(serialized, { level: 6 });
    if (compressed.length > MAX_INDEX_CACHE_COMPRESSED_BYTES) {
      this.logger.warn(`[index:${project.id}] 压缩索引缓存超过大小限制，跳过持久化`);
      return false;
    }
    const target = this.indexCacheFile(project.id);
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temporary, compressed, { mode: 0o600 });
    await fs.chmod(temporary, 0o600).catch(() => {});
    await fs.rename(temporary, target);
    return true;
  }

  scheduleIndexRefresh(projectId, delay = 900) {
    clearTimeout(this.indexDebounceTimers.get(projectId));
    const timer = setTimeout(() => {
      this.indexDebounceTimers.delete(projectId);
      if (!this.projects.has(projectId)) return;
      try { this.queueIndex(projectId); }
      catch (error) { this.logger.error(`[index:${projectId}] 自动重建索引失败：${error.message}`); }
    }, delay);
    timer.unref?.();
    this.indexDebounceTimers.set(projectId, timer);
  }

  getArchitecturePreview(projectId) {
    const preview = this.indexPreviews.get(projectId);
    if (!preview) return null;
    return { ...preview };
  }

  setArchitecturePreview(projectId, architecture, level = 'module-dependencies', stage = '代码架构预览已更新') {
    const modules = (architecture?.modules || []).map((module) => ({
      id: module.id, name: module.name, path: module.path,
      fileCount: module.fileCount || module.files?.length || 0,
      lines: module.lines || 0, symbolCount: module.symbolCount || 0,
      exportedSymbols: module.exportedSymbols || 0,
      dependencies: Array.isArray(module.dependencies) ? module.dependencies : [],
      incomingDependencies: module.incomingDependencies || 0,
      usedBy: Array.isArray(module.usedBy) ? module.usedBy : [],
      files: (module.files || []).slice(0, 80)
    }));
    const preview = {
      projectId, level, stage, updatedAt: new Date().toISOString(),
      architecture: { modules, edges: (architecture?.edges || []).slice(0, 12000), activeFiles: [] },
      summary: {
        files: (architecture?.files?.length || modules.reduce((sum, module) => sum + module.fileCount, 0)),
        modules: modules.length, lines: architecture?.lines || 0,
        symbols: architecture?.symbols || 0, dependencyEdges: architecture?.edges?.length || 0,
        parseErrors: architecture?.parseErrors || 0,
        parserCoverage: architecture?.parserCoverage || { astFiles: 0, totalSourceFiles: 0 },
        parseCache: architecture?.parseCache || { hits: 0, misses: 0 },
        callGraph: architecture?.callGraphSummary || null
      }
    };
    this.indexPreviews.set(projectId, preview);
    this.broadcast({ type: 'project.architecture.preview', projectId, preview });
    return preview;
  }

  getIndexStatus(projectId) {
    const revision = this.codeRevisions.get(projectId) || 0;
    const cached = this.indexCache.get(projectId);
    if (cached && cached.revision === revision) {
      return {
        projectId, revision, status: 'ready', stage: '代码索引已就绪', progress: 100,
        filesIndexed: cached.architecture.files.length, totalFiles: cached.architecture.files.length,
        modules: cached.architecture.modules.length, symbols: cached.architecture.symbols,
        dependencyEdges: cached.architecture.edges.length, updatedAt: new Date(cached.updatedAt).toISOString(),
        cacheSource: cached.cacheSource || 'memory', fingerprint: cached.fingerprint || null, error: null
      };
    }
    const state = this.indexStates.get(projectId);
    if (state && state.revision === revision) return { ...state };
    return { projectId, revision, status: 'idle', stage: '等待启动代码索引', progress: 0, filesIndexed: 0, totalFiles: 0, updatedAt: new Date().toISOString(), error: null };
  }

  setIndexState(projectId, patch) {
    const previous = this.indexStates.get(projectId) || { projectId, progress: 0, filesIndexed: 0, totalFiles: 0 };
    const next = { ...previous, ...patch, projectId, updatedAt: new Date().toISOString() };
    this.indexStates.set(projectId, next);
    this.broadcast({ type: 'project.index.progress', projectId, index: { ...next } });
    return next;
  }

  queueIndex(projectId, { force = false } = {}) {
    const project = this.getProject(projectId);
    clearTimeout(this.indexDebounceTimers.get(projectId));
    this.indexDebounceTimers.delete(projectId);
    if (force) {
      this.codeRevisions.set(projectId, (this.codeRevisions.get(projectId) || 0) + 1);
      this.indexCache.delete(projectId);
      fs.rm(this.indexCacheFile(projectId), { force: true }).catch((error) => this.logger.warn(`[index:${projectId}] 清理索引缓存失败：${error.message}`));
    }
    const revision = this.codeRevisions.get(projectId) || 0;
    const cached = this.indexCache.get(projectId);
    if (cached && cached.revision === revision) return this.getIndexStatus(projectId);
    const running = this.indexJobs.get(projectId);
    if (running?.revision === revision) return this.getIndexStatus(projectId);
    this.setIndexState(projectId, {
      revision, status: 'queued', stage: this.indexPreviews.has(projectId) ? '目录图谱已显示，准备并行解析代码' : '已进入索引队列',
      progress: this.indexPreviews.has(projectId) ? 4 : 1, filesIndexed: 0,
      totalFiles: this.snapshots.get(projectId)?.size || 0, error: null, startedAt: null, completedAt: null
    });
    setImmediate(() => {
      void this.getIndexedProject(project).catch((error) => this.logger.error(`[index:${projectId}] ${error.message}`));
    });
    return this.getIndexStatus(projectId);
  }

  async ensureIndexed(projectId) {
    const project = this.getProject(projectId);
    return this.getIndexedProject(project);
  }

  async getIndexedProject(project) {
    const revision = this.codeRevisions.get(project.id) || 0;
    const cached = this.indexCache.get(project.id);
    if (cached && cached.revision === revision) return cached;

    const inFlight = this.indexJobs.get(project.id);
    // Serialize index runs per project. If code changes while a scan is active,
    // that scan detects the new revision and retries before publishing READY.
    if (inFlight) return inFlight.promise;

    const promise = this.indexSemaphore.run(async () => {
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const activeRevision = this.codeRevisions.get(project.id) || 0;
        const latestCached = this.indexCache.get(project.id);
        if (latestCached && latestCached.revision === activeRevision) return latestCached;

        this.setIndexState(project.id, {
          revision: activeRevision, status: 'indexing', stage: '扫描代码文件', progress: 2,
          filesIndexed: 0, totalFiles: 0, error: null,
          startedAt: new Date().toISOString(), completedAt: null, cacheSource: 'fresh'
        });
        try {
          const architecture = await this.analyzeProject(project, (progress) => {
            if ((this.codeRevisions.get(project.id) || 0) === activeRevision) {
              this.setIndexState(project.id, { revision: activeRevision, status: 'indexing', ...progress });
            }
          }, (preview) => {
            if ((this.codeRevisions.get(project.id) || 0) === activeRevision) {
              this.setArchitecturePreview(project.id, preview.architecture, preview.level, preview.stage);
            }
          });
          if ((this.codeRevisions.get(project.id) || 0) !== activeRevision) {
            const nextRevision = this.codeRevisions.get(project.id) || 0;
            this.setIndexState(project.id, {
              revision: nextRevision, status: 'queued', stage: '扫描期间检测到代码变化，正在重新对齐索引',
              progress: 1, filesIndexed: 0, totalFiles: 0, error: null
            });
            continue;
          }

          this.setIndexState(project.id, {
            revision: activeRevision, status: 'indexing', stage: '构建代码质量基线', progress: 94,
            filesIndexed: architecture.files.length, totalFiles: architecture.files.length
          });
          let quality;
          try {
            quality = await this.scanQuality(project, architecture.files,(done,total)=>{
              if ((this.codeRevisions.get(project.id)||0)===activeRevision)
                this.setIndexState(project.id,{progress:94+Math.floor(5*done/total),stage:`质量检查 · ${done} / ${total} 文件`});
            });
          } catch (error) {
            const reason = String(error?.message || error).slice(0, 500);
            this.logger.warn(`[index:${project.id}] quality baseline unavailable; code inventory remains usable: ${reason}`);
            quality = { critical: 0, warnings: 0, total: 0, issues: [], source: 'unavailable', error: reason };
          }

          if ((this.codeRevisions.get(project.id) || 0) !== activeRevision) {
            const nextRevision = this.codeRevisions.get(project.id) || 0;
            this.setIndexState(project.id, {
              revision: nextRevision, status: 'queued', stage: '质量基线期间检测到代码变化，正在重新对齐索引',
              progress: 1, filesIndexed: 0, totalFiles: 0, error: null
            });
            continue;
          }

          const indexed = {
            revision: activeRevision, updatedAt: Date.now(),
            fingerprint: architecture.fingerprint || fingerprintSnapshot(this.snapshots.get(project.id) || new Map()),
            architecture, quality, cacheSource: 'fresh'
          };
          this.indexCache.set(project.id, indexed);
          try { await this.persistIndexCache(project, indexed); }
          catch (error) { this.logger.warn(`[index:${project.id}] 索引已就绪，但缓存持久化失败：${String(error?.message || error).slice(0, 300)}`); }
          if ((this.codeRevisions.get(project.id) || 0) !== activeRevision) {
            if (this.indexCache.get(project.id) === indexed) this.indexCache.delete(project.id);
            continue;
          }
          this.setIndexState(project.id, {
            revision: activeRevision, status: 'ready', stage: '代码索引已就绪', progress: 100,
            filesIndexed: architecture.files.length, totalFiles: architecture.files.length,
            modules: architecture.modules.length, symbols: architecture.symbols,
            dependencyEdges: architecture.edges.length, error: null,
            completedAt: new Date().toISOString(), cacheSource: 'fresh', fingerprint: indexed.fingerprint
          });
          return indexed;
        } catch (error) {
          lastError = error;
          if ((this.codeRevisions.get(project.id) || 0) !== activeRevision && attempt < 2) continue;
          if ((this.codeRevisions.get(project.id) || 0) === activeRevision) {
            this.setIndexState(project.id, {
              revision: activeRevision, status: 'failed', stage: '代码索引失败', progress: 0,
              error: String(error?.message || error).slice(0, 1000), completedAt: new Date().toISOString()
            });
          }
          throw error;
        }
      }
      const error = lastError || new Error('代码库持续变化，无法建立一致索引；请暂停写入后重试');
      this.setIndexState(project.id, {
        revision: this.codeRevisions.get(project.id) || 0, status: 'failed', stage: '代码持续变化，索引未能稳定',
        progress: 0, error: String(error?.message || error).slice(0, 1000), completedAt: new Date().toISOString()
      });
      throw new Error('代码库持续变化，无法建立一致索引；请暂停写入后重试');
    });

    const job = { revision, promise };
    this.indexJobs.set(project.id, job);
    try { return await promise; }
    finally { if (this.indexJobs.get(project.id) === job) this.indexJobs.delete(project.id); }
  }

  async dashboard(projectId) {
    const project = this.getProject(projectId || this.projects.keys().next().value);
    const indexed = await this.getIndexedProject(project);
    const architecture = indexed.architecture;
    const localQuality = indexed.quality;
    const externalScan = this.externalFindings.get(project.id);
    const externalIssues = externalScan?.findings || [];
    const quality = {
      ...localQuality,
      issues: [...localQuality.issues, ...externalIssues].slice(0, 2000),
      total: localQuality.total + externalIssues.length,
      critical: localQuality.critical + externalIssues.filter((item) => item.severity === 'high').length,
      warnings: localQuality.warnings + externalIssues.filter((item) => item.severity === 'medium').length,
      externalScan: externalScan ? { scanners: externalScan.scanners, total: externalScan.total, counts: externalScan.counts, timestamp: externalScan.timestamp } : null,
      includesHeuristics: localQuality.source === 'heuristic'
    };
    const projectEvents = this.eventsByProject.get(project.id) || [];
    const events = projectEvents.slice(0, 80);
    const now = Date.now();
    const agents = [...this.agentStates.values()]
      .filter((agent) => agent.projectId === project.id)
      .map((agent) => ({ ...agent, status: now - new Date(agent.lastSeen).getTime() > 45_000 ? 'idle' : agent.status }));
    const activeFiles = new Set(projectEvents.filter((event) => { const observedAt = Date.parse(event.receivedAt || event.timestamp); const age = now - observedAt; return age >= 0 && age < 90_000 && event.filePath && ['code.change', 'agent.event', 'agent.span.start', 'trace.span'].includes(event.type); }).map((event) => event.filePath));
    // Heartbeats refresh the live file pointer without creating noisy journal events.
    for (const agent of agents) {
      if (['running', 'working', 'active'].includes(agent.status) && agent.currentFile) activeFiles.add(agent.currentFile);
    }
    const qualityRuns = (this.testRuns.get(project.id) || []).slice(0, 12);
    const latestTestRun = qualityRuns[0] || null;
    const gate = evaluateQualityGate({ quality, latestTestRun, policy: this.qualityPolicies.get(project.id) || DEFAULT_QUALITY_POLICY });
    const traces = this.summarizeTraces(projectEvents);
    const git = await this.getGitSummary(project);
    const last24h = now - 24 * 60 * 60 * 1000;
    // Activity charts use ingestion time so late-arriving/long-running spans are visible now.
    const events24h = projectEvents.filter((event) => {
      const observedAt = Date.parse(event.receivedAt || event.timestamp);
      return Number.isFinite(observedAt) && observedAt >= last24h && observedAt <= now + 60_000;
    });
    const unattributedChanges = events24h.filter((event) => event.source === 'filesystem' && event.attribution === 'unattributed').length;
    const ambiguousChanges = events24h.filter((event) => event.source === 'filesystem' && event.attribution === 'ambiguous').length;
    const activityBuckets = Array.from({ length: 12 }, (_, index) => {
      const start = last24h + index * 2 * 60 * 60 * 1000;
      return events24h.filter((event) => { const time = Date.parse(event.receivedAt || event.timestamp); return time >= start && time < start + 2 * 60 * 60 * 1000; }).length;
    });
    const latestTaskStates = new Map();
    for (const event of projectEvents) {
      if (!event.taskId || !['completed', 'failed'].includes(event.status)) continue;
      const previous = latestTaskStates.get(event.taskId);
      const observedAt = Date.parse(event.receivedAt || event.timestamp) || 0;
      const previousObservedAt = previous ? (Date.parse(previous.receivedAt || previous.timestamp) || 0) : -1;
      if (!previous || observedAt > previousObservedAt) latestTaskStates.set(event.taskId, event);
    }
    const completedTasks = [...latestTaskStates.values()];
    const failedTasks = completedTasks.filter((event) => event.status === 'failed').length;
    const summary = {
      modules: architecture.modules.length, files: architecture.files.length, lines: architecture.lines,
      activeAgents: agents.filter((agent) => ['running', 'working', 'active'].includes(agent.status)).length,
      activeFiles: activeFiles.size, criticalIssues: quality.critical, warnings: quality.warnings,
      events24h: events24h.length, changes24h: events24h.filter((event) => event.type === 'code.change' || (event.source === 'agent' && ['新增', '修改', '删除', '重构'].includes(event.action))).length,
      unattributedChanges, ambiguousChanges, externalFindings: externalIssues.length, traceCount: traces.length,
      taskFailureRate: completedTasks.length ? Math.round(failedTasks / completedTasks.length * 100) : null,
      testPassRate: latestTestRun?.total > 0 ? Math.round((latestTestRun.passed || 0) / latestTestRun.total * 100) : null
    };
    const parser = parserAvailability();
    const definitionLines=new Map((architecture.callGraph?.nodes||[]).map(n=>[n.id,n.line]));
    return {
      project: { id: project.id, name: project.name, source: project.source },
      index: this.getIndexStatus(project.id),
      architecture: { ...architecture, logicEdges: (architecture.callGraph?.edges || []).slice(0,8000).map(e=>[e.callerFile,e.calleeFile,e.caller,e.callee,e.line,definitionLines.get(e.calleeId)]), callGraph: undefined, activeFiles: [...activeFiles] },
      summary, agents, events, quality, qualityRuns, gate, git, traces,
      parser, activityBuckets, telemetry: { events24h: events24h.length, unattributedChanges, ambiguousChanges, lastEventAt: projectEvents[0]?.receivedAt || projectEvents[0]?.timestamp || null },
      system: { dataPersistence: Boolean(this.eventStore), eventRetention: 3000, generatedAt: new Date().toISOString() }
    };
  }

  summarizeTraces(events) {
    return summarizeTraceEvents(events, { limit: 12, eventLimit: 30 });
  }

  async getGitSummary(project) {
    const cached = this.gitCache.get(project.id);
    if (cached && Date.now() - cached.at < 5000) return cached.value;
    const empty = { available: false, branch: null, clean: null, staged: 0, modified: 0, untracked: 0, deleted: 0, latestCommit: null };
    try {
      const { stdout } = await execFileAsync('git', ['-C', project.path, 'status', '--porcelain=v1', '-b'], { timeout: 2500, maxBuffer: 512 * 1024, windowsHide: true });
      const rows = stdout.trimEnd().split(/\r?\n/);
      const branch = rows[0]?.startsWith('## ') ? rows[0].slice(3).split('...')[0] : 'unknown';
      const changes = rows.slice(1);
      const summary = { ...empty, available: true, branch, clean: changes.length === 0 };
      for (const row of changes) {
        const indexStatus = row[0] || ' ';
        const worktreeStatus = row[1] || ' ';
        if (indexStatus !== ' ' && indexStatus !== '?') summary.staged += 1;
        if (worktreeStatus !== ' ' && worktreeStatus !== '?') summary.modified += 1;
        if (row.startsWith('??')) summary.untracked += 1;
        if (row.includes('D')) summary.deleted += 1;
      }
      try {
        const log = await execFileAsync('git', ['-C', project.path, 'log', '-1', '--format=%h%x1f%s%x1f%ct'], { timeout: 2000, maxBuffer: 32 * 1024, windowsHide: true });
        const [hash, subject, timestamp] = log.stdout.trim().split('\x1f');
        if (hash) summary.latestCommit = { hash, subject, timestamp: Number(timestamp) ? new Date(Number(timestamp) * 1000).toISOString() : null };
      } catch { /* an initialized repository may not have its first commit yet */ }
      this.gitCache.set(project.id, { at: Date.now(), value: summary });
      return summary;
    } catch (error) {
      const summary = { ...empty, reason: error.code === 'ENOENT' ? '未安装 Git 或当前目录不是 Git 仓库' : 'Git 工作区暂不可读取' };
      this.gitCache.set(project.id, { at: Date.now(), value: summary });
      return summary;
    }
  }

  async analyzeProject(project, onProgress = () => {}, onPreview = () => {}) {
    onProgress({ stage: '扫描代码文件', progress: 4, filesIndexed: 0, totalFiles: 0 });
    const fresh = this.firstInventory?.get(project);
    this.firstInventory?.delete(project);
    const records = fresh && this.codeRevisions.get(project.id) === 1
      ? fresh : await walkDirectory(project.path);
    if (!records.length) throw new Error('没有扫描到可建立监控索引的源码或配置文件；请确认导入目录中包含受支持的文件类型，并检查文件读取权限');
    const inventory = buildInventoryArchitecture(records, this.snapshots.get(project.id) || null);
    onPreview({ level: 'inventory', stage: '目录扫描完成，已显示模块与文件分布', architecture: inventory });
    onProgress({ stage: '并行解析源码与代码符号', progress: 8, filesIndexed: 0, totalFiles: records.length, modules: inventory.modules.length, dependencyEdges: 0 });
    let reportGraph=()=>{};
    const early=this.scheduleGraph && fresh===records
      ? this.scheduleGraph(project.path,records.map(f=>f.path),(done,total)=>reportGraph(done,total)).catch(()=>null)
      : null;
    const fingerprintFiles = new Map();
    const moduleMap = new Map();
    const sourceSnapshot = new Map(this.snapshots.get(project.id) || []);
    const previousParseCache = this.fileParseCache.get(project.id) || new Map();
    const nextParseCache = new Map();
    let lines = 0;
    let indexedFileCount = 0;
    let parseCacheHits = 0;
    let parseCacheMisses = 0;
    let lastYield = Date.now();
    const parsedRecords = await mapLimit(records, Math.min(12, Math.max(2, Number(process.env.CODE_PARSE_CONCURRENCY) || 8)), async (record) => {
      if (Date.now() - lastYield > 35) {
        lastYield = Date.now();
        await new Promise(resolve => setImmediate(resolve));
      }
      let content = '';
      try {
        content = sourceSnapshot.has(record.path)
          ? String(sourceSnapshot.get(record.path))
          : await readWorkspaceText(project.path, record.path);
      } catch { return null; }
      fingerprintFiles.set(record.path, content);
      const contentHash = crypto.createHash('sha256').update(content).digest('hex');
      const ext = path.extname(record.path).toLowerCase();
      const fileLines = content.split(/\r?\n/).length;
      const isLocFile = !['.md', '.txt', '.svg'].includes(ext);
      const moduleName = topModule(record.path);
      const cachedParse = previousParseCache.get(record.path);
      let parsed;
      if (cachedParse?.contentHash === contentHash && cachedParse.parsed) {
        parsed = cachedParse.parsed;
        parseCacheHits += 1;
      } else {
        const fallbackImports = extractImports(record.path, content);
        const fallbackSymbols = SOURCE_EXTENSIONS.has(ext) ? extractSymbols(record.path, content) : [];
        try {
          parsed = parseCodeFile(record.path, content, fallbackSymbols, fallbackImports);
        } catch (error) {
          parsed = {
            parser: 'heuristic-fallback', confidence: 'low',
            symbols: fallbackSymbols, imports: fallbackImports,
            diagnostics: [{ line: 1, message: `AST 解析失败，已降级为启发式解析：${String(error?.message || error).slice(0, 240)}` }]
          };
        }
        parseCacheMisses += 1;
      }
      const imports = Array.isArray(parsed.imports) ? parsed.imports : [];
      const symbols = Array.isArray(parsed.symbols) ? parsed.symbols : [];
      nextParseCache.set(record.path, { contentHash, parsed });
      indexedFileCount += 1;
      if (indexedFileCount === records.length || indexedFileCount % 10 === 0) {
        const ratio = records.length ? indexedFileCount / records.length : 1;
        onProgress({ stage: '解析源码 · '+record.path, progress: Math.min(78, 8 + Math.round(ratio * 70)), filesIndexed: indexedFileCount, totalFiles: records.length, parseCacheHits, parseCacheMisses });
      }
      return {
        path: record.path, name: path.basename(record.path), module: moduleName,
        language: languageOf(record.path), lines: fileLines, size: record.size,
        symbols, imports, parser: parsed.parser, parserConfidence: parsed.confidence,
        diagnostics: parsed.diagnostics || [], contentHash, modifiedAt: new Date(record.mtime).toISOString(),
        isLocFile, exportedCount: symbols.filter((symbol) => symbol.exported).length
      };
    });
    this.fileParseCache.set(project.id, nextParseCache);
    const fileModels = parsedRecords.filter(Boolean).map(({ isLocFile, exportedCount, ...file }) => {
      const moduleName = file.module;
      if (!moduleMap.has(moduleName)) moduleMap.set(moduleName, {
        id: `mod:${moduleName}`, name: moduleName, path: moduleName === '根目录' ? '/' : moduleName,
        fileCount: 0, lines: 0, files: [], dependencies: new Set(), symbolCount: 0, exportedSymbols: 0
      });
      const mod = moduleMap.get(moduleName);
      mod.fileCount += 1;
      if (isLocFile) { mod.lines += file.lines; lines += file.lines; }
      mod.symbolCount += file.symbols.length;
      mod.exportedSymbols += exportedCount;
      mod.files.push({ path: file.path, language: file.language, lines: file.lines, size: file.size, symbols: file.symbols.length, exports: exportedCount, parser: file.parser, parseErrors: file.diagnostics.length });
      return file;
    });
    onProgress({ stage: '构建模块依赖拓扑', progress: 80, filesIndexed: indexedFileCount, totalFiles: records.length });
    if (!fileModels.length) throw new Error(`扫描到 ${records.length} 个候选文件，但没有可读取的文件内容；请检查文件权限或文件是否在扫描期间被移动`);
    const moduleNames = new Set(moduleMap.keys());
    const filePathSet = new Set(fileModels.map((file) => file.path));
    const fileByPath = new Map(fileModels.map((file) => [file.path, file]));
    const importRoots = new Set(['', ...fileModels.map((file) => file.path.split('/')[0]).filter(Boolean)]);
    const edges = [];
    const moduleEdgeKeys = new Set();
    const fileEdges = [];
    for (const file of fileModels) {
      const mod = moduleMap.get(file.module);
      for (const imported of file.imports) {
        const extension = path.extname(file.path).toLowerCase();
        let candidates = [];
        if (extension === '.py') {
          // Resolve both relative Python package imports and absolute imports
          // rooted at the repository or common src/ package roots.
          const dots = imported.match(/^\.+/)?.[0].length || 0;
          const modulePath = imported.replace(/^\.+/, '').replaceAll('.', '/').replace(/^\/+|\/+$/g, '');
          if (modulePath) {
            const bases = new Set();
            if (dots) {
              let packageDir = path.posix.dirname(file.path);
              for (let level = 1; level < dots; level += 1) packageDir = path.posix.dirname(packageDir);
              bases.add(path.posix.join(packageDir, modulePath));
            } else {
              for (const root of importRoots) bases.add(root ? path.posix.join(root, modulePath) : modulePath);
            }
            for (const base of bases) candidates.push(`${base}.py`, `${base}/__init__.py`, `${base}/index.py`);
          }
        } else if (imported.startsWith('.')) {
          const base = path.posix.normalize(path.posix.join(path.posix.dirname(file.path), imported));
          candidates = [base, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go'].map((ext) => `${base}${ext}`), ...['index.ts', 'index.tsx', 'index.js', 'index.jsx', '__init__.py'].map((name) => `${base}/${name}`)];
        }
        const targetPath = candidates.find((candidate) => filePathSet.has(candidate));
        if (targetPath) {
          fileEdges.push({ source: file.path, target: targetPath, kind: 'import', confidence: file.parser === 'typescript-compiler-api' ? 'high' : 'medium' });
          const targetModule = topModule(targetPath);
          if (targetModule !== file.module && moduleNames.has(targetModule)) {
            mod.dependencies.add(targetModule);
            const edgeKey = `${file.module}->${targetModule}:${file.path}->${targetPath}`;
            if (!moduleEdgeKeys.has(edgeKey)) {
              moduleEdgeKeys.add(edgeKey);
              edges.push({ source: file.module, target: targetModule, fromFile: file.path, toFile: targetPath, kind: 'import', confidence: file.parser === 'typescript-compiler-api' ? 'high' : 'medium' });
            }
          }
        }
      }
    }
    onProgress({ stage: '构建模块依赖拓扑', progress: 84, filesIndexed: indexedFileCount, totalFiles: records.length, modules: moduleMap.size, dependencyEdges: edges.length });
    const previewModules = [...moduleMap.values()].map((mod) => ({
      ...mod, dependencies: [...mod.dependencies], incomingDependencies: 0, usedBy: [],
      files: mod.files.sort((a, b) => a.path.localeCompare(b.path))
    })).sort((a, b) => a.name.localeCompare(b.name));
    onPreview({
      level: 'module-dependencies', stage: '模块与文件依赖图谱已生成',
      architecture: { modules: previewModules, edges, files: fileModels, lines, symbols: fileModels.reduce((sum, file) => sum + file.symbols.length, 0), parserCoverage: { astFiles: fileModels.filter((file) => file.parser === 'typescript-compiler-api').length, totalSourceFiles: fileModels.filter((file) => SOURCE_EXTENSIONS.has(path.extname(file.path).toLowerCase())).length }, parseCache: { hits: parseCacheHits, misses: parseCacheMisses } }
    });
    onProgress({ stage: '建立函数调用与符号引用图谱', progress: 88, filesIndexed: indexedFileCount, totalFiles: records.length, modules: moduleMap.size, dependencyEdges: edges.length });
    await new Promise(resolve => setImmediate(resolve));
    reportGraph = (done, total) => {
      onProgress({ stage: `分析调用与引用 · ${done} / ${total} 个 JS/TS 文件`,
        progress: 88 + Math.floor(5 * done / total), filesIndexed: indexedFileCount, totalFiles: records.length });
    };
    const callGraph = (await early) || await (this.scheduleGraph||buildTypeScriptCallGraph)(project.path,fileModels.map(file=>file.path),reportGraph);
    const knownFileEdges = new Set(fileEdges.map((edge) => `${edge.source}->${edge.target}`));
    for (const edge of callGraph.fileEdges || []) {
      const key = `${edge.source}->${edge.target}`;
      if (!knownFileEdges.has(key)) {
        fileEdges.push(edge);
        knownFileEdges.add(key);
      }
      const sourceFile = fileByPath.get(edge.source);
      const targetFile = fileByPath.get(edge.target);
      if (!sourceFile || !targetFile || sourceFile.module === targetFile.module) continue;
      const sourceModule = moduleMap.get(sourceFile.module);
      const targetModule = moduleMap.get(targetFile.module);
      if (sourceModule && targetModule) {
        sourceModule.dependencies.add(targetFile.module);
        const moduleEdgeKey = `${sourceFile.module}->${targetFile.module}:${edge.source}->${edge.target}`;
        if (!moduleEdgeKeys.has(moduleEdgeKey)) {
          moduleEdgeKeys.add(moduleEdgeKey);
          edges.push({ source: sourceFile.module, target: targetFile.module, fromFile: edge.source, toFile: edge.target, kind: 'import', confidence: 'high', resolver: edge.resolver || 'typescript-module-resolution' });
        }
      }
    }
    const incoming = new Map([...moduleNames].map((name) => [name, 0]));
    const usedBy = new Map([...moduleNames].map((name) => [name, new Set()]));
    for (const edge of edges) {
      incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1);
      usedBy.get(edge.target)?.add(edge.source);
    }
    const modules = [...moduleMap.values()].map((mod) => ({
      ...mod, dependencies: [...mod.dependencies], incomingDependencies: incoming.get(mod.name) || 0, usedBy: [...(usedBy.get(mod.name) || [])],
      exportedSymbols: mod.exportedSymbols,
      files: mod.files.sort((a, b) => a.path.localeCompare(b.path))
    })).sort((a, b) => a.name.localeCompare(b.name));
    const allSymbols = fileModels.reduce((sum, file) => sum + file.symbols.length, 0);
    const astFiles = fileModels.filter((file) => file.parser === 'typescript-compiler-api').length;
    const parseErrors = fileModels.reduce((sum, file) => sum + (file.diagnostics?.length || 0), 0);
    const callGraphSummary = { available: Boolean(callGraph.available), truncated: Boolean(callGraph.truncated), nodes: callGraph.nodes?.length || 0, edges: callGraph.edges?.length || 0, referenceEdges: callGraph.referenceEdges?.length || 0, unresolvedCalls: callGraph.unresolvedCalls || 0, unresolvedCallSites: callGraph.unresolvedCallSites?.length || 0, unresolvedCallSitesTruncated: Boolean(callGraph.unresolvedCallSitesTruncated), externalCalls: callGraph.externalCalls || 0, parser: callGraph.parser, reason: callGraph.reason || null };
    const architecturePreview = {
      modules, files: fileModels, lines, edges, symbols: allSymbols, parseErrors,
      parserCoverage: { astFiles, totalSourceFiles: fileModels.filter((file) => SOURCE_EXTENSIONS.has(path.extname(file.path).toLowerCase())).length },
      parseCache: { hits: parseCacheHits, misses: parseCacheMisses },
      callGraphSummary
    };
    onPreview({ level: 'symbol-call-graph', stage: '函数调用与符号引用图谱已完成', architecture: architecturePreview });
    onProgress({ stage: '代码图谱构建完成，后台生成质量基线', progress: 94, filesIndexed: indexedFileCount, totalFiles: records.length, modules: modules.length, dependencyEdges: edges.length });
    return {
      modules, files: fileModels.sort((a, b) => a.path.localeCompare(b.path)), lines,
      edges, fileEdges, uiFeatures:callGraph.uiFeatures||[], httpEdges:callGraph.httpEdges||[], callGraph, symbols: allSymbols, parseErrors,
      fingerprint: fingerprintSnapshot(fingerprintFiles),
      parserCoverage: { astFiles, totalSourceFiles: fileModels.filter((file) => SOURCE_EXTENSIONS.has(path.extname(file.path).toLowerCase())).length },
      parseCache: { hits: parseCacheHits, misses: parseCacheMisses },
      callGraphSummary,
      hotspots: modules.map((module) => ({ name: module.name, score: module.incomingDependencies * 3 + module.fileCount + module.symbolCount / 5, incoming: module.incomingDependencies, files: module.fileCount })).sort((a, b) => b.score - a.score).slice(0, 8)
    };
  }

  async scanQuality(project, fileModels = null, report=null) {
    const cached=report?this.snapshots.get(project.id):null;
    let scanned=0;
    const files = fileModels || (await this.analyzeProject(project)).files;
    const issues = [];
    let critical = 0;
    let warnings = 0;
    for (const file of files) {
      if(report && scanned && scanned%40===0){
        report(scanned,files.length);
        await new Promise(resolve=>setImmediate(resolve));
      }
      scanned++;
      const ext=path.extname(file.path).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(ext) && !['.json','.yaml','.yml'].includes(ext)) continue;
      let content=cached?.get(file.path);
      if(typeof content!=='string'||crypto.createHash('sha256').update(content).digest('hex')!==file.contentHash){
        try {content=await readWorkspaceText(project.path,file.path);} catch {continue;}
      }
      const patterns = [
        { re: /\bdebugger\s*;?/, title: '遗留调试语句', severity: 'high', advice: '提交前移除 debugger，避免调试入口进入生产代码。' },
        { re: /\beval\s*\(/, title: '动态代码执行', severity: 'high', advice: '检查动态执行的输入来源，优先改为显式解析或白名单分发。' },
        { re: /\bconsole\.(?:log|debug)\s*\(/, title: '调试日志残留', severity: 'medium', advice: '使用统一日志封装，并避免输出令牌、用户数据或业务敏感信息。' },
        { re: /\bTODO\b|\bFIXME\b/, title: '未关闭的工程标记', severity: 'low', advice: '确认该标记是否对应未完成需求，并关联任务或责任人。' },
        { re: /:\s*any\b|\bas any\b/, title: '弱类型约束', severity: 'low', advice: '尽可能补充明确类型，降低智能体跨模块修改时的隐式契约风险。' }
      ];
      const rows = content.split(/\r?\n/);
      rows.forEach((line, index) => {
        for (const pattern of patterns) {
          if (pattern.re.test(line)) {
            const issue = {
              id: `${file.path}:${index + 1}:${pattern.title}`,
              filePath: file.path, line: index + 1, title: pattern.title,
              severity: pattern.severity, category: 'maintainability/security', confidence: 'medium', source: 'builtin-heuristic', snippet: line.trim().slice(0, 160), advice: pattern.advice
            };
            issues.push(issue);
            if (pattern.severity === 'high') critical += 1;
            else if (pattern.severity === 'medium') warnings += 1;
          }
        }
        if (line.length > 180) {
          issues.push({
            id: `${file.path}:${index + 1}:long-line`, filePath: file.path, line: index + 1,
            title: '超长代码行', severity: 'low', category: 'maintainability', confidence: 'low', source: 'builtin-heuristic', snippet: line.trim().slice(0, 160),
            advice: '检查是否承担了过多逻辑，必要时拆分表达式或提取函数。'
          });
        }
      });
    }
    report?.(scanned,files.length);
    return { critical, warnings, total: issues.length, issues: issues.slice(0, 240), source: 'heuristic', ruleset: 'agentsteward-baseline-v2', scannedFiles: files.length, scannedAt: new Date().toISOString() };
  }

  async getFile(projectId, relativePath) {
    const project = this.getProject(projectId);
    const safe = cleanRelativePath(relativePath);
    const full = path.resolve(project.path, safe);
    if (!safe || isPrivatePath(safe) || full === project.path || !full.startsWith(project.path + path.sep)) throw new Error('文件路径越界或属于受保护文件');
    const content = await readWorkspaceText(project.path, safe);
    return { path: safe, language: languageOf(safe), content, lines: content.split(/\r?\n/).length };
  }

  async rescan(projectId) {
    const project = this.getProject(projectId);
    const snapshot = new Map();
    const files = await walkDirectory(project.path);
    await mapLimit(files, 12, async (file) => {
      try { snapshot.set(file.path, await readWorkspaceText(project.path, file.path)); } catch { /* ignore unsafe files */ }
    });
    this.snapshots.set(project.id, snapshot);
    this.projectRevisions.set(project.id, (this.projectRevisions.get(project.id) || 0) + 1);
    const revision = (this.codeRevisions.get(project.id) || 0) + 1;
    this.codeRevisions.set(project.id, revision);
    this.indexCache.delete(project.id);
    this.setIndexState(project.id, { revision, status: 'queued', stage: '手动刷新代码快照并重新建立索引', progress: 0, filesIndexed: 0, totalFiles: snapshot.size, error: null });
    await fs.rm(this.indexCacheFile(project.id), { force: true }).catch(() => {});
    return this.dashboard(project.id);
  }

  async close() {
    for (const watcher of this.watchers.values()) await watcher.close();
    for (const timer of this.changeTimers.values()) clearTimeout(timer);
    for (const timer of this.indexDebounceTimers.values()) clearTimeout(timer);
    this.indexDebounceTimers.clear();
    await this.eventStore?.flush();
  }
}

function requireReadFileSync(file) {
  // Keep webhook reads bounded; the watcher will independently pick up larger or later writes.
  const stat = fsSync.statSync(file);
  if (!stat.isFile() || stat.size > MAX_FILE_SIZE) return '';
  return fsSync.readFileSync(file, 'utf8');
}
