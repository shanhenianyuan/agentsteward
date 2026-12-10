import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { EngineeringIntelligence, buildCausalAnalysis } from '../engineeringIntelligence.js';

async function fixture() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-engineering-'));
  const engine = new EngineeringIntelligence(dataDir);
  await engine.init([{ id: 'project_a' }]);
  const feature = {
    id: 'feat_account', name: '账户管理', status: 'active',
    description: '账户资料读取与更新', files: ['src/account/service.ts'],
    symbols: [
      { filePath: 'src/account/service.ts', name: 'loadAccount', qualifiedName: 'AccountService.loadAccount' },
      { filePath: 'src/account/service.ts', name: 'updateAccount', qualifiedName: 'AccountService.updateAccount' }
    ], acceptanceCriteria: ['已存在账户可以读取', '更新账户后返回最新资料'], testCaseIds: []
  };
  return { dataDir, engine, feature };
}

test('test synthesis proposes deterministic drafts for affected features without enabling or executing them', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const result = await engine.synthesizeTestDrafts('project_a', {
      task: { id: 'plan_1', description: '调整账户服务', acceptanceCriteria: '保持账户读取和更新行为', impact: { affectedFeatures: [{ featureId: feature.id, relationship: 'direct', affectedSymbols: ['src/account/service.ts#AccountService.updateAccount'] }] } },
      registry: { features: [feature], testCases: [] }
    });
    assert.ok(result.drafts.length >= 2);
    assert.ok(result.drafts.every((draft) => draft.status === 'draft'));
    assert.ok(result.drafts.every((draft) => draft.codeDraft.includes('NOT executable')));
    assert.ok(result.drafts.every((draft) => draft.command === 'npm test'));
    assert.equal(engine.snapshot('project_a').testDrafts.length, result.drafts.length);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('test draft approval creates a disabled registry case and never activates it automatically', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const { drafts } = await engine.synthesizeTestDrafts('project_a', {
      task: { id: 'plan_2', impact: { affectedFeatures: [{ featureId: feature.id }] } }, registry: { features: [feature], testCases: [] }
    });
    const calls = [];
    const registry = { upsertTestCase: async (_project, input) => { calls.push(input); return { id: 'tc_generated', ...input }; } };
    const approved = await engine.approveTestDraft('project_a', drafts[0].id, registry, 'reviewer');
    assert.equal(approved.draft.status, 'implementation_required');
    assert.equal(calls[0].enabled, false);
    assert.equal(approved.testCase.enabled, false);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('test draft cannot be verified without exact per-case result and commit', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const { drafts } = await engine.synthesizeTestDrafts('project_a', { task: { impact: { affectedFeatures: [{ featureId: feature.id }] } }, registry: { features: [feature], testCases: [] } });
    const approved = await engine.approveTestDraft('project_a', drafts[0].id, { upsertTestCase: async () => ({ id: 'tc_exact' }) });
    await assert.rejects(() => engine.markTestDraftVerified('project_a', drafts[0].id, { status: 'passed', commit: 'abc', testResults: [] }), /逐用例通过结果/);
    await assert.rejects(() => engine.markTestDraftVerified('project_a', drafts[0].id, { status: 'passed', testResults: [{ testCaseId: 'tc_exact', status: 'passed' }] }), /Git Commit/);
    assert.equal(engine.getTestDraft('project_a', drafts[0].id).status, 'implementation_required');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('verified test draft activation requires same passing commit in feature registry', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const { drafts } = await engine.synthesizeTestDrafts('project_a', { task: { impact: { affectedFeatures: [{ featureId: feature.id }] } }, registry: { features: [feature], testCases: [] } });
    const approved = await engine.approveTestDraft('project_a', drafts[0].id, { upsertTestCase: async () => ({ id: 'tc_same' }) });
    await engine.markTestDraftVerified('project_a', drafts[0].id, { id: 'run_1', status: 'passed', commit: 'a'.repeat(40), testResults: [{ testCaseId: 'tc_same', status: 'passed' }] });
    let enabled = false;
    const registry = {
      snapshot: () => ({ testCases: [{ id: 'tc_same', lastResult: { status: 'passed', commit: 'b'.repeat(40) } }] }),
      upsertTestCase: async () => { enabled = true; return { id: 'tc_same', enabled: true }; }
    };
    await assert.rejects(() => engine.activateVerifiedDraft('project_a', drafts[0].id, registry), /Commit 不一致/);
    registry.snapshot = () => ({ testCases: [{ id: 'tc_same', lastResult: { status: 'passed', commit: 'a'.repeat(40) } }] });
    const activated = await engine.activateVerifiedDraft('project_a', drafts[0].id, registry);
    assert.equal(enabled, true);
    assert.equal(activated.draft.status, 'active');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('cross-feature analysis combines static, runtime, commit and failing-test evidence but labels it association', () => {
  const comparison = {
    id: 'cmp_1', projectId: 'project_a', taskId: 'plan_1', baselineId: 'base_1', candidateCommit: 'b'.repeat(40),
    features: [{
      featureId: 'feat_account', featureName: '账户管理', status: 'regression',
      candidate: { services: ['account-api'], environments: ['staging'], spanCount: 80, errorCount: 12 },
      baseline: { services: ['account-api'], environments: ['staging'] },
      candidateCommits: ['b'.repeat(40)], candidateCommit: 'b'.repeat(40),
      tests: [{ testCaseId: 'tc_account', status: 'regression' }], reason: '错误率明显上升'
    }]
  };
  const task = {
    id: 'plan_1', integratedCommit: 'b'.repeat(40),
    plan: { existingChanges: [{ filePath: 'src/account/service.ts', blocks: [{ name: 'updateAccount' }] }], newFiles: [] },
    impact: {
      targets: { files: ['src/account/service.ts'], symbols: [{ filePath: 'src/account/service.ts', name: 'updateAccount' }], resolvedSymbolIds: ['changed-symbol'] },
      affectedFeatures: [{ featureId: 'feat_account', relationship: 'direct' }],
      affectedSymbols: [{ filePath: 'src/account/service.ts', name: 'updateAccount', qualifiedName: 'AccountService.updateAccount' }]
    }
  };
  const registry = {
    features: [{ id: 'feat_account', name: '账户管理', files: ['src/account/service.ts'], symbols: [{ name: 'loadAccount', qualifiedName: 'AccountService.loadAccount' }] }],
    testCases: [{ id: 'tc_account', name: '读取账户回归', featureIds: ['feat_account'] }]
  };
  const runtimeEvidence = {
    features: [{ featureId: 'feat_account', observed: true }],
    nestedEdges: [{ fromSymbolId: 'changed-symbol', toSymbolId: 'load-symbol', fromName: 'AccountService.updateAccount', toName: 'AccountService.loadAccount', spanCount: 18 }]
  };
  const result = buildCausalAnalysis({ comparison, task, registry, runtimeEvidence });
  assert.equal(result.findings[0].assessment, 'strong_association');
  assert.equal(result.findings[0].candidateCommit, 'b'.repeat(40));
  assert.match(result.findings[0].conclusion, /不是严格因果证明/);
  assert.ok(result.findings[0].evidence.length >= 4);
});

test('causal analysis does not manufacture attribution when no evidence connects the regression to a task', () => {
  const comparison = { id: 'cmp_2', projectId: 'project_a', features: [{ featureId: 'feat_other', featureName: '其他功能', status: 'regression', candidate: { spanCount: 3 }, baseline: {}, candidateCommits: [], tests: [] }] };
  const task = { id: 'plan_2', plan: { existingChanges: [], newFiles: [] }, impact: { targets: { files: [], symbols: [], resolvedSymbolIds: [] }, affectedFeatures: [], affectedSymbols: [] } };
  const registry = { features: [{ id: 'feat_other', name: '其他功能', files: ['src/other.ts'], symbols: [] }], testCases: [] };
  const result = buildCausalAnalysis({ comparison, task, registry, runtimeEvidence: { features: [], nestedEdges: [] } });
  assert.equal(result.findings[0].assessment, 'insufficient_evidence');
  assert.equal(result.findings[0].associationScore, 0);
});

test('repair proposal approval only creates a normal task plan and does not create a safety worktree', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const analysis = await engine.analyzeCausality('project_a', {
      id: 'cmp_repair', projectId: 'project_a', taskId: 'plan_original', baselineId: 'base_1',
      features: [{ featureId: feature.id, featureName: feature.name, status: 'regression', candidate: { spanCount: 100, errorCount: 20, services: ['api'], environments: ['staging'] }, baseline: { services: ['api'], environments: ['staging'] }, candidateCommits: ['b'.repeat(40)], tests: [] }]
    }, { id: 'plan_original', integratedCommit: 'b'.repeat(40), plan: { existingChanges: [{ filePath: 'src/account/service.ts', blocks: [{ name: 'updateAccount' }] }] }, impact: { targets: { files: ['src/account/service.ts'], symbols: [], resolvedSymbolIds: [] }, affectedFeatures: [{ featureId: feature.id, relationship: 'direct' }], affectedSymbols: [] } }, { features: [feature], testCases: [] }, { features: [], nestedEdges: [] });
    const proposal = await engine.proposeRepair('project_a', analysis.id, { features: [feature], testCases: [] });
    let intakeArgs;
    const result = await engine.approveRepair('project_a', proposal.id, { intake: async (_project, input) => { intakeArgs = input; return { id: 'plan_repair', status: 'plan_review' }; } }, 'reviewer');
    assert.equal(result.proposal.status, 'task_created');
    assert.equal(result.task.status, 'plan_review');
    assert.match(intakeArgs.description, /回归修复任务/);
    assert.match(intakeArgs.acceptanceCriteria, /人工审批/);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

 test('engineering intelligence persists drafts and causal reports across restart', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    await engine.synthesizeTestDrafts('project_a', { task: { id: 'plan_persist', impact: { affectedFeatures: [{ featureId: feature.id }] } }, registry: { features: [feature], testCases: [] } });
    const restarted = new EngineeringIntelligence(dataDir);
    await restarted.init([{ id: 'project_a' }]);
    assert.ok(restarted.snapshot('project_a').testDrafts.length > 0);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('disabled generated test cases do not count as existing feature coverage', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const result = await engine.synthesizeTestDrafts('project_a', {
      task: { id: 'plan_disabled', impact: { affectedFeatures: [{ featureId: feature.id }] } },
      registry: {
        features: [feature],
        testCases: [{ id: 'tc_disabled', name: '待实现草案', featureIds: [feature.id], enabled: false, symbols: [] }]
      }
    });
    assert.ok(result.drafts.some((draft) => draft.name.includes('核心行为保护')));
    assert.ok(result.drafts.some((draft) => draft.name.includes('受影响符号覆盖')));
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('model-generated drafts are matched by draft ID, not collapsed by feature ID', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    let receivedDrafts = [];
    const result = await engine.synthesizeTestDrafts('project_a', {
      task: { id: 'plan_model', impact: { affectedFeatures: [{ featureId: feature.id }] } },
      registry: { features: [feature], testCases: [] },
      generator: async (context) => {
        receivedDrafts = context.drafts;
        return [...context.drafts].reverse().map((draft) => ({
          draftId: draft.draftId,
          featureId: draft.featureId,
          name: draft.name,
          description: draft.description,
          codeDraft: `// model draft for ${draft.draftId}`
        }));
      }
    });
    assert.ok(receivedDrafts.length >= 2);
    assert.equal(new Set(receivedDrafts.map((item) => item.draftId)).size, receivedDrafts.length);
    for (const draft of result.drafts) assert.ok(draft.codeDraft.includes(draft.id));
    assert.equal(result.mode, 'model-assisted');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('approving the same generated test draft is idempotent and reuses a deterministic test case ID', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const { drafts } = await engine.synthesizeTestDrafts('project_a', {
      task: { impact: { affectedFeatures: [{ featureId: feature.id }] } }, registry: { features: [feature], testCases: [] }
    });
    const records = new Map();
    const registry = {
      upsertTestCase: async (_projectId, input) => { records.set(input.id, { ...input }); return { ...input }; },
      snapshot: () => ({ testCases: [...records.values()] })
    };
    const first = await engine.approveTestDraft('project_a', drafts[0].id, registry);
    const second = await engine.approveTestDraft('project_a', drafts[0].id, registry);
    assert.equal(first.testCase.id, second.testCase.id);
    assert.equal(records.size, 1);
    assert.equal(second.draft.status, 'implementation_required');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('repair proposal is blocked when regression evidence is insufficient', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const comparison = {
      id: 'cmp_low', projectId: 'project_a', taskId: 'plan_low', baselineId: 'base_low',
      features: [{ featureId: feature.id, featureName: feature.name, status: 'regression', candidate: { spanCount: 2 }, baseline: {}, candidateCommits: [], tests: [] }]
    };
    const task = { id: 'plan_low', plan: { existingChanges: [], newFiles: [] }, impact: { targets: { files: [], symbols: [], resolvedSymbolIds: [] }, affectedFeatures: [], affectedSymbols: [] } };
    const analysis = await engine.analyzeCausality('project_a', comparison, task, { features: [feature], testCases: [] }, { features: [], nestedEdges: [] });
    assert.equal(analysis.findings[0].assessment, 'insufficient_evidence');
    await assert.rejects(() => engine.proposeRepair('project_a', analysis.id, { features: [feature], testCases: [] }), /证据/);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('repair plan inherits a safe verification command from the affected feature tests', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const comparison = {
      id: 'cmp_pytest', projectId: 'project_a', taskId: 'plan_pytest', baselineId: 'base_pytest', candidateCommit: 'c'.repeat(40),
      features: [{ featureId: feature.id, featureName: feature.name, status: 'regression', candidate: { spanCount: 100, errorCount: 20, services: ['account-api'], environments: ['staging'] }, baseline: { services: ['account-api'], environments: ['staging'] }, candidateCommits: ['c'.repeat(40)], tests: [] }]
    };
    const task = { id: 'plan_pytest', integratedCommit: 'c'.repeat(40), plan: { existingChanges: [{ filePath: 'src/account/service.ts', blocks: [{ name: 'updateAccount' }] }] }, impact: { targets: { files: ['src/account/service.ts'], symbols: [], resolvedSymbolIds: [] }, affectedFeatures: [{ featureId: feature.id, relationship: 'direct' }], affectedSymbols: [] } };
    const registry = { features: [feature], testCases: [{ id: 'tc_pytest', name: '账户测试', featureIds: [feature.id], command: 'pytest', enabled: true }] };
    const analysis = await engine.analyzeCausality('project_a', comparison, task, registry, { features: [], nestedEdges: [] });
    const proposal = await engine.proposeRepair('project_a', analysis.id, registry);
    const repeatedProposal = await engine.proposeRepair('project_a', analysis.id, registry);
    assert.equal(repeatedProposal.id, proposal.id);
    assert.equal(proposal.verificationCommand, 'pytest');
    let intakeArgs;
    let intakeCount = 0;
    const planner = {
      intake: async (_project, input) => { intakeCount += 1; intakeArgs = input; return { id: 'plan_pytest_repair', status: 'plan_review' }; },
      get: () => ({ id: 'plan_pytest_repair', status: 'plan_review' })
    };
    const firstApproval = await engine.approveRepair('project_a', proposal.id, planner);
    const secondApproval = await engine.approveRepair('project_a', proposal.id, planner);
    assert.equal(intakeArgs.verificationCommand, 'pytest');
    assert.equal(intakeCount, 1);
    assert.equal(firstApproval.task.id, secondApproval.task.id);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});


test('repair proposal requires likely or strong association, not a possible-only static hint', async () => {
  const { dataDir, engine, feature } = await fixture();
  try {
    const comparison = {
      id: 'cmp_possible', projectId: 'project_a', taskId: 'plan_possible', baselineId: 'base_possible',
      features: [{ featureId: feature.id, featureName: feature.name, status: 'regression', candidate: { spanCount: 2 }, baseline: {}, candidateCommits: [], tests: [] }]
    };
    const task = {
      id: 'plan_possible',
      plan: { existingChanges: [{ filePath: 'src/account/service.ts', blocks: [{ name: 'updateAccount' }] }] },
      impact: { targets: { files: ['src/account/service.ts'], symbols: [], resolvedSymbolIds: [] }, affectedFeatures: [{ featureId: feature.id, relationship: 'direct' }], affectedSymbols: [] }
    };
    const analysis = await engine.analyzeCausality('project_a', comparison, task, { features: [feature], testCases: [] }, { features: [], nestedEdges: [] });
    assert.equal(analysis.findings[0].assessment, 'possible_association');
    await assert.rejects(() => engine.proposeRepair('project_a', analysis.id, { features: [feature], testCases: [] }), /较强或高度关联/);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});
