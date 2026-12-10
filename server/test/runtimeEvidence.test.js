import test from 'node:test';
import assert from 'node:assert/strict';
import { mapRuntimeSpans, resolveRuntimeFilePath, summarizeRuntimeEvidence } from '../runtimeEvidence.js';

function runtimeFixture() {
  const architecture = {
    files: [
      { path: 'src/auth.ts' },
      { path: 'src/ui.ts' },
      { path: 'src/other/auth.ts' }
    ],
    callGraph: { nodes: [
      { id: 'src/auth.ts#AuthService.login', filePath: 'src/auth.ts', name: 'login', qualifiedName: 'AuthService.login', type: 'method', line: 10, endLine: 25 },
      { id: 'src/auth.ts#hashPassword', filePath: 'src/auth.ts', name: 'hashPassword', qualifiedName: 'hashPassword', type: 'function', line: 30, endLine: 36 },
      { id: 'src/ui.ts#renderLogin', filePath: 'src/ui.ts', name: 'renderLogin', qualifiedName: 'renderLogin', type: 'function', line: 4, endLine: 18 }
    ] }
  };
  const registry = {
    features: [
      { id: 'feat_auth', name: '用户认证', status: 'active', files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'login', qualifiedName: 'AuthService.login' }] },
      { id: 'feat_ui', name: '登录界面', status: 'active', files: ['src/ui.ts'], symbols: [{ filePath: 'src/ui.ts', name: 'renderLogin', qualifiedName: 'renderLogin' }] }
    ],
    testCases: [{ id: 'tc_login', name: '登录成功', featureIds: ['feat_auth'] }]
  };
  return { architecture, registry };
}

test('absolute OTel paths map only when a unique indexed suffix exists', () => {
  const { architecture } = runtimeFixture();
  assert.deepEqual(resolveRuntimeFilePath('/workspace/project/src/auth.ts', architecture), {
    filePath: 'src/auth.ts', confidence: 'absolute-suffix', candidates: ['src/auth.ts']
  });
  const ambiguous = resolveRuntimeFilePath('/workspace/project/auth.ts', architecture);
  assert.equal(ambiguous.filePath, null);
  assert.equal(ambiguous.confidence, 'ambiguous-path');
  assert.equal(resolveRuntimeFilePath('../outside/auth.ts', architecture).filePath, null);
});

test('OTel spans map to exact code symbols and registered feature/test assets', () => {
  const { architecture, registry } = runtimeFixture();
  const now = new Date().toISOString();
  const mapped = mapRuntimeSpans({ architecture, registry, spans: [
    {
      projectId: 'p', traceId: 'trace-a', spanId: 'span-login', parentSpanId: '', timestamp: now, receivedAt: now,
      status: 'completed', durationMs: 25, agentId: 'agent-coder', serviceName: 'api', serviceVersion: '2.0.0',
      attributes: { 'code.filepath': '/workspace/project/src/auth.ts', 'code.function.name': 'login', 'code.namespace': 'AuthService', 'code.lineno': 14, 'test.case.id': 'tc_login' }
    }
  ] });
  assert.equal(mapped.observations.length, 1);
  assert.equal(mapped.observations[0].symbolId, 'src/auth.ts#AuthService.login');
  assert.deepEqual(mapped.observations[0].featureIds, ['feat_auth']);
  assert.equal(mapped.observations[0].testCaseId, 'tc_login');
  assert.equal(mapped.observations[0].symbolConfidence, 'symbol-name');
});

test('ambiguous or unindexed runtime code is retained as unmapped evidence, not guessed', () => {
  const { architecture, registry } = runtimeFixture();
  const mapped = mapRuntimeSpans({ architecture, registry, spans: [
    { traceId: 'trace-x', spanId: '1', timestamp: new Date().toISOString(), attributes: { 'code.filepath': '/tmp/nope.ts', 'code.function.name': 'danger' } },
    { traceId: 'trace-x', spanId: '2', timestamp: new Date().toISOString(), attributes: { 'code.filepath': '/repo/src/auth.ts', 'code.function.name': 'missingSymbol' } }
  ] });
  assert.equal(mapped.observations[0].symbolId, null);
  assert.equal(mapped.observations[1].symbolId, null);
  assert.equal(mapped.observations[1].featureIds.includes('feat_auth'), true, 'file-level feature association is retained with lower confidence');
  assert.equal(mapped.observations[1].featureMappingConfidence, 'file-only');
});

test('nested OTel spans create execution-nesting evidence without claiming language call edges', () => {
  const { architecture, registry } = runtimeFixture();
  const now = new Date().toISOString();
  const mapped = mapRuntimeSpans({ architecture, registry, spans: [
    { traceId: 't', spanId: 'parent', timestamp: now, attributes: { 'code.filepath': 'src/ui.ts', 'code.function.name': 'renderLogin' } },
    { traceId: 't', spanId: 'child', parentSpanId: 'parent', timestamp: now, attributes: { 'code.filepath': 'src/auth.ts', 'code.function.name': 'login', 'code.namespace': 'AuthService' } }
  ] });
  assert.equal(mapped.nestedEdges.length, 1);
  assert.equal(mapped.nestedEdges[0].fromSymbolId, 'src/ui.ts#renderLogin');
  assert.equal(mapped.nestedEdges[0].toSymbolId, 'src/auth.ts#AuthService.login');
});

test('windowed runtime summary aggregates counters and labels observation ratio as non-test coverage', () => {
  const { registry } = runtimeFixture();
  const now = new Date();
  const hour = new Date(now); hour.setUTCMinutes(0, 0, 0);
  const bucket = {
    hour: hour.toISOString(), totalSpans: 4, codeSpans: 3, mappedSpans: 2, unmappedCodeSpans: 1, errorSpans: 1,
    traceIds: ['t1', 't2'], agentIds: ['a1'], commitIds: ['abc123'],
    symbols: { 'src/auth.ts#AuthService.login': { symbolId: 'src/auth.ts#AuthService.login', filePath: 'src/auth.ts', qualifiedName: 'AuthService.login', spanCount: 2, errorCount: 1, durationMsTotal: 40, lastSeenAt: now.toISOString(), agents: ['a1'], serviceVersions: ['2.0.0'], serviceCommits: ['abc123'], commitCounts: { abc123: 2 }, traceIds: ['t1'], testCaseIds: ['tc_login'] } },
    features: { feat_auth: { featureId: 'feat_auth', spanCount: 2, errorCount: 1, durationMsTotal: 40, lastSeenAt: now.toISOString(), agents: ['a1'], serviceVersions: ['2.0.0'], serviceCommits: ['abc123'], commitCounts: { abc123: 2 }, traceIds: ['t1'], testCaseIds: ['tc_login'] } },
    tests: { tc_login: { testCaseId: 'tc_login', spanCount: 1, errorCount: 0, durationMsTotal: 20, lastSeenAt: now.toISOString(), agents: [], serviceVersions: [], traceIds: ['t1'], testCaseIds: ['tc_login'] } },
    nestedEdges: {}
  };
  const result = summarizeRuntimeEvidence({ updatedAt: now.toISOString(), hours: [bucket] }, registry, 24, now.getTime(), { callGraph: { nodes: [{ id: 'n1' }, { id: 'n2' }] } });
  assert.equal(result.summary.totalSpans, 4);
  assert.equal(result.summary.mappedSpans, 2);
  assert.equal(result.summary.errorSpans, 1);
  assert.equal(result.summary.symbolObservationRatio, 50);
  assert.equal(result.features[0].name, '用户认证');
  assert.equal(result.symbols[0].averageDurationMs, 20);
  assert.deepEqual(result.features.find((item) => item.featureId === 'feat_auth').serviceCommits, ['abc123']);
  assert.equal(result.summary.uniqueCommits, 1);
  assert.ok(result.limitations.some((item) => item.includes('不等于测试覆盖')));
});


test('runtime evidence returns the complete feature catalog with explicit unobserved status', () => {
  const { registry } = runtimeFixture();
  const now = new Date();
  const hour = new Date(now); hour.setUTCMinutes(0, 0, 0);
  const bucket = {
    hour: hour.toISOString(), totalSpans: 1, codeSpans: 1, mappedSpans: 1, unmappedCodeSpans: 0, errorSpans: 0,
    traceIds: ['t1'], agentIds: ['a1'],
    features: { feat_auth: { featureId: 'feat_auth', confidence: 'symbol', spanCount: 1, errorCount: 0, durationMsTotal: 12, lastSeenAt: now.toISOString(), agents: ['a1'], serviceVersions: ['1.0.0'], traceIds: ['t1'], testCaseIds: [] } },
    symbols: {}, tests: {}, nestedEdges: {}
  };
  const result = summarizeRuntimeEvidence({ hours: [bucket] }, registry, 24, now.getTime(), {});
  assert.equal(result.summary.observedFeatures, 1);
  assert.equal(result.summary.catalogFeatures, 2);
  assert.equal(result.summary.unobservedFeatures, 1);
  assert.equal(result.features.find((item) => item.featureId === 'feat_ui').observed, false);
  assert.match(result.features.find((item) => item.featureId === 'feat_ui').note, /不代表功能未使用/);
  assert.equal(result.timeline.length, 1);
  assert.equal(result.timeline[0].totalSpans, 1);
});


test('runtime symbol mapping refuses a function name whose reported source line contradicts the indexed block', () => {
  const { architecture, registry } = runtimeFixture();
  const mapped = mapRuntimeSpans({ architecture, registry, spans: [{
    traceId: 'trace-mismatch', spanId: 'span-mismatch', timestamp: new Date().toISOString(),
    attributes: { 'code.filepath': 'src/auth.ts', 'code.function.name': 'login', 'code.namespace': 'AuthService', 'code.lineno': 80 }
  }] });
  assert.equal(mapped.observations[0].symbolId, null);
  assert.equal(mapped.observations[0].symbolConfidence, 'line-mismatch');
});


test('runtime source mapping preserves Git revision as a first-class deployment identity', () => {
  const { architecture, registry } = runtimeFixture();
  const mapped = mapRuntimeSpans({ architecture, registry, spans: [{
    traceId: 'trace-commit', spanId: 'span-commit', timestamp: new Date().toISOString(),
    serviceVersion: '3.0.0', serviceCommit: 'deployed-sha-001',
    attributes: { 'code.filepath': 'src/auth.ts', 'code.function.name': 'login', 'code.namespace': 'AuthService' }
  }] });
  assert.equal(mapped.observations[0].serviceCommit, 'deployed-sha-001');
});
