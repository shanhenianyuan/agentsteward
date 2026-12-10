import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SafetyManager } from '../safetyManager.js';

const exec = promisify(execFile);
async function git(root, args) { return (await exec('git', ['-C', root, ...args], { timeout: 10000 })).stdout.trim(); }
async function createRepo(t, safetyOptions = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-safety-test-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  const dataDir = path.join(base, 'platform-data');
  await fs.mkdir(repo, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await exec('git', ['init', '-b', 'main', repo]);
  await git(repo, ['config', 'user.name', 'Test User']);
  await git(repo, ['config', 'user.email', 'test@example.com']);
  await fs.mkdir(path.join(repo, 'src', 'feature'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'feature', 'index.js'), 'export const value = 1;\n');
  await fs.writeFile(path.join(repo, 'README.md'), 'baseline\n');
  await fs.writeFile(path.join(repo, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', scripts: { test: 'node -e \"process.exit(0)\"' } }, null, 2));
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-m', 'initial']);
  const project = { id: 'prj_test', name: 'test', path: repo, source: 'test' };
  const manager = new SafetyManager({ dataDir, getProject: (id) => id === project.id ? project : null, broadcast: () => {}, verificationRunner: async ({ command, stage, commit }) => ({ status: 'passed', command, stage, commit, output: 'fixture sandbox passed' }), ...safetyOptions });
  await manager.init([project]);
  t.after(() => manager.close());
  return { base, repo, dataDir, project, manager };
}

test('checkpoint captures dirty worktree without changing the user index or branch', async (t) => {
  const { repo, manager } = await createRepo(t);
  await fs.writeFile(path.join(repo, 'src', 'feature', 'index.js'), 'export const value = 2;\n');
  await fs.writeFile(path.join(repo, 'new-file.txt'), 'untracked\n');
  const beforeStatus = await git(repo, ['status', '--porcelain']);
  const beforeHead = await git(repo, ['rev-parse', 'HEAD']);
  const snapshot = await manager.createCheckpoint('prj_test', { reason: 'pre-change checkpoint' });
  const afterStatus = await git(repo, ['status', '--porcelain']);
  const afterHead = await git(repo, ['rev-parse', 'HEAD']);
  assert.equal(afterStatus, beforeStatus, 'checkpoint must not mutate the live index/worktree');
  assert.equal(afterHead, beforeHead, 'checkpoint must not move the user branch');
  assert.match(snapshot.sha, /^[a-f0-9]{40,64}$/);
  assert.equal(await git(repo, ['show', `${snapshot.sha}:new-file.txt`]), 'untracked');
});

test('guard denies unassigned paths and task submission blocks out-of-scope changes', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Implement a small feature in the feature module',
    acceptanceCriteria: 'Only change files in the feature folder',
    allowedPaths: ['src/feature/**'], agentIds: ['coder-1'], verificationCommand: 'npm test'
  });
  const allowed = await manager.canWrite('prj_test', task.id, 'coder-1', 'src/feature/new.js');
  assert.equal(allowed.allowed, true);
  const deniedAgent = await manager.canWrite('prj_test', task.id, 'coder-2', 'src/feature/new.js');
  assert.equal(deniedAgent.allowed, false);
  const deniedPath = await manager.canWrite('prj_test', task.id, 'coder-1', 'README.md');
  assert.equal(deniedPath.allowed, false);
  const protectedFile = await manager.canWrite('prj_test', task.id, 'coder-1', 'src/feature/.env.local');
  assert.equal(protectedFile.allowed, false, 'dotenv secrets remain protected even inside an otherwise allowed folder');
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'new.js'), 'export const feature = true;\n');
  await fs.writeFile(path.join(task.worktreePath, 'README.md'), 'out of scope\n');
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'blocked');
  assert.deepEqual(submitted.changes.outOfScope, ['README.md']);
  assert.ok(submitted.findings.some((finding) => finding.code === 'out_of_scope'));
});

test('task changes stay isolated; approval creates a promotion commit without moving main', async (t) => {
  const { repo, manager } = await createRepo(t);
  const mainBefore = await git(repo, ['rev-parse', 'main']);
  const task = await manager.createTask('prj_test', {
    description: 'Add a feature file in the allowed source folder',
    acceptanceCriteria: 'Add one source file only', allowedPaths: ['src/feature/**', 'package.json'], verificationCommand: 'npm test'
  });
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'extra.js'), 'export const extra = true;\n');
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'awaiting_approval');
  await assert.rejects(() => manager.approveTask('prj_test', task.id, { rationale: 'approve' }), /至少 8 个字符/);
  const approved = await manager.approveTask('prj_test', task.id, { reviewer: 'test reviewer', rationale: 'Reviewed scoped diff and found it safe.' });
  assert.equal(approved.status, 'approved');
  assert.match(approved.promotionCommit, /^[a-f0-9]{40,64}$/);
  assert.equal(await git(repo, ['rev-parse', 'main']), mainBefore, 'approval must not move main');
  assert.equal(await git(repo, ['cat-file', '-t', approved.promotionCommit]), 'commit');
  assert.equal(await git(repo, ['show', `${approved.promotionCommit}:src/feature/extra.js`]), 'export const extra = true;');
});

test('glob scopes cover nested files and a blocked task can be safely remediated and resubmitted', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Implement a scoped feature and preserve all existing behavior',
    acceptanceCriteria: 'Only update the feature directory', allowedPaths: ['src/feature/**', 'package.json'], verificationCommand: 'npm test'
  });
  const nested = await manager.canWrite('prj_test', task.id, 'coder-a', 'src/feature/deep/new.js');
  assert.equal(nested.allowed, true, 'src/** glob must match deeply nested files');
  const packageGuard = await manager.canWrite('prj_test', task.id, 'coder-a', 'package.json');
  assert.equal(packageGuard.allowed, true, 'dependency manifests may be changed only when explicitly in scope');
  assert.equal(packageGuard.reviewRequired, true, 'dependency manifest changes require specialist review');
  await fs.writeFile(path.join(task.worktreePath, 'README.md'), 'out of scope\n');
  let submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'blocked');
  await manager.thawTask('prj_test', task.id, { rationale: 'Scope violation has been inspected and will be corrected' });
  await fs.writeFile(path.join(task.worktreePath, 'README.md'), 'baseline\n');
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'new.js'), 'export const safe = true;\n');
  submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'awaiting_approval');
});

test('approval refuses a worktree modified after the reviewed submission snapshot', async (t) => {
  const { repo, manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Add a safely isolated feature and run the regression suite',
    acceptanceCriteria: 'Only add the scoped feature', allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'extra.js'), 'export const extra = true;\n');
  const mainBefore = await git(repo, ['rev-parse', 'main']);
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'awaiting_approval');
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'extra.js'), 'export const extra = false;\n');
  await assert.rejects(() => manager.approveTask('prj_test', task.id, { rationale: 'Reviewed complete diff and tests.' }), /快照|发生变化/);
  assert.equal(await git(repo, ['rev-parse', 'main']), mainBefore, 'approval drift detection must not move the main branch');
  assert.equal(manager.overview('prj_test').tasks[0].status, 'frozen');
});

test('semantic task drift audit blocks a change that does not match the declared goal', async (t) => {
  const { manager } = await createRepo(t, {
    taskAuditor: async () => ({
      status: 'completed', alignment: 'drift', risk: 'high',
      summary: '检测到变更与任务目标无关，并可能改变既有鉴权行为。',
      driftReasons: ['本任务目标是新增审计列表，但实际修改了登录会话逻辑。'],
      potentialRegressions: ['已有用户登录可能失效']
    })
  });
  const task = await manager.createTask('prj_test', {
    description: 'Add an audit list endpoint without changing authentication',
    acceptanceCriteria: 'Only add audit listing API and preserve all login/session behavior',
    allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'audit.js'), 'export const auditList = true;\n');
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'blocked');
  assert.equal(submitted.semanticAudit.alignment, 'drift');
  assert.ok(submitted.findings.some((finding) => finding.code === 'task_drift'));
  assert.ok(manager.overview('prj_test').alerts.some((alert) => alert.category === 'submission_blocked'));
});

test('without a trusted sandbox runner the task remains fail-closed before any agent write', async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-no-runner-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await exec('git', ['init', '-b', 'main', repo]);
  await git(repo, ['config', 'user.name', 'Test User']);
  await git(repo, ['config', 'user.email', 'test@example.com']);
  await fs.writeFile(path.join(repo, 'src', 'index.js'), 'export const value = 1;\n');
  await git(repo, ['add', '.']); await git(repo, ['commit', '-m', 'baseline']);
  const project = { id: 'prj_no_runner', path: repo };
  const manager = new SafetyManager({ dataDir: path.join(base, 'data'), getProject: () => project, broadcast: () => {} });
  t.after(() => manager.close()); await manager.init([project]);
  const task = await manager.createTask(project.id, { description: 'Implement a feature with a strict safe baseline', acceptanceCriteria: 'Preserve existing application behavior', allowedPaths: ['src/**'], verificationCommand: 'npm test' });
  assert.equal(task.status, 'awaiting_baseline');
  const write = await manager.canWrite(project.id, task.id, 'agent-x', 'src/index.js');
  assert.equal(write.allowed, false);
  assert.match(write.reason, /基线验证尚未通过/);
});

test('Agent alert polling returns task safety guidance to assigned agents', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Add a controlled feature while preserving baseline functionality',
    acceptanceCriteria: 'Only add the requested feature and keep existing behavior',
    allowedPaths: ['src/feature/**'], agentIds: ['coder-1'], verificationCommand: 'npm test'
  });
  await manager.createAlert('prj_test', { taskId: task.id, agentIds: ['coder-1'], severity: 'critical', title: 'Stop required', message: 'Unexpected change detected' });
  const result = manager.agentAlerts('prj_test', 'coder-1', task.id);
  assert.equal(result.shouldPause, true);
  assert.ok(result.alerts.some((item) => item.title === 'Stop required'));
  assert.match(result.instruction, /暂停文件写入/);
});

test('tampered append-only audit ledger locks down safety approvals', async (t) => {
  const { project, dataDir, manager } = await createRepo(t);
  await manager.createCheckpoint('prj_test', { reason: 'trusted audit baseline' });
  await manager.close();
  const auditFile = path.join(dataDir, 'safety-audit', `${project.id}.jsonl`);
  await fs.appendFile(auditFile, '{"forged":true}\n');
  const restored = new SafetyManager({ dataDir, getProject: (id) => id === project.id ? project : null, broadcast: () => {}, verificationRunner: async ({ command, stage, commit }) => ({ status: 'passed', command, stage, commit, output: 'fixture sandbox passed' }) });
  t.after(() => restored.close());
  await restored.init([project]);
  assert.equal(restored.overview('prj_test').auditIntegrity.valid, false);
  await assert.rejects(() => restored.createCheckpoint('prj_test', { reason: 'should be blocked' }), /审计账本/);
});

test('file leases prevent two Agents from writing the same file concurrently', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Split the implementation across multiple cooperating code agents',
    acceptanceCriteria: 'Each agent edits separate files and all existing behavior remains intact',
    allowedPaths: ['src/feature/**'], agentIds: ['coder-a', 'coder-b'], verificationCommand: 'npm test'
  });
  const first = await manager.canWrite('prj_test', task.id, 'coder-a', 'src/feature/shared.js');
  assert.equal(first.allowed, true);
  assert.ok(first.writeLease?.token);
  const conflict = await manager.canWrite('prj_test', task.id, 'coder-b', 'src/feature/SHARED.js');
  assert.equal(conflict.allowed, false);
  assert.match(conflict.reason, /正在由 Agent coder-a/);
  const parallel = await manager.canWrite('prj_test', task.id, 'coder-b', 'src/feature/other.js');
  assert.equal(parallel.allowed, true, 'different files can still be edited in parallel');
  const released = await manager.releaseWriteLease('prj_test', task.id, 'coder-a', 'src/feature/shared.js', first.writeLease.token);
  assert.equal(released.released, true);
  const retry = await manager.canWrite('prj_test', task.id, 'coder-b', 'src/feature/shared.js');
  assert.equal(retry.allowed, true);
});

test('write guard and submission gate reject symlink paths that could escape task scope', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Add a scoped feature without accessing files outside the module directory',
    acceptanceCriteria: 'Only regular source files inside src feature directory may be changed',
    allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  const linkPath = path.join(task.worktreePath, 'src', 'feature', 'external-link.js');
  await fs.symlink('../../README.md', linkPath);
  const guard = await manager.canWrite('prj_test', task.id, 'coder-a', 'src/feature/external-link.js');
  assert.equal(guard.allowed, false);
  assert.match(guard.reason, /符号链接/);
  await git(task.worktreePath, ['add', 'src/feature/external-link.js']);
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'blocked');
  assert.deepEqual(submitted.changes.symlinkPaths, ['src/feature/external-link.js']);
});

test('file write leases survive platform restart until released or expired', async (t) => {
  const { project, dataDir, manager } = await createRepo(t);
  const task = await manager.createTask(project.id, {
    description: 'Coordinate two coding agents without concurrent writes to shared files',
    acceptanceCriteria: 'Agents may edit different files but never concurrently overwrite the same file',
    allowedPaths: ['src/feature/**'], agentIds: ['coder-a', 'coder-b'], verificationCommand: 'npm test'
  });
  const lease = await manager.canWrite(project.id, task.id, 'coder-a', 'src/feature/shared.js');
  assert.equal(lease.allowed, true);
  await manager.close();

  const restored = new SafetyManager({
    dataDir, getProject: (id) => id === project.id ? project : null, broadcast: () => {},
    verificationRunner: async ({ command, stage, commit }) => ({ status: 'passed', command, stage, commit, output: 'fixture sandbox passed' })
  });
  t.after(() => restored.close());
  await restored.init([project]);
  const conflict = await restored.canWrite(project.id, task.id, 'coder-b', 'src/feature/shared.js');
  assert.equal(conflict.allowed, false, 'restart must not erase a live exclusive file lease');
  assert.match(conflict.reason, /正在由 Agent coder-a/);
  const release = await restored.releaseWriteLease(project.id, task.id, 'coder-a', 'src/feature/shared.js', lease.writeLease.token);
  assert.equal(release.released, true);
  assert.equal((await restored.canWrite(project.id, task.id, 'coder-b', 'src/feature/shared.js')).allowed, true);
});

test('failed recovery validation never creates a recovery ref or moves the target branch', async (t) => {
  const { repo, manager } = await createRepo(t, {
    verificationRunner: async ({ command, stage, commit }) => ({ status: stage === 'recovery' ? 'failed' : 'passed', command, stage, commit, output: stage === 'recovery' ? 'regression suite failed' : 'fixture sandbox passed' })
  });
  const snapshot = await manager.createCheckpoint('prj_test', { reason: 'verified snapshot before a regression' });
  await fs.writeFile(path.join(repo, 'README.md'), 'broken release\n');
  await git(repo, ['add', 'README.md']); await git(repo, ['commit', '-m', 'introduce regression']);
  const mainBefore = await git(repo, ['rev-parse', 'main']);
  await assert.rejects(() => manager.createRecoveryCandidate('prj_test', {
    snapshotId: snapshot.id, targetBranch: 'main', verificationCommand: 'npm test',
    reviewer: 'release owner', rationale: 'Attempt a rollback after regression; validate before exposing recovery ref.'
  }), /回滚候选未通过恢复验证/);
  assert.equal(await git(repo, ['rev-parse', 'main']), mainBefore);
  const recoveryRefs = await git(repo, ['for-each-ref', '--format=%(refname)', 'refs/agentsteward/recoveries']);
  assert.equal(recoveryRefs, '', 'failed recovery must not create a promotable recovery ref');
});

test('primary workspace dotfile changes freeze active tasks as a bypass alert', async (t) => {
  const { project, manager } = await createRepo(t);
  const task = await manager.createTask(project.id, {
    description: 'Add one safe feature through a dedicated isolated branch',
    acceptanceCriteria: 'Keep all existing files and behavior unchanged outside the feature scope',
    allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  await manager.observePrimaryWorkspaceChange({ project, event: { filePath: '.env.local', action: '修改' } });
  const overview = manager.overview(project.id);
  assert.equal(overview.tasks.find((item) => item.id === task.id).status, 'frozen');
  assert.ok(overview.alerts.some((alert) => alert.category === 'primary_workspace_bypass' && alert.filePath === '.env.local'));
});

test('high-risk task alerts pause further Agent writes until a human acknowledges them', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Implement a scoped module change with regression protection',
    acceptanceCriteria: 'Only add the requested scoped module and preserve existing behavior',
    allowedPaths: ['src/feature/**'], agentIds: ['coder-1'], verificationCommand: 'npm test'
  });
  await manager.createAlert('prj_test', { taskId: task.id, agentIds: ['coder-1'], severity: 'high', title: 'Potential regression', message: 'Existing API behavior may be affected' });
  const denied = await manager.canWrite('prj_test', task.id, 'coder-1', 'src/feature/new.js');
  assert.equal(denied.allowed, false);
  assert.match(denied.reason, /等待人工确认/);
  const alert = manager.overview('prj_test').alerts.find((item) => item.title === 'Potential regression');
  await manager.acknowledgeAlert('prj_test', alert.id, { rationale: 'Reviewed impact and confirmed the permitted implementation scope.' });
  const allowed = await manager.canWrite('prj_test', task.id, 'coder-1', 'src/feature/new.js');
  assert.equal(allowed.allowed, true);
});

test('human approval is blocked until all high-risk alerts are acknowledged', async (t) => {
  const { manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Add a contained feature with explicit regression tests',
    acceptanceCriteria: 'Add only the requested feature and preserve existing public interfaces',
    allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'feature.js'), 'export const feature = true;\n');
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'awaiting_approval');
  const alert = await manager.createAlert('prj_test', { taskId: task.id, severity: 'high', title: 'Manual impact confirmation', message: 'Review affected modules' });
  await assert.rejects(() => manager.approveTask('prj_test', task.id, { rationale: 'Reviewed the full patch and regression plan.' }), /等待人工确认/);
  await manager.acknowledgeAlert('prj_test', alert.id, { rationale: 'Reviewed affected modules and confirmed compatibility.' });
  const approved = await manager.approveTask('prj_test', task.id, { rationale: 'Reviewed the full patch and regression plan.' });
  assert.equal(approved.status, 'approved');
});

test('verified recovery candidate restores snapshot tree without moving target branch', async (t) => {
  const { repo, manager } = await createRepo(t);
  const snapshot = await manager.createCheckpoint('prj_test', { reason: 'known good version before regression' });
  await fs.writeFile(path.join(repo, 'README.md'), 'regressed version\n');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'regression introduced']);
  const mainBefore = await git(repo, ['rev-parse', 'main']);
  const recovery = await manager.createRecoveryCandidate('prj_test', {
    snapshotId: snapshot.id, targetBranch: 'main', verificationCommand: 'npm test',
    reviewer: 'release owner', rationale: 'Restore known good behavior after regression incident.'
  });
  assert.equal(recovery.verification.status, 'passed');
  assert.equal(recovery.status, 'verified_candidate');
  assert.equal(await git(repo, ['rev-parse', 'main']), mainBefore, 'recovery candidate must not move main');
  assert.equal(await git(repo, ['show', `${recovery.restoreCommit}:README.md`]), 'baseline');
  assert.equal(await git(repo, ['rev-parse', recovery.ref]), recovery.restoreCommit);
  assert.equal(await git(repo, ['rev-parse', `${recovery.restoreCommit}^`]), mainBefore, 'recovery commit must retain target branch as parent');
});

test('recovery worktree is non-destructive and restored snapshot is readable', async (t) => {
  const { repo, manager } = await createRepo(t);
  const snapshot = await manager.createCheckpoint('prj_test', { reason: 'known good version' });
  await fs.writeFile(path.join(repo, 'README.md'), 'broken workspace\n');
  const recovery = await manager.createRecoveryWorktree('prj_test', snapshot.id);
  assert.equal(await fs.readFile(path.join(recovery.recoveryPath, 'README.md'), 'utf8'), 'baseline\n');
  assert.equal(await fs.readFile(path.join(repo, 'README.md'), 'utf8'), 'broken workspace\n', 'recovery must not overwrite the original worktree');
});

test('safety tasks, alerts and snapshots recover after manager restart', async (t) => {
  const { project, dataDir, manager } = await createRepo(t);
  const snapshot = await manager.createCheckpoint('prj_test', { reason: 'persistent baseline' });
  await manager.createAlert('prj_test', { severity: 'high', title: 'test alert', message: 'persist me' });
  await manager.close();
  const restored = new SafetyManager({ dataDir, getProject: (id) => id === project.id ? project : null, broadcast: () => {}, verificationRunner: async ({ command, stage, commit }) => ({ status: 'passed', command, stage, commit, output: 'fixture sandbox passed' }) });
  t.after(() => restored.close());
  await restored.init([project]);
  const overview = restored.overview('prj_test');
  assert.ok(overview.snapshots.some((item) => item.id === snapshot.id));
  assert.ok(overview.alerts.some((item) => item.title === 'test alert'));
});


test('approved promotion is not marked integrated until target branch contains its change', async (t) => {
  const { repo, manager } = await createRepo(t);
  const task = await manager.createTask('prj_test', {
    description: 'Add one isolated endpoint while preserving the existing feature behavior',
    acceptanceCriteria: 'Add only the scoped endpoint and preserve all other existing behavior',
    allowedPaths: ['src/feature/**'], verificationCommand: 'npm test'
  });
  await fs.writeFile(path.join(task.worktreePath, 'src', 'feature', 'endpoint.js'), 'export const endpoint = true;\n');
  const submitted = await manager.submitTask('prj_test', task.id);
  assert.equal(submitted.status, 'awaiting_approval');
  const approved = await manager.approveTask('prj_test', task.id, { rationale: 'Reviewed the candidate diff and all required tests.' });
  assert.equal(approved.status, 'approved');
  await assert.rejects(() => manager.confirmTaskIntegrated('prj_test', task.id, { branch: 'main', rationale: 'The PR is believed to be merged.' }), /尚未包含/);
  await git(repo, ['merge', '--no-ff', approved.promotionCommit, '-m', 'merge approved AgentSteward task']);
  const confirmation = await manager.confirmTaskIntegrated('prj_test', task.id, { branch: 'main', rationale: 'Verified the merged commit is reachable from main.' });
  assert.equal(confirmation.receipt.verified, true);
  assert.equal(confirmation.task.status, 'integrated');
});
