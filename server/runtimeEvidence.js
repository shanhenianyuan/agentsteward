const MAX_SPAN_BATCH = 5000;
const DURATION_LIMITS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
function emptyDurationHistogram() { return Object.fromEntries([...DURATION_LIMITS.map((value) => [`le_${value}`, 0]), ['gt_10000', 0]]); }
function durationQuantileResult(histogram = {}, quantile = 0.95) {
  const total = Object.values(histogram).reduce((sum, value) => sum + Number(value || 0), 0);
  if (!total) return { value: null, saturated: false };
  const target = Math.max(1, Math.ceil(total * quantile)); let cumulative = 0;
  for (const limit of DURATION_LIMITS) { cumulative += Number(histogram[`le_${limit}`] || 0); if (cumulative >= target) return { value: limit, saturated: false }; }
  return { value: 10000, saturated: true };
}
function durationQuantile(histogram = {}, quantile = 0.95) { return durationQuantileResult(histogram, quantile).value; }

function normalizeFileToken(value) {
  let raw = String(value || '').trim();
  if (!raw || raw.length > 2000) return '';
  if (raw.startsWith('file://')) {
    try { raw = decodeURIComponent(new URL(raw).pathname); } catch { return ''; }
  }
  return raw.replaceAll('\\', '/').replace(/\/+/g, '/');
}

/**
 * Resolve an OTel source path to a workspace-relative path. Absolute paths are only
 * accepted when they suffix-match exactly one indexed workspace file; ambiguous
 * basenames are never guessed.
 */
export function resolveRuntimeFilePath(rawPath, architecture = {}) {
  const raw = normalizeFileToken(rawPath);
  if (!raw || raw.split('/').includes('..')) return { filePath: null, confidence: 'unsafe-or-empty', candidates: [] };
  const indexed = (architecture.files || []).map((file) => String(file.path || '').replaceAll('\\', '/').replace(/^\.\//, '')).filter(Boolean);
  if (!indexed.length) return { filePath: null, confidence: 'index-unavailable', candidates: [] };
  const exact = indexed.filter((item) => item === raw);
  if (exact.length === 1) return { filePath: exact[0], confidence: 'exact', candidates: exact };
  const suffix = indexed.filter((item) => raw === item || raw.endsWith(`/${item}`));
  if (suffix.length === 1) return { filePath: suffix[0], confidence: 'absolute-suffix', candidates: suffix };
  if (suffix.length > 1) return { filePath: null, confidence: 'ambiguous-path', candidates: suffix.slice(0, 12) };
  // Relative paths may be prefixed by the repository folder (e.g. repo/src/a.ts).
  const tail = indexed.filter((item) => raw.endsWith(`/${item}`));
  if (tail.length === 1) return { filePath: tail[0], confidence: 'unique-suffix', candidates: tail };
  if (tail.length > 1) return { filePath: null, confidence: 'ambiguous-path', candidates: tail.slice(0, 12) };
  // Some SDKs can report only a basename. Accept it only when the indexed basename is unique.
  const basename = raw.split('/').filter(Boolean).at(-1);
  const basenameMatches = indexed.filter((item) => item.split('/').at(-1) === basename);
  if (basenameMatches.length === 1) return { filePath: basenameMatches[0], confidence: 'unique-basename', candidates: basenameMatches };
  return { filePath: null, confidence: basenameMatches.length > 1 ? 'ambiguous-path' : 'not-indexed', candidates: basenameMatches.slice(0, 12) };
}

function nodeNameCandidates(node) {
  return [...new Set([node.qualifiedName, node.name].filter(Boolean).map(String))];
}

function resolveRuntimeSymbol({ filePath, functionName, namespace, line }, architecture = {}) {
  if (!filePath) return { node: null, confidence: 'unmapped', candidates: [] };
  const nodes = architecture.callGraph?.nodes || [];
  const inFile = nodes.filter((node) => node.filePath === filePath);
  if (!inFile.length) return { node: null, confidence: 'file-only', candidates: [] };
  const fn = String(functionName || '').trim();
  const ns = String(namespace || '').trim();
  let candidates = [];
  if (fn) {
    const qualified = [ns ? `${ns}.${fn}` : '', ns ? `${ns}::${fn}` : '', fn].filter(Boolean);
    candidates = inFile.filter((node) => {
      const names = nodeNameCandidates(node);
      return names.some((name) => qualified.includes(name) || name.endsWith(`.${fn}`) || name.endsWith(`::${fn}`));
    });
    // A reported function name that does not exist in the indexed file must not be
    // silently remapped to an unrelated symbol just because the line happens to overlap.
    if (!candidates.length) return { node: null, confidence: 'symbol-not-indexed', candidates: [] };
  }
  if (Number.isFinite(Number(line)) && Number(line) > 0) {
    const lineNumber = Math.floor(Number(line));
    const lineCandidates = inFile.filter((node) => Number(node.line || 0) <= lineNumber && Number(node.endLine || node.line || 0) >= lineNumber);
    if (fn) {
      const intersection = candidates.filter((node) => lineCandidates.includes(node));
      if (!intersection.length) return { node: null, confidence: 'line-mismatch', candidates: candidates.map((node) => node.id).slice(0, 12) };
      candidates = intersection;
    } else {
      candidates = lineCandidates;
    }
  }
  if (candidates.length === 1) return { node: candidates[0], confidence: fn ? 'symbol-name' : 'line-range', candidates: [candidates[0].id] };
  if (candidates.length > 1) {
    const ranked = [...candidates].sort((a, b) => {
      const aSpan = Math.max(0, Number(a.endLine || a.line || 0) - Number(a.line || 0));
      const bSpan = Math.max(0, Number(b.endLine || b.line || 0) - Number(b.line || 0));
      return aSpan - bSpan;
    });
    if (ranked.length > 1) {
      const firstSpan = Number(ranked[0].endLine || ranked[0].line || 0) - Number(ranked[0].line || 0);
      const secondSpan = Number(ranked[1].endLine || ranked[1].line || 0) - Number(ranked[1].line || 0);
      if (firstSpan < secondSpan) return { node: ranked[0], confidence: 'line-narrowest-range', candidates: ranked.map((node) => node.id).slice(0, 12) };
    }
    return { node: null, confidence: 'ambiguous-symbol', candidates: candidates.map((node) => node.id).slice(0, 12) };
  }
  return { node: null, confidence: fn ? 'symbol-not-indexed' : 'line-not-indexed', candidates: [] };
}

function featureSymbolNames(item = {}) {
  return new Set([item.name, item.qualifiedName, item.baseName].filter(Boolean).map(String));
}

/** Map one received OTLP batch to durable, normalized source-level observations. */
export function mapRuntimeSpans({ spans = [], architecture = {}, registry = {} } = {}) {
  const featureById = new Map((registry.features || []).map((feature) => [feature.id, feature]));
  const testCaseIds = new Set((registry.testCases || []).map((testCase) => testCase.id));
  const normalized = spans.slice(0, MAX_SPAN_BATCH).map((span) => {
    const attributes = span.attributes || {};
    const rawPath = span.codeFilePath || span.filePath || attributes['code.filepath'] || attributes['file.path'] || '';
    const pathResult = resolveRuntimeFilePath(rawPath, architecture);
    const functionName = String(span.codeFunctionName || attributes['code.function.name'] || attributes['code.function'] || '').slice(0, 300);
    const namespace = String(span.codeNamespace || attributes['code.namespace'] || '').slice(0, 300);
    const line = Number(span.codeLine || attributes['code.lineno'] || attributes['code.line'] || 0) || null;
    const symbolResult = resolveRuntimeSymbol({ filePath: pathResult.filePath, functionName, namespace, line }, architecture);
    const node = symbolResult.node;
    const featureIds = new Set();
    let featureMappingConfidence = 'none';
    if (node) {
      for (const feature of registry.features || []) {
        const found = (feature.symbols || []).some((item) => item.filePath === node.filePath && [...featureSymbolNames(item)].some((name) => nodeNameCandidates(node).includes(name)));
        if (found) featureIds.add(feature.id);
      }
      if (featureIds.size) featureMappingConfidence = 'symbol';
    }
    if (!featureIds.size && pathResult.filePath) {
      for (const feature of registry.features || []) if ((feature.files || []).includes(pathResult.filePath)) featureIds.add(feature.id);
      if (featureIds.size) featureMappingConfidence = node ? 'file-fallback' : 'file-only';
    }
    const reportedFeatureId = String(span.featureId || attributes['agentsteward.feature_id'] || '').slice(0, 120);
    if (reportedFeatureId && featureById.has(reportedFeatureId)) {
      featureIds.add(reportedFeatureId);
      if (featureMappingConfidence === 'none') featureMappingConfidence = 'agent-reported';
    }
    const rawTestCaseId = String(span.testCaseId || attributes['test.case.id'] || attributes['agentsteward.test_case_id'] || '').slice(0, 120);
    const testCaseId = testCaseIds.has(rawTestCaseId) ? rawTestCaseId : null;
    const observedAt = span.receivedAt || span.timestamp || new Date().toISOString();
    return {
      projectId: span.projectId,
      traceId: String(span.traceId || '').slice(0, 160),
      spanId: String(span.spanId || '').slice(0, 160),
      parentSpanId: String(span.parentSpanId || '').slice(0, 160),
      observedAt: Number.isFinite(Date.parse(observedAt)) ? new Date(observedAt).toISOString() : new Date().toISOString(),
      status: ['failed', 'error'].includes(span.status) ? 'error' : 'ok',
      businessOutcome: ['success', 'failure'].includes(span.businessOutcome) ? span.businessOutcome : 'unknown',
      durationMs: Number.isFinite(Number(span.durationMs)) ? Math.max(0, Math.min(Number(span.durationMs), 24 * 60 * 60 * 1000)) : 0,
      agentId: String(span.agentId || '').slice(0, 160),
      serviceName: String(span.serviceName || '').slice(0, 160),
      serviceVersion: String(span.serviceVersion || attributes['service.version'] || '').slice(0, 120),
      serviceCommit: String(span.serviceCommit || attributes['vcs.revision'] || attributes['deployment.revision'] || attributes['service.commit'] || '').slice(0, 80),
      environment: String(span.environment || attributes['deployment.environment.name'] || attributes['deployment.environment'] || '').slice(0, 120),
      rawFilePath: String(rawPath).slice(0, 1000),
      filePath: pathResult.filePath,
      pathConfidence: pathResult.confidence,
      functionName,
      namespace,
      line,
      symbolId: node?.id || null,
      qualifiedName: node?.qualifiedName || node?.name || functionName || '',
      symbolConfidence: symbolResult.confidence,
      symbolCandidates: symbolResult.candidates,
      featureIds: [...featureIds],
      featureMappingConfidence,
      testCaseId,
      testCaseUnrecognized: Boolean(rawTestCaseId && !testCaseId)
    };
  });

  const spanLookup = new Map(normalized.filter((item) => item.traceId && item.spanId).map((item) => [`${item.traceId}:${item.spanId}`, item]));
  const nestedEdges = [];
  for (const child of normalized) {
    if (!child.parentSpanId || !child.symbolId || !child.traceId) continue;
    const parent = spanLookup.get(`${child.traceId}:${child.parentSpanId}`);
    if (!parent?.symbolId || parent.symbolId === child.symbolId) continue;
    nestedEdges.push({
      fromSymbolId: parent.symbolId, toSymbolId: child.symbolId,
      fromName: parent.qualifiedName, toName: child.qualifiedName,
      traceId: child.traceId, agentId: child.agentId,
      observedAt: child.observedAt
    });
  }

  return {
    observations: normalized,
    nestedEdges,
    received: spans.length,
    truncated: spans.length > MAX_SPAN_BATCH
  };
}

function mergeCounters(target, source) {
  target.spanCount += source.spanCount || 0;
  target.errorCount += source.errorCount || 0;
  target.durationMsTotal += source.durationMsTotal || 0;
  target.versionCounts ||= {};
  target.commitCounts ||= {};
  for (const [version, count] of Object.entries(source.versionCounts || {})) target.versionCounts[version] = (target.versionCounts[version] || 0) + Number(count || 0);
  for (const [commit, count] of Object.entries(source.commitCounts || {})) target.commitCounts[commit] = (target.commitCounts[commit] || 0) + Number(count || 0);
  target.businessSuccessCount = (target.businessSuccessCount || 0) + (source.businessSuccessCount || 0);
  target.businessFailureCount = (target.businessFailureCount || 0) + (source.businessFailureCount || 0);
  target.businessOutcomeUnknownCount = (target.businessOutcomeUnknownCount || 0) + (source.businessOutcomeUnknownCount || 0);
  target.durationHistogram ||= emptyDurationHistogram();
  for (const key of Object.keys(emptyDurationHistogram())) target.durationHistogram[key] = (target.durationHistogram[key] || 0) + (source.durationHistogram?.[key] || 0);
  target.lastSeenAt = !target.lastSeenAt || Date.parse(source.lastSeenAt || 0) > Date.parse(target.lastSeenAt) ? source.lastSeenAt : target.lastSeenAt;
  for (const field of ['agents', 'services', 'serviceVersions', 'serviceCommits', 'environments', 'traceIds', 'testCaseIds']) {
    target[field] ||= [];
    for (const value of source[field] || []) if (value && !target[field].includes(value) && target[field].length < 30) target[field].push(value);
  }
  return target;
}

function runtimeMetricFields(stats = {}) {
  const count = Number(stats.spanCount || 0);
  const outcomes = Number(stats.businessSuccessCount || 0) + Number(stats.businessFailureCount || 0);
  return {
    averageDurationMs: count ? Math.round(Number(stats.durationMsTotal || 0) / count) : 0,
    p50DurationMs: durationQuantile(stats.durationHistogram, 0.50),
    p95DurationMs: durationQuantile(stats.durationHistogram, 0.95),
    spanErrorRate: count ? Number(stats.errorCount || 0) / count : null,
    businessOutcomeSamples: outcomes,
    businessSuccessRate: outcomes ? Number(stats.businessSuccessCount || 0) / outcomes : null,
    businessOutcomeCoverage: count ? outcomes / count : 0,
    serviceCommits: Object.keys(stats.commitCounts || {}).length ? Object.keys(stats.commitCounts) : (stats.serviceCommits || []),
    p50Saturated: durationQuantileResult(stats.durationHistogram, 0.50).saturated,
    p95Saturated: durationQuantileResult(stats.durationHistogram, 0.95).saturated
  };
}

/** Build a bounded, windowed view from persisted hourly aggregates. */
export function summarizeRuntimeEvidence(runtimeEvidence = {}, registry = {}, windowHours = 24, nowMs = Date.now(), architecture = {}) {
  const hours = Math.max(1, Math.min(720, Math.floor(Number(windowHours) || 24)));
  const fromMs = nowMs - hours * 60 * 60 * 1000;
  const buckets = (runtimeEvidence.hours || []).filter((bucket) => Date.parse(bucket.hour) >= fromMs);
  const symbols = new Map();
  const features = new Map();
  const tests = new Map();
  const nestedEdges = new Map();
  const unmappedSamples = new Map();
  let totalSpans = 0, codeSpans = 0, mappedSpans = 0, unmappedCodeSpans = 0, errorSpans = 0;
  const uniqueTraces = new Set();
  const uniqueAgents = new Set();
  const uniqueServices = new Set();
  const uniqueEnvironments = new Set();
  const uniqueCommits = new Set();
  for (const bucket of buckets) {
    totalSpans += bucket.totalSpans || 0;
    codeSpans += bucket.codeSpans || 0;
    mappedSpans += bucket.mappedSpans || 0;
    unmappedCodeSpans += bucket.unmappedCodeSpans || 0;
    errorSpans += bucket.errorSpans || 0;
    for (const key of bucket.traceIds || []) uniqueTraces.add(key);
    for (const key of bucket.agentIds || []) uniqueAgents.add(key);
    for (const key of bucket.serviceNames || []) uniqueServices.add(key);
    for (const key of bucket.environmentNames || []) uniqueEnvironments.add(key);
    for (const key of bucket.commitIds || []) uniqueCommits.add(key);
    for (const [key, item] of Object.entries(bucket.symbols || {})) symbols.set(key, mergeCounters(symbols.get(key) || { ...item, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: emptyDurationHistogram(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] }, item));
    for (const [key, item] of Object.entries(bucket.features || {})) features.set(key, mergeCounters(features.get(key) || { ...item, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: emptyDurationHistogram(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] }, item));
    for (const [key, item] of Object.entries(bucket.tests || {})) tests.set(key, mergeCounters(tests.get(key) || { ...item, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: emptyDurationHistogram(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] }, item));
    for (const [key, item] of Object.entries(bucket.nestedEdges || {})) nestedEdges.set(key, mergeCounters(nestedEdges.get(key) || { ...item, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: emptyDurationHistogram(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] }, item));
    for (const [key, item] of Object.entries(bucket.unmappedSamples || {})) unmappedSamples.set(key, mergeCounters(unmappedSamples.get(key) || { ...item, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: emptyDurationHistogram(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] }, item));
  }
  const featureById = new Map((registry.features || []).map((feature) => [feature.id, feature]));
  // Show the complete catalog, not only features that happened to emit spans.
  // Absence of runtime evidence is a measurement gap, never proof of non-use.
  const featureIds = new Set([...featureById.keys(), ...features.keys()]);
  const featureRows = [...featureIds].map((featureId) => {
    const feature = featureById.get(featureId);
    const stats = features.get(featureId) || { featureId, confidence: null, spanCount: 0, errorCount: 0, durationMsTotal: 0, lastSeenAt: null, agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: [] };
    return { featureId, name: feature?.name || featureId, status: feature?.status || 'unknown', observed: stats.spanCount > 0, ...stats, ...runtimeMetricFields(stats), note: stats.spanCount ? null : '当前窗口内无可映射 Span；不代表功能未使用或不可达。' };
  }).sort((a, b) => Number(b.observed) - Number(a.observed) || b.spanCount - a.spanCount || a.name.localeCompare(b.name));
  const symbolRows = [...symbols.entries()].map(([symbolId, stats]) => ({ symbolId, observed: stats.spanCount > 0, ...stats, ...runtimeMetricFields(stats) }));
  const testRows = [...tests.entries()].map(([testCaseId, stats]) => ({ testCaseId, name: (registry.testCases || []).find((item) => item.id === testCaseId)?.name || testCaseId, ...stats, ...runtimeMetricFields(stats) }));
  const indexedSymbols = (architecture.callGraph?.nodes || []).length || (registry.features || []).reduce((sum, feature) => sum + (feature.symbols || []).length, 0);
  const symbolsObserved = symbolRows.length;
  const observedFeatureCount = featureRows.filter((item) => item.observed).length;
  const timelineMap = new Map();
  const timelineByDay = hours > 72;
  for (const bucket of buckets) {
    const bucketDate = new Date(bucket.hour);
    const key = timelineByDay ? bucketDate.toISOString().slice(0, 10) : bucketDate.toISOString();
    const row = timelineMap.get(key) || { key, label: timelineByDay ? key : bucketDate.toISOString().slice(11, 16), totalSpans: 0, codeSpans: 0, mappedSpans: 0, errorSpans: 0 };
    row.totalSpans += bucket.totalSpans || 0;
    row.codeSpans += bucket.codeSpans || 0;
    row.mappedSpans += bucket.mappedSpans || 0;
    row.errorSpans += bucket.errorSpans || 0;
    timelineMap.set(key, row);
  }
  const timeline = [...timelineMap.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-96);
  const maxTimelineSpans = Math.max(1, ...timeline.map((item) => item.totalSpans));
  for (const item of timeline) item.relativeVolume = Math.round(item.totalSpans / maxTimelineSpans * 100);
  return {
    available: totalSpans > 0,
    windowHours: hours,
    from: new Date(fromMs).toISOString(),
    to: new Date(nowMs).toISOString(),
    updatedAt: runtimeEvidence.updatedAt || null,
    retentionHours: 720,
    summary: {
      totalSpans, codeSpans, mappedSpans, unmappedCodeSpans, errorSpans,
      uniqueTraces: uniqueTraces.size, uniqueAgents: uniqueAgents.size,
      observedSymbols: symbolsObserved, observedFeatures: observedFeatureCount, catalogFeatures: featureRows.length, unobservedFeatures: featureRows.length - observedFeatureCount,
      observedTests: testRows.length, indexedSymbols, indexedFeatureSymbols: indexedSymbols,
      uniqueServices: uniqueServices.size, uniqueEnvironments: uniqueEnvironments.size, uniqueCommits: uniqueCommits.size,
      symbolObservationRatio: indexedSymbols ? Math.min(100, Math.round(symbolsObserved / indexedSymbols * 100)) : null,
      ingestionTruncated: Boolean(runtimeEvidence.truncated), unmappedSamplesTruncated: Boolean(buckets.some((bucket) => bucket.unmappedSamplesTruncated))
    },
    features: featureRows.slice(0, 500),
    timeline,
    timelineGranularity: timelineByDay ? 'day' : 'hour',
    symbols: symbolRows.sort((a, b) => b.spanCount - a.spanCount || a.qualifiedName.localeCompare(b.qualifiedName)).slice(0, 500),
    tests: testRows.sort((a, b) => b.spanCount - a.spanCount).slice(0, 200),
    nestedEdges: [...nestedEdges.entries()].map(([key, value]) => ({ key, ...value })).sort((a, b) => b.spanCount - a.spanCount).slice(0, 300),
    unmappedSamples: [...unmappedSamples.entries()].map(([sampleKey, value]) => ({ sampleKey, ...value })).sort((a, b) => b.spanCount - a.spanCount).slice(0, 100),
    limitations: [
      '运行时观测只证明对应服务版本与采样窗口内出现过这些执行 Span；Span 数量不等于测试覆盖率、测试通过或功能正确性证明。未观测到不代表功能未使用、代码不可达或没有风险。',
      'Span 父子关系表示观测到的执行嵌套，不必然等同于语言层函数调用；静态调用图仍是独立证据。',
      '函数级映射依赖 OTel 上报 code.filepath、code.function.name（可选 code.namespace、code.lineno）；缺少这些属性时只能形成服务/Trace 级观测。',
      '未映射代码 Span 会按文件提示、函数名和原因保留有限样本；样本列表存在容量上限，完整未映射数量仍以 unmappedCodeSpans 计数为准。',
      '当前窗口内没有 Span 的功能会保留在功能矩阵中并标记为“无观测”；采样、流量分布、环境覆盖和属性缺失都会造成观测盲区。',
      '观测错误 Span 不一定等于代码缺陷；需结合业务错误语义、测试结果和任务版本判断。',
      'P50/P95 来自有限边界直方图，属于桶近似；Span 错误率不是业务请求失败率。业务成功率只在应用显式上报 agentsteward.outcome=success/failure 且覆盖率足够时才提供。'
    ]
  };
}

export { MAX_SPAN_BATCH };
