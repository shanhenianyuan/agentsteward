import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCodeImpact } from '../impactAnalysis.js';

function fixture() {
  const nodes = [
    { id: 'src/auth.ts#loadUser', filePath: 'src/auth.ts', name: 'loadUser', qualifiedName: 'loadUser', type: 'function', line: 10, exported: true },
    { id: 'src/ui.ts#renderUser', filePath: 'src/ui.ts', name: 'renderUser', qualifiedName: 'renderUser', type: 'function', line: 20, exported: false },
    { id: 'src/app.ts#buildPage', filePath: 'src/app.ts', name: 'buildPage', qualifiedName: 'buildPage', type: 'function', line: 30, exported: true }
  ];
  return {
    architecture: {
      callGraph: {
        available: true, parser: 'typescript-compiler-api', nodes,
        edges: [
          { id: 'ui->auth', callerId: 'src/ui.ts#renderUser', calleeId: 'src/auth.ts#loadUser', kind: 'calls' },
          { id: 'app->ui', callerId: 'src/app.ts#buildPage', calleeId: 'src/ui.ts#renderUser', kind: 'calls' }
        ], unresolvedCalls: 2
      },
      fileEdges: [
        { source: 'src/ui.ts', target: 'src/auth.ts', confidence: 'high' },
        { source: 'src/app.ts', target: 'src/ui.ts', confidence: 'high' }
      ],
      files: [
        { path: 'src/auth.ts', module: 'src', symbols: [] },
        { path: 'src/ui.ts', module: 'src', symbols: [] },
        { path: 'src/app.ts', module: 'src', symbols: [] }
      ]
    },
    registry: {
      features: [
        { id: 'feat_auth', name: '用户认证', status: 'active', files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }], testCaseIds: ['tc_auth'] },
        { id: 'feat_ui', name: '用户界面', status: 'active', files: ['src/app.ts'], symbols: [{ filePath: 'src/app.ts', name: 'buildPage' }], testCaseIds: ['tc_ui'] }
      ],
      testCases: [
        { id: 'tc_auth', name: '认证成功', enabled: true, featureIds: ['feat_auth'], priority: 'critical' },
        { id: 'tc_ui', name: '用户页渲染', enabled: true, featureIds: ['feat_ui'], priority: 'high' },
        { id: 'tc_other', name: '无关功能', enabled: true, featureIds: ['feat_else'], priority: 'normal' }
      ]
    }
  };
}

test('impact analysis walks direct and transitive callers and maps affected features/tests', () => {
  const { architecture, registry } = fixture();
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] } });
  assert.equal(result.summary.changedSymbols, 1);
  assert.equal(result.summary.directCallers, 1);
  assert.equal(result.summary.transitiveCallers, 1);
  assert.deepEqual(result.affectedModules, ['src']);
  assert.ok(result.affectedFeatures.some((item) => item.featureId === 'feat_auth' && item.relationship === 'direct'));
  assert.ok(result.affectedFeatures.some((item) => item.featureId === 'feat_ui' && item.relationship === 'transitive-call'));
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_auth'));
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_ui'));
  assert.ok(!result.impactedTestCases.some((item) => item.id === 'tc_other'));
  assert.ok(result.graph.edges.some((item) => item.kind === 'calls'));
});

test('file-only target conservatively resolves every indexed symbol in the file', () => {
  const { architecture, registry } = fixture();
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'] } });
  assert.equal(result.summary.changedSymbols, 1);
  assert.equal(result.summary.impactedFiles, 3);
});

test('missing call graph is explicitly reported and not represented as proven safety', () => {
  const result = analyzeCodeImpact({
    architecture: { callGraph: { available: false, reason: 'typescript missing', nodes: [], edges: [] }, fileEdges: [], files: [] },
    registry: { features: [], testCases: [] }, target: { files: ['src/a.ts'] }
  });
  assert.equal(result.index.available, false);
  assert.equal(result.summary.regressionCoverage, 0);
  assert.ok(result.risks.some((item) => item.code === 'callgraph-unavailable'));
  assert.ok(result.limitations.length >= 2);
});

test('test cases can be selected by explicit file and symbol selectors', () => {
  const { architecture } = fixture();
  const registry = {
    features: [],
    testCases: [
      { id: 'tc_file', name: 'file scoped', enabled: true, filePaths: ['src/ui.ts'], priority: 'normal' },
      { id: 'tc_symbol', name: 'symbol scoped', enabled: true, symbols: [{ filePath: 'src/app.ts', name: 'buildPage' }], priority: 'high' }
    ]
  };
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'] } });
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_file'));
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_symbol'));
});

test('unresolvable planned symbol falls back to file-wide impact and raises a high risk', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.nodes.push({ id: 'src/auth.ts#refreshSession', filePath: 'src/auth.ts', name: 'refreshSession', qualifiedName: 'refreshSession', exported: false });
  const result = analyzeCodeImpact({
    architecture, registry,
    target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'AuthService.nonExistingMethod' }] }
  });
  assert.equal(result.summary.changedSymbols, 2);
  assert.equal(result.summary.unresolvedTargets, 1);
  assert.ok(result.risks.some((item) => item.code === 'symbol-target-unresolved' && item.level === 'high'));
});

test('feature-owned historical test case IDs are selected even without duplicated feature selectors', () => {
  const { architecture } = fixture();
  const registry = {
    features: [{ id: 'feat_auth', name: '认证', status: 'active', files: ['src/auth.ts'], symbols: [], testCaseIds: ['tc_owned'] }],
    testCases: [{ id: 'tc_owned', name: 'feature-owned test', enabled: true, command: 'npm test', priority: 'critical' }]
  };
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'] } });
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_owned'));
  assert.equal(result.untestedFeatures.length, 0);
});

test('contract reference graph propagates interface changes to dependent features and regression tests', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.nodes.push({ id: 'src/contracts.ts#UserContract', filePath: 'src/contracts.ts', name: 'UserContract', qualifiedName: 'UserContract', type: 'interface', exported: true });
  architecture.callGraph.nodes.push({ id: 'src/view.ts#renderUser', filePath: 'src/view.ts', name: 'renderUser', qualifiedName: 'renderUser', type: 'function', exported: true });
  architecture.callGraph.referenceEdges = [
    { id: 'view=>contract', callerId: 'src/view.ts#renderUser', calleeId: 'src/contracts.ts#UserContract', kind: 'references' }
  ];
  architecture.files.push({ path: 'src/contracts.ts', module: 'src', symbols: [] }, { path: 'src/view.ts', module: 'src', symbols: [] });
  registry.features.push({ id: 'feat_view', name: '用户资料视图', status: 'active', files: ['src/view.ts'], symbols: [{ filePath: 'src/view.ts', name: 'renderUser', qualifiedName: 'renderUser' }], testCaseIds: ['tc_view'] });
  registry.testCases.push({ id: 'tc_view', name: '用户资料视图兼容性', enabled: true, featureIds: ['feat_view'], priority: 'critical' });
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/contracts.ts'], symbols: [{ filePath: 'src/contracts.ts', qualifiedName: 'UserContract' }] } });
  assert.equal(result.summary.directReferences, 1);
  assert.ok(result.affectedSymbols.some((item) => item.id === 'src/view.ts#renderUser' && item.relation === 'direct-reference'));
  assert.ok(result.affectedFeatures.some((item) => item.featureId === 'feat_view' && item.relationship === 'contract-reference'));
  assert.ok(result.impactedTestCases.some((item) => item.id === 'tc_view'));
  assert.ok(result.risks.some((item) => item.code === 'public-contract-change' && item.level === 'high'));
  assert.ok(result.graph.edges.some((item) => item.kind === 'references'));
});

test('truncated call and reference index is a high-risk blind spot, not a clean impact result', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.truncated = true;
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'] } });
  assert.equal(result.index.truncated, true);
  assert.ok(result.risks.some((item) => item.code === 'callgraph-index-truncated' && item.level === 'high'));
});

test('unresolved call risks are scoped to changed caller paths when call-site ownership exists', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.unresolvedCalls = 2;
  architecture.callGraph.unresolvedCallSites = [
    { callerId: 'src/ui.ts#renderUser', callerFile: 'src/ui.ts', line: 22, expression: 'dynamicHandler()' },
    { callerId: 'src/other.ts#unrelated', callerFile: 'src/other.ts', line: 9, expression: 'plugin.invoke()' }
  ];
  architecture.callGraph.nodes.push({ id: 'src/other.ts#unrelated', filePath: 'src/other.ts', name: 'unrelated', qualifiedName: 'unrelated', type: 'function' });
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] } });
  assert.equal(result.index.unresolvedCalls, 2);
  assert.equal(result.index.affectedUnresolvedCalls, 1);
  assert.equal(result.affectedUnresolvedCallSites.length, 1);
  assert.equal(result.affectedUnresolvedCallSites[0].callerFile, 'src/ui.ts');
  assert.ok(result.risks.some((item) => item.code === 'unresolved-call-sites'));
});

test('unrelated unresolved sites do not inflate the risk level for a task', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.unresolvedCalls = 3;
  architecture.callGraph.unresolvedCallSites = [
    { callerId: 'src/other.ts#plugin', callerFile: 'src/other.ts', line: 4, expression: 'plugin.run()' }
  ];
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] } });
  assert.equal(result.index.affectedUnresolvedCalls, 0);
  assert.ok(!result.risks.some((item) => item.code === 'unresolved-call-sites'));
});

test('impact traversal depth limit is explicitly high risk instead of silently returning a partial graph', () => {
  const nodes = Array.from({ length: 9 }, (_, index) => ({
    id: `src/n${index}.ts#fn${index}`, filePath: `src/n${index}.ts`, name: `fn${index}`, qualifiedName: `fn${index}`, type: 'function'
  }));
  const edges = [];
  for (let index = 1; index < nodes.length; index += 1) {
    edges.push({ callerId: nodes[index].id, calleeId: nodes[index - 1].id });
  }
  const result = analyzeCodeImpact({
    architecture: { callGraph: { available: true, nodes, edges, referenceEdges: [], unresolvedCalls: 0 }, fileEdges: [], files: nodes.map((node) => ({ path: node.filePath, module: 'src' })) },
    registry: { features: [], testCases: [] },
    target: { files: ['src/n0.ts'], symbols: [{ filePath: 'src/n0.ts', name: 'fn0' }] }
  });
  assert.equal(result.index.impactTraversalTruncated, true);
  assert.equal(result.summary.impactTraversalTruncated, true);
  assert.ok(result.risks.some((item) => item.code === 'impact-propagation-truncated' && item.level === 'high'));
});

test('truncated unresolved-call evidence is treated as incomplete impact index', () => {
  const { architecture, registry } = fixture();
  architecture.callGraph.unresolvedCallSitesTruncated = true;
  const result = analyzeCodeImpact({ architecture, registry, target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] } });
  assert.equal(result.index.unresolvedCallSitesTruncated, true);
  assert.ok(result.risks.some((item) => item.code === 'callgraph-index-truncated' && item.level === 'high'));
});

test('impact analysis overlays runtime observations on changed symbols and affected feature assets', () => {
  const { architecture, registry } = fixture();
  const runtimeEvidence = {
    available: true, windowHours: 24,
    summary: { totalSpans: 12, codeSpans: 10, mappedSpans: 9, errorSpans: 1, ingestionTruncated: false },
    symbols: [
      { symbolId: 'src/auth.ts#loadUser', spanCount: 4, errorCount: 1, lastSeenAt: '2026-11-28T12:00:00.000Z', agents: ['agent-a'], serviceVersions: ['2.1.0'] },
      { symbolId: 'src/ui.ts#renderUser', spanCount: 3, errorCount: 0, lastSeenAt: '2026-11-28T12:01:00.000Z', agents: ['agent-b'], serviceVersions: ['2.1.0'] }
    ],
    features: [
      { featureId: 'feat_auth', spanCount: 4, errorCount: 1, lastSeenAt: '2026-11-28T12:00:00.000Z', agents: ['agent-a'], serviceVersions: ['2.1.0'], confidence: 'symbol' },
      { featureId: 'feat_ui', spanCount: 3, errorCount: 0, lastSeenAt: '2026-11-28T12:01:00.000Z', agents: ['agent-b'], serviceVersions: ['2.1.0'], confidence: 'symbol' }
    ], nestedEdges: []
  };
  const result = analyzeCodeImpact({ architecture, registry, runtimeEvidence, target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] } });
  assert.equal(result.runtimeEvidence.available, true);
  assert.equal(result.runtimeEvidence.changedCodeSymbols[0].symbolId, 'src/auth.ts#loadUser');
  const auth = result.affectedFeatures.find((item) => item.featureId === 'feat_auth');
  const ui = result.affectedFeatures.find((item) => item.featureId === 'feat_ui');
  assert.equal(auth.runtimeEvidence.observed, true);
  assert.equal(auth.runtimeEvidence.errorCount, 1);
  assert.equal(ui.runtimeEvidence.observed, true);
  assert.equal(result.runtimeEvidence.affectedCodeSymbols.length, 2);
});

test('absence of runtime evidence is explicitly unknown and does not claim a feature is unused', () => {
  const { architecture, registry } = fixture();
  const result = analyzeCodeImpact({ architecture, registry, runtimeEvidence: { available: false, summary: {}, features: [], symbols: [] }, target: { files: ['src/auth.ts'] } });
  const auth = result.affectedFeatures.find((item) => item.featureId === 'feat_auth');
  assert.equal(auth.runtimeEvidence.observed, false);
  assert.match(auth.runtimeEvidence.note, /不代表功能未使用/);
});


test('impacted feature runtime evidence carries service and environment context', () => {
  const { architecture, registry } = fixture();
  const result = analyzeCodeImpact({
    architecture,
    registry,
    target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] },
    runtimeEvidence: {
      available: true, windowHours: 24, summary: { totalSpans: 12, codeSpans: 8, mappedSpans: 8, errorSpans: 1 },
      features: [
        { featureId: 'feat_auth', spanCount: 8, errorCount: 1, lastSeenAt: '2026-11-28T10:00:00.000Z', agents: ['agent-auth'], services: ['identity-api'], serviceVersions: ['2.4.1'], environments: ['staging'], confidence: 'symbol' }
      ],
      symbols: [], nestedEdges: []
    }
  });
  const feature = result.affectedFeatures.find((item) => item.featureId === 'feat_auth');
  assert.equal(feature.runtimeEvidence.observed, true);
  assert.equal(feature.runtimeEvidence.spanCount, 8);
  assert.deepEqual(feature.runtimeEvidence.services, ['identity-api']);
  assert.deepEqual(feature.runtimeEvidence.serviceVersions, ['2.4.1']);
  assert.deepEqual(feature.runtimeEvidence.environments, ['staging']);
});


test('runtime errors in affected features are surfaced as baseline evidence, not asserted as new defects', () => {
  const { architecture, registry } = fixture();
  const result = analyzeCodeImpact({
    architecture, registry,
    target: { files: ['src/auth.ts'], symbols: [{ filePath: 'src/auth.ts', name: 'loadUser' }] },
    runtimeEvidence: {
      available: true, windowHours: 24, summary: { totalSpans: 20, codeSpans: 15, mappedSpans: 15, errorSpans: 2 },
      features: [{ featureId: 'feat_auth', spanCount: 10, errorCount: 2, serviceVersions: ['2.4.1'], environments: ['production'] }],
      symbols: [], nestedEdges: []
    }
  });
  const risk = result.risks.find((item) => item.code === 'runtime-errors-in-affected-features');
  assert.equal(risk.level, 'medium');
  assert.match(risk.message, /既有运行基线信号/);
});
