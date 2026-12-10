import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { summarizeRuntimeEvidence } from './runtimeEvidence.js';

const SAFE_COMMANDS = new Set([
  'npm test', 'npm run lint', 'npm run typecheck', 'npm run build',
  'pnpm test', 'yarn test', 'pytest', 'python -m pytest'
]);
const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
const clean = (value, max = 1200) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const normalizePath = (value) => {
  const raw = clean(value, 500).replaceAll('\\', '/').replace(/^\.\//, '');
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.split('/').includes('..')) throw new Error(`非法相对路径：${raw}`);
  return path.posix.normalize(raw);
};
const clone = (value) => JSON.parse(JSON.stringify(value));

const DURATION_LIMITS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const EMPTY_HISTOGRAM = () => Object.fromEntries([...DURATION_LIMITS.map((value) => [`le_${value}`, 0]), ['gt_10000', 0]]);
const histogramKey = (duration) => {
  const limit = DURATION_LIMITS.find((value) => duration <= value);
  return limit ? `le_${limit}` : 'gt_10000';
};
const addHistogramSample = (histogram, duration) => {
  histogram ||= EMPTY_HISTOGRAM();
  const key = histogramKey(Math.max(0, Number(duration) || 0));
  histogram[key] = (histogram[key] || 0) + 1;
  return histogram;
};
const histogramCount = (histogram = {}) => Object.values(histogram).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
const mergeHistogram = (target = EMPTY_HISTOGRAM(), source = {}) => {
  for (const key of Object.keys(EMPTY_HISTOGRAM())) target[key] = (target[key] || 0) + Math.max(0, Number(source[key]) || 0);
  return target;
};
const subtractHistogram = (target = EMPTY_HISTOGRAM(), source = {}) => {
  for (const key of Object.keys(EMPTY_HISTOGRAM())) target[key] = Math.max(0, (target[key] || 0) - Math.max(0, Number(source[key]) || 0));
  return target;
};
const histogramQuantileResult = (histogram = {}, quantile = 0.95) => {
  const count = histogramCount(histogram);
  if (!count) return { value: null, saturated: false };
  const target = Math.max(1, Math.ceil(count * Math.min(1, Math.max(0, quantile))));
  let cumulative = 0;
  for (const limit of DURATION_LIMITS) {
    cumulative += Number(histogram[`le_${limit}`] || 0);
    if (cumulative >= target) return { value: limit, saturated: false };
  }
  return { value: 10000, saturated: true }; // lower bound only; do not use as an exact comparison
};
const histogramQuantile = (histogram = {}, quantile = 0.95) => histogramQuantileResult(histogram, quantile).value;
const scopeIdentity = (serviceName, environment) => crypto.createHash('sha1').update(`${serviceName || 'unknown-service'}\0${environment || 'unknown-environment'}`).digest('hex').slice(0, 16);
const emptyMetricAccumulator = () => ({ spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: EMPTY_HISTOGRAM(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, serviceVersions: [], serviceCommits: [], lastSeenAt: null });
const accumulateMetric = (target, source, direction = 1) => {
  target.versionCounts ||= {};
  target.commitCounts ||= {};
  for (const [version, count] of Object.entries(source.versionCounts || {})) {
    target.versionCounts[version] = Math.max(0, (target.versionCounts[version] || 0) + direction * Number(count || 0));
    if (!target.versionCounts[version]) delete target.versionCounts[version];
  }
  for (const [commit, count] of Object.entries(source.commitCounts || {})) {
    target.commitCounts[commit] = Math.max(0, (target.commitCounts[commit] || 0) + direction * Number(count || 0));
    if (!target.commitCounts[commit]) delete target.commitCounts[commit];
  }
  target.spanCount = Math.max(0, target.spanCount + direction * (Number(source.spanCount) || 0));
  target.errorCount = Math.max(0, target.errorCount + direction * (Number(source.errorCount) || 0));
  target.durationMsTotal = Math.max(0, target.durationMsTotal + direction * (Number(source.durationMsTotal) || 0));
  for (const field of ['businessSuccessCount', 'businessFailureCount', 'businessOutcomeUnknownCount']) target[field] = Math.max(0, (target[field] || 0) + direction * (Number(source[field]) || 0));
  if (direction > 0) {
    mergeHistogram(target.durationHistogram, source.durationHistogram || {});
    for (const version of source.serviceVersions || []) if (version && !target.serviceVersions.includes(version)) target.serviceVersions.push(version);
    for (const commit of source.serviceCommits || []) if (commit && !target.serviceCommits.includes(commit)) target.serviceCommits.push(commit);
    if (source.lastSeenAt && (!target.lastSeenAt || Date.parse(source.lastSeenAt) > Date.parse(target.lastSeenAt))) target.lastSeenAt = source.lastSeenAt;
  } else {
    subtractHistogram(target.durationHistogram, source.durationHistogram || {});
  }
  return target;
};
const presentMetric = (metric) => {
  const count = metric.spanCount || 0;
  const knownOutcomes = (metric.businessSuccessCount || 0) + (metric.businessFailureCount || 0);
  return {
    spanCount: count, errorCount: metric.errorCount || 0, spanErrorRate: count ? (metric.errorCount || 0) / count : null,
    averageDurationMs: count ? Math.round((metric.durationMsTotal || 0) / count) : null,
    p50DurationMs: histogramQuantile(metric.durationHistogram, 0.50), p95DurationMs: histogramQuantile(metric.durationHistogram, 0.95),
    p50Saturated: histogramQuantileResult(metric.durationHistogram, 0.50).saturated, p95Saturated: histogramQuantileResult(metric.durationHistogram, 0.95).saturated,
    businessOutcomeSamples: knownOutcomes, businessSuccessRate: knownOutcomes ? (metric.businessSuccessCount || 0) / knownOutcomes : null,
    businessFailureRate: knownOutcomes ? (metric.businessFailureCount || 0) / knownOutcomes : null,
    businessOutcomeCoverage: count ? knownOutcomes / count : 0,
    serviceVersions: Object.keys(metric.versionCounts || {}).length ? Object.keys(metric.versionCounts) : (metric.serviceVersions || []),
    serviceCommits: Object.keys(metric.commitCounts || {}).length ? Object.keys(metric.commitCounts) : (metric.serviceCommits || []), lastSeenAt: metric.lastSeenAt || null
  };
};
const cloneData = (value) => JSON.parse(JSON.stringify(value));

export class FeatureRegistry {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.records = new Map();
    this.queues = new Map();
  }

  #file(projectId) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(String(projectId || ''))) throw new Error('项目 ID 无效');
    return path.join(this.dataDir, 'feature-registry', `${projectId}.json`);
  }

  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'feature-registry'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      try {
        const data = JSON.parse(await fs.readFile(this.#file(project.id), 'utf8'));
        this.records.set(project.id, this.#normalizeRecord(data, project.id));
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`功能清单 ${project.id} 读取失败：${error.message}`);
      }
    }
  }

  #normalizeRecord(data = {}, projectId) {
    return {
      schemaVersion: 1,
      projectId,
      updatedAt: data.updatedAt || now(),
      features: Array.isArray(data.features) ? data.features : [],
      testCases: Array.isArray(data.testCases) ? data.testCases : [],
      testRuns: Array.isArray(data.testRuns) ? data.testRuns : [],
      history: Array.isArray(data.history) ? data.history : [],
      proposals: Array.isArray(data.proposals) ? data.proposals : [],
      runtimeEvidence: data.runtimeEvidence && typeof data.runtimeEvidence === 'object' ? data.runtimeEvidence : { updatedAt: null, truncated: false, hours: [] },
      runtimeBaselines: Array.isArray(data.runtimeBaselines) ? data.runtimeBaselines : [],
      runtimeComparisons: Array.isArray(data.runtimeComparisons) ? data.runtimeComparisons : []
    };
  }

  async #persist(projectId) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    const file = this.#file(projectId);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(record, null, 2), { mode: 0o600 });
    await fs.chmod(temporary, 0o600).catch(() => {});
    await fs.rename(temporary, file);
  }

  async #mutate(projectId, mutation) {
    const prior = this.queues.get(projectId) || Promise.resolve();
    const next = prior.then(async () => {
      const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
      const result = await mutation(record);
      record.updatedAt = now();
      this.records.set(projectId, record);
      await this.#persist(projectId);
      return result;
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  async ensure(projectId, architecture = {}) {
    if (!this.records.has(projectId)) this.records.set(projectId, this.#normalizeRecord({}, projectId));
    if (!(architecture.modules || []).length) return this.snapshot(projectId);
    const files = architecture.files || [];
    const candidates = (architecture.modules || []).map((module) => {
      const featureFiles = files.filter((file) => file.module === module.name);
      const sourceFiles = module.files || [];
      const digest = crypto.createHash('sha1').update(`${projectId}:${module.path}`).digest('hex').slice(0, 10);
      return {
        id: `feat_${digest}`,
        key: module.path || module.name,
        name: clean(module.name, 160),
        description: `由代码架构自动发现的候选功能域。请补充业务职责、外部行为与验收标准；当前描述不代表已完成业务语义确认。`,
        status: 'needs_review',
        source: 'architecture-discovery',
        modulePath: module.path || '/',
        files: sourceFiles.map((file) => file.path),
        symbols: featureFiles.flatMap((file) => (file.symbols || []).map((symbol) => ({ id: symbol.id || `${file.path}#${symbol.qualifiedName || symbol.name}`, filePath: file.path, name: symbol.qualifiedName || symbol.name, baseName: symbol.name, type: symbol.type, line: symbol.line, endLine: symbol.endLine || null, exported: Boolean(symbol.exported) }))).slice(0, 800),
        dependencies: module.dependencies || [],
        acceptanceCriteria: [],
        testCaseIds: [],
        version: 1,
        confidence: 'structural-only',
        createdAt: now(),
        updatedAt: now()
      };
    });
    const current = this.records.get(projectId);
    const knownPaths = new Set(current.features.map((feature) => feature.modulePath || feature.key));
    const newCandidates = candidates.filter((candidate) => !knownPaths.has(candidate.modulePath) && !knownPaths.has(candidate.key));
    const structuralUpdates = candidates.filter((candidate) => {
      const existing = current.features.find((feature) => (feature.modulePath || feature.key) === candidate.modulePath);
      return existing?.source === 'architecture-discovery';
    });
    if (!newCandidates.length && !structuralUpdates.length) return this.snapshot(projectId);
    await this.#mutate(projectId, (record) => {
      for (const candidate of structuralUpdates) {
        const existing = record.features.find((feature) => (feature.modulePath || feature.key) === candidate.modulePath && feature.source === 'architecture-discovery');
        if (!existing) continue;
        const mergedFiles = [...new Set([...(existing.files || []), ...candidate.files])].slice(0, 800);
        const symbolKey = (item) => `${item.filePath}:${item.name}:${item.type}`;
        const mergedSymbols = new Map([...(existing.symbols || []), ...candidate.symbols].map((item) => [symbolKey(item), item]));
        const mergedDependencies = [...new Set([...(existing.dependencies || []), ...candidate.dependencies])];
        if (mergedFiles.length !== (existing.files || []).length || mergedSymbols.size !== (existing.symbols || []).length || mergedDependencies.length !== (existing.dependencies || []).length) {
          existing.files = mergedFiles;
          existing.symbols = [...mergedSymbols.values()].slice(0, 800);
          existing.dependencies = mergedDependencies.slice(0, 100);
          existing.version = (existing.version || 1) + 1;
          existing.updatedAt = now();
          record.history.unshift({ id: id('fh'), action: 'feature.structure-discovered', featureId: existing.id, featureName: existing.name, version: existing.version, summary: '自动发现该功能域新增文件、符号或依赖；未覆盖人工维护字段', actor: 'system', at: now() });
        }
      }
      if (newCandidates.length) {
        record.features.push(...newCandidates);
        record.history.unshift({ id: id('fh'), action: record.history.length ? 'feature.domains-discovered' : 'bootstrap', summary: `从代码架构增量发现 ${newCandidates.length} 个待业务确认的候选功能域`, at: now(), actor: 'system' });
      }
    });
    return this.snapshot(projectId);
  }

  snapshot(projectId) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    return clone({
      projectId,
      updatedAt: record.updatedAt,
      features: record.features,
      testCases: record.testCases,
      testRuns: record.testRuns.slice(0, 200),
      history: record.history.slice(0, 200),
      proposals: record.proposals.slice(0, 100),
      runtimeBaselines: (record.runtimeBaselines || []).slice(0, 100),
      runtimeComparisons: (record.runtimeComparisons || []).slice(0, 100),
      summary: {
        totalFeatures: record.features.length,
        activeFeatures: record.features.filter((item) => item.status === 'active').length,
        needsReview: record.features.filter((item) => item.status === 'needs_review').length,
        testCases: record.testCases.length,
        coveredFeatures: new Set(record.testCases.flatMap((item) => item.featureIds || [])).size,
        runtimeObservedFeatures: new Set((record.runtimeEvidence?.hours || []).flatMap((bucket) => Object.keys(bucket.features || {}))).size,
        runtimeBaselines: (record.runtimeBaselines || []).length,
        runtimeRegressions: (record.runtimeComparisons || []).filter((item) => item.gate === 'block').length,
        latestRun: record.testRuns[0] || null
      }
    });
  }

  async upsertFeature(projectId, input = {}, actor = 'engineer') {
    const featureId = clean(input.id || id('feat'), 120);
    const name = clean(input.name, 160);
    if (name.length < 2) throw new Error('功能名称至少需要 2 个字符');
    const files = [...new Set((Array.isArray(input.files) ? input.files : []).map(normalizePath))].slice(0, 300);
    const symbols = (Array.isArray(input.symbols) ? input.symbols : []).slice(0, 800).map((item) => ({
      filePath: normalizePath(item.filePath), name: clean(item.name, 160), qualifiedName: clean(item.qualifiedName || item.name, 200), type: clean(item.type || 'symbol', 40),
      line: Number.isFinite(Number(item.line)) ? Math.max(1, Math.floor(Number(item.line))) : null,
      exported: Boolean(item.exported)
    }));
    const updated = await this.#mutate(projectId, (record) => {
      const index = record.features.findIndex((item) => item.id === featureId);
      const previous = index >= 0 ? record.features[index] : null;
      const next = {
        id: featureId,
        key: clean(input.key || previous?.key || featureId, 160),
        name,
        description: clean(input.description ?? previous?.description, 3000),
        status: ['active', 'deprecated', 'planned', 'needs_review'].includes(input.status) ? input.status : (previous?.status || 'active'),
        source: 'managed',
        modulePath: clean(input.modulePath ?? previous?.modulePath, 500),
        files: files.length ? files : (previous?.files || []),
        symbols: symbols.length ? symbols : (previous?.symbols || []),
        dependencies: [...new Set((Array.isArray(input.dependencies) ? input.dependencies : previous?.dependencies || []).map((item) => clean(item, 160)))].slice(0, 100),
        acceptanceCriteria: (Array.isArray(input.acceptanceCriteria) ? input.acceptanceCriteria : previous?.acceptanceCriteria || []).map((item) => clean(item, 500)).filter(Boolean).slice(0, 50),
        testCaseIds: previous?.testCaseIds || [],
        version: (previous?.version || 0) + 1,
        confidence: 'human-reviewed',
        createdAt: previous?.createdAt || now(),
        updatedAt: now()
      };
      if (index >= 0) record.features[index] = next; else record.features.unshift(next);
      record.history.unshift({ id: id('fh'), action: previous ? 'feature.updated' : 'feature.created', featureId, featureName: name, version: next.version, before: previous ? { name: previous.name, description: previous.description, files: previous.files, status: previous.status } : null, after: { name: next.name, description: next.description, files: next.files, status: next.status }, actor: clean(actor, 160), at: now() });
      return next;
    });
    return clone(updated);
  }

  async upsertTestCase(projectId, input = {}, actor = 'engineer') {
    const name = clean(input.name, 180);
    const description = clean(input.description, 2000);
    const command = clean(input.command, 100);
    if (name.length < 2 || description.length < 8) throw new Error('测试用例名称和行为描述不能为空，描述至少 8 个字符');
    if (!SAFE_COMMANDS.has(command)) throw new Error('测试命令不在受信任 Runner 白名单内');
    const featureIds = [...new Set((Array.isArray(input.featureIds) ? input.featureIds : []).map((item) => clean(item, 120)).filter(Boolean))].slice(0, 100);
    const testCaseId = clean(input.id || id('tc'), 120);
    const result = await this.#mutate(projectId, (record) => {
      const index = record.testCases.findIndex((item) => item.id === testCaseId);
      const previous = index >= 0 ? record.testCases[index] : null;
      const next = {
        id: testCaseId, name, description,
        expectedBehavior: clean(input.expectedBehavior, 2000),
        command,
        selector: clean(input.selector, 500),
        filePaths: [...new Set((Array.isArray(input.filePaths) ? input.filePaths : []).map(normalizePath))].slice(0, 100),
        symbols: (Array.isArray(input.symbols) ? input.symbols : []).slice(0, 200).map((item) => typeof item === 'string' ? clean(item, 200) : ({ filePath: item.filePath ? normalizePath(item.filePath) : '', name: clean(item.name || item.qualifiedName, 200) })).filter((item) => typeof item === 'string' ? Boolean(item) : Boolean(item.name)),
        featureIds,
        tags: [...new Set((Array.isArray(input.tags) ? input.tags : []).map((item) => clean(item, 80)).filter(Boolean))].slice(0, 30),
        priority: ['critical', 'high', 'normal', 'low'].includes(input.priority) ? input.priority : 'normal',
        enabled: input.enabled === undefined ? true : Boolean(input.enabled),
        version: (previous?.version || 0) + 1,
        createdAt: previous?.createdAt || now(), updatedAt: now(),
        lastResult: previous?.lastResult || null
      };
      if (index >= 0) record.testCases[index] = next; else record.testCases.unshift(next);
      for (const feature of record.features) {
        if (featureIds.includes(feature.id) && !feature.testCaseIds.includes(testCaseId)) feature.testCaseIds.push(testCaseId);
        if (!featureIds.includes(feature.id)) feature.testCaseIds = feature.testCaseIds.filter((value) => value !== testCaseId);
      }
      record.history.unshift({ id: id('fh'), action: previous ? 'testcase.updated' : 'testcase.created', testCaseId, testCaseName: name, version: next.version, actor: clean(actor, 160), at: now() });
      return next;
    });
    return clone(result);
  }

  async recordTestRun(projectId, input = {}) {
    const status = ['passed', 'failed', 'error', 'running', 'skipped'].includes(input.status) ? input.status : 'error';
    const run = {
      id: clean(input.id || id('frun'), 120), taskId: clean(input.taskId, 120), stage: clean(input.stage || 'external', 80),
      status, command: clean(input.command, 100), commit: clean(input.commit, 80),
      featureIds: [...new Set((input.featureIds || []).map((item) => clean(item, 120)))].slice(0, 100),
      testCaseIds: [...new Set((input.testCaseIds || []).map((item) => clean(item, 120)))].slice(0, 200),
      testResults: (Array.isArray(input.testResults) ? input.testResults : Array.isArray(input.details?.testResults) ? input.details.testResults : []).slice(0, 300).map((item) => ({
        testCaseId: clean(item.testCaseId || item.id, 120), status: ['passed', 'failed', 'error', 'skipped'].includes(item.status) ? item.status : 'error',
        summary: clean(item.summary, 800), durationMs: Number.isFinite(Number(item.durationMs)) ? Math.max(0, Number(item.durationMs)) : null
      })).filter((item) => item.testCaseId),
      summary: clean(input.summary, 3000), durationMs: Number.isFinite(Number(input.durationMs)) ? Math.max(0, Number(input.durationMs)) : null,
      timestamp: now(), details: input.details && typeof input.details === 'object' ? input.details : null
    };
    await this.#mutate(projectId, (record) => {
      record.testRuns.unshift(run);
      record.testRuns = record.testRuns.slice(0, 1000);
      for (const testCase of record.testCases) {
        if (run.testCaseIds.includes(testCase.id)) {
          const individual = run.testResults.find((item) => item.testCaseId === testCase.id);
          testCase.lastResult = { runId: run.id, status: individual?.status || status, summary: individual?.summary || run.summary, stage: run.stage, commit: run.commit, timestamp: run.timestamp };
        }
      }
      record.history.unshift({ id: id('fh'), action: 'test.run', testRunId: run.id, status, stage: run.stage, testCaseIds: run.testCaseIds, at: run.timestamp, actor: 'runner' });
    });
    return clone(run);
  }


  async recordRuntimeObservations(projectId, { observations = [], nestedEdges = [], received = observations.length, truncated = false } = {}) {
    const accepted = observations.slice(0, 5000);
    return this.#mutate(projectId, (record) => {
      const evidence = record.runtimeEvidence ||= { updatedAt: null, truncated: false, hours: [] };
      const bucketMap = new Map((evidence.hours || []).map((bucket) => [bucket.hour, bucket]));
      const addUnique = (list, value, max = 30) => {
        if (value && !list.includes(value) && list.length < max) list.push(value);
      };
      const createStats = (meta = {}) => ({
        ...meta, spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: EMPTY_HISTOGRAM(),
        businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: {}, commitCounts: {}, lastSeenAt: null,
        agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: []
      });
      const bump = (stats, observation) => {
        for (const field of ['agents', 'services', 'serviceVersions', 'serviceCommits', 'environments', 'traceIds', 'testCaseIds']) stats[field] ||= [];
        stats.versionCounts ||= {};
        stats.commitCounts ||= {};
        stats.durationHistogram ||= EMPTY_HISTOGRAM();
        stats.spanCount += 1;
        if (observation.status === 'error') stats.errorCount += 1;
        const durationMs = Math.max(0, Number(observation.durationMs || 0));
        stats.durationMsTotal += durationMs;
        addHistogramSample(stats.durationHistogram, durationMs);
        if (observation.serviceVersion) stats.versionCounts[observation.serviceVersion] = (stats.versionCounts[observation.serviceVersion] || 0) + 1;
        if (observation.serviceCommit) stats.commitCounts[observation.serviceCommit] = (stats.commitCounts[observation.serviceCommit] || 0) + 1;
        if (stats.scopeKey && observation.serviceVersion) {
          stats.versionStats ||= {};
          const versionStats = stats.versionStats[observation.serviceVersion] ||= { spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: EMPTY_HISTOGRAM(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, versionCounts: { [observation.serviceVersion]: 0 }, commitCounts: {}, serviceVersions: [observation.serviceVersion], serviceCommits: [], lastSeenAt: null };
          versionStats.spanCount += 1;
          if (observation.status === 'error') versionStats.errorCount += 1;
          versionStats.durationMsTotal += durationMs;
          addHistogramSample(versionStats.durationHistogram, durationMs);
          versionStats.versionCounts[observation.serviceVersion] += 1;
          if (observation.serviceCommit) { versionStats.commitCounts[observation.serviceCommit] = (versionStats.commitCounts[observation.serviceCommit] || 0) + 1; if (!versionStats.serviceCommits.includes(observation.serviceCommit)) versionStats.serviceCommits.push(observation.serviceCommit); }
          if (observation.businessOutcome === 'success') versionStats.businessSuccessCount += 1;
          else if (observation.businessOutcome === 'failure') versionStats.businessFailureCount += 1;
          else versionStats.businessOutcomeUnknownCount += 1;
          versionStats.lastSeenAt = observation.observedAt;
        }
        if (stats.scopeKey && observation.serviceCommit && !observation.serviceVersion) {
          stats.unversionedCommitStats ||= {};
          const unversionedCommitStats = stats.unversionedCommitStats[observation.serviceCommit] ||= createStats({ serviceCommit: observation.serviceCommit });
          bump(unversionedCommitStats, observation);
        }
        if (stats.scopeKey && observation.serviceCommit) {
          stats.commitStats ||= {};
          const commitStats = stats.commitStats[observation.serviceCommit] ||= { spanCount: 0, errorCount: 0, durationMsTotal: 0, durationHistogram: EMPTY_HISTOGRAM(), businessSuccessCount: 0, businessFailureCount: 0, businessOutcomeUnknownCount: 0, commitCounts: { [observation.serviceCommit]: 0 }, versionCounts: {}, serviceCommits: [observation.serviceCommit], serviceVersions: [], lastSeenAt: null };
          commitStats.spanCount += 1;
          if (observation.status === 'error') commitStats.errorCount += 1;
          commitStats.durationMsTotal += durationMs;
          addHistogramSample(commitStats.durationHistogram, durationMs);
          commitStats.commitCounts[observation.serviceCommit] += 1;
          if (observation.serviceVersion) { commitStats.versionCounts[observation.serviceVersion] = (commitStats.versionCounts[observation.serviceVersion] || 0) + 1; if (!commitStats.serviceVersions.includes(observation.serviceVersion)) commitStats.serviceVersions.push(observation.serviceVersion); }
          if (observation.businessOutcome === 'success') commitStats.businessSuccessCount += 1;
          else if (observation.businessOutcome === 'failure') commitStats.businessFailureCount += 1;
          else commitStats.businessOutcomeUnknownCount += 1;
          commitStats.lastSeenAt = observation.observedAt;
        }
        if (observation.businessOutcome === 'success') stats.businessSuccessCount = (stats.businessSuccessCount || 0) + 1;
        else if (observation.businessOutcome === 'failure') stats.businessFailureCount = (stats.businessFailureCount || 0) + 1;
        else stats.businessOutcomeUnknownCount = (stats.businessOutcomeUnknownCount || 0) + 1;
        if (!stats.lastSeenAt || Date.parse(observation.observedAt) > Date.parse(stats.lastSeenAt)) stats.lastSeenAt = observation.observedAt;
        addUnique(stats.agents, observation.agentId);
        addUnique(stats.services, observation.serviceName);
        addUnique(stats.serviceVersions, observation.serviceVersion);
        addUnique(stats.serviceCommits, observation.serviceCommit);
        addUnique(stats.environments, observation.environment);
        addUnique(stats.traceIds, observation.traceId);
        addUnique(stats.testCaseIds, observation.testCaseId);
      };
      for (const observation of accepted) {
        const observedAt = Number.isFinite(Date.parse(observation.observedAt)) ? new Date(observation.observedAt) : new Date();
        const hour = new Date(observedAt); hour.setUTCMinutes(0, 0, 0);
        const hourKey = hour.toISOString();
        let bucket = bucketMap.get(hourKey);
        if (!bucket) {
          bucket = { hour: hourKey, totalSpans: 0, codeSpans: 0, mappedSpans: 0, unmappedCodeSpans: 0, errorSpans: 0, traceIds: [], agentIds: [], serviceNames: [], environmentNames: [], commitIds: [], symbols: {}, features: {}, tests: {}, nestedEdges: {} };
          bucketMap.set(hourKey, bucket);
        }
        bucket.serviceNames ||= [];
        bucket.environmentNames ||= [];
        bucket.totalSpans += 1;
        if (observation.status === 'error') bucket.errorSpans += 1;
        addUnique(bucket.traceIds, observation.traceId, 500);
        addUnique(bucket.agentIds, observation.agentId, 200);
        addUnique(bucket.serviceNames, observation.serviceName, 100);
        addUnique(bucket.environmentNames, observation.environment, 50);
        addUnique(bucket.commitIds, observation.serviceCommit, 100);
        const hasCode = Boolean(observation.rawFilePath || observation.filePath || observation.functionName);
        if (hasCode) {
          bucket.codeSpans += 1;
          if (observation.symbolId) bucket.mappedSpans += 1;
          else {
            bucket.unmappedCodeSpans += 1;
            bucket.unmappedSamples ||= {};
            const fileHint = observation.filePath || String(observation.rawFilePath || '').replaceAll('\\', '/').split('/').filter(Boolean).at(-1) || '';
            const sampleIdentity = [fileHint, observation.functionName || '', observation.namespace || '', observation.line || '', observation.symbolConfidence || '', observation.pathConfidence || ''].join('|');
            const sampleKey = crypto.createHash('sha1').update(sampleIdentity).digest('hex').slice(0, 16);
            let sample = bucket.unmappedSamples[sampleKey];
            if (!sample && Object.keys(bucket.unmappedSamples).length >= 80) {
              evidence.unmappedSamplesTruncated = true;
              bucket.unmappedSamplesTruncated = true;
            } else {
              sample ||= (bucket.unmappedSamples[sampleKey] = {
                sampleKey, filePath: fileHint, functionName: observation.functionName || '', namespace: observation.namespace || '',
                line: observation.line || null, symbolConfidence: observation.symbolConfidence || 'unmapped', pathConfidence: observation.pathConfidence || 'unmapped',
                spanCount: 0, errorCount: 0, durationMsTotal: 0, lastSeenAt: null,
                agents: [], services: [], serviceVersions: [], serviceCommits: [], environments: [], traceIds: [], testCaseIds: []
              });
              bump(sample, observation);
            }
          }
        }
        if (observation.symbolId) {
          const stats = bucket.symbols[observation.symbolId] ||= createStats({
            symbolId: observation.symbolId, filePath: observation.filePath, qualifiedName: observation.qualifiedName,
            functionName: observation.functionName, confidence: observation.symbolConfidence
          });
          bump(stats, observation);
        }
        for (const featureId of observation.featureIds || []) {
          if (!record.features.some((feature) => feature.id === featureId)) continue;
          const stats = bucket.features[featureId] ||= createStats({ featureId, confidence: observation.featureMappingConfidence });
          bump(stats, observation);
          bucket.featureScopes ||= {};
          const scopedFeature = bucket.featureScopes[featureId] ||= {};
          const serviceName = clean(observation.serviceName || 'unknown-service', 160);
          const environment = clean(observation.environment || 'unknown-environment', 120);
          const scopeKey = scopeIdentity(serviceName, environment);
          let scopedStats = scopedFeature[scopeKey];
          if (!scopedStats && Object.keys(scopedFeature).length < 40) {
            scopedStats = scopedFeature[scopeKey] = createStats({ featureId, scopeKey, serviceName, environment });
          }
          if (scopedStats) bump(scopedStats, observation);
          else { evidence.featureScopesTruncated = true; bucket.featureScopesTruncated = true; }
        }
        if (observation.testCaseId && record.testCases.some((testCase) => testCase.id === observation.testCaseId)) {
          const stats = bucket.tests[observation.testCaseId] ||= createStats({ testCaseId: observation.testCaseId });
          bump(stats, observation);
        }
      }
      for (const edge of nestedEdges.slice(0, 10000)) {
        const observedAt = Number.isFinite(Date.parse(edge.observedAt)) ? new Date(edge.observedAt) : new Date();
        const hour = new Date(observedAt); hour.setUTCMinutes(0, 0, 0);
        const bucket = bucketMap.get(hour.toISOString());
        if (!bucket || !edge.fromSymbolId || !edge.toSymbolId) continue;
        const key = `${edge.fromSymbolId}=>${edge.toSymbolId}`;
        const stats = bucket.nestedEdges[key] ||= createStats({
          fromSymbolId: edge.fromSymbolId, toSymbolId: edge.toSymbolId,
          fromName: edge.fromName, toName: edge.toName, relation: 'runtime-span-nesting'
        });
        stats.spanCount += 1;
        if (!stats.lastSeenAt || Date.parse(edge.observedAt) > Date.parse(stats.lastSeenAt)) stats.lastSeenAt = edge.observedAt;
        addUnique(stats.agents, edge.agentId);
        addUnique(stats.traceIds, edge.traceId);
      }
      const allHours = [...bucketMap.values()].sort((a, b) => Date.parse(a.hour) - Date.parse(b.hour));
      evidence.hours = allHours.slice(-720);
      evidence.updatedAt = new Date().toISOString();
      evidence.truncated = Boolean(evidence.truncated || truncated || received > accepted.length);
      evidence.lastBatchReceived = Number(received || accepted.length);
      evidence.lastBatchAccepted = accepted.length;
      return { accepted: accepted.length, received: Number(received || accepted.length), truncated: evidence.truncated, updatedAt: evidence.updatedAt };
    });
  }

  async captureRuntimeBaseline(projectId, { featureIds = [], taskId = '', windowHours = 24, minSamples = 30, environment = '', serviceName = '', serviceVersion = '', commit = '', label = '' } = {}) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    const capturedAt = now();
    const capturedMs = Date.parse(capturedAt);
    const hours = Math.max(1, Math.min(720, Math.floor(Number(windowHours) || 24))); 
    const fromMs = capturedMs - hours * 60 * 60 * 1000;
    const selected = new Set((featureIds.length ? featureIds : record.features.map((item) => item.id)).map((item) => clean(item, 120)));
    const features = record.features.filter((item) => selected.has(item.id));
    if (!features.length) throw new Error('没有可建立运行基线的功能档案');
    const relevantBuckets = (record.runtimeEvidence?.hours || []).filter((bucket) => Date.parse(bucket.hour) >= fromMs && Date.parse(bucket.hour) <= capturedMs);
    const latestHour = new Date(capturedMs); latestHour.setUTCMinutes(0, 0, 0);
    const latestHourKey = latestHour.toISOString();
    const items = [];
    const watermark = {};
    let testBaselineCount = 0;

    for (const feature of features) {
      const testCases = record.testCases
        .filter((item) => item.enabled !== false && (item.featureIds || []).includes(feature.id))
        .map((item) => ({
          testCaseId: item.id, name: item.name, priority: item.priority,
          status: item.lastResult?.status || null,
          timestamp: item.lastResult?.timestamp || null,
          commit: item.lastResult?.commit || null
        }));
      testBaselineCount += testCases.filter((item) => item.status === 'passed').length;
      const scopes = new Map();
      for (const bucket of relevantBuckets) {
        const scoped = bucket.featureScopes?.[feature.id] || {};
        for (const [scopeKey, stats] of Object.entries(scoped)) {
          if (environment && stats.environment !== environment) continue;
          if (serviceName && stats.serviceName !== serviceName) continue;
          const metricSource = serviceVersion ? stats.versionStats?.[serviceVersion] : stats;
          if (!metricSource) continue;
          const aggregate = scopes.get(scopeKey) || { meta: { scopeKey, serviceName: stats.serviceName, environment: stats.environment }, metric: emptyMetricAccumulator() };
          accumulateMetric(aggregate.metric, metricSource);
          scopes.set(scopeKey, aggregate);
        }
        if (bucket.hour === latestHourKey) {
          for (const [scopeKey, stats] of Object.entries(bucket.featureScopes?.[feature.id] || {})) {
            if (environment && stats.environment !== environment) continue;
            if (serviceName && stats.serviceName !== serviceName) continue;
            watermark[`${feature.id}:${scopeKey}`] = cloneData(stats); // retain all versions so same-hour candidate traffic can be separated exactly
          }
        }
      }
      if (!scopes.size) {
        items.push({
          featureId: feature.id, featureName: feature.name, scopeKey: null,
          serviceName: serviceName || null, environment: environment || null,
          metrics: presentMetric(emptyMetricAccumulator()), baselineAvailable: false,
          testCases, reason: '基线窗口内没有匹配的功能级运行时观测；仍可使用已保存的历史测试结果进行差分'
        });
      } else {
        let firstScope = true;
        for (const { meta, metric } of scopes.values()) {
          items.push({
            featureId: feature.id, featureName: feature.name, ...meta,
            metrics: presentMetric(metric), baselineAvailable: true,
            testCases: firstScope ? testCases : [],
            reason: null
          });
          firstScope = false;
        }
      }
    }

    const baseline = {
      id: id('rbase'), projectId, taskId: clean(taskId, 120),
      label: clean(label || `任务 ${taskId || '手动'} · ${hours}h 基线`, 200),
      capturedAt, from: new Date(fromMs).toISOString(), windowHours: hours,
      minSamples: Math.max(5, Math.min(10000, Number(minSamples) || 30)),
      commit: clean(commit, 80) || null,
      environment: clean(environment, 120) || null,
      serviceName: clean(serviceName, 160) || null,
      serviceVersion: clean(serviceVersion, 120) || null,
      latestHour: latestHourKey, watermark, items,
      testBaselineCount,
      scopeTruncated: Boolean(record.runtimeEvidence?.featureScopesTruncated || relevantBuckets.some((bucket) => bucket.featureScopesTruncated)),
      evidenceTruncated: Boolean(record.runtimeEvidence?.truncated || record.runtimeEvidence?.unmappedSamplesTruncated),
      createdAt: capturedAt,
      status: items.some((item) => item.baselineAvailable) ? 'captured' : testBaselineCount ? 'tests-only' : 'no-runtime-baseline'
    };
    await this.#mutate(projectId, (target) => {
      target.runtimeBaselines ||= [];
      target.runtimeBaselines.unshift(baseline);
      target.runtimeBaselines = target.runtimeBaselines.slice(0, 100);
      target.history.unshift({ id: id('fh'), action: 'runtime.baseline.captured', baselineId: baseline.id, taskId: baseline.taskId, featureIds: [...selected], at: capturedAt, actor: 'system' });
    });
    return clone(baseline);
  }

  compareRuntimeBaseline(projectId, baselineId, { minSamples = null, errorRateDelta = 0.05, p95IncreaseRatio = 0.30, candidateCommit = '', candidateVersion = '' } = {}) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    const baseline = (record.runtimeBaselines || []).find((item) => item.id === baselineId);
    if (!baseline) throw new Error('运行时基线不存在');
    const thresholdSamples = Math.max(5, Math.min(10000, Number(minSamples) || baseline.minSamples || 30));
    const capturedMs = Date.parse(baseline.capturedAt);
    const bucketStart = new Date(capturedMs); bucketStart.setUTCMinutes(0, 0, 0);
    const bucketStartKey = bucketStart.toISOString();
    const bucketRows = (record.runtimeEvidence?.hours || []).filter((bucket) => Date.parse(bucket.hour) >= Date.parse(bucketStartKey));
    const explicitCandidateVersion = clean(candidateVersion, 120);
    const explicitCandidateCommit = clean(candidateCommit, 80);
    const featureResults = [];

    const unversionedMetric = (scoped) => {
      const metric = {
        spanCount: Number(scoped.spanCount || 0), errorCount: Number(scoped.errorCount || 0),
        durationMsTotal: Number(scoped.durationMsTotal || 0), durationHistogram: { ...(scoped.durationHistogram || EMPTY_HISTOGRAM()) },
        businessSuccessCount: Number(scoped.businessSuccessCount || 0), businessFailureCount: Number(scoped.businessFailureCount || 0),
        businessOutcomeUnknownCount: Number(scoped.businessOutcomeUnknownCount || 0), versionCounts: {}, commitCounts: {}, serviceVersions: [], serviceCommits: [], lastSeenAt: scoped.lastSeenAt || null
      };
      for (const versionStats of Object.values(scoped.versionStats || {})) {
        metric.spanCount = Math.max(0, metric.spanCount - Number(versionStats.spanCount || 0));
        metric.errorCount = Math.max(0, metric.errorCount - Number(versionStats.errorCount || 0));
        metric.durationMsTotal = Math.max(0, metric.durationMsTotal - Number(versionStats.durationMsTotal || 0));
        metric.businessSuccessCount = Math.max(0, metric.businessSuccessCount - Number(versionStats.businessSuccessCount || 0));
        metric.businessFailureCount = Math.max(0, metric.businessFailureCount - Number(versionStats.businessFailureCount || 0));
        metric.businessOutcomeUnknownCount = Math.max(0, metric.businessOutcomeUnknownCount - Number(versionStats.businessOutcomeUnknownCount || 0));
        subtractHistogram(metric.durationHistogram, versionStats.durationHistogram || {});
      }
      for (const commitStats of Object.values(scoped.unversionedCommitStats || {})) accumulateMetric(metric, commitStats, -1);
      return metric;
    };

    for (const item of baseline.items || []) {
      const candidateMetric = emptyMetricAccumulator();
      const baselineMetric = item.metrics || presentMetric(emptyMetricAccumulator());
      const baselineVersions = new Set(baselineMetric.serviceVersions || []);
      const observedVersionsAfterCapture = new Set();
      const observedCommitsAfterCapture = new Set();
      let scopedBucketFound = false;
      if (item.scopeKey) {
        for (const bucket of bucketRows) {
          const scoped = bucket.featureScopes?.[item.featureId]?.[item.scopeKey];
          if (!scoped) continue;
          scopedBucketFound = true;
          Object.keys(scoped.versionStats || {}).forEach((version) => observedVersionsAfterCapture.add(version));
          Object.keys(scoped.commitStats || {}).forEach((commit) => observedCommitsAfterCapture.add(commit));
        }
      }

      const baselineCommits = new Set(baselineMetric.serviceCommits || []);
      let candidateMode = 'unavailable';
      let selectedVersions = [];
      let selectedCommits = [];
      if (explicitCandidateCommit) {
        candidateMode = 'explicit-commit';
        selectedCommits = [explicitCandidateCommit];
      } else {
        // A supplied service.version that is already in the baseline cannot isolate a
        // redeployment by itself. Prefer a newly observed Git revision in that case.
        const newCommits = [...observedCommitsAfterCapture].filter((commit) => !baselineCommits.has(commit)).sort();
        if (explicitCandidateVersion && !baselineVersions.has(explicitCandidateVersion)) {
          candidateMode = 'explicit-version';
          selectedVersions = [explicitCandidateVersion];
        } else if (newCommits.length === 1) {
          candidateMode = 'inferred-single-commit';
          selectedCommits = newCommits;
        } else if (newCommits.length > 1) {
          candidateMode = 'mixed-commits';
          selectedCommits = newCommits;
        } else if (explicitCandidateVersion) {
          candidateMode = 'explicit-version';
          selectedVersions = [explicitCandidateVersion];
        } else {
          selectedVersions = [...observedVersionsAfterCapture].filter((version) => !baselineVersions.has(version)).sort();
          if (selectedVersions.length === 1) candidateMode = 'inferred-single-version';
          else if (selectedVersions.length > 1) candidateMode = 'mixed-versions';
          else if (scopedBucketFound) candidateMode = 'same-version-or-unversioned';
        }
      }
      const candidateIdentityUnchanged = Boolean(
        (candidateMode === 'explicit-commit' && baselineCommits.has(explicitCandidateCommit)) ||
        (candidateMode === 'explicit-version' && baselineVersions.has(explicitCandidateVersion))
      );
      const commitsWithinSelectedVersions = new Set();
      if (item.scopeKey && selectedVersions.length) {
        for (const bucket of bucketRows) {
          const scoped = bucket.featureScopes?.[item.featureId]?.[item.scopeKey];
          for (const version of selectedVersions) {
            Object.keys(scoped?.versionStats?.[version]?.commitCounts || {}).forEach((commit) => commitsWithinSelectedVersions.add(commit));
          }
        }
        if (commitsWithinSelectedVersions.size > 1 && ['explicit-version', 'inferred-single-version'].includes(candidateMode)) {
          candidateMode = 'version-with-mixed-commits';
        }
      }

      if (item.scopeKey) {
        for (const bucket of bucketRows) {
          const scoped = bucket.featureScopes?.[item.featureId]?.[item.scopeKey];
          if (!scoped) continue;
          if (['explicit-commit', 'inferred-single-commit', 'mixed-commits'].includes(candidateMode)) {
            for (const commit of selectedCommits) {
              const source = scoped.commitStats?.[commit];
              if (source) accumulateMetric(candidateMetric, source);
            }
          } else if (['explicit-version', 'inferred-single-version', 'mixed-versions', 'version-with-mixed-commits'].includes(candidateMode)) {
            for (const version of selectedVersions) {
              const source = scoped.versionStats?.[version];
              if (source) accumulateMetric(candidateMetric, source);
            }
          } else if (candidateMode === 'same-version-or-unversioned') {
            const source = unversionedMetric(scoped);
            if (source.spanCount > 0) {
              candidateMode = 'unattributed-version';
              accumulateMetric(candidateMetric, source);
            }
          }
        }
      }

      // If an explicitly selected version was already present before capture, subtract its
      // same-hour pre-capture watermark so the candidate window starts at capturedAt.
      const baselineWatermark = baseline.watermark?.[`${item.featureId}:${item.scopeKey}`];
      if (baselineWatermark && bucketRows.some((bucket) => bucket.hour === bucketStartKey)) {
        if (['explicit-commit', 'inferred-single-commit', 'mixed-commits'].includes(candidateMode)) {
          for (const commit of selectedCommits) {
            const preCaptureCommit = baselineWatermark.commitStats?.[commit];
            if (preCaptureCommit) accumulateMetric(candidateMetric, preCaptureCommit, -1);
          }
        } else if (['explicit-version', 'inferred-single-version', 'mixed-versions'].includes(candidateMode)) {
          for (const version of selectedVersions) {
            const preCaptureVersion = baselineWatermark.versionStats?.[version];
            if (preCaptureVersion) accumulateMetric(candidateMetric, preCaptureVersion, -1);
          }
        } else if (candidateMode === 'unattributed-version') {
          // Compare only the unversioned part of the current hour; keep its provenance
          // explicitly unattributed and require human review below.
          accumulateMetric(candidateMetric, unversionedMetric(baselineWatermark), -1);
        }
      }

      const candidate = presentMetric(candidateMetric);
      const baselineCount = Number(baselineMetric.spanCount || 0);
      const candidateCount = Number(candidate.spanCount || 0);
      const sampleEnough = Boolean(item.baselineAvailable) && baselineCount >= thresholdSamples && candidateCount >= thresholdSamples;
      const baselineErr = baselineMetric.spanErrorRate;
      const candidateErr = candidate.spanErrorRate;
      const errorDelta = baselineErr === null || candidateErr === null ? null : candidateErr - baselineErr;
      const baseP95 = Number(baselineMetric.p95DurationMs || 0);
      const candidateP95 = Number(candidate.p95DurationMs || 0);
      const latencyEvidenceSaturated = Boolean(baselineMetric.p95Saturated || candidate.p95Saturated);
      const p95Ratio = !latencyEvidenceSaturated && baseP95 > 0 && candidate.p95DurationMs !== null ? candidateP95 / baseP95 : null;
      const businessComparable = Number(baselineMetric.businessOutcomeSamples || 0) >= thresholdSamples && Number(candidate.businessOutcomeSamples || 0) >= thresholdSamples && Number(baselineMetric.businessOutcomeCoverage || 0) >= 0.8 && Number(candidate.businessOutcomeCoverage || 0) >= 0.8;
      const businessFailureDelta = businessComparable ? Number(candidate.businessFailureRate) - Number(baselineMetric.businessFailureRate) : null;
      const versions = selectedVersions.length ? selectedVersions : candidate.serviceVersions;
      const commits = selectedCommits.length ? selectedCommits : candidate.serviceCommits;
      const tests = [];
      for (const testCase of item.testCases || []) {
        const runs = record.testRuns.filter((run) => Date.parse(run.timestamp) >= capturedMs && (run.testCaseIds || []).includes(testCase.testCaseId));
        const latest = runs.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
        const exactResult = latest?.testResults?.find((result) => result.testCaseId === testCase.testCaseId);
        const singleCaseFallback = latest && (latest.testCaseIds || []).length === 1 && latest.testCaseIds[0] === testCase.testCaseId;
        const outcome = exactResult?.status || (singleCaseFallback ? latest.status : null);
        const regression = testCase.status === 'passed' && ['failed', 'error'].includes(outcome);
        tests.push({
          testCaseId: testCase.testCaseId, name: testCase.name, priority: testCase.priority,
          baselineStatus: testCase.status, candidateStatus: outcome,
          status: regression ? 'regression' : !outcome ? (latest ? 'unattributed' : 'not-run') : outcome,
          evidence: exactResult ? 'per-test-result' : singleCaseFallback ? 'single-case-run' : latest ? 'suite-only-unattributed' : 'none'
        });
      }
      const testRegressions = tests.filter((item) => item.status === 'regression');
      const suiteFailureUnattributed = tests.some((item) => item.status === 'unattributed');
      const candidateVersionReliable = ['explicit-commit', 'inferred-single-commit', 'explicit-version', 'inferred-single-version'].includes(candidateMode) && !candidateIdentityUnchanged;
      const errorRegression = sampleEnough && candidateVersionReliable && errorDelta !== null && errorDelta >= Math.max(0.02, Number(errorRateDelta) || 0.05) && candidate.errorCount >= 3;
      const latencyRegression = sampleEnough && candidateVersionReliable && p95Ratio !== null && p95Ratio >= Math.max(1.1, Number(p95IncreaseRatio) || 1.3) && candidateP95 - baseP95 >= 50;
      const businessRegression = sampleEnough && candidateVersionReliable && businessComparable && businessFailureDelta >= 0.03;
      let status = 'insufficient';
      let reason = '';
      if (testRegressions.length || errorRegression || latencyRegression || businessRegression) {
        status = 'regression';
        reason = [testRegressions.length ? `${testRegressions.length} 个历史通过用例本次失败` : '', errorRegression ? `候选版本 Span 错误率上升 ${(errorDelta * 100).toFixed(1)} 个百分点` : '', latencyRegression ? `候选版本 P95 延迟上升 ${Math.round((p95Ratio - 1) * 100)}%` : '', businessRegression ? `显式上报业务失败率上升 ${(businessFailureDelta * 100).toFixed(1)} 个百分点` : ''].filter(Boolean).join('；');
      } else if (!item.baselineAvailable) {
        status = 'insufficient'; reason = tests.length ? '没有运行时基线；历史测试可以比较，但运行指标不能判定稳定' : (item.reason || '没有运行时基线');
      } else if (!sampleEnough) {
        status = 'insufficient'; reason = `样本不足或没有可识别的候选版本：基线 ${baselineCount}/${thresholdSamples}，候选 ${candidateCount}/${thresholdSamples}；不能认定稳定或退化`;
      } else {
        const warning = !candidateVersionReliable || suiteFailureUnattributed || latencyEvidenceSaturated || (errorDelta !== null && errorDelta >= 0.02) || (p95Ratio !== null && p95Ratio >= 1.15) || tests.some((test) => ['not-run', 'unattributed'].includes(test.status)) || !businessComparable;
        status = warning ? 'watch' : 'stable';
        reason = warning ? `存在需要人工确认的证据：候选版本识别=${candidateMode}${candidateIdentityUnchanged ? '；候选身份与基线相同，不能证明是新代码版本' : ''}${latencyEvidenceSaturated ? '；P95 命中直方图上限，延迟差分不可判定' : ''}；可能包含混合版本、未归因测试结果或业务结果观测不足` : '当前唯一候选版本及样本阈值下未发现显著退化；不构成功能正确性证明';
      }
      featureResults.push({
        featureId: item.featureId, featureName: item.featureName, serviceName: item.serviceName, environment: item.environment,
        status, reason, baseline: baselineMetric, candidate,
        candidateEvidence: { mode: candidateMode, reliable: candidateVersionReliable, identityUnchanged: candidateIdentityUnchanged, versions, commits, scopedBucketFound },
        errorRateDelta: errorDelta, p95IncreaseRatio: p95Ratio, latencyEvidenceSaturated, businessFailureRateDelta: businessFailureDelta,
        candidateCommit: explicitCandidateCommit || commits[0] || null, candidateVersions: versions, candidateCommits: commits,
        tests, testRegressions: testRegressions.length, suiteFailureUnattributed
      });
    }
    const regressed = featureResults.filter((item) => item.status === 'regression');
    const insufficient = featureResults.filter((item) => item.status === 'insufficient');
    const watch = featureResults.filter((item) => item.status === 'watch');
    const gate = regressed.length ? 'block' : (insufficient.length || watch.length || baseline.scopeTruncated || baseline.evidenceTruncated) ? 'manual_review' : 'clear';
    const comparison = {
      id: id('rdiff'), baselineId, taskId: baseline.taskId || null, projectId,
      comparedAt: now(), capturedAt: baseline.capturedAt,
      candidateCommit: clean(candidateCommit, 80) || null, candidateVersion: explicitCandidateVersion || null,
      gate, status: gate === 'block' ? 'regression' : gate === 'manual_review' ? 'inconclusive' : 'stable',
      summary: { features: featureResults.length, regressions: regressed.length, watch: watch.length, insufficient: insufficient.length, stable: featureResults.filter((item) => item.status === 'stable').length, sampleThreshold: thresholdSamples, testRegressions: featureResults.reduce((sum, item) => sum + item.testRegressions, 0) },
      features: featureResults.slice(0, 300), limitations: [
        '候选运行数据必须通过 service.version 与基线版本区分；未上报版本、多个新版本混跑或版本无法唯一识别时不会自动判定运行指标回归或稳定，只能人工复核。',
        '本比较基于已采集的功能级 Span 聚合，不等于业务请求成功率；只有应用显式上报 agentsteward.outcome=success/failure 且覆盖率足够时才比较业务结果率。',
        '延迟 P50/P95 由有限桶直方图近似计算，并非原始请求级精确分位数；如果分位数落入最高溢出桶，指标只代表下界并要求人工复核，不会据此自动判定稳定。',
        '候选版本优先按 vcs.revision / deployment.revision / service.commit 识别 Git Commit；同一服务版本出现多个 Commit 或候选代码版本不唯一时需要人工复核。',
        '历史测试只有在基线时最近结果为 passed 且候选阶段提供精确 testCaseId 的结果时，失败才会自动认定为回归；聚合套件失败不能推断具体失败用例。',
        '样本不足、没有基线样本、候选版本不明确或历史测试未执行时不能判定稳定；运行时指标也不能替代隔离 Runner 的功能回归测试。'
      ]
    };
    record.runtimeComparisons ||= [];
    record.runtimeComparisons.unshift(comparison);
    record.runtimeComparisons = record.runtimeComparisons.slice(0, 200);
    return clone(comparison);
  }

  async persistRuntimeComparison(projectId, comparison) {
    return this.#mutate(projectId, (record) => {
      const existing = record.runtimeComparisons.find((item) => item.id === comparison.id);
      if (!existing) record.runtimeComparisons.unshift(cloneData(comparison));
      record.runtimeComparisons = record.runtimeComparisons.slice(0, 200);
      record.history.unshift({ id: id('fh'), action: 'runtime.differential.compared', comparisonId: comparison.id, baselineId: comparison.baselineId, gate: comparison.gate, at: comparison.comparedAt, actor: 'system' });
      return comparison;
    });
  }

  runtimeDifferentialSnapshot(projectId) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    return clone({ baselines: record.runtimeBaselines || [], comparisons: record.runtimeComparisons || [] });
  }

  getRuntimeEvidence(projectId, windowHours = 24, architecture = {}) {
    const record = this.records.get(projectId) || this.#normalizeRecord({}, projectId);
    return summarizeRuntimeEvidence(record.runtimeEvidence, record, windowHours, Date.now(), architecture);
  }

  async proposeTaskChanges(projectId, taskId, featureChanges = []) {
    const proposal = { id: id('fprop'), taskId, status: 'pending', createdAt: now(), changes: (featureChanges || []).slice(0, 100).map((item) => ({
      featureId: clean(item.featureId, 120), name: clean(item.name, 160), changeType: ['new', 'modify', 'remove'].includes(item.changeType) ? item.changeType : 'modify',
      before: clean(item.before, 1200), after: clean(item.after, 1200), files: [...new Set((item.files || []).map(normalizePath))].slice(0, 100), rationale: clean(item.rationale, 1200)
    })) };
    await this.#mutate(projectId, (record) => { record.proposals.unshift(proposal); record.proposals = record.proposals.slice(0, 100); });
    return clone(proposal);
  }

  async applyTaskProposal(projectId, proposalId, reviewer = '工程负责人') {
    return this.#mutate(projectId, (record) => {
      const proposal = record.proposals.find((item) => item.id === proposalId);
      if (!proposal || proposal.status !== 'pending') throw new Error('功能变更提案不存在或已处理');
      for (const change of proposal.changes) {
        if (change.changeType === 'new') {
          if (record.features.some((item) => item.id === change.featureId || item.name === change.name)) continue;
          record.features.unshift({
            id: change.featureId || id('feat'), key: change.featureId || id('feature'), name: change.name || '新功能',
            description: change.after, status: 'needs_review', source: 'approved-task-proposal', modulePath: '', files: change.files,
            symbols: [], dependencies: [], acceptanceCriteria: [], testCaseIds: [], version: 1,
            confidence: 'pending-functional-confirmation', createdAt: now(), updatedAt: now()
          });
        } else {
          const feature = record.features.find((item) => item.id === change.featureId || item.name === change.name);
          if (!feature) continue;
          if (change.changeType === 'remove') feature.status = 'deprecated';
          else {
            feature.description = change.after || feature.description;
            feature.files = [...new Set([...(feature.files || []), ...change.files])];
            feature.status = 'needs_review';
          }
          feature.version += 1;
          feature.updatedAt = now();
        }
      }
      proposal.status = 'applied'; proposal.appliedAt = now(); proposal.reviewer = clean(reviewer, 160);
      record.history.unshift({ id: id('fh'), action: 'task.feature-proposal.applied', proposalId, reviewer: proposal.reviewer, at: now() });
      return proposal;
    });
  }
}

export const FEATURE_TEST_COMMANDS = [...SAFE_COMMANDS];
