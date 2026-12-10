import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import chokidar from 'chokidar';
import { analyzeLiveCodeChange } from './liveChangeMonitor.js';

const execFileAsync = promisify(execFile);
const ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const WRITE_LEASE_MS = 60_000;
const MAX_LIVE_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LIVE_SNAPSHOT_BYTES = 64 * 1024 * 1024;
const MAX_LIVE_SNAPSHOT_FILES = 2500;
const TEST_COMMANDS = new Set([
  'npm test', 'npm run test', 'npm run lint', 'npm run typecheck', 'npm run build',
  'pnpm test', 'pnpm run test', 'pnpm run lint', 'pnpm run typecheck', 'pnpm run build',
  'yarn test', 'yarn run test', 'yarn run lint', 'yarn run typecheck', 'yarn run build',
  'pytest', 'python -m pytest', 'python3 -m pytest'
]);
const HARD_PROTECTED_PATTERNS = [
  '**/.env', '**/.env.*', '**/.npmrc', '**/.pypirc', '**/.netrc',
  '**/.aws/**', '**/.ssh/**', '**/*.pem', '**/*.key',
  '**/secrets/**', '**/credentials/**', '.github/workflows/**',
  '**/auth/**', '**/security/**', '**/permissions/**'
];
const REVIEW_REQUIRED_PATTERNS = [
  '**/migrations/**', '**/infra/**', '**/terraform/**', '**/k8s/**',
  '**/package.json', '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/bun.lock*',
  '.gitignore', '.dockerignore', 'Dockerfile', 'docker-compose.yml'
];
const PROTECTED_PATTERNS = [...HARD_PROTECTED_PATTERNS, ...REVIEW_REQUIRED_PATTERNS];
const WATCH_IGNORED = /(^|[\\/])(?:\.git|node_modules|dist|build|coverage|\.next|\.venv)(?:[\\/]|$)/;

function makeId(prefix) { return `${prefix}_${crypto.randomBytes(6).toString('hex')}`; }
function sanitizeText(value, max = 2000) { return String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max); }
function safeProjectId(value) {
  const id = String(value || '');
  if (!ID_RE.test(id)) throw new Error('非法项目 ID');
  return id;
}
function cleanRepoRelative(value) {
  const raw = String(value || '').replaceAll('\\', '/').trim();
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.includes('\0')) throw new Error('文件路径必须是工作区相对路径');
  const normalized = path.posix.normalize(raw);
  if (normalized === '..' || normalized.startsWith('../') || normalized === '.') throw new Error('文件路径越界');
  return normalized.replace(/^\.\//, '');
}
function globToRegExp(pattern) {
  const source = String(pattern || '');
  let output = '^';
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '*' && source[index + 1] === '*') {
      index += 1;
      if (source[index + 1] === '/') { output += '(?:.*/)?'; index += 1; }
      else output += '.*';
    } else if (character === '*') output += '[^/]*';
    else if (character === '?') output += '[^/]';
    else output += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${output}$`);
}
function pathMatchesPattern(filePath, pattern) {
  const p = String(pattern || '').replaceAll('\\', '/').replace(/^\.\//, '');
  if (!p) return false;
  try {
    if (p.endsWith('/')) return filePath === p.slice(0, -1) || filePath.startsWith(p);
    if (p.includes('*') || p.includes('?')) return globToRegExp(p).test(filePath);
    return filePath === p || filePath.startsWith(`${p.replace(/\/$/, '')}/`);
  } catch { return false; }
}
function matchesAnyPath(filePath, patterns = []) {
  return patterns.some((pattern) => pathMatchesPattern(filePath, pattern));
}
function isHardProtectedPath(filePath) { return matchesAnyPath(filePath, HARD_PROTECTED_PATTERNS); }
function requiresReviewPath(filePath) { return matchesAnyPath(filePath, REVIEW_REQUIRED_PATTERNS); }
function normalizeAllowedPaths(values) {
  if (!Array.isArray(values)) throw new Error('allowedPaths 必须是路径数组');
  return [...new Set(values.map((item) => {
    const raw = String(item || '').trim().replaceAll('\\', '/');
    if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.split('/').includes('..')) throw new Error(`非法允许路径：${raw}`);
    return raw;
  }))].slice(0, 100);
}
function isoNow() { return new Date().toISOString(); }

export class SafetyManager {
  constructor({ dataDir, getProject, broadcast = () => {}, controlWebhookUrl = '', verificationRunnerUrl = '', verificationRunner = null, verificationRunnerToken = '', taskAuditor = null, integrationGate = null, logger = console }) {
    this.dataDir = path.resolve(dataDir);
    this.getProject = getProject;
    this.broadcast = broadcast;
    this.controlWebhookUrl = controlWebhookUrl;
    this.verificationRunnerUrl = verificationRunnerUrl;
    this.verificationRunner = verificationRunner;
    this.verificationRunnerToken = verificationRunnerToken;
    this.taskAuditor = taskAuditor;
    this.integrationGate = integrationGate;
    this.taskChangeAuditor = null;
    this.semanticAuditTimers = new Map();
    this.semanticAuditLastRun = new Map();
    this.fileLeases = new Map();
    this.logger = logger;
    this.projects = new Map();
    this.tasks = new Map();
    this.alerts = new Map();
    this.snapshots = new Map();
    this.recoveries = new Map();
    this.taskWatchers = new Map();
    this.fileDebounce = new Map();
    this.liveChangeSnapshots = new Map();
    this.primaryAlertTimes = new Map();
    this.auditHeads = new Map();
    this.auditIntegrity = new Map();
    this.auditQueues = new Map();
  }

  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'safety'), { recursive: true, mode: 0o700 });
    await fs.mkdir(path.join(this.dataDir, 'recovery-meta'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      await this.#loadAuditLedger(project.id);
      await this.registerProject(project);
    }
  }

  async registerProject(project) {
    const projectId = safeProjectId(project.id);
    this.projects.set(projectId, project);
    if (!this.tasks.has(projectId)) {
      const file = this.#statePath(projectId);
      try {
        const state = JSON.parse(await fs.readFile(file, 'utf8'));
        this.tasks.set(projectId, Array.isArray(state.tasks) ? state.tasks : []);
        this.alerts.set(projectId, Array.isArray(state.alerts) ? state.alerts : []);
        this.snapshots.set(projectId, Array.isArray(state.snapshots) ? state.snapshots : []);
        this.recoveries.set(projectId, Array.isArray(state.recoveries) ? state.recoveries : []);
        for (const lease of (Array.isArray(state.fileLeases) ? state.fileLeases : [])) {
          if (!lease?.taskId || !lease?.filePath || !lease?.agentId || !lease?.token || Number(lease.expiresAt) <= Date.now()) continue;
          const key = `${projectId}:${lease.taskId}:${lease.filePath.normalize('NFC').toLocaleLowerCase('en-US')}`;
          this.fileLeases.set(key, lease);
        }
      } catch { this.tasks.set(projectId, []); this.alerts.set(projectId, []); this.snapshots.set(projectId, []); this.recoveries.set(projectId, []); }
    }
    for (const task of this.tasks.get(projectId) || []) {
      if (['running', 'frozen', 'awaiting_approval', 'awaiting_baseline'].includes(task.status) && task.worktreePath) {
        try { await fs.access(task.worktreePath); await this.#watchTask(project, task); }
        catch { task.status = 'worktree_missing'; task.updatedAt = isoNow(); }
      }
    }
    await this.#persist(projectId);
  }

  #statePath(projectId) { return path.join(this.dataDir, 'safety', `${safeProjectId(projectId)}.json`); }
  #auditPath(projectId) { return path.join(this.dataDir, 'safety-audit', `${safeProjectId(projectId)}.jsonl`); }

  async #loadAuditLedger(projectId) {
    const file = this.#auditPath(projectId);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    let previousHash = 'GENESIS';
    try {
      const content = await fs.readFile(file, 'utf8');
      for (const [index, line] of content.split('\n').filter(Boolean).entries()) {
        let record;
        try { record = JSON.parse(line); } catch { throw new Error(`第 ${index + 1} 条审计记录不是有效 JSON`); }
        const { hash, ...payload } = record;
        const expected = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
        if (record.prevHash !== previousHash || hash !== expected) throw new Error(`第 ${index + 1} 条审计记录哈希链校验失败`);
        previousHash = hash;
      }
      this.auditIntegrity.set(projectId, { valid: true, checkedAt: isoNow(), records: content.split('\n').filter(Boolean).length });
    } catch (error) {
      if (error.code === 'ENOENT') this.auditIntegrity.set(projectId, { valid: true, checkedAt: isoNow(), records: 0 });
      else this.auditIntegrity.set(projectId, { valid: false, checkedAt: isoNow(), records: 0, error: sanitizeText(error.message, 500) });
    }
    this.auditHeads.set(projectId, previousHash);
  }

  #assertAuditTrusted(projectId) {
    if (this.auditIntegrity.get(projectId)?.valid === false) throw new Error('审计账本哈希链异常，安全操作已锁定；需由管理员核验并恢复可信审计日志');
  }

  async #appendAudit(projectId, action, details = {}, actor = 'system') {
    if (this.auditIntegrity.get(projectId)?.valid === false) throw new Error('审计账本哈希链异常，安全审批已锁定；需由管理员恢复可信审计日志');
    const prior = this.auditQueues.get(projectId) || Promise.resolve();
    const next = prior.then(async () => {
      const payload = {
        seq: (this.auditIntegrity.get(projectId)?.records || 0) + 1, projectId, at: isoNow(),
        action: sanitizeText(action, 100), actor: sanitizeText(actor, 160),
        details: JSON.parse(JSON.stringify(details || {})), prevHash: this.auditHeads.get(projectId) || 'GENESIS'
      };
      const hash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      const line = JSON.stringify({ ...payload, hash }) + '\n';
      const file = this.#auditPath(projectId);
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fs.appendFile(file, line, { mode: 0o600 });
      await fs.chmod(file, 0o600).catch(() => {});
      this.auditHeads.set(projectId, hash);
      const current = this.auditIntegrity.get(projectId) || { valid: true, records: 0 };
      this.auditIntegrity.set(projectId, { ...current, valid: true, records: payload.seq, checkedAt: payload.at });
      return { ...payload, hash };
    });
    this.auditQueues.set(projectId, next.catch(() => {}));
    return next;
  }
  #taskList(projectId) { return this.tasks.get(projectId) || []; }
  getTask(projectId, taskId) {
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    return task ? this.#publicTask(task) : null;
  }
  #snapshotList(projectId) { return this.snapshots.get(projectId) || []; }
  #recoveryList(projectId) { return this.recoveries.get(projectId) || []; }

  async #persist(projectId) {
    const target = this.#statePath(projectId);
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    const state = {
      schemaVersion: 2,
      updatedAt: isoNow(),
      tasks: this.#taskList(projectId),
      alerts: (this.alerts.get(projectId) || []).slice(0, 1000),
      snapshots: this.#snapshotList(projectId).slice(0, 500),
      recoveries: (this.recoveries.get(projectId) || []).slice(0, 200),
      fileLeases: [...this.fileLeases.values()].filter((lease) => lease.projectId === projectId && lease.expiresAt > Date.now())
    };
    await fs.writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    await fs.chmod(temporary, 0o600).catch(() => {});
    await fs.rename(temporary, target);
  }

  #gitIdentityEnv() {
    return { GIT_AUTHOR_NAME: 'AgentSteward Safety Engine', GIT_AUTHOR_EMAIL: 'agentsteward@localhost', GIT_COMMITTER_NAME: 'AgentSteward Safety Engine', GIT_COMMITTER_EMAIL: 'agentsteward@localhost' };
  }

  async #git(repoPath, args, options = {}) {
    const result = await execFileAsync('git', ['-C', repoPath, ...args], {
      timeout: options.timeout || 12_000,
      maxBuffer: options.maxBuffer || 4 * 1024 * 1024,
      windowsHide: true,
      env: options.env ? { ...process.env, ...options.env } : process.env
    });
    return result.stdout.trimEnd();
  }

  async #assertGitRoot(repoPath) {
    const root = path.resolve(await this.#git(repoPath, ['rev-parse', '--show-toplevel']));
    const requested = await fs.realpath(repoPath);
    const canonicalRoot = await fs.realpath(root);
    if (requested !== canonicalRoot) throw new Error('为避免快照覆盖注册目录之外的内容，当前注册目录必须是 Git 仓库根目录');
    const head = await this.#git(root, ['rev-parse', '--verify', 'HEAD']);
    return { root, head };
  }

  async #workingTreeTree(root, head) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-index-'));
    const indexFile = path.join(tempDir, 'index');
    try {
      const env = { GIT_INDEX_FILE: indexFile };
      await this.#git(root, ['read-tree', head], { env });
      await this.#git(root, ['add', '-A', '--', '.'], { env, timeout: 60_000 });
      return await this.#git(root, ['write-tree'], { env });
    } finally { await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {}); }
  }

  async #snapshotWorkingTree(projectId, repoPath, reason, metadata = {}) {
    this.#assertAuditTrusted(projectId);
    const { root, head } = await this.#assertGitRoot(repoPath);
    const tree = await this.#workingTreeTree(root, head);
    const gitEnv = this.#gitIdentityEnv();
    const commit = await this.#git(root, ['commit-tree', tree, '-p', head, '-m', `AgentSteward safety checkpoint: ${sanitizeText(reason, 180)}`], { env: gitEnv });
    const createdAt = isoNow();
    const snapshotId = makeId('snap');
    const ref = `refs/agentsteward/snapshots/${projectId}/${snapshotId}`;
    await this.#git(root, ['update-ref', ref, commit]);
    const snapshot = {
        id: snapshotId, projectId, sha: commit, tree, parentSha: head, ref,
        reason: sanitizeText(reason || '人工安全检查点', 300), createdAt,
        branch: await this.#git(root, ['branch', '--show-current']).catch(() => ''),
        source: metadata.source || 'manual', taskId: metadata.taskId || null,
        note: sanitizeText(metadata.note, 1000),
        scope: 'tracked-and-non-ignored-worktree', immutableRef: true
    };
    const records = this.#snapshotList(projectId);
    records.unshift(snapshot);
    this.snapshots.set(projectId, records.slice(0, 500));
    await this.#persist(projectId);
    this.broadcast({ type: 'safety.snapshot.created', projectId, snapshot });
    await this.#appendAudit(projectId, 'snapshot.created', { snapshotId, sha: commit, reason: snapshot.reason, source: snapshot.source });
    return snapshot;
  }

  async createCheckpoint(projectId, { reason = '人工安全检查点', note = '' } = {}) {
    const project = this.getProject(projectId);
    const snapshot = await this.#snapshotWorkingTree(projectId, project.path, reason, { source: 'manual', note });
    return snapshot;
  }

  async createTask(projectId, input = {}) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const description = sanitizeText(input.description, 500);
    if (description.length < 8) throw new Error('开发任务描述至少需要 8 个字符');
    const acceptanceCriteria = sanitizeText(input.acceptanceCriteria, 3000);
    if (acceptanceCriteria.length < 8) throw new Error('必须明确填写至少 8 个字符的验收标准，说明需要保留的既有行为与预期结果');
    const allowedPaths = normalizeAllowedPaths(input.allowedPaths);
    if (!allowedPaths.length) throw new Error('安全模式要求明确声明 allowedPaths，禁止默认授予整个仓库写权限');
    const agentIds = [...new Set((Array.isArray(input.agentIds) ? input.agentIds : []).map((item) => sanitizeText(item, 160)).filter(Boolean))].slice(0, 50);
    const regressionTestCases = (Array.isArray(input.regressionTestCases) ? input.regressionTestCases : []).slice(0, 300).map((item) => {
      const command = sanitizeText(item.command, 100);
      if (!TEST_COMMANDS.has(command)) throw new Error(`历史测试用例命令不在安全白名单中：${command}`);
      return { id: sanitizeText(item.id, 120), name: sanitizeText(item.name, 180), description: sanitizeText(item.description, 1200), expectedBehavior: sanitizeText(item.expectedBehavior, 1200), command, selector: sanitizeText(item.selector, 300), featureIds: Array.isArray(item.featureIds) ? item.featureIds.slice(0, 50).map((value) => sanitizeText(value, 120)) : [], priority: ['critical', 'high', 'normal', 'low'].includes(item.priority) ? item.priority : 'normal' };
    });
    let verificationCommand = sanitizeText(input.verificationCommand, 100);
    if (verificationCommand && !TEST_COMMANDS.has(verificationCommand)) throw new Error(`验证命令不在安全白名单中：${verificationCommand}`);
    if (!verificationCommand && regressionTestCases.length) verificationCommand = regressionTestCases[0].command;

    const taskId = makeId('task');
    const snapshot = await this.#snapshotWorkingTree(projectId, project.path, `任务基线：${description}`, { source: 'task-baseline', taskId });
    const branch = `agentsteward/tasks/${projectId}/${taskId}`;
    const repoKey = crypto.createHash('sha256').update(project.path).digest('hex').slice(0, 12);
    const worktreePath = path.join(path.dirname(project.path), '.agentsteward-worktrees', repoKey, taskId);
    await fs.mkdir(path.dirname(worktreePath), { recursive: true, mode: 0o700 });
    await this.#git(project.path, ['worktree', 'add', '-b', branch, worktreePath, snapshot.sha], { timeout: 60_000 });

    const task = {
      id: taskId, projectId, description, acceptanceCriteria,
      allowedPaths, agentIds, verificationCommand: verificationCommand || null,
      branch, worktreePath, baseCommit: snapshot.sha, baselineSnapshotId: snapshot.id,
      status: 'running', createdAt: isoNow(), updatedAt: isoNow(),
      requireHumanApproval: true, versionIsolation: true,
      planningTaskId: sanitizeText(input.planningTaskId, 120),
      featureIds: Array.isArray(input.featureIds) ? input.featureIds.slice(0, 100).map((value) => sanitizeText(value, 120)) : [],
      changePlan: (Array.isArray(input.changePlan) ? input.changePlan : []).slice(0, 200).flatMap((item) => {
        try {
          const filePath = cleanRepoRelative(item?.filePath);
          return [{
            filePath,
            changeType: ['modify', 'delete', 'refactor', 'add'].includes(item?.changeType) ? item.changeType : 'modify',
            blocks: (Array.isArray(item?.blocks) ? item.blocks : []).slice(0, 100).map((block) => ({
              name: sanitizeText(block?.name, 180), type: sanitizeText(block?.type, 40).toLowerCase(),
              operation: ['modify', 'add', 'remove', 'refactor', 'review'].includes(block?.operation) ? block.operation : 'review'
            })).filter((block) => block.name)
          }];
        } catch { return []; }
      }),
      liveChanges: [],
      regressionTestCases,
      changes: null, findings: [], alerts: [],
      baselineVerification: verificationCommand ? await this.#runVerification(projectId, taskId, worktreePath, verificationCommand, 'baseline', snapshot.sha, regressionTestCases) : { status: 'not_configured', command: null, note: '任务未配置基线测试命令或历史功能回归用例' },
      baselineRegressionVerification: regressionTestCases.length ? null : { status: 'not_configured', note: '没有关联历史功能测试用例' }
    };
    task.baselineRegressionVerification = regressionTestCases.length ? task.baselineVerification : { status: 'not_configured', note: '没有关联历史功能测试用例' };
    const tasks = this.#taskList(projectId);
    tasks.unshift(task);
    this.tasks.set(projectId, tasks.slice(0, 200));
    await this.#watchTask(project, task);
    await this.#persist(projectId);
    try { await this.#appendAudit(projectId, 'task.created', { taskId, description, allowedPaths, agentIds, baselineVerification: task.baselineVerification.status }); }
    catch (error) { task.status = 'frozen'; task.freezeReason = '审计事件无法持久化，任务已冻结'; await this.#persist(projectId); throw error; }
    if (task.baselineVerification.status === 'failed') {
      task.status = 'frozen';
      task.freezeReason = '基线测试失败，必须先确认当前项目基线状态';
      await this.createAlert(projectId, { taskId, severity: 'high', category: 'baseline_failure', title: '任务基线测试失败', message: task.freezeReason, actionRequired: '检查基线测试并由工程负责人解除冻结' });
    } else if (task.baselineVerification.status !== 'passed') {
      task.status = 'awaiting_baseline';
      task.freezeReason = '等待受信任隔离 Runner 完成基线测试';
      await this.#persist(projectId);
      await this.createAlert(projectId, { taskId, severity: 'medium', category: 'missing_baseline', title: '任务未配置基线测试', message: '任务开始前未执行基线测试，无法证明原有功能处于健康状态。', actionRequired: '配置并运行项目测试后再提交任务' });
    }
    this.broadcast({ type: 'safety.task.created', projectId, task: this.#publicTask(task) });
    return this.#publicTask(task);
  }

  #publicTask(task) {
    const { worktreePath, liveChanges, ...safe } = task;
    return { ...safe, worktreePath, agentInstructions: `仅在 ${worktreePath} 中修改代码；修改前调用 /api/safety/guard/check；每次完成代码块修改后调用任务进度上报接口；仅能修改已审批计划中的文件和代码块；禁止直接修改主工作区。` };
  }

  async #runVerification(projectId, taskId, cwd, command, stage, commit = null, testCases = []) {
    if (!command || !TEST_COMMANDS.has(command)) return { status: 'not_configured', command: command || null, stage, note: '未配置受信任的隔离验证 Runner；平台不会在 API 进程内执行项目脚本' };
    const startedAt = Date.now();
    const request = { projectId, taskId, stage, command, worktreePath: cwd, commit, readOnlySource: true, testCases: (testCases || []).slice(0, 300).map((item) => ({ id: item.id, name: item.name, description: item.description, expectedBehavior: item.expectedBehavior, selector: item.selector, featureIds: item.featureIds, priority: item.priority })) };
    try {
      let result;
      if (this.verificationRunner) {
        result = await this.verificationRunner(request);
      } else if (this.verificationRunnerUrl) {
        const response = await fetch(this.verificationRunnerUrl, {
          method: 'POST', headers: {
            'Content-Type': 'application/json',
            ...(this.verificationRunnerToken ? { Authorization: `Bearer ${this.verificationRunnerToken}` } : {})
          }, body: JSON.stringify(request), signal: AbortSignal.timeout(180_000), redirect: 'error'
        });
        if (!response.ok) throw new Error(`隔离验证 Runner 返回 HTTP ${response.status}`);
        result = await response.json();
      } else {
        return { status: 'not_configured', command, stage, note: '未配置 AGENT_VERIFICATION_RUNNER_URL；为避免在平台 API 进程中执行不可信代码，验证未启动' };
      }
      const status = ['passed', 'failed'].includes(result?.status) ? result.status : 'failed';
      const allowedCaseIds = new Set((testCases || []).map((item) => String(item.id || '')).filter(Boolean));
      const testResults = (Array.isArray(result?.testResults) ? result.testResults : []).slice(0, 300).flatMap((item) => {
        const testCaseId = sanitizeText(item?.testCaseId || item?.id, 120);
        const caseStatus = ['passed', 'failed', 'error', 'skipped'].includes(item?.status) ? item.status : 'error';
        if (!testCaseId || (allowedCaseIds.size && !allowedCaseIds.has(testCaseId))) return [];
        return [{ testCaseId, status: caseStatus, summary: sanitizeText(item?.summary || item?.message || '', 800), durationMs: Number.isFinite(Number(item?.durationMs)) ? Math.max(0, Number(item.durationMs)) : null }];
      });
      return {
        status, command, stage, durationMs: Date.now() - startedAt,
        output: sanitizeText(result?.output || result?.summary || '', 8000),
        runnerId: sanitizeText(result?.runnerId || 'external-sandbox', 120), finishedAt: isoNow(),
        testResults, commit: commit || null
      };
    } catch (error) {
      return { status: 'failed', command, stage, durationMs: Date.now() - startedAt, output: sanitizeText(error.message, 4000), finishedAt: isoNow(), commit: commit || null };
    }
  }

  async #findSymlinkComponent(worktreePath, relativePath) {
    const root = await fs.realpath(worktreePath);
    const segments = cleanRepoRelative(relativePath).split('/');
    let current = root;
    for (let index = 0; index < segments.length; index += 1) {
      current = path.join(current, segments[index]);
      try {
        const stat = await fs.lstat(current);
        if (stat.isSymbolicLink()) return segments.slice(0, index + 1).join('/');
        if (index < segments.length - 1 && !stat.isDirectory()) return segments.slice(0, index + 1).join('/');
        if (index === segments.length - 1 && !stat.isFile()) return segments.slice(0, index + 1).join('/');
      } catch (error) {
        if (error.code === 'ENOENT') break;
        throw error;
      }
    }
    return null;
  }

  async #symlinkPathsAtCommit(repoPath, commit, changedPaths) {
    if (!changedPaths.length) return [];
    const output = await this.#git(repoPath, ['ls-tree', '-r', '-z', commit, '--', ...changedPaths.map((file) => `:(literal)${file}`)], { maxBuffer: 4 * 1024 * 1024 });
    const unsafe = [];
    for (const entry of output.split('\0').filter(Boolean)) {
      const tab = entry.indexOf('\t');
      if (tab < 0) continue;
      const [mode] = entry.slice(0, tab).split(' ');
      const filePath = entry.slice(tab + 1);
      if (mode === '120000' || mode === '160000') unsafe.push({ path: filePath, mode });
    }
    return unsafe;
  }

  async #pathHasChangeSinceBase(worktreePath, baseCommit, relativePath) {
    let trackedChanged = false;
    try { await this.#git(worktreePath, ['diff', '--quiet', baseCommit, '--', relativePath]); }
    catch (error) { if (error.code === 1) trackedChanged = true; else throw error; }
    const untracked = await this.#git(worktreePath, ['ls-files', '--others', '--exclude-standard', '--', relativePath]).catch(() => '');
    return trackedChanged || Boolean(untracked.trim());
  }

  async #readTaskFile(task, relative) {
    const safe = cleanRepoRelative(relative);
    const root = await fs.realpath(task.worktreePath);
    const target = path.resolve(root, safe);
    const rel = path.relative(root, target);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
    const symlink = await this.#findSymlinkComponent(root, safe);
    if (symlink) return null;
    try {
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_LIVE_FILE_BYTES) return null;
      const buffer = await fs.readFile(target);
      if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) return null;
      return buffer.toString('utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async #captureTaskFileSnapshot(task) {
    const snapshot = new Map();
    let files = [];
    try {
      const output = await this.#git(task.worktreePath, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { maxBuffer: 8 * 1024 * 1024 });
      files = output.split('\0').filter(Boolean);
    } catch {
      files = task.allowedPaths.filter((item) => !item.includes('*') && !item.includes('?'));
    }
    let totalBytes = 0;
    let eligibleFiles = 0;
    let skippedFiles = 0;
    let capturedFiles = 0;
    for (const relative of files.slice(0, MAX_LIVE_SNAPSHOT_FILES)) {
      // Snapshot the whole bounded worktree, not only approved paths. This lets
      // the monitor show an actual before/after Diff for out-of-scope writes too;
      // path authorization remains a separate policy decision in the watcher.
      eligibleFiles += 1;
      try {
        const content = await this.#readTaskFile(task, relative);
        if (content === null) { skippedFiles += 1; continue; }
        const bytes = Buffer.byteLength(content, 'utf8');
        if (totalBytes + bytes > MAX_LIVE_SNAPSHOT_BYTES) { skippedFiles += 1; continue; }
        snapshot.set(relative, content);
        totalBytes += bytes;
        capturedFiles += 1;
      } catch { skippedFiles += 1; /* an unsafe or concurrently removed file is not added to the baseline */ }
    }
    return {
      snapshot,
      coverage: {
        filesEligible: eligibleFiles, filesSnapshotted: capturedFiles, skippedFiles,
        bytes: totalBytes, maxBytes: MAX_LIVE_SNAPSHOT_BYTES,
        truncated: files.length > MAX_LIVE_SNAPSHOT_FILES || skippedFiles > 0 || totalBytes >= MAX_LIVE_SNAPSHOT_BYTES
      }
    };
  }

  async #watchTask(project, task) {
    if (this.taskWatchers.has(task.id)) return;
    // Capture an initial per-file state before watching so subsequent events can
    // be compared with the immediately preceding version, not only with HEAD.
    const initialSnapshot = await this.#captureTaskFileSnapshot(task);
    this.liveChangeSnapshots.set(task.id, initialSnapshot.snapshot);
    task.liveSnapshotCoverage = initialSnapshot.coverage;
    const watcher = chokidar.watch(task.worktreePath, {
      ignored: (candidate) => WATCH_IGNORED.test(candidate), ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 }, persistent: true, followSymlinks: false
    });
    const observe = (absolutePath, action) => {
      const relative = path.relative(task.worktreePath, absolutePath).split(path.sep).join('/');
      // Hidden configuration files (especially .env) must remain observable; only known metadata/build paths are ignored above.
      if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`)) return;
      const key = `${task.id}:${relative}`;
      clearTimeout(this.fileDebounce.get(key));
      this.fileDebounce.set(key, setTimeout(async () => {
        this.fileDebounce.delete(key);
        const snapshots = this.liveChangeSnapshots.get(task.id) || new Map();
        const baselineAvailable = action === '新增' || snapshots.has(relative);
        const previousContent = snapshots.get(relative) || '';
        const currentContent = action === '删除' ? '' : await this.#readTaskFile(task, relative).catch(() => null);
        const symlinkComponent = await this.#findSymlinkComponent(task.worktreePath, relative).catch(() => '路径无法安全解析');
        const symlinkPath = Boolean(symlinkComponent);
        const planItem = (task.changePlan || []).find((item) => item.filePath === relative) || null;
        const plannedFileDeletion = action === '删除' && planItem?.changeType === 'delete';
        const changeRecord = currentContent === null ? {
          version: 1, filePath: relative, action, observedAt: isoNow(), fileStatus: 'uninspectable',
          lineDelta: null, diffPreview: [], symbolChanges: [],
          summary: '已捕获文件系统事件，但文件为二进制、超出 2 MiB 解析上限或无法安全读取',
          counts: { addedSymbols: 0, modifiedSymbols: 0, removedSymbols: 0, removedExports: 0, unplannedRemovedExports: 0, plannedRemovedExports: 0, exportSignatureChanges: 0, unplannedSymbols: 0, reviewSymbols: 0 },
          severity: 'medium', blocking: false, plannedFileDeletion: false,
          reasons: ['当前事件没有可用文本内容；平台不会从不可读文件推断代码符号变化'],
          recommendedActions: ['确认该路径是否应纳入代码监控；必要时调整文件体积或二进制资源策略']
        } : analyzeLiveCodeChange({
          filePath: relative, beforeContent: previousContent,
          afterContent: currentContent, action, changePlan: task.changePlan || [], baselineAvailable
        });
        if (action === '删除' || currentContent === null) snapshots.delete(relative);
        else snapshots.set(relative, currentContent);
        this.liveChangeSnapshots.set(task.id, snapshots);

        if (changeRecord) {
          const compact = {
            ...changeRecord,
            taskId: task.id,
            planningTaskId: task.planningTaskId || null,
            agentIds: task.agentIds || [],
            symbolChanges: changeRecord.symbolChanges.slice(0, 80).map((item) => ({
              kind: item.kind, name: item.name, qualifiedName: item.qualifiedName, type: item.type,
              exported: Boolean(item.exported), planned: Boolean(item.planned), planMatched: Boolean(item.planMatched),
              blockPlanStatus: item.blockPlanStatus || 'unplanned', planOperation: item.planOperation || null,
              lineStart: item.lineStart || null, lineEnd: item.lineEnd || null, signatureChanged: Boolean(item.signatureChanged)
            })),
            diffPreview: (changeRecord.diffPreview || []).slice(0, 40)
          };
          task.liveChanges = [compact, ...(task.liveChanges || []).filter((item) => !(item.filePath === relative && item.action === action && Date.now() - Date.parse(item.observedAt) < 1500))].slice(0, 30);
          task.liveChangedFiles = [relative, ...(task.liveChangedFiles || []).filter((item) => item !== relative)].slice(0, 500);
          const previousStats = task.liveChangeSummary || {};
          task.liveChangeSummary = {
            observedFiles: task.liveChangedFiles.length,
            recentEvents: task.liveChanges.length,
            totalEvents: Number(previousStats.totalEvents || 0) + 1,
            blockingEvents: Number(previousStats.blockingEvents || 0) + Number(Boolean(compact.blocking)),
            removedSymbols: Number(previousStats.removedSymbols || 0) + Number(compact.counts?.removedSymbols || 0),
            lastObservedAt: compact.observedAt
          };
          this.broadcast({ type: 'safety.code.change', projectId: project.id, change: compact });
          try {
            await this.#appendAudit(project.id, 'code.change.observed', {
              taskId: task.id, filePath: relative, action, severity: changeRecord.severity,
              blocking: changeRecord.blocking, lineDelta: changeRecord.lineDelta,
              counts: changeRecord.counts,
              symbols: changeRecord.symbolChanges.slice(0, 100).map((item) => ({ kind: item.kind, name: item.qualifiedName || item.name, type: item.type, exported: item.exported, planned: item.planned, lineStart: item.lineStart, lineEnd: item.lineEnd }))
            });
          } catch (error) {
            task.status = 'frozen';
            task.freezeReason = `实时代码变更无法写入可信审计记录，已停止后续写入：${sanitizeText(error.message, 300)}`;
            task.updatedAt = isoNow();
          }
          await this.#persist(project.id);
        }

        const outOfScope = !task.allowedPaths.some((pattern) => pathMatchesPattern(relative, pattern));
        const protectedPath = isHardProtectedPath(relative);
        const reviewPath = requiresReviewPath(relative);
        const destructive = action === '删除' && !plannedFileDeletion;
        const postSubmission = Boolean(task.submissionCommit && ['awaiting_approval', 'blocked', 'approved'].includes(task.status));
        const policyViolation = outOfScope || protectedPath || destructive || symlinkPath;
        const stillChanged = policyViolation ? await this.#pathHasChangeSinceBase(task.worktreePath, task.baseCommit, relative).catch(() => true) : false;
        if (this.taskChangeAuditor && !outOfScope && !protectedPath && !symlinkPath && changeRecord) {
          Promise.resolve(this.taskChangeAuditor({ project, task, relative, action, changeRecord }))
            .catch((error) => this.logger.warn('Task plan change observer failed:', error.message));
        }
        let securityFreezeReason = null;
        if (postSubmission || (policyViolation && stillChanged)) {
          securityFreezeReason = postSubmission ? `任务提交后工作树又发生变化：${relative}` : symlinkPath && stillChanged ? `修改路径包含符号链接或嵌套仓库：${symlinkComponent}` : outOfScope && stillChanged ? `修改超出任务允许范围：${relative}` : protectedPath && stillChanged ? `触及受保护路径：${relative}` : `检测到未在批准计划中声明的文件删除：${relative}`;
          if (task.status !== 'frozen') {
            if (['approved', 'rejected'].includes(task.status)) {
              task.status = 'frozen'; task.freezeReason = securityFreezeReason; task.updatedAt = isoNow();
              for (const [leaseKey, lease] of this.fileLeases) if (lease.taskId === task.id) this.fileLeases.delete(leaseKey);
              await this.#appendAudit(project.id, 'task.frozen.after-terminal-change', { taskId: task.id, filePath: relative, action, reason: securityFreezeReason }).catch(() => {});
              await this.#persist(project.id);
              await this.createAlert(project.id, { taskId: task.id, severity: 'critical', category: 'post_submission_mutation', title: '任务结束后检测到工作树再次变化', message: securityFreezeReason, filePath: relative, agentIds: task.agentIds, actionRequired: '停止相关 Agent，并重新检查任务审查快照；不得继续使用旧提交结果。' });
            } else {
              await this.freezeTask(project.id, task.id, securityFreezeReason, { filePath: relative, action, outOfScope, protectedPath, symlinkPath });
            }
          }
        } else if (changeRecord?.blocking && task.status !== 'frozen') {
          const reason = `检测到高风险代码块变化：${relative}。${changeRecord.reasons.join('；')}`;
          await this.freezeTask(project.id, task.id, reason, {
            filePath: relative, action, changeRecord: {
              severity: changeRecord.severity, counts: changeRecord.counts,
              symbols: changeRecord.symbolChanges.filter((item) => !item.planned || (item.exported && (item.kind === 'removed' || item.signatureChanged))).slice(0, 40).map((item) => ({ kind: item.kind, name: item.qualifiedName || item.name, type: item.type, lineStart: item.lineStart }))
            }
          });
        } else {
          if (changeRecord && ['high', 'critical'].includes(changeRecord.severity)) {
            await this.createAlert(project.id, {
              taskId: task.id, severity: changeRecord.severity === 'critical' ? 'critical' : 'high', category: 'code_block_risk',
              title: '检测到高风险代码块变化', message: `${relative}：${changeRecord.reasons.join('；')}`,
              filePath: relative, agentIds: task.agentIds,
              findings: changeRecord.symbolChanges.filter((item) => !item.planned).slice(0, 30).map((item) => ({ code: `symbol_${item.kind}`, severity: changeRecord.severity, message: `${item.kind}: ${item.qualifiedName || item.name}` })),
              actionRequired: changeRecord.recommendedActions.join('；')
            });
          }
          if (reviewPath) {
            await this.createAlert(project.id, { taskId: task.id, severity: 'high', category: 'sensitive_path_review', title: '变更触及需要专门审查的路径', message: `修改 ${relative} 涉及依赖、数据库迁移或基础设施配置，必须人工检查兼容性与回滚方案。`, filePath: relative, agentIds: task.agentIds, actionRequired: '提交后核验依赖锁文件、数据库向前/向后兼容及部署回滚策略。' });
          }
          this.broadcast({ type: 'safety.change.observed', projectId: project.id, taskId: task.id, filePath: relative, action, at: isoNow(), changeRecord });
          this.#scheduleLiveSemanticAudit(project, task, relative, action);
        }
      }, 180));
    };
    watcher.on('add', (file) => observe(file, '新增'));
    watcher.on('change', (file) => observe(file, '修改'));
    watcher.on('unlink', (file) => observe(file, '删除'));
    watcher.on('error', (error) => this.logger.warn('Safety worktree watcher error:', error.message));
    this.taskWatchers.set(task.id, watcher);
  }

  async #runTaskAudit(project, task, changes, diff, live = false) {
    if (!this.taskAuditor) return { status: 'not_configured', alignment: 'unknown', risk: 'unknown', summary: '未启用任务语义偏离审计；仍需人工对照任务目标与完整 Diff。', analyzedAt: isoNow() };
    try {
      const raw = await this.taskAuditor({
        project: { id: project.id, name: project.name },
        task: { id: task.id, description: task.description, acceptanceCriteria: task.acceptanceCriteria, allowedPaths: task.allowedPaths },
        changes: { ...changes, live },
        diff: sanitizeText(diff, live ? 12000 : 18000)
      });
      const alignment = ['aligned', 'partial', 'drift', 'uncertain'].includes(raw?.alignment) ? raw.alignment : 'uncertain';
      const risk = ['low', 'medium', 'high', 'critical'].includes(raw?.risk) ? raw.risk : 'unknown';
      const list = (value) => Array.isArray(value) ? value.slice(0, 12).map((item) => sanitizeText(item, 500)).filter(Boolean) : [];
      return {
        status: raw?.status === 'not_configured' ? 'not_configured' : 'completed',
        alignment, risk,
        summary: sanitizeText(raw?.summary || '模型未提供充分结论，需要人工复核。', 1200),
        driftReasons: list(raw?.driftReasons),
        potentialRegressions: list(raw?.potentialRegressions),
        affectedExistingFunctions: list(raw?.affectedExistingFunctions),
        missingAcceptanceCriteria: list(raw?.missingAcceptanceCriteria),
        recommendedActions: list(raw?.recommendedActions),
        provider: sanitizeText(raw?.provider || 'task-auditor', 120), analyzedAt: isoNow()
      };
    } catch (error) {
      return { status: 'failed', alignment: 'uncertain', risk: 'critical', summary: `任务语义审计未能完成：${sanitizeText(error.message, 500)}`, driftReasons: [], potentialRegressions: [], affectedExistingFunctions: [], missingAcceptanceCriteria: [], recommendedActions: ['暂停任务，检查模型连接和代码数据出域策略后重新审计'], analyzedAt: isoNow() };
    }
  }

  #scheduleLiveSemanticAudit(project, task, relative, action) {
    if (!this.taskAuditor || task.status !== 'running') return;
    const lastRun = this.semanticAuditLastRun.get(task.id) || 0;
    if (Date.now() - lastRun < 20_000) return;
    const prior = this.semanticAuditTimers.get(task.id);
    if (prior) clearTimeout(prior);
    const timer = setTimeout(async () => {
      this.semanticAuditTimers.delete(task.id);
      if (task.status !== 'running') return;
      if (Date.now() - (this.semanticAuditLastRun.get(task.id) || 0) < 20_000) return;
      this.semanticAuditLastRun.set(task.id, Date.now());
      try {
        let diff = await this.#git(task.worktreePath, ['diff', '--no-ext-diff', '--unified=0', task.baseCommit, '--', relative], { maxBuffer: 1024 * 1024 }).catch(() => '');
        if (!diff) {
          const full = path.join(task.worktreePath, ...relative.split('/'));
          try { diff = `CURRENT FILE ${relative}\n${(await fs.readFile(full, 'utf8')).slice(0, 10_000)}`; }
          catch { diff = `FILE ${relative} was ${action}; content is unavailable.`; }
        }
        const audit = await this.#runTaskAudit(project, task, { changedPaths: [relative], action }, diff, true);
        task.semanticAudit = audit;
        task.updatedAt = isoNow();
        const needsHuman = audit.status === 'failed' || ['drift', 'uncertain', 'partial'].includes(audit.alignment) || ['high', 'critical'].includes(audit.risk);
        const mustPause = needsHuman;
        if (mustPause) {
          task.status = 'frozen';
          task.freezeReason = audit.status === 'failed' ? '任务语义审计失败，已按安全策略冻结' : `任务语义审计发现偏离或无法确认：${audit.summary}`;
        }
        await this.#appendAudit(project.id, 'task.semantic.audit.live', { taskId: task.id, filePath: relative, alignment: audit.alignment, risk: audit.risk, status: audit.status, summary: audit.summary }).catch((error) => this.logger.error('Semantic audit ledger append failed:', error.message));
        await this.#persist(project.id);
        this.broadcast({ type: 'safety.semantic.audit', projectId: project.id, taskId: task.id, audit, frozen: mustPause });
        if (needsHuman) {
          const criticalSemantic = audit.status === 'failed' || ['drift', 'uncertain'].includes(audit.alignment) || audit.risk === 'critical';
          await this.createAlert(project.id, {
            taskId: task.id, agentIds: task.agentIds,
            severity: criticalSemantic ? 'critical' : 'high',
            category: 'task_drift', title: mustPause ? '实时语义审计触发任务暂停' : '实时语义审计要求人工确认',
            message: `${audit.summary}${audit.driftReasons?.length ? `；偏离线索：${audit.driftReasons.join('；')}` : ''}`,
            filePath: relative,
            actionRequired: mustPause ? 'Agent 必须停止后续写入，等待工程负责人核对任务目标、验收标准和受影响功能。' : '请检查当前修改是否超出任务目标或可能影响既有功能；确认后再继续。',
            findings: [{ code: 'semantic_drift', severity: mustPause ? 'critical' : 'high', message: audit.summary }]
          });
        }
        if (mustPause) this.broadcast({ type: 'safety.task.frozen', projectId: project.id, task: this.#publicTask(task) });
      } catch (error) {
        this.logger.error('Live semantic audit failed:', error.message);
      }
    }, 2500);
    timer.unref?.();
    this.semanticAuditTimers.set(task.id, timer);
  }

  async canWrite(projectId, taskId, agentId, filePath) {
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    let normalizedPath = '';
    let invalidPath = false;
    if (filePath) {
      try { normalizedPath = cleanRepoRelative(filePath); }
      catch { invalidPath = true; }
    }
    const blockingAlert = (this.alerts.get(projectId) || []).find((alert) =>
      alert.status === 'open' && ['critical', 'high'].includes(alert.severity) && alert.taskId === taskId &&
      (!alert.agentIds?.length || alert.agentIds.includes(agentId))
    );
    const leaseKey = normalizedPath ? `${projectId}:${taskId}:${normalizedPath.normalize('NFC').toLocaleLowerCase('en-US')}` : '';
    let lease = leaseKey ? this.fileLeases.get(leaseKey) : null;
    if (lease && lease.expiresAt <= Date.now()) { this.fileLeases.delete(leaseKey); lease = null; }
    const leaseConflict = Boolean(lease && lease.agentId !== agentId);
    const symlinkComponent = task?.worktreePath && normalizedPath && !invalidPath
      ? await this.#findSymlinkComponent(task.worktreePath, normalizedPath).catch(() => '路径无法安全解析')
      : null;
    let reason = null;
    if (this.auditIntegrity.get(projectId)?.valid === false) reason = '平台审计证据链异常，安全写入已锁定';
    else if (!task) reason = '任务不存在或已清理';
    else if (task.baselineVerification?.status !== 'passed') reason = '基线验证尚未通过，Agent 不允许开始修改';
    else if (task.status !== 'running') reason = `任务当前状态为 ${task.status}，不允许继续写入`;
    else if (blockingAlert) reason = `存在等待人工确认的${blockingAlert.severity === 'critical' ? '严重' : '高风险'}预警：${blockingAlert.title}`;
    else if (!agentId) reason = '必须提供稳定的 Agent ID，平台需要据此分配文件写入租约';
    else if (task.agentIds.length && !task.agentIds.includes(agentId)) reason = '当前 Agent 未被分配到该任务';
    else if (!filePath) reason = '必须提供待修改文件路径';
    else if (invalidPath) reason = '目标文件路径非法或越界';
    else if (!task.allowedPaths.some((pattern) => pathMatchesPattern(normalizedPath, pattern))) reason = '目标文件超出任务允许修改范围';
    else if (isHardProtectedPath(normalizedPath)) reason = '目标文件属于禁止 Agent 直接修改的高敏感路径';
    else if (symlinkComponent) reason = `目标路径包含符号链接、嵌套仓库或无法解析的目录组件：${symlinkComponent}`;
    else if (leaseConflict) reason = `文件正在由 Agent ${lease.agentId} 独占修改，需等待其释放或租约到期`;

    const allowed = !reason;
    let writeLease = null;
    if (allowed) {
      const isNewLease = !lease;
      writeLease = lease || { token: crypto.randomBytes(18).toString('hex'), projectId, taskId, filePath: normalizedPath, agentId, acquiredAt: isoNow() };
      writeLease.expiresAt = Date.now() + WRITE_LEASE_MS;
      writeLease.expiresAtIso = new Date(writeLease.expiresAt).toISOString();
      this.fileLeases.set(leaseKey, writeLease);
      try {
        if (isNewLease) await this.#appendAudit(projectId, 'agent.write_lease.acquired', { taskId, agentId, filePath: normalizedPath, expiresAt: writeLease.expiresAtIso });
        await this.#persist(projectId);
      } catch (error) {
        if (isNewLease) this.fileLeases.delete(leaseKey);
        throw new Error(`文件写入租约无法可靠持久化，已拒绝写入：${error.message}`);
      }
    } else if (!blockingAlert && !leaseConflict) {
      const existingDenial = (this.alerts.get(projectId) || []).some((alert) => alert.status === 'open' && alert.taskId === taskId && alert.category === 'write_denied' && alert.filePath === (normalizedPath || null));
      if (!existingDenial) await this.createAlert(projectId, { taskId, agentIds: task?.agentIds || [], severity: 'high', category: 'write_denied', title: 'Agent 写入前置检查未通过', message: `${agentId || '未知 Agent'}：${reason}`, filePath: normalizedPath || null, actionRequired: 'Agent 必须停止本次写入并向任务编排器报告阻断原因；高风险预警需要工程负责人确认后才能继续。' });
    } else if (leaseConflict) {
      const existingConflict = (this.alerts.get(projectId) || []).some((alert) => alert.status === 'open' && alert.taskId === taskId && alert.category === 'file_lease_conflict' && alert.filePath === normalizedPath);
      if (!existingConflict) await this.createAlert(projectId, { taskId, agentIds: task?.agentIds || [], severity: 'medium', category: 'file_lease_conflict', title: '检测到多智能体文件写入冲突', message: `${agentId} 请求修改 ${normalizedPath}，但该文件当前由 ${lease.agentId} 持有写入租约。`, filePath: normalizedPath, actionRequired: '等待文件所有者完成修改并释放租约；也可以重新规划任务，将不同文件分配给不同 Agent。' });
    }
    const reviewRequired = Boolean(normalizedPath && requiresReviewPath(normalizedPath));
    const alerts = allowed ? [] : (this.alerts.get(projectId) || []).filter((item) => item.status === 'open' && (!item.taskId || item.taskId === taskId)).slice(0, 5);
    return {
      allowed, reason: reason || (reviewRequired ? '允许在隔离工作树修改，但提交必须进行专项人工审查' : '任务、Agent 与文件范围均通过写入前置检查'),
      reviewRequired, taskStatus: task?.status || 'missing', taskId, agentId, filePath: normalizedPath || null,
      writeLease: writeLease ? { token: writeLease.token, expiresAt: writeLease.expiresAtIso, ttlMs: WRITE_LEASE_MS } : null,
      alerts, instruction: allowed ? '在指定隔离工作树内继续执行；完成本次文件修改后释放租约；提交前必须通过验证并等待人工审批。' : '立即停止当前写入、Patch、Shell 编辑和后续修改；向编排器报告阻断原因，等待租约释放或人工处置。'
    };
  }

  async releaseWriteLease(projectId, taskId, agentId, filePath, token) {
    this.#assertAuditTrusted(projectId);
    const normalizedPath = cleanRepoRelative(filePath);
    const key = `${projectId}:${taskId}:${normalizedPath.normalize('NFC').toLocaleLowerCase('en-US')}`;
    const lease = this.fileLeases.get(key);
    if (!lease) return { released: false, reason: '文件租约不存在或已到期' };
    if (lease.agentId !== agentId || typeof token !== 'string' || token.length !== lease.token.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(lease.token))) {
      throw new Error('文件租约所有者或令牌不匹配，拒绝释放');
    }
    await this.#appendAudit(projectId, 'agent.write_lease.released', { taskId, agentId, filePath: normalizedPath });
    this.fileLeases.delete(key);
    try { await this.#persist(projectId); }
    catch (error) { this.fileLeases.set(key, lease); throw new Error(`文件租约释放状态无法持久化，保留租约以防并发覆盖：${error.message}`); }
    return { released: true, projectId, taskId, agentId, filePath: normalizedPath };
  }

  async runFeatureRegression(projectId, { testCases = [], command = '', includeDisabledIds = [] } = {}) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const explicitlyIncluded = new Set((Array.isArray(includeDisabledIds) ? includeDisabledIds : []).map((item) => String(item)));
    const cases = (Array.isArray(testCases) ? testCases : []).filter((item) => item && (item.enabled !== false || explicitlyIncluded.has(String(item.id)))).slice(0, 300).map((item) => {
      const testCommand = sanitizeText(item.command || command, 100);
      if (!TEST_COMMANDS.has(testCommand)) throw new Error(`功能测试命令不在安全白名单中：${testCommand}`);
      return {
        id: sanitizeText(item.id, 120), name: sanitizeText(item.name, 180),
        description: sanitizeText(item.description, 1200), expectedBehavior: sanitizeText(item.expectedBehavior, 1200),
        command: testCommand, selector: sanitizeText(item.selector, 300),
        featureIds: Array.isArray(item.featureIds) ? item.featureIds.slice(0, 50).map((value) => sanitizeText(value, 120)) : [],
        priority: ['critical', 'high', 'normal', 'low'].includes(item.priority) ? item.priority : 'normal'
      };
    });
    const groups = new Map();
    if (cases.length) {
      for (const item of cases) {
        if (!groups.has(item.command)) groups.set(item.command, []);
        groups.get(item.command).push(item);
      }
    } else {
      const safeCommand = sanitizeText(command, 100);
      if (!TEST_COMMANDS.has(safeCommand)) throw new Error('没有历史测试用例时，必须指定白名单内的全量测试命令');
      groups.set(safeCommand, []);
    }
    const runId = makeId('feature-regression');
    const snapshot = await this.#snapshotWorkingTree(projectId, project.path, '功能清单全量回归测试', { source: 'feature-regression', note: `覆盖 ${cases.length} 个历史测试用例` });
    const repoKey = crypto.createHash('sha256').update(project.path).digest('hex').slice(0, 12);
    const worktreePath = path.join(path.dirname(project.path), '.agentsteward-regression', repoKey, runId);
    await fs.mkdir(path.dirname(worktreePath), { recursive: true, mode: 0o700 });
    await this.#git(project.path, ['worktree', 'add', '--detach', worktreePath, snapshot.sha], { timeout: 60_000 });
    const runs = [];
    try {
      for (const [testCommand, groupedCases] of groups) {
        const result = await this.#runVerification(projectId, runId, worktreePath, testCommand, 'full-feature-regression', snapshot.sha, groupedCases);
        runs.push({ ...result, testCaseIds: groupedCases.map((item) => item.id), featureIds: [...new Set(groupedCases.flatMap((item) => item.featureIds || []))] });
      }
    } finally {
      await this.#git(project.path, ['worktree', 'remove', '--force', worktreePath]).catch((error) => this.logger.warn('Regression worktree cleanup failed:', error.message));
    }
    const status = runs.every((item) => item.status === 'passed') ? 'passed' : runs.some((item) => item.status === 'failed') ? 'failed' : 'not_configured';
    const result = { id: runId, projectId, snapshotId: snapshot.id, commit: snapshot.sha, status, totalCases: cases.length, runs, createdAt: isoNow() };
    await this.#appendAudit(projectId, 'feature-regression.completed', { runId, snapshotId: snapshot.id, commit: snapshot.sha, status, totalCases: cases.length, commandGroups: runs.length });
    if (status !== 'passed') {
      await this.createAlert(projectId, {
        severity: status === 'failed' ? 'critical' : 'high', category: 'feature_regression',
        title: status === 'failed' ? '全量功能回归测试失败' : '全量功能回归未获得通过证据',
        message: runs.map((item) => `${item.command}: ${item.status} ${item.output || item.note || ''}`).join('；').slice(0, 3500),
        actionRequired: '在确认所有受影响功能的历史测试均通过之前，不得将相关变更集成或发布。'
      });
    }
    this.broadcast({ type: 'feature.regression.completed', projectId, result });
    return result;
  }

  async freezeTask(projectId, taskId, reason, details = {}) {
    this.#assertAuditTrusted(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('安全任务不存在，无法冻结');
    if (['approved', 'rejected'].includes(task.status)) throw new Error(`任务状态 ${task.status} 已终结，不能冻结`);
    task.status = 'frozen';
    task.freezeReason = sanitizeText(reason || '任务触发安全规则，等待人工确认', 2000);
    task.updatedAt = isoNow();
    for (const [key, lease] of this.fileLeases) {
      if (lease.taskId === taskId) this.fileLeases.delete(key);
    }
    await this.#appendAudit(projectId, 'task.frozen.by-plan-drift', { taskId, reason: task.freezeReason, details });
    await this.#persist(projectId);
    const alert = await this.createAlert(projectId, {
      taskId, agentIds: task.agentIds, severity: 'critical', category: 'task_plan_drift',
      title: '任务实际开发偏离已批准计划，写入已冻结',
      message: task.freezeReason,
      filePath: details.filePath || null,
      findings: [{ code: 'task_plan_drift', severity: 'critical', message: task.freezeReason }],
      actionRequired: 'Agent 必须停止后续写入。工程负责人需检查实际 Diff、受影响功能和测试范围；必要时修改计划并重新审批。'
    });
    this.broadcast({ type: 'safety.task.frozen', projectId, task: this.#publicTask(task), alert });
    return this.#publicTask(task);
  }

  async submitTask(projectId, taskId) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('任务不存在');
    if (!['running', 'frozen', 'blocked'].includes(task.status)) throw new Error(`任务状态 ${task.status} 不允许提交审查`);
    await new Promise((resolve) => setTimeout(resolve, 650));
    const snapshot = await this.#snapshotWorkingTree(projectId, task.worktreePath, `任务提交：${task.description}`, { source: 'task-submission', taskId });
    const nameStatus = await this.#git(task.worktreePath, ['diff', '--name-status', '-z', task.baseCommit, snapshot.sha]);
    const tokens = nameStatus.split('\0').filter(Boolean);
    const changes = [];
    for (let i = 0; i < tokens.length;) {
      const status = tokens[i++];
      if (/^[RC]\d*$/.test(status)) {
        const oldPath = tokens[i++]; const newPath = tokens[i++];
        changes.push({ status, path: newPath, previousPath: oldPath });
      } else {
        changes.push({ status, path: tokens[i++] });
      }
    }
    const numstat = await this.#git(task.worktreePath, ['diff', '--numstat', '-z', task.baseCommit, snapshot.sha]);
    const statTokens = numstat.split('\0').filter(Boolean);
    let addedLines = 0; let deletedLines = 0;
    for (let i = 0; i < statTokens.length;) {
      const parts = statTokens[i++].split('\t');
      const added = Number(parts[0]); const deleted = Number(parts[1]);
      if (Number.isFinite(added)) addedLines += added;
      if (Number.isFinite(deleted)) deletedLines += deleted;
      // Rename records may include a second path token. Git -z emits path in the third field in the first token for non-renames.
      if (statTokens[i - 1]?.split('\t').length < 3 && i < statTokens.length) i += 1;
    }
    const changedPaths = changes.map((item) => item.path).filter(Boolean);
    const outOfScope = changedPaths.filter((file) => !task.allowedPaths.some((pattern) => pathMatchesPattern(file, pattern)));
    const protectedPaths = changedPaths.filter((file) => isHardProtectedPath(file));
    const unsafeGitObjects = await this.#symlinkPathsAtCommit(task.worktreePath, snapshot.sha, changedPaths);
    const symlinkPaths = unsafeGitObjects.map((item) => item.path);
    const reviewPaths = changedPaths.filter((file) => requiresReviewPath(file));
    const deletedPaths = changes.filter((item) => item.status.startsWith('D')).map((item) => item.path);
    const diff = await this.#git(task.worktreePath, ['diff', '--no-ext-diff', '--unified=0', task.baseCommit, snapshot.sha], { maxBuffer: 8 * 1024 * 1024 });
    const interfaceChange = /^(\+|-)\s*(?:export\s|export\{|app\.(?:get|post|put|delete|patch)\(|router\.(?:get|post|put|delete|patch)\(|CREATE\s+(?:TABLE|TYPE)|ALTER\s+TABLE)/im.test(diff);
    const largeDeletion = deletedLines >= 200 || (addedLines + deletedLines > 0 && deletedLines / (addedLines + deletedLines) > 0.65 && deletedLines >= 80);
    const findings = [];
    if (outOfScope.length) findings.push({ severity: 'critical', code: 'out_of_scope', message: `${outOfScope.length} 个文件超出任务声明范围`, paths: outOfScope.slice(0, 80) });
    if (protectedPaths.length) findings.push({ severity: 'critical', code: 'protected_paths', message: '变更触及禁止 Agent 直接修改的高敏感文件', paths: protectedPaths.slice(0, 80) });
    if (symlinkPaths.length) findings.push({ severity: 'critical', code: 'symlink_path', message: '变更包含符号链接或嵌套 Git 子模块对象，可能绕过任务目录隔离', paths: symlinkPaths.slice(0, 80) });
    if (reviewPaths.length) findings.push({ severity: 'high', code: 'sensitive_path_review', message: '变更涉及依赖清单、数据库迁移或基础设施，需专项兼容性审查', paths: reviewPaths.slice(0, 80) });
    if (deletedPaths.length) findings.push({ severity: 'high', code: 'file_deletion', message: `删除 ${deletedPaths.length} 个文件，必须检查是否影响其它功能`, paths: deletedPaths.slice(0, 80) });
    if (largeDeletion) findings.push({ severity: 'high', code: 'large_deletion', message: `删除 ${deletedLines} 行，达到大规模删除风险阈值` });
    if (interfaceChange) findings.push({ severity: 'medium', code: 'interface_change', message: '检测到导出符号、API 路由或数据库结构变更，需要兼容性审查' });

    let verification = { status: 'not_configured', command: null, note: '未配置验证命令，不能据此判断功能完整性' };
    if (task.verificationCommand) verification = await this.#runVerification(projectId, taskId, task.worktreePath, task.verificationCommand, 'change', snapshot.sha, task.regressionTestCases || []);
    const diffCheck = await this.#git(task.worktreePath, ['diff', '--check', task.baseCommit, snapshot.sha]).then(() => ({ status: 'passed' })).catch((error) => ({ status: 'failed', error: sanitizeText(error.message, 500) }));
    if (verification.status !== 'passed' || diffCheck.status === 'failed') findings.push({ severity: 'high', code: 'verification_failed', message: verification.status === 'not_configured' ? '未取得受信任隔离 Runner 的变更测试通过证明，禁止集成' : '验证命令或 diff whitespace 检查失败，禁止集成' });
    if (task.baselineVerification.status !== 'passed') findings.push({ severity: 'critical', code: 'baseline_failed', message: '任务开始前基线测试失败，无法可靠比较任务前后功能状态' });

    const semanticAudit = await this.#runTaskAudit(project, task, { changedPaths, addedLines, deletedLines, deletedPaths, reviewPaths, outOfScope, protectedPaths }, diff, false);
    task.semanticAudit = semanticAudit;
    if (semanticAudit.status === 'failed') findings.push({ severity: 'critical', code: 'semantic_audit_failed', message: semanticAudit.summary });
    else if (semanticAudit.alignment === 'drift') findings.push({ severity: 'critical', code: 'task_drift', message: semanticAudit.summary, details: semanticAudit.driftReasons });
    else if (semanticAudit.alignment === 'uncertain') findings.push({ severity: 'high', code: 'task_alignment_uncertain', message: semanticAudit.summary });
    else if (semanticAudit.alignment === 'partial') findings.push({ severity: 'high', code: 'partial_task_alignment', message: semanticAudit.summary });
    if (semanticAudit.risk === 'high' || semanticAudit.risk === 'critical') findings.push({ severity: semanticAudit.risk === 'critical' ? 'critical' : 'high', code: 'semantic_regression_risk', message: semanticAudit.potentialRegressions?.join('；') || '模型判断变更存在较高回归风险，需专项人工检查' });

    const blocked = outOfScope.length > 0 || protectedPaths.length > 0 || symlinkPaths.length > 0 || verification.status !== 'passed' || diffCheck.status === 'failed' || task.baselineVerification.status !== 'passed' || semanticAudit.status === 'failed' || ['drift', 'uncertain'].includes(semanticAudit.alignment) || semanticAudit.risk === 'critical';
    task.submissionCommit = snapshot.sha;
    task.submissionSnapshotId = snapshot.id;
    task.changes = { files: changes, changedPaths, addedLines, deletedLines, deletedPaths, outOfScope, protectedPaths, symlinkPaths, reviewPaths, diffCheck, verification };
    task.findings = findings;
    task.status = blocked ? 'blocked' : 'awaiting_approval';
    task.updatedAt = isoNow();
    task.submittedAt = task.updatedAt;
    task.approvalRequired = true;
    task.freezeReason = blocked ? '质量或权限规则触发阻断，须先处理风险项' : null;
    await this.#persist(projectId);
    await this.#appendAudit(projectId, 'task.submitted', { taskId, submissionCommit: snapshot.sha, status: task.status, changedPaths: changedPaths.slice(0, 200), findings });
    if (findings.length) {
      await this.createAlert(projectId, {
        taskId, severity: blocked ? 'critical' : findings.some((item) => item.severity === 'high') ? 'high' : 'medium',
        category: blocked ? 'submission_blocked' : 'review_required',
        title: blocked ? '任务提交被安全门禁阻断' : '任务等待人工代码审查',
        message: findings.map((item) => item.message).join('；'),
        actionRequired: blocked ? '修复越权、受保护文件或验证失败问题后重新提交' : '审查完整 Diff、受影响功能和测试结果，然后批准或拒绝',
        findings
      });
    } else {
      await this.createAlert(projectId, { taskId, severity: 'medium', category: 'human_approval', title: '任务等待人工批准', message: `任务已提交 ${changes.length} 个文件的变更，尚未修改主分支。`, actionRequired: '必须由工程负责人审核 Diff 并批准集成。' });
    }
    this.broadcast({ type: 'safety.task.submitted', projectId, task: this.#publicTask(task) });
    return this.#publicTask(task);
  }

  async approveTask(projectId, taskId, { reviewer = '工程负责人', rationale = '', targetBranch = '', assuranceRiskWaiver = null } = {}) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('任务不存在');
    if (this.auditIntegrity.get(projectId)?.valid === false) throw new Error('审计账本校验失败，禁止审批和集成');
    if (task.status !== 'awaiting_approval') throw new Error(`任务状态 ${task.status} 不允许批准`);
    if (!task.submissionCommit) throw new Error('缺少已提交的安全快照');
    if (task.findings.some((item) => ['out_of_scope', 'protected_paths', 'verification_failed', 'baseline_failed', 'semantic_audit_failed', 'task_drift', 'task_alignment_uncertain'].includes(item.code))) throw new Error('任务仍存在阻断级风险，不能批准集成');
    if (task.baselineVerification?.status !== 'passed' || task.changes?.verification?.status !== 'passed') throw new Error('安全策略要求基线测试与任务变更测试均通过，未配置或未通过时禁止集成');
    const pendingAlerts = (this.alerts.get(projectId) || []).filter((alert) => alert.taskId === taskId && alert.status === 'open' && ['critical', 'high'].includes(alert.severity));
    if (pendingAlerts.length) throw new Error(`仍有 ${pendingAlerts.length} 条高风险预警等待人工确认；请先在预警面板记录确认意见，再执行批准`);
    if (String(rationale || '').trim().length < 8) throw new Error('人工审批必须填写至少 8 个字符的审核意见');
    const branch = targetBranch ? sanitizeText(targetBranch, 180) : await this.#git(project.path, ['branch', '--show-current']);
    if (!branch || branch.startsWith('-') || branch.includes('..')) throw new Error('集成目标分支无效');
    await this.#git(project.path, ['check-ref-format', '--branch', branch]);
    const currentWorktreeHead = await this.#git(task.worktreePath, ['rev-parse', '--verify', 'HEAD']);
    const currentWorktreeTree = await this.#workingTreeTree(task.worktreePath, currentWorktreeHead);
    const submittedTree = await this.#git(task.worktreePath, ['rev-parse', `${task.submissionCommit}^{tree}`]);
    if (currentWorktreeTree !== submittedTree) {
      task.status = 'frozen'; task.freezeReason = '提交审查后工作树内容与已审查快照不一致'; task.updatedAt = isoNow();
      await this.createAlert(projectId, { taskId, severity: 'critical', category: 'post_submission_mutation', title: '审批前检测到提交快照漂移', message: '当前任务工作树与待审批提交的 Tree 不一致，可能有未经过审查的新修改。', actionRequired: '任务已冻结。重新检查并提交新的快照，不能批准旧快照。' });
      await this.#persist(projectId);
      throw new Error('审批阻断：工作树在提交审查后发生变化，请重新提交审查');
    }
    const targetHead = await this.#git(project.path, ['rev-parse', '--verify', branch]);
    let merged = '';
    try { merged = await this.#git(project.path, ['merge-tree', '--write-tree', targetHead, task.submissionCommit], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }); }
    catch (error) {
      task.status = 'blocked'; task.freezeReason = '集成预演发生冲突或 Git 无法自动合并'; task.updatedAt = isoNow();
      await this.createAlert(projectId, { taskId, severity: 'critical', category: 'merge_conflict', title: '集成预演发生冲突', message: sanitizeText(`${error.stdout || ''}\n${error.stderr || ''}\n${error.message}`, 3000), actionRequired: '在独立集成分支解决冲突并重新审查，禁止强制覆盖主分支。' });
      await this.#persist(projectId);
      throw new Error('集成预演失败：存在合并冲突或 Git 执行错误，主分支未被修改');
    }
    const tree = merged.split(/\r?\n/)[0].trim();
    if (!/^[a-f0-9]{40,64}$/i.test(tree)) {
      task.status = 'blocked'; task.freezeReason = '合并预演未产生有效 Tree'; task.updatedAt = isoNow();
      await this.createAlert(projectId, { taskId, severity: 'critical', category: 'merge_conflict', title: '集成预演未能生成安全 Tree', message: sanitizeText(merged, 2000), actionRequired: '检查 Git 版本和合并输出，禁止强制覆盖主分支。' });
      await this.#persist(projectId);
      throw new Error('集成预演失败：未产生有效 Tree，主分支未被修改');
    }
    // Verify the exact merge candidate, not only the isolated task branch.
    const candidateCommit = await this.#git(project.path, ['commit-tree', tree, '-p', targetHead, '-p', task.submissionCommit, '-m', `AgentSteward verification candidate: ${task.id}`], { env: this.#gitIdentityEnv() });
    const candidateRef = `refs/agentsteward/candidates/${projectId}/${task.id}-${crypto.randomBytes(4).toString('hex')}`;
    const repoKey = crypto.createHash('sha256').update(project.path).digest('hex').slice(0, 12);
    const candidatePath = path.join(path.dirname(project.path), '.agentsteward-candidates', repoKey, `${task.id}-${Date.now()}`);
    await fs.mkdir(path.dirname(candidatePath), { recursive: true, mode: 0o700 });
    await this.#git(project.path, ['update-ref', candidateRef, candidateCommit]);
    try {
      await this.#git(project.path, ['worktree', 'add', '--detach', candidatePath, candidateCommit], { timeout: 60_000 });
      task.integrationVerification = await this.#runVerification(projectId, taskId, candidatePath, task.verificationCommand, 'integration', candidateCommit, task.regressionTestCases || []);
    } finally {
      await this.#git(project.path, ['worktree', 'remove', '--force', candidatePath]).catch(() => {});
      await this.#git(project.path, ['update-ref', '-d', candidateRef]).catch(() => {});
    }
    if (task.integrationVerification?.status !== 'passed') {
      task.status = 'blocked'; task.freezeReason = '目标分支与任务变更合并后的集成验证未通过'; task.updatedAt = isoNow();
      await this.#persist(projectId);
      await this.createAlert(projectId, { taskId, severity: 'critical', category: 'integration_verification_failed', title: '集成候选验证失败，已阻断审批', message: task.integrationVerification?.output || '集成验证没有返回通过结果', actionRequired: '检查与目标分支的交互影响，修复后重新提交并完整复核。主分支未被修改。' });
      throw new Error('集成验证失败：主分支未被修改，任务已阻断');
    }
    if (this.integrationGate) {
      const assurance = await this.integrationGate({
        projectId, task, candidateCommit, candidateTree: tree, targetHead, reviewer,
        integrationVerification: task.integrationVerification, riskWaiver: assuranceRiskWaiver
      });
      task.featureAssuranceProofId = assurance?.proof?.id || null;
      task.featureAssuranceStatus = assurance?.status || 'unavailable';
      task.featureAssuranceWaivable = Boolean(assurance?.waivable);
      task.featureAssuranceFindings = (assurance?.findings || []).slice(0, 100);
      if (assurance?.status === 'blocked') {
        task.status = 'blocked'; task.freezeReason = '功能完整性证明发现明确回归或不可豁免的质量问题'; task.updatedAt = isoNow();
        await this.#appendAudit(projectId, 'task.feature-assurance.blocked', { taskId, proofId: task.featureAssuranceProofId, candidateCommit, findings: task.featureAssuranceFindings }, reviewer);
        await this.#persist(projectId);
        await this.createAlert(projectId, { taskId, severity: 'critical', category: 'feature_assurance_blocked', title: '功能完整性证明发现阻断项', message: task.featureAssuranceFindings.map((item) => item.message).join('；').slice(0, 3500), actionRequired: '修复失败测试或明确回归后重新提交完整验证；功能回归和候选验证不匹配不可通过风险豁免放行。' });
        throw new Error('功能完整性证明阻断：存在明确测试失败、运行时回归或候选 Commit 验证不一致');
      }
      if (assurance?.status === 'review') {
        task.status = 'awaiting_approval'; task.updatedAt = isoNow();
        await this.#appendAudit(projectId, 'task.feature-assurance.review-required', { taskId, proofId: task.featureAssuranceProofId, candidateCommit, gapCodes: assurance.gapCodes || [] }, reviewer);
        await this.#persist(projectId);
        await this.createAlert(projectId, { taskId, severity: 'high', category: 'feature_assurance_review', title: '功能完整性证明存在未补齐证据', message: (assurance.findings || []).map((item) => item.message).join('；').slice(0, 3500), actionRequired: '补齐功能契约、逐用例测试、人工验收或精确运行时证据；如确实无法补证，需逐项确认可豁免缺口并提交有依据的风险豁免。' });
        if (!assurance.waivable) throw new Error(`功能完整性证明必须补证，包含不可豁免的证据缺口：${(assurance.gapCodes || []).join(', ')}`);
        throw new Error(`功能完整性证明需要人工补证或风险豁免：${(assurance.gapFindings || []).map((item) => `${item.code}@${item.findingId}`).join(', ')}`);
      }
      if (!['passed', 'waived'].includes(assurance?.status)) throw new Error('功能完整性证明服务未返回可接受的结论，禁止生成集成提交');
      task.featureAssuranceProofId = assurance.proof?.id || task.featureAssuranceProofId;
      task.featureAssuranceStatus = assurance.status;
      await this.#appendAudit(projectId, 'task.feature-assurance.accepted', { taskId, proofId: task.featureAssuranceProofId, proofStatus: assurance.status, candidateCommit, waiver: assurance.status === 'waived' }, reviewer);
    }
    const commitMessage = `AgentSteward approved integration: ${task.description.slice(0, 120)}`;
    const promotionCommit = await this.#git(project.path, ['commit-tree', tree, '-p', targetHead, '-p', task.submissionCommit, '-m', commitMessage], { env: this.#gitIdentityEnv() });
    const promotionRef = `refs/agentsteward/promotions/${projectId}/${task.id}`;
    await this.#git(project.path, ['update-ref', promotionRef, promotionCommit]);
    task.status = 'approved'; task.reviewer = sanitizeText(reviewer, 160);
    task.reviewRationale = sanitizeText(rationale, 2000); task.targetBranch = branch;
    task.targetHead = targetHead; task.promotionCommit = promotionCommit; task.promotionRef = promotionRef;
    task.approvedAt = isoNow(); task.updatedAt = task.approvedAt;
    try {
      await this.#appendAudit(projectId, 'task.approved', { taskId, reviewer: task.reviewer, rationale: task.reviewRationale, targetBranch: branch, targetHead, promotionCommit, integrationVerification: task.integrationVerification?.status });
      await this.#persist(projectId);
    } catch (error) {
      await this.#git(project.path, ['update-ref', '-d', promotionRef]).catch(() => {});
      task.status = 'awaiting_approval'; task.promotionCommit = null; task.promotionRef = null; task.approvedAt = null;
      throw error;
    }
    await this.createAlert(projectId, { taskId, severity: 'low', category: 'approved', title: '任务已批准并生成集成提交', message: `集成提交 ${promotionCommit.slice(0, 12)} 已写入受保护的 AgentSteward 引用；未修改 ${branch} 分支指针。`, actionRequired: '可在 CI/CD 或 Pull Request 流程中审阅该提交并决定正式合并。' });
    this.broadcast({ type: 'safety.task.approved', projectId, task: this.#publicTask(task) });
    return this.#publicTask(task);
  }

  async confirmTaskIntegrated(projectId, taskId, { branch = '', reviewer = '工程负责人', rationale = '' } = {}) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('任务不存在');
    if (task.status !== 'approved' || !task.promotionCommit) throw new Error('只有已批准并生成集成候选提交的任务，才能确认实际合入');
    if (String(rationale || '').trim().length < 8) throw new Error('确认实际合入必须填写至少 8 个字符的审核意见');
    const targetBranch = sanitizeText(branch || task.targetBranch, 180);
    if (!targetBranch || !/^[a-zA-Z0-9._/-]+$/.test(targetBranch) || targetBranch.includes('..') || targetBranch.startsWith('-')) throw new Error('目标分支名称无效');
    const branchRef = `refs/heads/${targetBranch}`;
    const branchHead = await this.#git(project.path, ['rev-parse', '--verify', `${branchRef}^{commit}`]).catch(() => '');
    if (!branchHead) throw new Error(`本地仓库中不存在目标分支 ${targetBranch}，请先 fetch 远端合并结果`);
    let promotionAncestor = false;
    try { await this.#git(project.path, ['merge-base', '--is-ancestor', task.promotionCommit, branchHead]); promotionAncestor = true; } catch { /* squash/rebase merges may not retain the original promotion commit */ }
    let changedPathsEqual = false;
    const paths = (task.changes?.changedPaths || []).filter(Boolean);
    if (!promotionAncestor && paths.length) {
      const difference = await this.#git(project.path, ['diff', '--name-only', task.promotionCommit, branchHead, '--', ...paths]).catch(() => '__git_diff_failed__');
      changedPathsEqual = difference === '';
    }
    if (!promotionAncestor && !changedPathsEqual) {
      throw new Error(`目标分支 ${targetBranch} 尚未包含任务 ${taskId} 的批准变更；功能清单不会提前更新。请合并 PR 后 fetch，再进行确认。`);
    }
    const receipt = {
      verified: true, branch: targetBranch, branchHead,
      promotionCommit: task.promotionCommit,
      evidence: promotionAncestor ? 'promotion-commit-is-ancestor' : 'changed-path-tree-equality',
      reviewer: sanitizeText(reviewer, 160), rationale: sanitizeText(rationale, 2000),
      verifiedAt: isoNow()
    };
    await this.#appendAudit(projectId, 'task.integrated.verified', { taskId, ...receipt }, receipt.reviewer);
    task.integrationReceipt = receipt;
    task.status = 'integrated'; task.integratedAt = receipt.verifiedAt; task.updatedAt = receipt.verifiedAt;
    await this.#persist(projectId);
    this.broadcast({ type: 'safety.task.integrated', projectId, task: this.#publicTask(task), receipt });
    return { task: this.#publicTask(task), receipt };
  }

  async rejectTask(projectId, taskId, { reviewer = '工程负责人', rationale = '' } = {}) {
    this.#assertAuditTrusted(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('任务不存在');
    if (!['awaiting_approval', 'blocked', 'frozen'].includes(task.status)) throw new Error(`任务状态 ${task.status} 不允许拒绝`);
    if (String(rationale || '').trim().length < 8) throw new Error('拒绝操作必须填写至少 8 个字符的原因');
    task.status = 'rejected';
    for (const [key, lease] of this.fileLeases) if (lease.taskId === taskId) this.fileLeases.delete(key);
    task.reviewer = sanitizeText(reviewer, 160);
    task.reviewRationale = sanitizeText(rationale, 2000); task.updatedAt = isoNow(); task.rejectedAt = task.updatedAt;
    await this.#appendAudit(projectId, 'task.rejected', { taskId, reviewer: task.reviewer, rationale: task.reviewRationale });
    await this.#persist(projectId);
    await this.createAlert(projectId, { taskId, severity: 'high', category: 'rejected', title: '任务被人工拒绝', message: task.reviewRationale, actionRequired: '保留隔离工作树用于取证；修正方案后创建新任务，不覆盖原始基线。' });
    this.broadcast({ type: 'safety.task.rejected', projectId, task: this.#publicTask(task) });
    return this.#publicTask(task);
  }

  async thawTask(projectId, taskId, { rationale = '' } = {}) {
    this.#assertAuditTrusted(projectId);
    const task = this.#taskList(projectId).find((item) => item.id === taskId);
    if (!task) throw new Error('任务不存在');
    if (!['frozen', 'blocked'].includes(task.status)) throw new Error('只有冻结或门禁阻断任务可以在人工核验后恢复');
    if (String(rationale || '').trim().length < 8) throw new Error('解除冻结必须填写审核原因');
    task.status = 'running'; task.freezeReason = null; task.updatedAt = isoNow(); task.thawRationale = sanitizeText(rationale, 2000);
    for (const [key, lease] of this.fileLeases) if (lease.taskId === taskId) this.fileLeases.delete(key);
    task.submissionCommit = null; task.submissionSnapshotId = null; task.submittedAt = null; task.changes = null; task.findings = []; task.semanticAudit = null;
    await this.#appendAudit(projectId, 'task.thawed', { taskId, rationale: task.thawRationale });
    await this.#persist(projectId);
    await this.createAlert(projectId, { taskId, severity: 'medium', category: 'thawed', title: '任务已由人工解除冻结', message: task.thawRationale, actionRequired: '继续在隔离工作树中开发；再次触发保护规则时将重新冻结。' });
    return this.#publicTask(task);
  }

  async createRecoveryWorktree(projectId, snapshotId) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const snapshot = this.#snapshotList(projectId).find((item) => item.id === snapshotId);
    if (!snapshot) throw new Error('安全快照不存在');
    const referencedSha = await this.#git(project.path, ['rev-parse', '--verify', snapshot.ref]).catch(() => '');
    if (referencedSha !== snapshot.sha) throw new Error('安全快照引用与记录不一致，拒绝从可能被篡改的版本恢复');
    const repoKey = crypto.createHash('sha256').update(project.path).digest('hex').slice(0, 12);
    const recoveryPath = path.join(path.dirname(project.path), '.agentsteward-recovery', repoKey, `${snapshotId}-${Date.now()}`);
    await fs.mkdir(path.dirname(recoveryPath), { recursive: true, mode: 0o700 });
    await this.#git(project.path, ['worktree', 'add', '--detach', recoveryPath, snapshot.sha], { timeout: 60_000 });
    const result = { snapshotId, sha: snapshot.sha, recoveryPath, createdAt: isoNow(), mode: 'non-destructive-worktree' };
    await this.#appendAudit(projectId, 'recovery.worktree.created', { snapshotId, sha: snapshot.sha, recoveryPath });
    await this.createAlert(projectId, { severity: 'low', category: 'recovery_created', title: '已创建非破坏式恢复工作树', message: `基于 ${snapshot.sha.slice(0, 12)} 创建恢复目录 ${recoveryPath}。原工作区未被覆盖。`, actionRequired: '先在恢复目录验证功能；确认后再通过受控 Git 合并或发布流程恢复。' });
    this.broadcast({ type: 'safety.recovery.created', projectId, recovery: result });
    return result;
  }

  async createRecoveryCandidate(projectId, { snapshotId, targetBranch = '', verificationCommand = '', reviewer = '工程负责人', rationale = '' } = {}) {
    this.#assertAuditTrusted(projectId);
    const project = this.getProject(projectId);
    const snapshot = this.#snapshotList(projectId).find((item) => item.id === snapshotId);
    if (!snapshot) throw new Error('安全快照不存在');
    if (String(rationale || '').trim().length < 8) throw new Error('生成回滚候选必须填写至少 8 个字符的原因');
    if (!verificationCommand || !TEST_COMMANDS.has(verificationCommand)) throw new Error('必须指定白名单内的受信任隔离验证命令');
    const referencedSha = await this.#git(project.path, ['rev-parse', '--verify', snapshot.ref]).catch(() => '');
    if (referencedSha !== snapshot.sha) throw new Error('安全快照引用与记录不一致，拒绝从可能被篡改的版本恢复');
    const branch = targetBranch || await this.#git(project.path, ['branch', '--show-current']);
    if (!branch || branch.startsWith('-') || branch.includes('..')) throw new Error('回滚目标分支无效');
    await this.#git(project.path, ['check-ref-format', '--branch', branch]);
    const targetHead = await this.#git(project.path, ['rev-parse', '--verify', branch]);
    const restoreCommit = await this.#git(project.path, [
      'commit-tree', snapshot.tree, '-p', targetHead,
      '-m', `AgentSteward verified recovery: ${snapshotId}`
    ], { env: this.#gitIdentityEnv() });
    const recoveryId = makeId('recovery');
    const ref = `refs/agentsteward/recoveries/${projectId}/${recoveryId}`;
    const repoKey = crypto.createHash('sha256').update(project.path).digest('hex').slice(0, 12);
    const recoveryPath = path.join(path.dirname(project.path), '.agentsteward-recovery-candidates', repoKey, recoveryId);
    await fs.mkdir(path.dirname(recoveryPath), { recursive: true, mode: 0o700 });
    await this.#git(project.path, ['worktree', 'add', '--detach', recoveryPath, restoreCommit], { timeout: 60_000 });
    const verification = await this.#runVerification(projectId, recoveryId, recoveryPath, verificationCommand, 'recovery', restoreCommit);
    if (verification.status !== 'passed') {
      await this.#git(project.path, ['worktree', 'remove', '--force', recoveryPath]).catch(() => {});
      await this.#appendAudit(projectId, 'recovery.candidate.blocked', { snapshotId, targetBranch: branch, restoreCommit, verification: verification.status, reviewer, rationale: sanitizeText(rationale, 2000) });
      await this.createAlert(projectId, {
        severity: 'critical', category: 'recovery_verification_failed', title: '回滚候选验证失败，禁止生成恢复引用',
        message: verification.output || '受信任隔离 Runner 未证明恢复版本健康。',
        actionRequired: '检查测试环境和恢复快照；修复或选择另一个已知健康检查点后重试。当前分支未被修改。'
      });
      throw new Error('回滚候选未通过恢复验证，已清理临时目录，目标分支未被修改');
    }
    const recovery = {
      id: recoveryId, projectId, snapshotId, snapshotSha: snapshot.sha,
      targetBranch: branch, targetHead, restoreCommit, ref, recoveryPath,
      verification, reviewer: sanitizeText(reviewer, 160), rationale: sanitizeText(rationale, 2000),
      status: 'verified_candidate', createdAt: isoNow(),
      instruction: `将 ${ref} 推送为独立恢复分支并创建 PR；不要直接 reset 或 force-push ${branch}`
    };
    await this.#git(project.path, ['update-ref', ref, restoreCommit]);
    const records = this.#recoveryList(projectId);
    records.unshift(recovery);
    this.recoveries.set(projectId, records.slice(0, 200));
    try {
      await this.#appendAudit(projectId, 'recovery.candidate.created', { recoveryId, snapshotId, targetBranch: branch, targetHead, restoreCommit, ref, reviewer: recovery.reviewer, rationale: recovery.rationale, verification: verification.status });
      await this.#persist(projectId);
    } catch (error) {
      await this.#git(project.path, ['update-ref', '-d', ref]).catch(() => {});
      await this.#git(project.path, ['worktree', 'remove', '--force', recoveryPath]).catch(() => {});
      this.recoveries.set(projectId, this.#recoveryList(projectId).filter((item) => item.id !== recoveryId));
      throw error;
    }
    await this.createAlert(projectId, {
      severity: 'medium', category: 'recovery_candidate_ready', title: '已生成通过验证的回滚候选',
      message: `恢复候选 ${restoreCommit.slice(0, 12)} 已基于快照 ${snapshot.sha.slice(0, 12)} 创建，并通过 ${verificationCommand}；目标分支 ${branch} 未移动。`,
      actionRequired: '将 AgentSteward 恢复引用创建为 Pull Request，人工检查差异后再合并。'
    });
    this.broadcast({ type: 'safety.recovery.candidate', projectId, recovery });
    return recovery;
  }

  async createAlert(projectId, input = {}) {
    const alert = {
      id: makeId('alt'), projectId, taskId: input.taskId || null,
      severity: ['critical', 'high', 'medium', 'low'].includes(input.severity) ? input.severity : 'medium',
      category: sanitizeText(input.category || 'anomaly', 80), title: sanitizeText(input.title || '工程安全事件', 180),
      message: sanitizeText(input.message, 4000), filePath: input.filePath || null,
      agentIds: Array.isArray(input.agentIds) ? input.agentIds.slice(0, 50) : [],
      findings: Array.isArray(input.findings) ? input.findings.slice(0, 50) : [],
      actionRequired: sanitizeText(input.actionRequired, 1000),
      status: 'open', createdAt: isoNow(), acknowledgedAt: null, resolvedAt: null
    };
    const alerts = this.alerts.get(projectId) || [];
    alerts.unshift(alert); this.alerts.set(projectId, alerts.slice(0, 1000));
    await this.#appendAudit(projectId, 'alert.created', { alertId: alert.id, severity: alert.severity, category: alert.category, title: alert.title }).catch((error) => this.logger.error('Safety audit append failed:', error.message));
    await this.#persist(projectId).catch((error) => this.logger.error('Safety alert persistence failed:', error.message));
    this.broadcast({ type: 'safety.alert', projectId, alert });
    await this.#notifyControl(alert);
    return alert;
  }

  async #notifyControl(alert) {
    if (!this.controlWebhookUrl) return;
    try {
      const response = await fetch(this.controlWebhookUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'AgentSteward', event: 'safety.alert', action: ['critical', 'high'].includes(alert.severity) ? 'pause_or_stop_agent_task' : 'notify', alert }),
        signal: AbortSignal.timeout(5000), redirect: 'error'
      });
      if (!response.ok) this.logger.warn(`Agent control webhook returned ${response.status}`);
    } catch (error) { this.logger.warn('Agent control webhook failed:', error.message); }
  }

  async acknowledgeAlert(projectId, alertId, { rationale = '', resolve = false } = {}) {
    this.#assertAuditTrusted(projectId);
    const alerts = this.alerts.get(projectId) || [];
    const alert = alerts.find((item) => item.id === alertId);
    if (!alert) throw new Error('预警记录不存在');
    if (String(rationale || '').trim().length < 5) throw new Error('审计确认意见至少需要 5 个字符');
    alert.status = resolve ? 'resolved' : 'acknowledged';
    alert.acknowledgedAt = isoNow(); alert.acknowledgedBy = '工程负责人';
    alert.acknowledgement = sanitizeText(rationale, 2000);
    if (resolve) alert.resolvedAt = isoNow();
    await this.#appendAudit(projectId, 'alert.acknowledged', { alertId, resolve, acknowledgement: alert.acknowledgement });
    await this.#persist(projectId);
    this.broadcast({ type: 'safety.alert.updated', projectId, alert });
    return alert;
  }

  async observePrimaryWorkspaceChange({ project, event }) {
    const dedupeKey = `${project.id}:${event.filePath}`;
    const lastAlertAt = this.primaryAlertTimes.get(dedupeKey) || 0;
    if (Date.now() - lastAlertAt < 10_000) return;
    this.primaryAlertTimes.set(dedupeKey, Date.now());
    const activeTasks = this.#taskList(project.id).filter((task) => ['running', 'frozen', 'awaiting_approval', 'awaiting_baseline'].includes(task.status));
    const message = `主工作区检测到未经过任务隔离工作树的文件变更：${event.filePath}（${event.action}）。为防止绕过任务范围、基线和审批机制，当前项目活动任务已冻结。`;
    for (const task of activeTasks) {
      task.status = 'frozen'; task.freezeReason = message; task.updatedAt = isoNow();
    }
    await this.#persist(project.id);
    await this.createAlert(project.id, {
      severity: 'critical', category: 'primary_workspace_bypass', title: '检测到主工作区被直接修改',
      message: activeTasks.length ? `${message} 影响任务：${activeTasks.map((task) => task.id).join(', ')}` : message,
      filePath: event.filePath, taskId: activeTasks[0]?.id || null,
      actionRequired: '立即暂停相关 Agent。确认操作者与修改原因；创建安全快照后再决定保留或从可信版本恢复。'
    });
    this.broadcast({ type: 'safety.project.frozen', projectId: project.id, taskIds: activeTasks.map((task) => task.id), filePath: event.filePath });
  }

  agentAlerts(projectId, agentId, taskId = '') {
    const knownTask = taskId ? this.#taskList(projectId).find((task) => task.id === taskId) : null;
    const assigned = knownTask ? (!knownTask.agentIds.length || knownTask.agentIds.includes(agentId)) : this.#taskList(projectId).some((task) => task.agentIds.includes(agentId));
    const alerts = (this.alerts.get(projectId) || []).filter((alert) => alert.status === 'open' && (
      (taskId && knownTask && assigned && alert.taskId === taskId) ||
      (!taskId && alert.agentIds?.includes(agentId)) ||
      (!alert.taskId && assigned)
    )).slice(0, 50);
    return { projectId, agentId, taskId: taskId || null, alerts, shouldPause: alerts.some((alert) => ['critical', 'high'].includes(alert.severity)), instruction: alerts.some((alert) => ['critical', 'high'].includes(alert.severity)) ? '检测到高风险工程预警。暂停文件写入与代码工具调用，向编排器报告并等待人工确认。' : '检查预警内容并遵守任务范围和验收标准。' };
  }

  overview(projectId) {
    const tasks = this.#taskList(projectId).map((task) => this.#publicTask(task));
    const alerts = (this.alerts.get(projectId) || []).slice(0, 80);
    const snapshots = this.#snapshotList(projectId).slice(0, 40);
    return {
      projectId, mode: 'strict-isolated-worktree',
      auditIntegrity: this.auditIntegrity.get(projectId) || { valid: true, records: 0 },
      invariants: {
        isolatedWorktreeRequired: true, explicitScopeRequired: true, humanApprovalRequired: true,
        mainBranchAutoUpdate: false, rollbackMode: 'non-destructive-recovery-worktree',
        agentWritePreflightRequired: true
      },
      summary: {
        activeTasks: tasks.filter((task) => ['running', 'frozen', 'awaiting_baseline'].includes(task.status)).length,
        pendingApproval: tasks.filter((task) => task.status === 'awaiting_approval').length,
        blockedTasks: tasks.filter((task) => ['blocked', 'frozen'].includes(task.status)).length,
        openAlerts: alerts.filter((alert) => alert.status === 'open').length,
        criticalAlerts: alerts.filter((alert) => alert.status === 'open' && alert.severity === 'critical').length,
        snapshots: this.#snapshotList(projectId).length
      },
      tasks: tasks.slice(0, 30), alerts, snapshots, recoveries: this.#recoveryList(projectId).slice(0, 40),
      writeLeases: [...this.fileLeases.values()]
        .filter((lease) => lease.projectId === projectId && lease.expiresAt > Date.now())
        .sort((a, b) => a.expiresAt - b.expiresAt)
        .map(({ token, ...lease }) => lease),
      protectedPaths: PROTECTED_PATTERNS
    };
  }

  liveChanges(projectId, { taskId = '', limit = 100 } = {}) {
    const tasks = this.#taskList(projectId).filter((task) => !taskId || task.id === taskId);
    const changes = tasks.flatMap((task) => (task.liveChanges || []).map((item) => ({
      ...item, projectId, taskDescription: task.description, taskStatus: task.status,
      planningTaskId: item.planningTaskId || task.planningTaskId || null
    })));
    changes.sort((a, b) => Date.parse(b.observedAt || 0) - Date.parse(a.observedAt || 0));
    return { projectId, count: changes.length, changes: changes.slice(0, Math.max(1, Math.min(500, Number(limit) || 100))) };
  }

  async close() {
    for (const watcher of this.taskWatchers.values()) await watcher.close().catch(() => {});
    for (const timer of this.fileDebounce.values()) clearTimeout(timer);
    for (const timer of this.semanticAuditTimers.values()) clearTimeout(timer);
    this.fileLeases.clear();
  }
}
