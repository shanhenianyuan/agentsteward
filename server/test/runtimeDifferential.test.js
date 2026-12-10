import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FeatureRegistry } from '../featureRegistry.js';

async function fixture(prefix = 'agentsteward-diff-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const registry = new FeatureRegistry(dir);
  await registry.init([{ id: 'p_diff' }]);
  const feature = await registry.upsertFeature('p_diff', {
    id: 'feat_checkout', name: '订单结算', description: '创建订单并完成结算',
    files: ['src/checkout.ts'], status: 'active'
  });
  return { dir, registry, feature };
}

function spans(featureId, { count = 10, version = '1.0.0', serviceCommit = '', errorCount = 0, durationMs = 80, serviceName = 'checkout-api', environment = 'staging' } = {}) {
  const observedAt = new Date().toISOString();
  return Array.from({ length: count }, (_, index) => ({
    observedAt, status: index < errorCount ? 'error' : 'ok', durationMs,
    serviceName, serviceVersion: version, serviceCommit, environment, featureIds: [featureId],
    filePath: 'src/checkout.ts', functionName: 'checkout', symbolId: 'src/checkout.ts#checkout',
    traceId: `${version}-${index}`, agentId: 'agent-checkout'
  }));
}

async function saveBaselineTest(registry, feature, testCase) {
  await registry.recordTestRun('p_diff', {
    stage: 'baseline', status: 'passed', command: 'npm test',
    featureIds: [feature.id], testCaseIds: [testCase.id],
    testResults: [{ testCaseId: testCase.id, status: 'passed', summary: '基线通过' }]
  });
}

test('runtime differential compares only a uniquely identified new service version and blocks verified regression', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    const testCase = await registry.upsertTestCase('p_diff', {
      id: 'tc_checkout', name: '订单正常结算', description: '有效订单可以完成结算并生成支付记录',
      command: 'npm test', featureIds: [feature.id], priority: 'critical'
    });
    await saveBaselineTest(registry, feature, testCase);
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10, durationMs: 80 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5, windowHours: 24 });
    assert.equal(baseline.status, 'captured');
    assert.equal(baseline.items[0].metrics.spanCount, 10);

    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '2.0.0', count: 10, errorCount: 4, durationMs: 500 }) });
    await registry.recordTestRun('p_diff', {
      stage: 'candidate', status: 'failed', command: 'npm test', featureIds: [feature.id],
      testCaseIds: [testCase.id], testResults: [{ testCaseId: testCase.id, status: 'failed', summary: '结算回归' }]
    });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    const result = comparison.features[0];
    assert.equal(result.candidateEvidence.mode, 'inferred-single-version');
    assert.deepEqual(result.candidateVersions, ['2.0.0']);
    assert.equal(result.candidate.spanCount, 10);
    assert.equal(result.status, 'regression');
    assert.equal(result.tests[0].status, 'regression');
    assert.equal(comparison.gate, 'block');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('continued traffic from the baseline version is never mistaken for candidate release telemetry', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 12, errorCount: 8, durationMs: 900 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidate.spanCount, 0);
    assert.equal(comparison.features[0].candidateEvidence.mode, 'same-version-or-unversioned');
    assert.equal(comparison.features[0].status, 'insufficient');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('mixed candidate service versions require human review instead of an automatic runtime verdict', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: [
      ...spans(feature.id, { version: '2.0.0', count: 5, errorCount: 3, durationMs: 700 }),
      ...spans(feature.id, { version: '2.1.0', count: 5, errorCount: 3, durationMs: 700 })
    ] });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'mixed-versions');
    assert.equal(comparison.features[0].candidate.spanCount, 10);
    assert.equal(comparison.features[0].status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('historical test regression blocks even when a feature has no runtime baseline', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    const testCase = await registry.upsertTestCase('p_diff', {
      id: 'tc_no_trace', name: '离线结算规则', description: '离线结算任务按指定规则计算应付金额',
      command: 'npm test', featureIds: [feature.id]
    });
    await saveBaselineTest(registry, feature, testCase);
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    assert.equal(baseline.status, 'tests-only');
    await registry.recordTestRun('p_diff', {
      stage: 'candidate', status: 'failed', command: 'npm test', featureIds: [feature.id],
      testCaseIds: [testCase.id], testResults: [{ testCaseId: testCase.id, status: 'failed', summary: '金额计算错误' }]
    });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].status, 'regression');
    assert.equal(comparison.features[0].tests[0].evidence, 'per-test-result');
    assert.equal(comparison.gate, 'block');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('aggregate suite failure is unattributed unless an exact test-case result is supplied', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    const first = await registry.upsertTestCase('p_diff', { id: 'tc_one', name: '规则一', description: '检查规则一的业务结果与边界条件', command: 'npm test', featureIds: [feature.id] });
    const second = await registry.upsertTestCase('p_diff', { id: 'tc_two', name: '规则二', description: '检查规则二的业务结果与边界条件', command: 'npm test', featureIds: [feature.id] });
    await registry.recordTestRun('p_diff', {
      stage: 'baseline', status: 'passed', command: 'npm test', featureIds: [feature.id],
      testCaseIds: [first.id, second.id], testResults: [
        { testCaseId: first.id, status: 'passed' }, { testCaseId: second.id, status: 'passed' }
      ]
    });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id] });
    await registry.recordTestRun('p_diff', { stage: 'candidate', status: 'failed', command: 'npm test', featureIds: [feature.id], testCaseIds: [first.id, second.id], summary: '测试套件失败但没有逐用例结果' });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id);
    assert.equal(comparison.features[0].testRegressions, 0);
    assert.equal(comparison.features[0].suiteFailureUnattributed, true);
    assert.ok(comparison.features[0].tests.every((item) => item.status === 'unattributed'));
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('explicit candidate version is compared independently of baseline traffic', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 8 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: [
      ...spans(feature.id, { version: '1.0.0', count: 8, errorCount: 8, durationMs: 1000 }),
      ...spans(feature.id, { version: '2.0.0', count: 8, errorCount: 4, durationMs: 500 })
    ] });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateVersion: '2.0.0' });
    assert.equal(comparison.features[0].candidate.spanCount, 8);
    assert.equal(comparison.features[0].candidateEvidence.mode, 'explicit-version');
    assert.equal(comparison.features[0].status, 'regression');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('same-hour traffic that predates capture is removed even when baseline and candidate service versions differ', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: [
      ...spans(feature.id, { version: '1.0.0', count: 10, durationMs: 90 }),
      ...spans(feature.id, { version: '2.0.0', count: 6, errorCount: 6, durationMs: 900 })
    ] });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], serviceVersion: '1.0.0', minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '2.0.0', count: 8, errorCount: 4, durationMs: 500 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateVersion: '2.0.0' });
    assert.equal(comparison.features[0].baseline.spanCount, 10);
    assert.equal(comparison.features[0].candidate.spanCount, 8, 'only post-capture v2 samples should be compared');
    assert.equal(comparison.features[0].status, 'regression');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('unversioned candidate observations are visible but cannot produce an automatic runtime pass', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '', count: 8, errorCount: 4, durationMs: 500 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'unattributed-version');
    assert.equal(comparison.features[0].candidate.spanCount, 8);
    assert.equal(comparison.features[0].status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('Git commit evidence separates candidate code when service.version is unchanged', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'b'.repeat(40), count: 10, errorCount: 4, durationMs: 650 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'inferred-single-commit');
    assert.deepEqual(comparison.features[0].candidateCommits, ['b'.repeat(40)]);
    assert.equal(comparison.features[0].candidate.spanCount, 10);
    assert.equal(comparison.features[0].status, 'regression');
    assert.equal(comparison.gate, 'block');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('explicit Git commit comparison subtracts same-hour spans received before baseline capture', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: [
      ...spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }),
      ...spans(feature.id, { version: '1.0.0', serviceCommit: 'b'.repeat(40), count: 5, errorCount: 5, durationMs: 900 })
    ] });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'b'.repeat(40), count: 8, errorCount: 4, durationMs: 700 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateCommit: 'b'.repeat(40) });
    assert.equal(comparison.features[0].candidate.spanCount, 8);
    assert.equal(comparison.features[0].candidateEvidence.mode, 'explicit-commit');
    assert.equal(comparison.features[0].candidateCommits[0], 'b'.repeat(40));
    assert.equal(comparison.features[0].candidateEvidence.identityUnchanged, true, 'candidate Commit was already present in the captured baseline');
    assert.equal(comparison.features[0].status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('P95 overflow bucket is an inconclusive latency signal, never an automatic stable verdict', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10, durationMs: 12000 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '2.0.0', count: 10, durationMs: 30000 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    const result = comparison.features[0];
    assert.equal(result.baseline.p95Saturated, true);
    assert.equal(result.candidate.p95Saturated, true);
    assert.equal(result.latencyEvidenceSaturated, true);
    assert.equal(result.p95IncreaseRatio, null);
    assert.equal(result.status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('old commit telemetry without service.version is excluded from unattributed candidate traffic', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '', serviceCommit: 'a'.repeat(40), count: 8, errorCount: 5, durationMs: 900 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidate.spanCount, 0);
    assert.equal(comparison.features[0].candidateEvidence.mode, 'same-version-or-unversioned');
    assert.equal(comparison.features[0].status, 'insufficient');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('a unique new Git commit is sufficient to identify candidate telemetry when service.version is absent', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '', serviceCommit: 'b'.repeat(40), count: 10, errorCount: 4, durationMs: 600 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5 });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'inferred-single-commit');
    assert.equal(comparison.features[0].candidate.spanCount, 10);
    assert.deepEqual(comparison.features[0].candidateCommits, ['b'.repeat(40)]);
    assert.equal(comparison.features[0].status, 'regression');
    assert.equal(comparison.gate, 'block');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('explicitly reusing the baseline service version cannot be treated as a verified new release', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10, durationMs: 100 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', count: 10, durationMs: 100 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateVersion: '1.0.0' });
    assert.equal(comparison.features[0].candidateEvidence.identityUnchanged, true);
    assert.equal(comparison.features[0].candidateEvidence.reliable, false);
    assert.equal(comparison.features[0].status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('new Git commit takes precedence when a caller supplies an unchanged service.version', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'b'.repeat(40), count: 10, errorCount: 4, durationMs: 600 }) });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateVersion: '1.0.0' });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'inferred-single-commit');
    assert.equal(comparison.features[0].candidateEvidence.reliable, true);
    assert.deepEqual(comparison.features[0].candidateCommits, ['b'.repeat(40)]);
    assert.equal(comparison.features[0].status, 'regression');
    assert.equal(comparison.gate, 'block');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('one explicit service version containing multiple Git commits requires manual review', async () => {
  const { dir, registry, feature } = await fixture();
  try {
    await registry.recordRuntimeObservations('p_diff', { observations: spans(feature.id, { version: '1.0.0', serviceCommit: 'a'.repeat(40), count: 10 }) });
    const baseline = await registry.captureRuntimeBaseline('p_diff', { featureIds: [feature.id], minSamples: 5 });
    await registry.recordRuntimeObservations('p_diff', { observations: [
      ...spans(feature.id, { version: '2.0.0', serviceCommit: 'b'.repeat(40), count: 5, errorCount: 3 }),
      ...spans(feature.id, { version: '2.0.0', serviceCommit: 'c'.repeat(40), count: 5, errorCount: 3 })
    ] });
    const comparison = registry.compareRuntimeBaseline('p_diff', baseline.id, { minSamples: 5, candidateVersion: '2.0.0' });
    assert.equal(comparison.features[0].candidateEvidence.mode, 'version-with-mixed-commits');
    assert.equal(comparison.features[0].candidateEvidence.reliable, false);
    assert.equal(comparison.features[0].status, 'watch');
    assert.equal(comparison.gate, 'manual_review');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
