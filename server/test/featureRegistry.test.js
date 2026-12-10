import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FeatureRegistry } from '../featureRegistry.js';

async function tempDir() { return fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-features-')); }

test('FeatureRegistry bootstraps feature domains from architecture and persists them', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'project_1' }]);
    const snapshot = await registry.ensure('project_1', {
      modules: [{ id: 'mod:src/services', name: 'src/services', path: 'src/services', files: [{ path: 'src/services/user.ts' }], dependencies: ['src/api'] }],
      files: [{ path: 'src/services/user.ts', module: 'src/services', symbols: [{ name: 'getUser', type: 'function', line: 4, exported: true }] }]
    });
    assert.equal(snapshot.features.length, 1);
    assert.equal(snapshot.features[0].status, 'needs_review');
    assert.equal(snapshot.features[0].symbols[0].name, 'getUser');
    const restored = new FeatureRegistry(dir);
    await restored.init([{ id: 'project_1' }]);
    assert.equal(restored.snapshot('project_1').features[0].name, 'src/services');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('FeatureRegistry versions feature and test case records and retains run history', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'p' }]);
    const feature = await registry.upsertFeature('p', { name: '用户查询', description: '提供用户查询能力', files: ['src/users.ts'], status: 'active' });
    const updated = await registry.upsertFeature('p', { id: feature.id, name: '用户查询', description: '提供用户查询及过滤能力', files: ['src/users.ts'], status: 'active' });
    assert.equal(updated.version, 2);
    const testCase = await registry.upsertTestCase('p', { name: '用户查询返回数据', description: '传入存在的用户 ID 后返回对应用户信息', command: 'npm test', featureIds: [feature.id], expectedBehavior: '返回匹配用户且不泄露其它用户数据' });
    await registry.recordTestRun('p', { stage: 'baseline', status: 'failed', command: 'npm test', featureIds: [feature.id], testCaseIds: [testCase.id], summary: 'one case failed', testResults: [{ testCaseId: testCase.id, status: 'passed', summary: 'case-specific result' }] });
    const snapshot = registry.snapshot('p');
    assert.equal(snapshot.testCases[0].lastResult.status, 'passed', 'per-case result must override aggregated command status');
    assert.equal(snapshot.testRuns[0].testResults[0].summary, 'case-specific result');
    assert.equal(snapshot.testRuns.length, 1);
    assert.equal(snapshot.history.length >= 4, true);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('FeatureRegistry rejects unsafe paths and arbitrary test commands', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'p' }]);
    await assert.rejects(() => registry.upsertFeature('p', { name: '越界功能', files: ['../../etc/passwd'] }), /非法相对路径/);
    await assert.rejects(() => registry.upsertTestCase('p', { name: 'bad', description: 'this is a long enough description', command: 'rm -rf /' }), /白名单/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('FeatureRegistry incrementally discovers new modules without overwriting human-managed feature mappings', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'p' }]);
    const firstArchitecture = {
      modules: [{ id: 'm1', name: 'src/billing', path: 'src/billing', files: [{ path: 'src/billing/invoice.ts' }], dependencies: [] }],
      files: [{ path: 'src/billing/invoice.ts', module: 'src/billing', symbols: [{ name: 'createInvoice', type: 'function', line: 1, exported: true }] }]
    };
    const first = await registry.ensure('p', firstArchitecture);
    const managed = await registry.upsertFeature('p', { id: first.features[0].id, name: '账单管理', modulePath: 'src/billing', files: ['src/billing/invoice.ts'], status: 'active', description: '人工确认的账单管理功能' });
    const expanded = await registry.ensure('p', {
      modules: [
        { id: 'm1', name: 'src/billing', path: 'src/billing', files: [{ path: 'src/billing/invoice.ts' }, { path: 'src/billing/export.ts' }], dependencies: ['src/storage'] },
        { id: 'm2', name: 'src/notifications', path: 'src/notifications', files: [{ path: 'src/notifications/email.ts' }], dependencies: [] }
      ],
      files: [
        { path: 'src/billing/invoice.ts', module: 'src/billing', symbols: [{ name: 'createInvoice', type: 'function', line: 1, exported: true }] },
        { path: 'src/billing/export.ts', module: 'src/billing', symbols: [{ name: 'exportInvoice', type: 'function', line: 1, exported: true }] },
        { path: 'src/notifications/email.ts', module: 'src/notifications', symbols: [{ name: 'sendEmail', type: 'function', line: 1, exported: true }] }
      ]
    });
    const preserved = expanded.features.find((item) => item.id === managed.id);
    assert.deepEqual(preserved.files, ['src/billing/invoice.ts'], 'human-curated file mappings must not be overwritten');
    assert.ok(expanded.features.some((item) => item.name === 'src/notifications' && item.status === 'needs_review'));
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('FeatureRegistry persists hourly runtime evidence and restores feature/symbol aggregates', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'runtime_project' }]);
    const feature = await registry.upsertFeature('runtime_project', {
      id: 'feat_runtime', name: '支付结算', description: '提交支付并完成结算状态更新',
      files: ['src/payment.ts'], symbols: [{ filePath: 'src/payment.ts', name: 'pay', qualifiedName: 'PaymentService.pay', type: 'method' }]
    });
    const testCase = await registry.upsertTestCase('runtime_project', {
      id: 'tc_payment', name: '支付成功', description: '有效支付请求返回成功并生成交易记录', command: 'npm test', featureIds: [feature.id]
    });
    const observedAt = new Date().toISOString();
    const result = await registry.recordRuntimeObservations('runtime_project', {
      received: 2,
      observations: [
        { observedAt, status: 'ok', durationMs: 30, rawFilePath: '/repo/src/payment.ts', filePath: 'src/payment.ts', functionName: 'pay', symbolId: 'src/payment.ts#PaymentService.pay', qualifiedName: 'PaymentService.pay', symbolConfidence: 'symbol-name', featureIds: [feature.id], featureMappingConfidence: 'symbol', testCaseId: testCase.id, agentId: 'coder-1', serviceName: 'payment-api', serviceVersion: '1.2.0', environment: 'staging', traceId: 'trace-1' },
        { observedAt, status: 'error', durationMs: 50, rawFilePath: '/repo/src/payment.ts', filePath: 'src/payment.ts', functionName: 'pay', symbolId: 'src/payment.ts#PaymentService.pay', qualifiedName: 'PaymentService.pay', symbolConfidence: 'symbol-name', featureIds: [feature.id], featureMappingConfidence: 'symbol', testCaseId: testCase.id, agentId: 'coder-1', serviceVersion: '1.2.0', traceId: 'trace-2' }
      ],
      nestedEdges: [{ fromSymbolId: 'src/api.ts#submit', toSymbolId: 'src/payment.ts#PaymentService.pay', observedAt, traceId: 'trace-2', agentId: 'coder-1' }]
    });
    assert.equal(result.accepted, 2);
    const restored = new FeatureRegistry(dir);
    await restored.init([{ id: 'runtime_project' }]);
    const evidence = restored.getRuntimeEvidence('runtime_project', 24, { callGraph: { nodes: [{ id: 'src/payment.ts#PaymentService.pay' }] } });
    assert.equal(evidence.summary.totalSpans, 2);
    assert.equal(evidence.summary.mappedSpans, 2);
    assert.equal(evidence.summary.errorSpans, 1);
    assert.equal(evidence.features[0].featureId, feature.id);
    assert.equal(evidence.features[0].spanCount, 2);
    assert.deepEqual(evidence.features[0].services, ['payment-api']);
    assert.deepEqual(evidence.features[0].environments, ['staging']);
    assert.equal(evidence.summary.uniqueServices, 1);
    assert.equal(evidence.summary.uniqueEnvironments, 1);
    assert.equal(evidence.symbols[0].averageDurationMs, 40);
    assert.equal(evidence.tests[0].testCaseId, testCase.id);
    assert.equal(evidence.nestedEdges.length, 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('FeatureRegistry exposes active features with no runtime spans as unobserved, not absent', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'p_unobserved' }]);
    await registry.upsertFeature('p_unobserved', { id: 'feat_rare', name: '低频结算任务', description: '定时执行低频结算任务', files: ['src/settlement.ts'], status: 'active' });
    const evidence = registry.getRuntimeEvidence('p_unobserved', 24, { callGraph: { nodes: [] } });
    assert.equal(evidence.features.length, 1);
    assert.equal(evidence.features[0].observed, false);
    assert.equal(evidence.summary.observedFeatures, 0);
    assert.equal(evidence.summary.unobservedFeatures, 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('FeatureRegistry retains bounded, privacy-safe samples for unmapped code spans', async () => {
  const dir = await tempDir();
  try {
    const registry = new FeatureRegistry(dir);
    await registry.init([{ id: 'p_unmapped' }]);
    await registry.upsertFeature('p_unmapped', { id: 'feat_auth', name: '身份认证', description: '用户身份认证与授权', files: ['src/auth.ts'], status: 'active' });
    const observedAt = new Date().toISOString();
    await registry.recordRuntimeObservations('p_unmapped', { observations: [{
      observedAt, status: 'error', durationMs: 15, rawFilePath: '/private/builds/worker-123/src/auth.ts', filePath: null,
      functionName: 'missingSymbol', namespace: 'AuthService', line: 88, pathConfidence: 'not-indexed', symbolConfidence: 'symbol-not-indexed',
      agentId: 'agent-a', serviceName: 'auth-api', serviceVersion: '2.0.0', environment: 'staging'
    }] });
    const evidence = registry.getRuntimeEvidence('p_unmapped', 24, {});
    assert.equal(evidence.summary.unmappedCodeSpans, 1);
    assert.equal(evidence.unmappedSamples.length, 1);
    assert.equal(evidence.unmappedSamples[0].functionName, 'missingSymbol');
    assert.equal(evidence.unmappedSamples[0].filePath, 'auth.ts');
    assert.equal(evidence.unmappedSamples[0].pathConfidence, 'not-indexed');
    assert.ok(!JSON.stringify(evidence.unmappedSamples).includes('/private/builds/worker-123'), 'absolute host path must not be persisted');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
