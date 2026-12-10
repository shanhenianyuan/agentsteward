import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FeatureRegistry } from '../featureRegistry.js';
import { TaskPlanner } from '../taskPlanner.js';

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-planner-'));
  const architecture = {
    modules: [{ id: 'mod:src/user', name: 'src/user', path: 'src/user', dependencies: [], usedBy: [], files: [{ path: 'src/user/service.ts' }] }],
    files: [{ path: 'src/user/service.ts', module: 'src/user', language: 'TypeScript', lines: 35, imports: ['./model'], symbols: [{ name: 'getUser', type: 'function', line: 4, exported: true }, { name: 'UserService', type: 'class', line: 18, exported: true }] }],
    edges: []
  };
  const manager = {
    getProject: (id) => ({ id, name: 'sample' }),
    dashboard: async () => ({ architecture }),
    getFile: async () => ({ path: 'src/user/service.ts', language: 'TypeScript', content: 'export function getUser(id: string) { return id; }\nexport class UserService {}' })
  };
  const featureRegistry = new FeatureRegistry(dir);
  await featureRegistry.init([{ id: 'p' }]);
  await featureRegistry.ensure('p', architecture);
  const safetyManager = { createTask: async (_projectId, input) => ({ id: 'safety_1', status: 'running', worktreePath: '/tmp/worktree', baselineVerification: { status: 'passed' }, input }) };
  const planner = new TaskPlanner({ dataDir: dir, manager, safetyManager, featureRegistry, modelPlanner: async () => ({
    intentSummary: '修改用户查询服务并保持隐私隔离', confidence: 'high',
    existingChanges: [{ filePath: 'src/user/service.ts', changeType: 'modify', purpose: '扩展用户查询', blocks: [{ name: 'getUser', type: 'function', operation: 'modify', reason: '增加租户边界检查' }] }],
    newFiles: [{ filePath: 'src/user/userQuery.test.ts', purpose: '增加用户查询回归测试', language: 'TypeScript', blocks: [{ name: 'user query regression', type: 'test', operation: 'add', reason: '验证用户隔离' }] }],
    featureChanges: [{ featureId: 'feat_existing', name: '用户查询', changeType: 'modify', before: '按 ID 查询用户', after: '按 ID 查询用户并验证租户隔离', files: ['src/user/service.ts'] }],
    implementationSteps: ['修改 getUser', '增加隔离测试'], regressionConcerns: [], nonFunctionalRequirements: ['保持 API 兼容'], watchpoints: ['不要改动用户认证模块']
  }) });
  await planner.init([{ id: 'p' }]);
  return { dir, planner, featureRegistry, architecture };
}

test('TaskPlanner accepts an agent task and returns a source-grounded plan plus feature impact', async () => {
  const { dir, planner } = await fixture();
  try {
    const task = await planner.intake('p', { description: '增加用户查询的租户隔离校验', acceptanceCriteria: '查询结果必须限制在当前租户，不得影响现有查询接口', agentId: 'coder-1', verificationCommand: 'npm test' });
    assert.equal(task.status, 'plan_review');
    assert.equal(task.plan.existingChanges[0].filePath, 'src/user/service.ts');
    assert.equal(task.plan.existingChanges[0].blocks[0].verifiedAgainstSource, true);
    assert.equal(task.plan.newFiles[0].filePath, 'src/user/userQuery.test.ts');
    assert.equal(task.impact.affectedFeatures.length, 1);
    assert.equal(task.impact.functionalDelta.changed[0].before, '按 ID 查询用户');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('TaskPlanner rejects progress outside approved file/code plan and freezes the safety task', async () => {
  const { dir, planner } = await fixture();
  try {
    const task = await planner.intake('p', { description: '增加用户查询的租户隔离校验', acceptanceCriteria: '查询结果必须限制在当前租户，不得影响现有查询接口', agentId: 'coder-1', verificationCommand: 'npm test' });
    await planner.approvePlan('p', task.id, { verificationCommand: 'npm test' });
    let frozen = false;
    planner.safetyManager.freezeTask = async (_projectId, _taskId, reason) => { frozen = true; assert.match(reason, /计划偏离/); };
    const result = await planner.reportProgress('p', task.id, { agentId: 'coder-1', filePath: 'src/auth/token.ts', symbolName: 'verifyToken', summary: '顺手调整认证逻辑' });
    assert.equal(result.allowed, false);
    assert.equal(frozen, true);
    assert.equal(result.task.status, 'frozen');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('TaskPlanner never authorizes a low-confidence plan without explicit human acceptance', async () => {
  const { dir, planner } = await fixture();
  try {
    const task = await planner.intake('p', { description: '提升用户查询能力', acceptanceCriteria: '保留现有查询兼容性并增加更好的筛选行为', agentId: 'coder-1' });
    // The fixture model returns high confidence; amend the persisted plan via the in-memory store for this policy test.
    const stored = planner.projects.get('p').tasks.find((item) => item.id === task.id);
    stored.plan.confidence = 'low';
    await assert.rejects(() => planner.approvePlan('p', task.id, { verificationCommand: 'npm test' }), /置信度较低/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('TaskPlanner freezes code writes that omit the approved code-block identity', async () => {
  const { dir, planner } = await fixture();
  try {
    const task = await planner.intake('p', { description: '增加用户查询的租户隔离校验', acceptanceCriteria: '查询结果必须限制在当前租户，不得影响现有查询接口', agentId: 'coder-1', verificationCommand: 'npm test' });
    await planner.approvePlan('p', task.id, { verificationCommand: 'npm test' });
    let frozen = false;
    planner.safetyManager.freezeTask = async (_projectId, _taskId, reason) => { frozen = true; assert.match(reason, /代码写入进度缺少代码块/); };
    const result = await planner.reportProgress('p', task.id, { agentId: 'coder-1', filePath: 'src/user/service.ts', action: 'modify', summary: '正在修改查询服务，但没有说明具体函数' });
    assert.equal(result.allowed, false);
    assert.equal(result.progress.status, 'deviation');
    assert.equal(frozen, true);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('TaskPlanner mirrors safety-engine freezes and only resumes after an authenticated thaw result', async () => {
  const { dir, planner } = await fixture();
  try {
    const task = await planner.intake('p', { description: '增加用户查询的租户隔离校验', acceptanceCriteria: '查询结果必须限制在当前租户，不得影响现有查询接口', agentId: 'coder-1', verificationCommand: 'npm test' });
    await planner.approvePlan('p', task.id, { verificationCommand: 'npm test' });
    let safetyState = { id: 'safety_1', status: 'frozen', freezeReason: '实时语义审计发现任务偏离' };
    planner.safetyManager.getTask = () => safetyState;
    const synced = await planner.syncSafetyState('p');
    assert.equal(synced[0].status, 'frozen');
    assert.match(synced[0].warnings[0], /实时语义审计/);
    await assert.rejects(() => planner.markThawed('p', 'safety_1', { status: 'frozen' }), /尚未由人工解除冻结/);
    safetyState = { id: 'safety_1', status: 'running' };
    const resumed = await planner.markThawed('p', 'safety_1', safetyState, 'reviewer');
    assert.equal(resumed.status, 'developing');
    assert.equal(resumed.thawedBy, 'reviewer');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('TaskPlanner gives the model a task-focused caller graph and initial regression preview', async () => {
  const { dir, planner, architecture } = await fixture();
  try {
    architecture.files.push({ path: 'src/user/controller.ts', module: 'src/user', language: 'TypeScript', lines: 20, imports: ['./service'], symbols: [{ name: 'handleUser', qualifiedName: 'UserController.handleUser', type: 'method', line: 4, exported: true }] });
    architecture.callGraph = {
      available: true, parser: 'typescript-compiler-api', unresolvedCalls: 0,
      nodes: [
        { id: 'src/user/service.ts#getUser', filePath: 'src/user/service.ts', name: 'getUser', qualifiedName: 'getUser', exported: true },
        { id: 'src/user/controller.ts#UserController.handleUser', filePath: 'src/user/controller.ts', name: 'handleUser', qualifiedName: 'UserController.handleUser', exported: true },
        { id: 'src/user/service.ts#UserContract', filePath: 'src/user/service.ts', name: 'UserContract', qualifiedName: 'UserContract', type: 'interface', exported: true }
      ],
      edges: [{ id: 'caller->callee', callerId: 'src/user/controller.ts#UserController.handleUser', calleeId: 'src/user/service.ts#getUser', confidence: 'high' }],
      referenceEdges: [{ id: 'controller=>contract', callerId: 'src/user/controller.ts#UserController.handleUser', calleeId: 'src/user/service.ts#UserContract', kind: 'references', confidence: 'high' }]
    };
    architecture.fileEdges = [{ source: 'src/user/controller.ts', target: 'src/user/service.ts', kind: 'import', confidence: 'high' }];
    let receivedContext;
    planner.modelPlanner = async (context) => {
      receivedContext = context;
      return {
        intentSummary: '优化用户查询', confidence: 'high',
        existingChanges: [{ filePath: 'src/user/service.ts', changeType: 'modify', purpose: '调整用户读取', blocks: [{ name: 'getUser', type: 'function', operation: 'modify', reason: '保持兼容' }] }],
        newFiles: [], featureChanges: [], implementationSteps: [], regressionConcerns: [], nonFunctionalRequirements: [], watchpoints: []
      };
    };
    const task = await planner.intake('p', { description: '优化 src/user/service.ts 用户查询性能并保持接口兼容', acceptanceCriteria: '查询响应结构和租户隔离行为必须保持不变' });
    assert.ok(receivedContext.codeIndex.callGraph.nodes.some((node) => node.id === 'src/user/controller.ts#UserController.handleUser'));
    assert.ok(receivedContext.codeIndex.callGraph.referenceEdges.some((edge) => edge.id === 'controller=>contract'));
    assert.equal(receivedContext.likelyImpactPreview.summary.directCallers, 1);
    assert.ok(receivedContext.likelyImpactPreview.affectedFeatures.length >= 1);
    assert.equal(task.impact.graphSummary.directCallers, 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('TaskPlanner gives runtime execution evidence to the model and carries it into agent watchpoints', async () => {
  const { dir, planner } = await fixture();
  try {
    let receivedContext;
    const dashboard = await planner.manager.dashboard('p');
    dashboard.architecture.callGraph = {
      available: true, nodes: [{ id: 'src/user/service.ts#getUser', filePath: 'src/user/service.ts', name: 'getUser', qualifiedName: 'getUser', type: 'function', line: 4, endLine: 8 }],
      edges: [], referenceEdges: [], unresolvedCallSites: []
    };
    planner.runtimeEvidenceProvider = () => ({
      available: true, windowHours: 24,
      summary: { totalSpans: 12, codeSpans: 8, mappedSpans: 7, errorSpans: 1 },
      features: [],
      symbols: [{ symbolId: 'src/user/service.ts#getUser', filePath: 'src/user/service.ts', qualifiedName: 'getUser', spanCount: 4, errorCount: 1, serviceVersions: ['2.4.0'] }],
      nestedEdges: []
    });
    planner.modelPlanner = async (context) => {
      receivedContext = context;
      return {
        intentSummary: '保持用户查询行为并完善租户边界', confidence: 'high',
        existingChanges: [{ filePath: 'src/user/service.ts', changeType: 'modify', purpose: '增强租户校验', blocks: [{ name: 'getUser', type: 'function', operation: 'modify', reason: '结合运行时高频路径保持兼容' }] }],
        newFiles: [], featureChanges: [], implementationSteps: [], regressionConcerns: [], nonFunctionalRequirements: [], watchpoints: []
      };
    };
    const task = await planner.intake('p', { description: '改进用户查询租户边界处理', acceptanceCriteria: '现有用户查询响应结构不变且不得跨租户读取' });
    assert.equal(receivedContext.likelyImpactPreview.runtimeEvidence.summary.totalSpans, 12);
    assert.equal(receivedContext.likelyImpactPreview.runtimeEvidence.changedCodeSymbols[0].qualifiedName, 'getUser');
    assert.ok(task.impact.runtimeEvidence.changedCodeSymbols.length === 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
