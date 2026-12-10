import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assessProjectHealth, HealthGovernance } from '../healthGovernance.js';

const now = Date.parse('2026-12-02T00:00:00.000Z');
const baseContext = () => ({
  nowMs: now,
  architecture: {
    files: [{ path: 'src/user/service.ts' }, { path: 'src/shared/types.ts' }],
    callGraph: { nodes: [{ id: 'n1', filePath: 'src/user/service.ts', name: 'getUser', qualifiedName: 'UserService.getUser' }] },
    callGraphSummary: { truncated: false, unresolvedCallSitesTruncated: false, nodes: 1, edges: 0 },
    parseErrors: 0, parserCoverage: { astFiles: 2 }
  },
  registry: {
    features: [{ id: 'feat_user', name: '用户查询', status: 'active', files: ['src/user/service.ts'], symbols: [{ filePath: 'src/user/service.ts', name: 'getUser', qualifiedName: 'UserService.getUser' }], testCaseIds: ['tc_user'] }],
    testCases: [{ id: 'tc_user', name: '查询用户', enabled: true, featureIds: ['feat_user'], command: 'npm test', lastResult: { status: 'passed', timestamp: '2026-12-01T00:00:00.000Z', commit: 'abc123' } }],
    runtimeComparisons: []
  },
  assurance: { contracts: [{ featureId: 'feat_user', status: 'active', version: 1 }], latestByFeature: { feat_user: { status: 'passed', proofId: 'proof_1', candidateCommit: 'abc12345', featureEntry: { status: 'passed' } } } },
  runtime: { windowHours: 24, features: [{ featureId: 'feat_user', observed: true, lastSeenAt: '2026-12-01T23:00:00.000Z' }] },
  git: { available: true, clean: true, latestCommit: { hash: 'abc12345' } },
  policy: { testFreshnessDays: 30, runtimeFreshnessDays: 14 }
});

test('health index is unavailable instead of defaulting to 100 when no feature or quality evidence exists', () => {
  const result = assessProjectHealth({
    nowMs: now,
    architecture: { files: [], callGraph: { nodes: [] }, callGraphSummary: { truncated: false, unresolvedCallSitesTruncated: false, nodes: 0, edges: 0 }, parseErrors: 0, parserCoverage: { astFiles: 0 } },
    registry: { features: [], testCases: [], runtimeComparisons: [] },
    assurance: { contracts: [], latestByFeature: {} },
    runtime: { windowHours: 24, features: [] },
    git: { available: false, clean: null, latestCommit: null },
    policy: { testFreshnessDays: 30, runtimeFreshnessDays: 14 }
  });
  assert.equal(result.score, null);
  assert.equal(result.status, 'insufficient_evidence');
  assert.match(result.scoreMethod, /暂不计算健康指数/);
});

test('healthy feature has complete contract/test/runtime evidence without findings', () => {
  const result = assessProjectHealth(baseContext());
  assert.equal(result.summary.activeFeatures, 1);
  assert.equal(result.summary.contractFeatures, 1);
  assert.equal(result.summary.testedFeatures, 1);
  assert.equal(result.summary.freshlyTestedFeatures, 1);
  assert.equal(result.summary.runtimeObservedFeatures, 1);
  assert.equal(result.findings.length, 0);
  assert.equal(result.status, 'healthy');
});

test('disabled tests do not count as coverage and produce a high confidence finding', () => {
  const context = baseContext();
  context.registry.testCases[0].enabled = false;
  const result = assessProjectHealth(context);
  assert.equal(result.summary.testedFeatures, 0);
  assert.ok(result.findings.some((item) => item.code === 'feature-test-coverage-missing' && item.severity === 'high'));
});

test('old commit test result is stale only when repository is clean and HEAD is comparable', () => {
  const context = baseContext();
  context.registry.testCases[0].lastResult.commit = 'deadbeef';
  let result = assessProjectHealth(context);
  assert.ok(result.findings.some((item) => item.code === 'test-evidence-stale'));
  context.git.clean = false;
  result = assessProjectHealth(context);
  assert.ok(!result.findings.some((item) => item.code === 'test-evidence-stale' && item.message.includes('当前干净工作区')));
});

test('failed test is a validation failure, not an assertion that production functionality is broken', () => {
  const context = baseContext();
  context.registry.testCases[0].lastResult.status = 'failed';
  const result = assessProjectHealth(context);
  const issue = result.findings.find((item) => item.code === 'test-last-result-failed');
  assert.ok(issue);
  assert.match(issue.message, /不直接证明生产功能已损坏/);
});

test('runtime missing observation is low confidence evidence gap, not a defect', () => {
  const context = baseContext();
  context.runtime.features = [];
  const result = assessProjectHealth(context);
  const issue = result.findings.find((item) => item.code === 'runtime-observation-gap');
  assert.equal(issue.severity, 'low');
  assert.equal(issue.confidence, 'low');
  assert.match(issue.message, /不代表功能未使用或存在缺陷/);
});

test('source and symbol drift are separately identified', () => {
  const context = baseContext();
  context.architecture.files = [];
  context.architecture.callGraph.nodes = [{ id: 'n2', filePath: 'src/user/service.ts', name: 'other', qualifiedName: 'Other' }];
  const result = assessProjectHealth(context);
  assert.ok(result.findings.some((item) => item.code === 'feature-source-drift'));
  assert.ok(result.findings.some((item) => item.code === 'feature-symbol-drift'));
});

test('runtime regression is surfaced as critical behavior drift', () => {
  const context = baseContext();
  context.registry.runtimeComparisons = [{ id: 'cmp_1', gate: 'block', candidateCommit: 'feed123', comparedAt: '2026-12-01T23:00:00.000Z', features: [{ featureId: 'feat_user', status: 'regression', reason: '错误率上升' }] }];
  const result = assessProjectHealth(context);
  assert.ok(result.findings.some((item) => item.code === 'runtime-regression-open' && item.severity === 'critical'));
  assert.equal(result.status, 'critical');
});

test('HealthGovernance persists findings, carries issue identity, and moves unresolved debt to manual confirmation after two absent scans', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_1' }]);
    const first = await service.scan('project_1', { ...baseContext(), registry: { ...baseContext().registry, testCases: [] } });
    const issue = first.issues.find((item) => item.code === 'feature-test-coverage-missing');
    assert.ok(issue);
    const updated = await service.updateIssue('project_1', issue.id, { status: 'in_progress', owner: 'QA', rationale: '安排补齐功能回归测试' });
    assert.equal(updated.status, 'in_progress');
    const cleanContext = baseContext();
    await service.scan('project_1', cleanContext);
    await service.scan('project_1', cleanContext);
    const snapshot = service.snapshot('project_1');
    const recovered = snapshot.issues.find((item) => item.id === issue.id);
    assert.equal(recovered.status, 'pending_confirmation');
    assert.ok(snapshot.integrity.entries >= 4);
    assert.ok(snapshot.integrity.signedEntries >= 4);
    const restarted = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await restarted.init([{ id: 'project_1' }]);
    assert.equal(restarted.snapshot('project_1').integrity.valid, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('critical debt cannot be closed without resolution evidence', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-critical-'));
  try {
    const service = new HealthGovernance(dir);
    await service.init([{ id: 'project_2' }]);
    const context = baseContext();
    context.registry.runtimeComparisons = [{ id: 'cmp_critical', gate: 'block', features: [{ featureId: 'feat_user', status: 'regression', reason: 'regression' }] }];
    const result = await service.scan('project_2', context);
    const issue = result.issues.find((item) => item.code === 'runtime-regression-open');
    await assert.rejects(() => service.updateIssue('project_2', issue.id, { status: 'resolved', rationale: '已经处理这个严重问题' }), /必须提供至少 8 个字符的可复核解决证据/);
    const resolved = await service.updateIssue('project_2', issue.id, { status: 'resolved', rationale: '已经修复并通过候选验证', resolutionEvidence: 'commit 1234abcd 的逐用例回归通过' });
    assert.equal(resolved.status, 'resolved');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HMAC ledger tampering is detected on restart and locks mutations', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-tamper-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_3' }]);
    await service.updatePolicy('project_3', { testFreshnessDays: 25, runtimeFreshnessDays: 10 });
    const file = path.join(dir, 'health-governance', 'project_3.json');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    data.audit[0].detail.testFreshnessDays = 999;
    await fs.writeFile(file, JSON.stringify(data));
    const restarted = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await restarted.init([{ id: 'project_3' }]);
    assert.equal(restarted.snapshot('project_3').integrity.valid, false);
    await assert.rejects(() => restarted.updatePolicy('project_3', { testFreshnessDays: 10 }), /已锁定/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a passed proof without an exact candidate commit is not counted as current evidence', () => {
  const context = baseContext();
  delete context.assurance.latestByFeature.feat_user.candidateCommit;
  const result = assessProjectHealth(context);
  assert.equal(result.summary.proofCurrentFeatures, 0);
  assert.ok(result.findings.some((item) => item.code === 'feature-proof-stale-commit'));
});

test('low-confidence runtime evidence gaps remain insufficient_evidence after persistence', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-low-'));
  try {
    const service = new HealthGovernance(dir);
    await service.init([{ id: 'project_low' }]);
    const context = baseContext();
    context.runtime.features = [];
    const result = await service.scan('project_low', context);
    assert.equal(result.report.status, 'insufficient_evidence');
    assert.equal(result.scan.status, 'insufficient_evidence');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('an issue reappearing after pending confirmation is reopened', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-reopen-'));
  try {
    const service = new HealthGovernance(dir);
    await service.init([{ id: 'project_reopen' }]);
    const missing = baseContext();
    missing.registry.testCases = [];
    const first = await service.scan('project_reopen', missing);
    const issueId = first.issues.find((item) => item.code === 'feature-test-coverage-missing').id;
    await service.scan('project_reopen', baseContext());
    await service.scan('project_reopen', baseContext());
    assert.equal(service.snapshot('project_reopen').issues.find((item) => item.id === issueId).status, 'pending_confirmation');
    const reappeared = await service.scan('project_reopen', missing);
    const issue = reappeared.issues.find((item) => item.id === issueId);
    assert.equal(issue.status, 'open');
    assert.equal(issue.previousStatus, 'reopened');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('online ledger tampering is detected by verify and locks subsequent mutations', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-online-tamper-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_online' }]);
    await service.updatePolicy('project_online', { testFreshnessDays: 21, runtimeFreshnessDays: 9 });
    const file = path.join(dir, 'health-governance', 'project_online.json');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    data.audit[0].actor = 'tampered';
    await fs.writeFile(file, JSON.stringify(data));
    const integrity = await service.verify('project_online');
    assert.equal(integrity.valid, false);
    await assert.rejects(() => service.updatePolicy('project_online', { testFreshnessDays: 10 }), /已锁定/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('malformed HMAC signatures fail closed without throwing a timingSafeEqual error', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-badsig-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_badsig' }]);
    await service.updatePolicy('project_badsig', { testFreshnessDays: 20 });
    const file = path.join(dir, 'health-governance', 'project_badsig.json');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    data.audit[0].signature = 'not-a-valid-hex-signature';
    await fs.writeFile(file, JSON.stringify(data));
    const restarted = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await restarted.init([{ id: 'project_badsig' }]);
    assert.equal(restarted.snapshot('project_badsig').integrity.valid, false);
    assert.match(restarted.snapshot('project_badsig').integrity.reason, /签名格式无效/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});


test('business debt state is protected by the signed audit commitment, not only by event hashes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-state-tamper-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_state' }]);
    const context = baseContext();
    context.registry.testCases = [];
    const result = await service.scan('project_state', context);
    assert.ok(result.issues.length > 0);
    const file = path.join(dir, 'health-governance', 'project_state.json');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    data.issues[0].owner = 'unauthorized-change';
    await fs.writeFile(file, JSON.stringify(data));
    const integrity = await service.verify('project_state');
    assert.equal(integrity.valid, false);
    assert.match(integrity.reason, /业务状态摘要/);
    await assert.rejects(() => service.updatePolicy('project_state', { testFreshnessDays: 5 }), /已锁定/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});


test('short abbreviated proof commit cannot be treated as exact current-version evidence', () => {
  const context = baseContext();
  context.assurance.latestByFeature.feat_user.candidateCommit = 'abc';
  const result = assessProjectHealth(context);
  assert.equal(result.summary.proofCurrentFeatures, 0);
  assert.ok(result.findings.some((item) => item.code === 'feature-proof-stale-commit'));
});

test('pending confirmation is a system-owned lifecycle state and cannot be manually assigned', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-pending-state-'));
  try {
    const service = new HealthGovernance(dir);
    await service.init([{ id: 'project_pending' }]);
    const context = baseContext();
    context.registry.testCases = [];
    const result = await service.scan('project_pending', context);
    const issue = result.issues.find((item) => item.code === 'feature-test-coverage-missing');
    await assert.rejects(() => service.updateIssue('project_pending', issue.id, { status: 'pending_confirmation', rationale: '不允许手工跳过缺失复核' }), /状态不受支持/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});


test('removing a required HMAC signature is detected even when the audit event hash is unchanged', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-health-signature-strip-'));
  try {
    const service = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await service.init([{ id: 'project_strip' }]);
    await service.updatePolicy('project_strip', { testFreshnessDays: 18 });
    const file = path.join(dir, 'health-governance', 'project_strip.json');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    delete data.audit[0].signature;
    await fs.writeFile(file, JSON.stringify(data));
    const restarted = new HealthGovernance(dir, { signingKey: 'test-signing-key-at-least-32-bytes-long' });
    await restarted.init([{ id: 'project_strip' }]);
    assert.equal(restarted.snapshot('project_strip').integrity.valid, false);
    assert.match(restarted.snapshot('project_strip').integrity.reason, /缺少必需的 HMAC 签名/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
