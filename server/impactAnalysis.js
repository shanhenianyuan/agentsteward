const uniq = (items) => [...new Set((items || []).filter(Boolean))];
const cap = (items, max) => items.slice(0, max);

function normalizeTarget(target = {}) {
  const files = uniq([
    ...(Array.isArray(target.files) ? target.files : []),
    ...(Array.isArray(target.symbols) ? target.symbols.map((item) => typeof item === 'object' ? item.filePath : '') : []),
    ...(Array.isArray(target.existingChanges) ? target.existingChanges.map((item) => item.filePath) : [])
  ]).slice(0, 300);
  const symbols = [];
  for (const item of (target.symbols || [])) {
    if (typeof item === 'string') symbols.push({ filePath: '', name: item });
    else if (item && typeof item === 'object') symbols.push({ filePath: String(item.filePath || ''), name: String(item.qualifiedName || item.name || item.symbolName || '') });
  }
  for (const item of target.existingChanges || []) {
    for (const block of item.blocks || []) if (block?.name) symbols.push({ filePath: item.filePath, name: block.name });
  }
  return { files, symbols: symbols.filter((item) => item.name).slice(0, 800) };
}

function featureSymbolList(feature) {
  return Array.isArray(feature.symbols) ? feature.symbols : [];
}

export function analyzeCodeImpact({ architecture = {}, registry = {}, target = {}, runtimeEvidence = null } = {}) {
  const normalized = normalizeTarget(target);
  const changedFiles = new Set(normalized.files);
  const callGraph = architecture.callGraph || { nodes: [], edges: [], available: false };
  const nodes = Array.isArray(callGraph.nodes) ? callGraph.nodes : [];
  const edges = Array.isArray(callGraph.edges) ? callGraph.edges : [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const seeds = new Set();
  const resolvedTargets = new Set();

  for (const node of nodes) {
    const matchingTargets = normalized.symbols.filter((item) =>
      (!item.filePath || item.filePath === node.filePath) &&
      (item.name === node.name || item.name === node.qualifiedName || item.name === node.qualifiedName?.split('.').at(-1))
    );
    if (matchingTargets.length) {
      seeds.add(node.id);
      matchingTargets.forEach((item) => resolvedTargets.add(`${item.filePath}#${item.name}`));
    }
    if (changedFiles.has(node.filePath) && !normalized.symbols.some((item) => item.filePath === node.filePath)) seeds.add(node.id);
  }
  // If an explicitly named symbol cannot be resolved, conservatively fall back to all
  // indexed symbols in its changed file and report the unresolved target as a risk.
  const unresolvedTargets = normalized.symbols.filter((item) => !resolvedTargets.has(`${item.filePath}#${item.name}`));
  for (const targetItem of unresolvedTargets) {
    if (!targetItem.filePath || !changedFiles.has(targetItem.filePath)) continue;
    for (const node of nodes) if (node.filePath === targetItem.filePath) seeds.add(node.id);
  }

  const reverseDependencies = new Map();
  const callEdges = edges.map((edge) => ({ ...edge, dependencyType: 'call' }));
  const referenceEdges = Array.isArray(callGraph.referenceEdges) ? callGraph.referenceEdges : [];
  for (const edge of [...callEdges, ...referenceEdges.map((item) => ({ ...item, dependencyType: 'reference' }))]) {
    if (!edge.callerId || !edge.calleeId) continue;
    if (!reverseDependencies.has(edge.calleeId)) reverseDependencies.set(edge.calleeId, []);
    reverseDependencies.get(edge.calleeId).push(edge);
  }

  const impactedSymbols = new Map();
  const queue = [...seeds].map((id) => ({ id, depth: 0 }));
  for (const id of seeds) impactedSymbols.set(id, { depth: 0, relation: 'direct' });
  const maxDepth = 6;
  let queueIndex = 0;
  let symbolTraversalTruncated = false;
  while (queueIndex < queue.length && impactedSymbols.size < 2500) {
    const current = queue[queueIndex++];
    if (current.depth >= maxDepth) {
      if ((reverseDependencies.get(current.id) || []).some((edge) => !impactedSymbols.has(edge.callerId))) symbolTraversalTruncated = true;
      continue;
    }
    for (const edge of reverseDependencies.get(current.id) || []) {
      if (impactedSymbols.has(edge.callerId)) continue;
      const direct = current.depth === 0;
      const relation = edge.dependencyType === 'reference'
        ? (direct ? 'direct-reference' : 'transitive-reference')
        : (direct ? 'direct-caller' : 'transitive-caller');
      impactedSymbols.set(edge.callerId, { depth: current.depth + 1, relation, via: current.id, dependencyType: edge.dependencyType });
      queue.push({ id: edge.callerId, depth: current.depth + 1 });
    }
  }
  if (queueIndex < queue.length) symbolTraversalTruncated = true;

  // Import dependencies flow from importer -> imported file. A change to an imported file
  // can affect the importing file, so traverse the graph in reverse.
  const reverseImports = new Map();
  for (const edge of architecture.fileEdges || []) {
    if (!edge.source || !edge.target) continue;
    if (!reverseImports.has(edge.target)) reverseImports.set(edge.target, []);
    reverseImports.get(edge.target).push(edge);
  }
  const impactedFiles = new Map([...changedFiles].map((filePath) => [filePath, { depth: 0, relation: 'direct' }]));
  const fileQueue = [...changedFiles].map((filePath) => ({ filePath, depth: 0 }));
  let fileQueueIndex = 0;
  let fileTraversalTruncated = false;
  while (fileQueueIndex < fileQueue.length && impactedFiles.size < 2500) {
    const current = fileQueue[fileQueueIndex++];
    if (current.depth >= maxDepth) {
      if ((reverseImports.get(current.filePath) || []).some((edge) => !impactedFiles.has(edge.source))) fileTraversalTruncated = true;
      continue;
    }
    for (const edge of reverseImports.get(current.filePath) || []) {
      if (impactedFiles.has(edge.source)) continue;
      impactedFiles.set(edge.source, { depth: current.depth + 1, relation: current.depth === 0 ? 'direct-importer' : 'transitive-importer', via: current.filePath, confidence: edge.confidence || 'medium' });
      fileQueue.push({ filePath: edge.source, depth: current.depth + 1 });
    }
  }
  if (fileQueueIndex < fileQueue.length) fileTraversalTruncated = true;
  const impactTraversalTruncated = symbolTraversalTruncated || fileTraversalTruncated;
  for (const [symbolId] of impactedSymbols) {
    const node = nodeById.get(symbolId);
    if (node && !impactedFiles.has(node.filePath)) impactedFiles.set(node.filePath, { depth: impactedSymbols.get(symbolId).depth, relation: impactedSymbols.get(symbolId).relation });
  }

  const impactedNodeIds = new Set(impactedSymbols.keys());
  const impactedSymbolLookup = new Map();
  for (const id of impactedNodeIds) {
    const node = nodeById.get(id);
    if (!node) continue;
    if (!impactedSymbolLookup.has(node.filePath)) impactedSymbolLookup.set(node.filePath, new Set());
    const names = impactedSymbolLookup.get(node.filePath);
    [node.name, node.qualifiedName].filter(Boolean).forEach((name) => names.add(name));
  }
  const impactedRelationsBySymbol = new Map();
  for (const [id, meta] of impactedSymbols) {
    const node = nodeById.get(id);
    if (!node) continue;
    for (const name of [node.name, node.qualifiedName].filter(Boolean)) impactedRelationsBySymbol.set(`${node.filePath}#${name}`, meta.relation);
  }
  const impactedFeatures = [];
  for (const feature of registry.features || []) {
    const featureFiles = new Set(feature.files || []);
    const ownedSymbols = featureSymbolList(feature);
    const directFiles = [...featureFiles].filter((filePath) => changedFiles.has(filePath));
    const symbolNames = (item) => [...new Set([item.name, item.qualifiedName, item.baseName].filter(Boolean))];
    const directSymbols = ownedSymbols.filter((item) => changedFiles.has(item.filePath) && normalized.symbols.some((targetItem) =>
      targetItem.filePath === item.filePath && symbolNames(item).includes(targetItem.name)
    ));
    const affectedSymbols = ownedSymbols.filter((item) => {
      const names = impactedSymbolLookup.get(item.filePath);
      return names && symbolNames(item).some((name) => names.has(name));
    });
    const dependentFiles = [...featureFiles].filter((filePath) => impactedFiles.has(filePath) && !changedFiles.has(filePath));
    if (!directFiles.length && !directSymbols.length && !affectedSymbols.length && !dependentFiles.length) continue;
    const hasReferenceImpact = affectedSymbols.some((item) => symbolNames(item).some((name) => impactedRelationsBySymbol.get(`${item.filePath}#${name}`)?.includes('reference')));
    const hasCallImpact = affectedSymbols.some((item) => symbolNames(item).some((name) => impactedRelationsBySymbol.get(`${item.filePath}#${name}`)?.includes('caller')));
    const relationship = directFiles.length || directSymbols.length ? 'direct' : hasCallImpact ? 'transitive-call' : hasReferenceImpact ? 'contract-reference' : affectedSymbols.length ? 'transitive-call' : 'dependency';
    const priority = relationship === 'direct' ? 100 : relationship === 'transitive-call' ? 78 : relationship === 'contract-reference' ? 74 : 52;
    impactedFeatures.push({
      featureId: feature.id, name: feature.name, status: feature.status,
      relationship, priority,
      directFiles, directSymbols: directSymbols.map((item) => `${item.filePath}#${item.qualifiedName || item.name}`),
      affectedSymbols: affectedSymbols.map((item) => `${item.filePath}#${item.qualifiedName || item.name}`).slice(0, 80),
      dependentFiles: dependentFiles.slice(0, 80),
      testCaseIds: feature.testCaseIds || [], confidence: feature.confidence || 'unknown'
    });
  }
  const runtimeFeatureMap = new Map((runtimeEvidence?.features || []).map((item) => [item.featureId, item]));
  for (const feature of impactedFeatures) {
    const observed = runtimeFeatureMap.get(feature.featureId);
    feature.runtimeEvidence = observed ? {
      observed: true, spanCount: observed.spanCount, errorCount: observed.errorCount,
      lastSeenAt: observed.lastSeenAt, agents: observed.agents, services: observed.services,
      serviceVersions: observed.serviceVersions, environments: observed.environments,
      confidence: observed.confidence
    } : { observed: false, spanCount: 0, note: '当前观测窗口内没有可映射的代码级 Span；这不代表功能未使用或不可达。' };
  }
  const runtimeErrorFeatures = impactedFeatures.filter((feature) => feature.runtimeEvidence?.observed && feature.runtimeEvidence.errorCount > 0);
  impactedFeatures.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

  const impactedFeatureIds = new Set(impactedFeatures.map((item) => item.featureId));
  const impactedTestCases = (registry.testCases || []).filter((testCase) => {
    if (testCase.enabled === false) return false;
    if ((testCase.featureIds || []).some((id) => impactedFeatureIds.has(id))) return true;
    if (impactedFeatures.some((feature) => (feature.testCaseIds || []).includes(testCase.id))) return true;
    if ((testCase.filePaths || []).some((filePath) => impactedFiles.has(filePath))) return true;
    if ((testCase.symbols || []).some((symbol) => {
      const value = typeof symbol === 'string' ? symbol : (symbol.qualifiedName || symbol.name);
      const filePath = typeof symbol === 'object' ? symbol.filePath : '';
      return [...impactedSymbols.keys()].some((id) => {
        const node = nodeById.get(id);
        return node && (!filePath || node.filePath === filePath) && (node.name === value || node.qualifiedName === value);
      });
    })) return true;
    const selector = String(testCase.selector || '');
    return selector && [...impactedFiles.keys()].some((filePath) => selector.includes(filePath));
  }).map((testCase) => {
    const directFeature = impactedFeatures.some((feature) => feature.relationship === 'direct' && ((testCase.featureIds || []).includes(feature.featureId) || (feature.testCaseIds || []).includes(testCase.id)));
    const priorityValue = ({ critical: 100, high: 80, normal: 55, low: 30 })[testCase.priority] || 50;
    return { ...testCase, impactReason: directFeature ? 'direct-feature' : 'dependency-or-symbol-impact', regressionPriority: priorityValue + (directFeature ? 20 : 0) };
  }).sort((a, b) => b.regressionPriority - a.regressionPriority).slice(0, 500);

  const untestedFeatures = impactedFeatures.filter((feature) => {
    if (feature.status !== 'active') return false;
    const profile = (registry.features || []).find((item) => item.id === feature.featureId);
    const profileFiles = new Set(profile?.files || []);
    const profileSymbols = featureSymbolList(profile || []).flatMap((item) => [item.name, item.qualifiedName, item.baseName].filter(Boolean));
    return !impactedTestCases.some((testCase) => {
      if ((testCase.featureIds || []).includes(feature.featureId) || (testCase.id && (feature.testCaseIds || []).includes(testCase.id))) return true;
      if ((testCase.filePaths || []).some((filePath) => profileFiles.has(filePath))) return true;
      if ((testCase.symbols || []).some((symbol) => profileSymbols.includes(typeof symbol === 'string' ? symbol : (symbol.qualifiedName || symbol.name)))) return true;
      return false;
    });
  });
  const directCallers = [...impactedSymbols.entries()].filter(([, meta]) => meta.relation === 'direct-caller').map(([id]) => nodeById.get(id)).filter(Boolean);
  const transitiveCallers = [...impactedSymbols.entries()].filter(([, meta]) => meta.relation === 'transitive-caller').map(([id, meta]) => ({ ...nodeById.get(id), depth: meta.depth })).filter((node) => node?.id);
  const directReferences = [...impactedSymbols.entries()].filter(([, meta]) => meta.relation === 'direct-reference').map(([id]) => nodeById.get(id)).filter(Boolean);
  const transitiveReferences = [...impactedSymbols.entries()].filter(([, meta]) => meta.relation === 'transitive-reference').map(([id, meta]) => ({ ...nodeById.get(id), depth: meta.depth })).filter((node) => node?.id);
  const publicSeeds = [...seeds].map((id) => nodeById.get(id)).filter((node) => node?.exported);
  const unresolved = callGraph.unresolvedCalls || 0;
  const unresolvedCallSites = Array.isArray(callGraph.unresolvedCallSites) ? callGraph.unresolvedCallSites : null;
  const affectedUnresolvedCallSites = unresolvedCallSites
    ? unresolvedCallSites.filter((site) => impactedSymbols.has(site.callerId) || impactedFiles.has(site.callerFile))
    : [];
  // New indexes carry call-site ownership; older persisted indexes without that field
  // retain conservative project-wide behavior until they are rebuilt.
  const unresolvedRelevant = unresolvedCallSites ? affectedUnresolvedCallSites.length : unresolved;
  const risks = [];
  if (runtimeErrorFeatures.length) risks.push({
    code: 'runtime-errors-in-affected-features', level: 'medium',
    message: `${runtimeErrorFeatures.length} 个受影响功能在最近运行观测窗口内存在错误 Span：${runtimeErrorFeatures.slice(0, 6).map((feature) => `${feature.name}（${feature.runtimeEvidence.errorCount}）`).join('、')}。这是既有运行基线信号，不直接证明本次代码有缺陷；需要在变更前后对比错误率与服务版本。`
  });
  if (callGraph.truncated || callGraph.unresolvedCallSitesTruncated) risks.push({ code: 'callgraph-index-truncated', level: 'high', message: '代码符号/调用/引用/未解析调用证据超过安全上限，当前图谱不完整；必须先完成分片索引或人工核查，不能据此批准高风险变更。' });
  if (callGraph.contextTruncated) risks.push({ code: 'task-impact-context-truncated', level: 'medium', message: '任务预览只包含相关代码的局部调用与引用子图；最终审批必须使用完整项目索引重新分析。' });
  if (impactTraversalTruncated) risks.push({ code: 'impact-propagation-truncated', level: 'high', message: '本次影响传播触达最大节点数或深度上限，可能仍有未展开的调用方、契约引用方或依赖文件；必须执行分片/分层分析或人工核查后才能审批。' });
  if (!callGraph.available) {
    const jsTsTarget = normalized.files.some((filePath) => /\.(?:[cm]?js|jsx|tsx?)$/i.test(filePath));
    const severeIndexGap = jsTsTarget && ['typescript dependency is not installed', 'workspace-js-ts-file-limit-exceeded'].includes(callGraph.reason);
    risks.push({ code: 'callgraph-unavailable', level: severeIndexGap ? 'high' : 'medium', message: '当前项目没有可用的高置信度函数调用图；分析退化为文件导入关系，请人工检查运行时动态调用与反射调用。' });
  }
  if (unresolvedTargets.length) risks.push({ code: 'symbol-target-unresolved', level: 'high', message: `${unresolvedTargets.length} 个计划代码符号无法在当前调用图中精确定位；平台已对对应文件采取全符号保守回退，必须人工核对代码块位置。` });
  if (publicSeeds.length) risks.push({ code: 'public-api-change', level: 'high', message: `修改范围命中 ${publicSeeds.length} 个公共导出符号，需要核验外部调用方和兼容性。` });
  if (directCallers.length + transitiveCallers.length > 20) risks.push({ code: 'wide-call-impact', level: 'high', message: `调用图发现 ${directCallers.length + transitiveCallers.length} 个直接或间接受影响函数，建议拆分任务并按功能分批回归。` });
  const referenceImpactCount = directReferences.length + transitiveReferences.length;
  if (referenceImpactCount > 12) risks.push({ code: 'wide-contract-impact', level: 'high', message: `类型、接口、枚举、常量或属性引用图发现 ${referenceImpactCount} 个受影响符号；请检查公共契约、序列化结构和跨模块兼容性。` });
  if (publicSeeds.some((node) => ['interface', 'type', 'enum', 'constant', 'property'].includes(node.type)) && referenceImpactCount > 0) risks.push({ code: 'public-contract-change', level: 'high', message: '本次修改命中公共类型/数据契约，已有引用方可能受到非调用型影响，必须执行契约与序列化兼容性回归。' });
  if (untestedFeatures.length) risks.push({ code: 'feature-test-gap', level: 'high', message: `${untestedFeatures.length} 个受影响功能缺少可关联的历史回归测试：${untestedFeatures.slice(0, 6).map((item) => item.name).join('、')}` });
  if (impactedFiles.size > 30) risks.push({ code: 'wide-file-impact', level: 'medium', message: `文件依赖传播识别出 ${impactedFiles.size - changedFiles.size} 个潜在受影响文件。` });
  if (unresolvedRelevant > 0) risks.push({ code: 'unresolved-call-sites', level: 'medium', message: `本次变更影响范围内存在 ${unresolvedRelevant} 个无法解析的调用点，可能包含动态调用、插件注册或反射机制；请针对这些调用点补充测试或人工追踪。` });
  if (runtimeEvidence?.summary?.ingestionTruncated) risks.push({ code: 'runtime-evidence-truncated', level: 'medium', message: '运行时观测聚合曾触达批次或存储上限，当前运行证据不完整；不能将已观测到的函数视为全部运行路径。' });

  const runtimeSymbolMap = new Map((runtimeEvidence?.symbols || []).map((item) => [item.symbolId, item]));
  const changedRuntimeSymbols = [...seeds].map((id) => runtimeSymbolMap.get(id)).filter(Boolean);
  const affectedRuntimeSymbols = [...impactedSymbols.keys()].map((id) => runtimeSymbolMap.get(id)).filter(Boolean);
  const graphNodes = [];
  const graphEdges = [];
  const visibleNodeIds = new Set();
  for (const id of seeds) {
    const node = nodeById.get(id);
    if (!node) continue;
    graphNodes.push({ id, kind: 'symbol', role: 'changed', label: node.qualifiedName || node.name, filePath: node.filePath, line: node.line, depth: 0 });
    visibleNodeIds.add(id);
  }
  for (const [id, meta] of impactedSymbols) {
    if (meta.depth === 0) continue;
    const node = nodeById.get(id);
    if (!node) continue;
    graphNodes.push({ id, kind: 'symbol', role: meta.relation, label: node.qualifiedName || node.name, filePath: node.filePath, line: node.line, depth: meta.depth });
    visibleNodeIds.add(id);
  }
  for (const edge of edges) {
    if (visibleNodeIds.has(edge.callerId) && visibleNodeIds.has(edge.calleeId)) graphEdges.push({ source: edge.callerId, target: edge.calleeId, kind: 'calls', confidence: edge.confidence || 'high' });
  }
  for (const edge of referenceEdges) {
    if (visibleNodeIds.has(edge.callerId) && visibleNodeIds.has(edge.calleeId)) graphEdges.push({ source: edge.callerId, target: edge.calleeId, kind: 'references', confidence: edge.confidence || 'high' });
  }
  for (const feature of impactedFeatures.slice(0, 80)) {
    const id = `feature:${feature.featureId}`;
    graphNodes.push({ id, kind: 'feature', role: feature.relationship, label: feature.name, status: feature.status, depth: 7 });
    for (const filePath of [...feature.directFiles, ...feature.dependentFiles].slice(0, 20)) {
      const source = graphNodes.find((node) => node.kind === 'symbol' && node.filePath === filePath)?.id;
      if (source) graphEdges.push({ source, target: id, kind: 'implements-feature', confidence: 'registry' });
    }
  }
  for (const testCase of impactedTestCases.slice(0, 120)) {
    const id = `test:${testCase.id}`;
    graphNodes.push({ id, kind: 'test', role: 'regression', label: testCase.name, status: testCase.lastResult?.status || 'not-run', depth: 8 });
    for (const featureId of testCase.featureIds || []) {
      const featureNodeId = `feature:${featureId}`;
      if (graphNodes.some((node) => node.id === featureNodeId)) graphEdges.push({ source: featureNodeId, target: id, kind: 'verified-by', confidence: 'registry' });
    }
  }

  const high = risks.filter((item) => item.level === 'high').length;
  const medium = risks.filter((item) => item.level === 'medium').length;
  const riskScore = Math.min(100, high * 24 + medium * 10 + Math.min(20, impactedFeatures.length * 2));
  const coverage = impactedFeatures.length ? Math.round((impactedFeatures.length - untestedFeatures.length) / impactedFeatures.length * 100) : (normalized.files.length ? 0 : 100);
  return {
    analyzedAt: new Date().toISOString(),
    index: { available: Boolean(callGraph.available), truncated: Boolean(callGraph.truncated), contextTruncated: Boolean(callGraph.contextTruncated), unresolvedCallSitesTruncated: Boolean(callGraph.unresolvedCallSitesTruncated), impactTraversalTruncated, parser: callGraph.parser || 'unknown', nodeCount: nodes.length, callEdgeCount: edges.length, referenceEdgeCount: referenceEdges.length, unresolvedCalls: unresolved, affectedUnresolvedCalls: unresolvedRelevant, externalCalls: callGraph.externalCalls || 0, fileEdgeCount: (architecture.fileEdges || []).length },
    targets: { files: normalized.files, symbols: normalized.symbols, resolvedSymbolIds: [...seeds] },
    summary: {
      changedFiles: changedFiles.size, changedSymbols: seeds.size,
      directCallers: directCallers.length, transitiveCallers: transitiveCallers.length,
      directReferences: directReferences.length, transitiveReferences: transitiveReferences.length,
      impactedFiles: impactedFiles.size, impactedFeatures: impactedFeatures.length,
      impactedTests: impactedTestCases.length, regressionCoverage: coverage, unresolvedTargets: unresolvedTargets.length, impactTraversalTruncated,
      riskLevel: riskScore >= 55 ? 'high' : riskScore >= 25 ? 'medium' : 'low', riskScore
    },
    affectedSymbols: [
      ...directCallers.map((node) => ({ ...node, relation: 'direct-caller', depth: 1 })),
      ...transitiveCallers.map((node) => ({ ...node, relation: 'transitive-caller' })),
      ...directReferences.map((node) => ({ ...node, relation: 'direct-reference', depth: 1 })),
      ...transitiveReferences.map((node) => ({ ...node, relation: 'transitive-reference' }))
    ].slice(0, 500),
    affectedFiles: [...impactedFiles.entries()].map(([filePath, meta]) => ({ filePath, ...meta })).sort((a, b) => a.depth - b.depth || a.filePath.localeCompare(b.filePath)).slice(0, 500),
    affectedModules: uniq([...impactedFiles.keys()].map((filePath) => (architecture.files || []).find((file) => file.path === filePath)?.module)).slice(0, 200),
    affectedFeatures: impactedFeatures,
    runtimeEvidence: {
      available: Boolean(runtimeEvidence?.available),
      windowHours: runtimeEvidence?.windowHours || null,
      summary: runtimeEvidence?.summary || { totalSpans: 0, codeSpans: 0, mappedSpans: 0, errorSpans: 0 },
      changedCodeSymbols: changedRuntimeSymbols.slice(0, 100),
      affectedCodeSymbols: affectedRuntimeSymbols.slice(0, 200),
      affectedNestedEdges: (runtimeEvidence?.nestedEdges || []).filter((edge) => impactedNodeIds.has(edge.fromSymbolId) || impactedNodeIds.has(edge.toSymbolId)).slice(0, 100)
    },
    impactedTestCases,
    affectedUnresolvedCallSites: affectedUnresolvedCallSites.slice(0, 200),
    untestedFeatures,
    risks,
    graph: { nodes: cap(graphNodes, 600), edges: cap(graphEdges, 1200) },
    limitations: [
      '函数调用图与类型/符号引用图覆盖范围取决于语言解析器和类型解析能力；动态分派、反射、依赖注入、插件注册、字符串路由可能无法静态解析。',
      '文件导入关系表示潜在依赖，不等于运行时一定执行；测试结果必须在指定代码快照上复核。',
      '未建立功能档案或未绑定测试的业务行为不会自动获得完整覆盖证明。',
      '运行时 Span 只有在包含 code.filepath 与 code.function.name 等代码级属性时才能精确映射；未观测到不等于未使用，观测到也不等于测试覆盖或业务正确性证明。'
    ]
  };
}
