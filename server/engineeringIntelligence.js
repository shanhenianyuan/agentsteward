import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const clean = (value, max = 1200) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const clone = (value) => JSON.parse(JSON.stringify(value));
const SAFE_COMMANDS = new Set(['npm test', 'npm run lint', 'npm run typecheck', 'npm run build', 'pnpm test', 'yarn test', 'pytest', 'python -m pytest']);
const uniq = (items) => [...new Set((items || []).filter(Boolean))];

function safeProjectId(projectId) {
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(String(projectId || ''))) throw new Error('项目 ID 无效');
  return String(projectId);
}

function tokenize(value) {
  return String(value || '').toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((item) => item.length > 2);
}

function featureTestCoverage(feature, testCases = []) {
  const related = testCases.filter((testCase) => testCase.enabled !== false && (
    (testCase.featureIds || []).includes(feature.id)
    || (testCase.filePaths || []).some((file) => (feature.files || []).includes(file))
    || (testCase.symbols || []).some((symbol) => {
      const name = typeof symbol === 'string' ? symbol : (symbol.qualifiedName || symbol.name);
      const filePath = typeof symbol === 'object' ? symbol.filePath : '';
      return (feature.symbols || []).some((entry) => (!filePath || entry.filePath === filePath) && [entry.name, entry.qualifiedName].includes(name));
    })
  ));
  const coveredSymbols = new Set(related.flatMap((item) => (item.symbols || []).map((symbol) => typeof symbol === 'string' ? symbol : `${symbol.filePath || ''}#${symbol.qualifiedName || symbol.name}`)));
  const uncoveredSymbols = (feature.symbols || []).filter((symbol) => !coveredSymbols.has(`${symbol.filePath}#${symbol.qualifiedName || symbol.name}`) && !coveredSymbols.has(symbol.qualifiedName || symbol.name));
  return { related, uncoveredSymbols };
}

function buildTestCodeDraft({ framework = 'vitest', name, testPath, featureName, objective, assertions = [] }) {
  const describeFn = framework === 'jest' ? 'describe' : 'describe';
  const testFn = framework === 'jest' ? 'it' : 'it';
  const assertionLines = assertions.slice(0, 5).map((item) => `    // TODO: assert ${clean(item, 180)}`).join('\n');
  return [
    `// AgentSteward generated test blueprint — NOT executable until reviewed and implemented.`,
    `// Feature: ${clean(featureName, 120)}`,
    `// Objective: ${clean(objective, 240)}`,
    `// Suggested path: ${clean(testPath, 240)}`,
    `// Verify fixtures, imports, side effects and cleanup before enabling this test.`,
    `${describeFn}(${JSON.stringify(clean(name, 160))}, () => {`,
    `  ${testFn}('preserves the approved behavior', async () => {`,
    `    // TODO: create deterministic fixtures and invoke the real public contract.`,
    `    // TODO: avoid production services, external network calls and shared mutable data.`,
    assertionLines || `    // TODO: add explicit assertions from the feature acceptance criteria.`,
    `  });`,
    `});`
  ].join('\n');
}

function normalizeDraft(raw, fallback, validFeatureIds) {
  const featureId = validFeatureIds.has(String(raw.featureId || fallback.featureId)) ? String(raw.featureId || fallback.featureId) : fallback.featureId;
  const name = clean(raw.name || fallback.name, 180);
  const description = clean(raw.description || fallback.description, 1800);
  const expectedBehavior = clean(raw.expectedBehavior || fallback.expectedBehavior, 1800);
  const preconditions = (Array.isArray(raw.preconditions) ? raw.preconditions : fallback.preconditions).map((item) => clean(item, 500)).filter(Boolean).slice(0, 12);
  const steps = (Array.isArray(raw.steps) ? raw.steps : fallback.steps).map((item) => clean(item, 500)).filter(Boolean).slice(0, 16);
  const assertions = (Array.isArray(raw.assertions) ? raw.assertions : fallback.assertions).map((item) => clean(item, 500)).filter(Boolean).slice(0, 16);
  const codeDraft = clean(raw.codeDraft || fallback.codeDraft, 12000);
  return { ...fallback, featureId, name, description, expectedBehavior, preconditions, steps, assertions, codeDraft, generationMode: raw.codeDraft || raw.assertions ? 'model-assisted' : fallback.generationMode };
}

export function buildCausalAnalysis({ comparison, task = null, registry = {}, runtimeEvidence = null, impact = null } = {}) {
  if (!comparison || !Array.isArray(comparison.features)) throw new Error('差分比较记录不存在或格式无效');
  const taskImpact = impact || task?.impact || {};
  const impacted = new Map((taskImpact.affectedFeatures || []).map((item) => [item.featureId, item]));
  const changedFileSet = new Set([
    ...(task?.plan?.existingChanges || []).map((item) => item.filePath),
    ...(task?.plan?.newFiles || []).map((item) => item.filePath),
    ...(taskImpact.targets?.files || [])
  ]);
  const changedSymbolNames = new Set([
    ...(taskImpact.targets?.symbols || []).map((item) => `${item.filePath || ''}#${item.name || item.qualifiedName || ''}`),
    ...(task?.plan?.existingChanges || []).flatMap((change) => (change.blocks || []).map((block) => `${change.filePath}#${block.name}`))
  ]);
  const changedBaseNames = new Set([...changedSymbolNames].map((value) => value.split('#').pop().split('.').pop()).filter(Boolean));
  const featureById = new Map((registry.features || []).map((feature) => [feature.id, feature]));
  const testById = new Map((registry.testCases || []).map((item) => [item.id, item]));
  const runtimeFeatures = new Map((runtimeEvidence?.features || []).map((item) => [item.featureId, item]));
  const runtimeEdges = runtimeEvidence?.nestedEdges || [];
  const featureSymbolIds = new Map();
  for (const feature of registry.features || []) {
    const names = new Set((feature.symbols || []).flatMap((symbol) => [symbol.name, symbol.qualifiedName].filter(Boolean)));
    featureSymbolIds.set(feature.id, names);
  }
  const taskSymbols = new Set([...(taskImpact.targets?.symbols || []).map((item) => item.id).filter(Boolean), ...(taskImpact.targets?.resolvedSymbolIds || [])]);

  const regressions = comparison.features.filter((item) => item.status === 'regression' || item.status === 'watch' || item.status === 'insufficient');
  const items = regressions.map((result) => {
    const feature = featureById.get(result.featureId);
    const staticHit = impacted.get(result.featureId) || null;
    const changedFiles = (feature?.files || []).filter((file) => changedFileSet.has(file));
    const directFileHit = changedFiles.length > 0 || staticHit?.relationship === 'direct';
    const indirectStaticHit = Boolean(staticHit && !directFileHit);
    const featureNames = featureSymbolIds.get(result.featureId) || new Set();
    const runtimePathEdges = runtimeEdges.filter((edge) => {
      const edgeSymbolNames = [edge.fromName, edge.toName].filter(Boolean);
      const touchesFeature = edgeSymbolNames.some((name) => [...featureNames].some((entry) => entry === name || entry.endsWith(`.${name}`) || name.endsWith(`.${entry}`)));
      const touchesChanged = [edge.fromSymbolId, edge.toSymbolId].some((symbolId) => taskSymbols.has(symbolId)) || edgeSymbolNames.some((name) => changedBaseNames.has(name.split('.').pop()));
      return touchesFeature && touchesChanged;
    }).slice(0, 30);
    const candidate = result.candidate || {};
    const baseline = result.baseline || {};
    const candidateCommits = result.candidateCommits || [];
    const taskCommit = clean(task?.integratedCommit || task?.candidateCommit || comparison.candidateCommit, 80);
    const commitMatch = Boolean(taskCommit && candidateCommits.includes(taskCommit));
    const candidateServices = new Set(candidate.services || []);
    const baselineServices = new Set(baseline.services || []);
    const serviceMatch = candidateServices.size > 0 && [...candidateServices].some((service) => baselineServices.has(service));
    const candidateEnvironments = new Set(candidate.environments || []);
    const baselineEnvironments = new Set(baseline.environments || []);
    const environmentMatch = candidateEnvironments.size > 0 && [...candidateEnvironments].some((environment) => baselineEnvironments.has(environment));
    const failedTests = (result.tests || []).filter((test) => test.status === 'regression' || test.status === 'failed' || test.status === 'error');
    const mappedFailedTests = failedTests.map((item) => ({ ...item, testCase: testById.get(item.testCaseId) || null })).filter((item) => item.testCase);
    const runtimeFeature = runtimeFeatures.get(result.featureId);
    const candidateErrorSamples = Number(candidate.errorCount || 0);
    const candidateSamples = Number(candidate.spanCount || 0);
    let score = 0;
    const evidence = [];
    if (directFileHit) { score += 0.30; evidence.push({ type: 'static-direct', weight: 0.30, detail: '该功能源文件直接位于本次任务修改范围内。' }); }
    else if (indirectStaticHit) { score += 0.18; evidence.push({ type: 'static-dependent', weight: 0.18, detail: `静态影响图谱识别到依赖关系：${staticHit.relationship || 'dependent'}。` }); }
    if (runtimePathEdges.length) { score += 0.22; evidence.push({ type: 'runtime-path', weight: 0.22, detail: `${runtimePathEdges.length} 条运行时嵌套边同时触及本次变更符号与该功能符号。` }); }
    if (commitMatch) { score += 0.20; evidence.push({ type: 'candidate-commit', weight: 0.20, detail: '运行时候选 Git Commit 与任务候选提交一致。' }); }
    if (serviceMatch && environmentMatch) { score += 0.10; evidence.push({ type: 'same-service-environment', weight: 0.10, detail: '基线与候选观测来自相同服务和部署环境。' }); }
    if (mappedFailedTests.length) { score += 0.18; evidence.push({ type: 'historical-test', weight: 0.18, detail: `${mappedFailedTests.length} 个已登记历史用例出现失败或错误结果。` }); }
    if (result.status === 'regression' && candidateSamples >= 30 && candidateErrorSamples >= 3) { score += 0.08; evidence.push({ type: 'runtime-regression', weight: 0.08, detail: '候选版本拥有足够样本且触发运行时回归规则。' }); }
    score = Math.min(0.98, Number(score.toFixed(2)));
    const assessment = score >= 0.70 ? 'strong_association' : score >= 0.48 ? 'likely_association' : score >= 0.25 ? 'possible_association' : 'insufficient_evidence';
    const confidence = score >= 0.70 ? 'high' : score >= 0.40 ? 'medium' : 'low';
    const featureName = feature?.name || result.featureName || result.featureId;
    return {
      featureId: result.featureId, featureName, regressionStatus: result.status,
      assessment, confidence, associationScore: score,
      staticRelationship: staticHit?.relationship || (directFileHit ? 'direct-file' : 'none'),
      changedFiles: changedFiles.slice(0, 30), runtimePathEdges,
      candidateCommit: result.candidateCommit || candidateCommits[0] || null,
      sameService: serviceMatch, sameEnvironment: environmentMatch,
      candidateSamples, candidateErrorSamples,
      failedTests: mappedFailedTests.map((item) => ({ testCaseId: item.testCaseId, name: item.testCase?.name || item.name, status: item.status })),
      runtimeObserved: Boolean(runtimeFeature?.observed), evidence,
      conclusion: assessment === 'strong_association'
        ? '多类证据共同表明该功能退化与本次变更高度相关，但仍属于关联性结论，不是严格因果证明。'
        : assessment === 'likely_association'
          ? '存在较强关联证据，建议优先检查本次任务改动与该功能共享的调用/契约路径。'
          : assessment === 'possible_association'
            ? '存在部分关联线索，但证据不足以确定变更与退化之间的关系。'
            : '当前证据不足以将该功能异常关联到本次任务；需要人工排查环境、依赖服务和历史波动。'
    };
  });
  const linked = items.filter((item) => item.assessment !== 'insufficient_evidence');
  const strong = items.filter((item) => item.assessment === 'strong_association');
  return {
    id: makeId('cause'), projectId: comparison.projectId,
    comparisonId: comparison.id, baselineId: comparison.baselineId,
    taskId: comparison.taskId || task?.id || null, analyzedAt: now(),
    summary: { consideredFeatures: items.length, linkedFeatures: linked.length, strongAssociations: strong.length, insufficientEvidence: items.length - linked.length },
    findings: items.sort((a, b) => b.associationScore - a.associationScore),
    limitations: [
      '本分析输出的是多证据关联强度，不是形式化因果推断；共享服务、部署、流量结构或第三方依赖也可能同时造成异常。',
      '静态影响图谱依赖语言解析器覆盖率；动态分派、反射、插件、消息队列和跨服务异步链路可能不完整。',
      '运行时嵌套边仅代表已采样 Trace 中的 Span 嵌套，不代表完整业务调用关系。',
      '样本不足、候选 Commit 未精确匹配或环境不一致时，关联分数会降低，不能据此排除回归。'
    ]
  };
}

export class EngineeringIntelligence {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.records = new Map();
    this.queues = new Map();
  }
  #file(projectId) { return path.join(this.dataDir, 'engineering-intelligence', `${safeProjectId(projectId)}.json`); }
  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'engineering-intelligence'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      try { this.records.set(project.id, this.#normalize(JSON.parse(await fs.readFile(this.#file(project.id), 'utf8')), project.id)); }
      catch (error) { if (error.code !== 'ENOENT') throw new Error(`工程智能档案 ${project.id} 读取失败：${error.message}`); this.records.set(project.id, this.#normalize({}, project.id)); }
    }
  }
  #normalize(data = {}, projectId) {
    return { projectId, updatedAt: data.updatedAt || now(), testDrafts: Array.isArray(data.testDrafts) ? data.testDrafts : [], causalAnalyses: Array.isArray(data.causalAnalyses) ? data.causalAnalyses : [], repairProposals: Array.isArray(data.repairProposals) ? data.repairProposals : [], audit: Array.isArray(data.audit) ? data.audit : [] };
  }
  async #persist(projectId) {
    const target = this.#file(projectId);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(this.records.get(projectId), null, 2), { mode: 0o600 });
    await fs.chmod(temporary, 0o600).catch(() => {});
    await fs.rename(temporary, target);
  }
  async #mutate(projectId, fn) {
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      const record = this.records.get(projectId) || this.#normalize({}, projectId);
      const result = await fn(record);
      record.updatedAt = now();
      this.records.set(projectId, record);
      await this.#persist(projectId);
      return result;
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }
  snapshot(projectId) {
    const record = this.records.get(projectId) || this.#normalize({}, projectId);
    return clone({ projectId, updatedAt: record.updatedAt, testDrafts: record.testDrafts.slice(0, 200), causalAnalyses: record.causalAnalyses.slice(0, 100), repairProposals: record.repairProposals.slice(0, 100), audit: record.audit.slice(0, 200) });
  }

  async synthesizeTestDrafts(projectId, { task = null, comparison = null, registry = {}, generator = null } = {}) {
    const impacted = task?.impact?.affectedFeatures || [];
    const comparisonItems = (comparison?.features || []).filter((item) => ['regression', 'watch', 'insufficient'].includes(item.status));
    const featureIds = uniq([...impacted.map((item) => item.featureId), ...comparisonItems.map((item) => item.featureId)]);
    const featureMap = new Map((registry.features || []).map((feature) => [feature.id, feature]));
    const allCases = registry.testCases || [];
    const casesByFeature = new Map();
    for (const item of allCases.filter((testCase) => testCase.enabled !== false)) for (const featureId of item.featureIds || []) {
      if (!casesByFeature.has(featureId)) casesByFeature.set(featureId, []);
      casesByFeature.get(featureId).push(item);
    }
    const regressionByFeature = new Map(comparisonItems.map((item) => [item.featureId, item]));
    const fallbacks = [];
    for (const featureId of featureIds.slice(0, 80)) {
      const feature = featureMap.get(featureId);
      if (!feature) continue;
      const coverage = featureTestCoverage(feature, allCases);
      const relatedCases = casesByFeature.get(featureId) || coverage.related;
      const regression = regressionByFeature.get(featureId);
      const affectedSymbols = (impacted.find((item) => item.featureId === featureId)?.affectedSymbols || []).slice(0, 20);
      const acceptance = (feature.acceptanceCriteria || []).slice(0, 5);
      const scenarios = [];
      if (!relatedCases.length) scenarios.push({ suffix: '核心行为保护', objective: '为该功能建立首个可重复的行为回归保护。', assertions: acceptance.length ? acceptance : ['核心输入应返回符合功能契约的结果', '非法或边界输入应按既定约定处理'] });
      if (coverage.uncoveredSymbols.length) scenarios.push({ suffix: '受影响符号覆盖', objective: `覆盖尚未映射到历史用例的 ${Math.min(coverage.uncoveredSymbols.length, 6)} 个关键符号。`, assertions: coverage.uncoveredSymbols.slice(0, 6).map((symbol) => `验证 ${symbol.qualifiedName || symbol.name} 的既有行为保持兼容`) });
      if (regression?.status === 'regression') scenarios.push({ suffix: '回归失败复现', objective: `围绕差分回归中发现的异常建立可重复复现测试：${regression.reason || '候选版本指标发生退化'}`, assertions: ['在固定输入与隔离依赖条件下复现异常', '修复后验证原有预期行为恢复'] });
      if (regression?.status === 'watch' || regression?.status === 'insufficient') scenarios.push({ suffix: '风险观察测试', objective: '为当前需要复核的功能建立稳定的边界和异常路径验证。', assertions: ['覆盖正常路径、边界值和异常路径', '确保测试不会依赖生产环境或外部网络'] });
      if (!scenarios.length) scenarios.push({ suffix: '契约兼容保护', objective: '验证受影响功能的公共接口和下游调用兼容性。', assertions: ['公共输入输出结构保持兼容', '既有调用方无需修改即可继续工作'] });
      for (const scenario of scenarios.slice(0, 3)) {
        const draftId = makeId('tdraft');
        const safeFeatureToken = featureId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
        const preferred = relatedCases[0]?.command;
        const command = SAFE_COMMANDS.has(preferred) ? preferred : 'npm test';
        const testPath = feature.files?.[0] ? `${path.posix.dirname(feature.files[0])}/__tests__/agentsteward-${safeFeatureToken}.test.ts` : `tests/agentsteward-${safeFeatureToken}.test.ts`;
        const draft = {
          id: draftId, projectId, taskId: task?.id || null, comparisonId: comparison?.id || null,
          featureId, featureName: feature.name, name: `${feature.name} · ${scenario.suffix}`,
          description: `自动生成的测试设计草案：${scenario.objective}`,
          expectedBehavior: scenario.assertions.join('；'), objective: scenario.objective,
          preconditions: ['使用隔离、可重复的测试数据', '不得访问生产环境或真实外部服务'],
          steps: ['准备确定性输入与依赖替身', '调用功能公开接口或被测符号', '检查输出、错误语义及副作用'],
          assertions: scenario.assertions,
          filePaths: feature.files?.slice(0, 20) || [],
          symbols: affectedSymbols.length ? affectedSymbols : (coverage.uncoveredSymbols.slice(0, 10).map((symbol) => `${symbol.filePath}#${symbol.qualifiedName || symbol.name}`)),
          suggestedTestPath: testPath, command, selector: `agentsteward-draft:${draftId}`,
          priority: regression?.status === 'regression' ? 'critical' : (feature.status === 'active' ? 'high' : 'normal'),
          framework: 'vitest-or-project-native',
          codeDraft: buildTestCodeDraft({ name: `${feature.name} ${scenario.suffix}`, testPath, featureName: feature.name, objective: scenario.objective, assertions: scenario.assertions }),
          status: 'draft', generationMode: 'heuristic',
          evidence: { historicalCases: relatedCases.length, uncoveredSymbols: coverage.uncoveredSymbols.length, regressionStatus: regression?.status || null, staticRelationship: impacted.find((item) => item.featureId === featureId)?.relationship || null },
          createdAt: now(), updatedAt: now()
        };
        fallbacks.push(draft);
      }
    }
    let modelDrafts = [];
    let modelUsed = false;
    let generatorWarning = '';
    if (typeof generator === 'function' && fallbacks.length) {
      try {
        const generated = await generator({ task: { id: task?.id, description: clean(task?.description, 2400), acceptanceCriteria: Array.isArray(task?.acceptanceCriteria) ? task.acceptanceCriteria.slice(0, 12).map((item) => clean(item, 500)) : clean(task?.acceptanceCriteria, 2400) }, drafts: fallbacks.slice(0, 40).map(({ id, projectId: _p, status: _s, createdAt: _c, updatedAt: _u, codeDraft: _code, ...item }) => ({ ...item, draftId: id })), features: featureIds.slice(0, 40).map((id) => featureMap.get(id)).filter(Boolean).map((feature) => ({ id: feature.id, name: feature.name, description: clean(feature.description, 1600), acceptanceCriteria: (feature.acceptanceCriteria || []).slice(0, 10).map((item) => clean(item, 400)), files: feature.files?.slice(0, 20), symbols: feature.symbols?.slice(0, 20) })), comparison: comparison ? { id: comparison.id, features: comparisonItems.slice(0, 40).map((item) => ({ featureId: item.featureId, status: item.status, reason: clean(item.reason, 500), tests: item.tests?.slice(0, 10) })) } : null });
        const generatedList = (Array.isArray(generated) ? generated : []).slice(0, 80);
        const byDraftId = new Map(generatedList.filter((item) => item?.draftId).map((item) => [String(item.draftId), item]));
        const byFeatureAndName = new Map(generatedList.map((item) => [`${item.featureId || ''}\u0000${item.name || ''}`, item]));
        const featureDraftCounts = new Map();
        for (const fallback of fallbacks) featureDraftCounts.set(fallback.featureId, (featureDraftCounts.get(fallback.featureId) || 0) + 1);
        const bySingleFeature = new Map();
        for (const item of generatedList) if ((featureDraftCounts.get(item.featureId) || 0) === 1 && !bySingleFeature.has(item.featureId)) bySingleFeature.set(item.featureId, item);
        let applied = 0;
        modelDrafts = fallbacks.map((fallback) => {
          const candidate = byDraftId.get(fallback.id) || byFeatureAndName.get(`${fallback.featureId}\u0000${fallback.name}`) || bySingleFeature.get(fallback.featureId);
          if (!candidate) return fallback;
          applied += 1;
          return normalizeDraft(candidate, fallback, new Set(featureIds));
        });
        modelUsed = applied > 0;
      } catch (error) {
        generatorWarning = clean(error.message, 300);
      }
    }
    const drafts = modelDrafts.length ? modelDrafts : fallbacks;
    if (!drafts.length) throw new Error('没有找到需要补充测试的受影响功能。请提供任务影响分析或差分回归结果。');
    await this.#mutate(projectId, (record) => {
      for (const draft of drafts) record.testDrafts.unshift(draft);
      record.testDrafts = record.testDrafts.slice(0, 300);
      record.audit.unshift({ id: makeId('eng'), action: 'test.drafts.generated', at: now(), taskId: task?.id || null, comparisonId: comparison?.id || null, draftIds: drafts.map((item) => item.id), mode: modelUsed ? 'model-assisted' : 'heuristic', warning: generatorWarning || null });
      return null;
    });
    return { drafts: clone(drafts), mode: modelUsed ? 'model-assisted' : 'heuristic', warning: generatorWarning || null };
  }

  async approveTestDraft(projectId, draftId, featureRegistry, actor = '工程负责人') {
    const draft = this.records.get(projectId)?.testDrafts.find((item) => item.id === draftId);
    if (!draft) throw new Error('测试设计草案不存在');
    if (draft.status === 'implementation_required' && draft.testCaseId) {
      const existing = featureRegistry.snapshot(projectId).testCases.find((item) => item.id === draft.testCaseId);
      if (existing) return { draft: clone(draft), testCase: existing };
    }
    if (draft.status !== 'draft') throw new Error('只有待审核测试草案可以批准');
    const deterministicTestCaseId = draft.testCaseId || `tc_${draft.id}`;
    const testCase = await featureRegistry.upsertTestCase(projectId, {
      id: deterministicTestCaseId,
      name: draft.name, description: `${draft.description}\n测试步骤：${draft.steps.join('；')}`,
      expectedBehavior: draft.expectedBehavior, command: draft.command, selector: draft.selector,
      filePaths: draft.filePaths, symbols: draft.symbols, featureIds: [draft.featureId],
      tags: ['agentsteward-generated', 'needs-implementation'], priority: draft.priority, enabled: false
    }, actor);
    await this.#mutate(projectId, (record) => {
      const current = record.testDrafts.find((item) => item.id === draftId);
      if (current.status === 'implementation_required' && current.testCaseId === testCase.id) return;
      if (current.status !== 'draft') throw new Error('测试草案状态已被其他操作更新');
      current.status = 'implementation_required';
      current.testCaseId = testCase.id;
      current.approvedAt = now(); current.approvedBy = clean(actor, 160); current.updatedAt = now();
      record.audit.unshift({ id: makeId('eng'), action: 'test.draft.approved', at: now(), draftId, testCaseId: testCase.id, actor: clean(actor, 160) });
    });
    return { draft: this.getTestDraft(projectId, draftId), testCase };
  }
  getTestDraft(projectId, draftId) { const found = this.records.get(projectId)?.testDrafts.find((item) => item.id === draftId); if (!found) throw new Error('测试设计草案不存在'); return clone(found); }
  async linkImplementationTask(projectId, draftId, task) {
    return this.#mutate(projectId, (record) => {
      const draft = record.testDrafts.find((item) => item.id === draftId);
      if (!draft) throw new Error('测试设计草案不存在');
      if (draft.implementationTaskId === (task?.id || null)) return clone(draft);
      draft.implementationTaskId = task?.id || null;
      draft.updatedAt = now();
      record.audit.unshift({ id: makeId('eng'), action: 'test.implementation-task.linked', at: now(), draftId, taskId: task?.id || null });
      return clone(draft);
    });
  }

  async markTestDraftVerified(projectId, draftId, testRun, actor = 'trusted-runner') {
    if (!testRun || testRun.status !== 'passed' || !testRun.commit || !(testRun.testResults || []).some((item) => item.testCaseId && item.status === 'passed')) throw new Error('必须获得可信 Runner 的逐用例通过结果和 Git Commit 才能验证测试草案');
    return this.#mutate(projectId, (record) => {
      const draft = record.testDrafts.find((item) => item.id === draftId);
      if (!draft || !['implementation_required', 'verification_required'].includes(draft.status)) throw new Error('测试草案状态不允许验证');
      const exact = testRun.testResults.find((item) => item.testCaseId === draft.testCaseId && item.status === 'passed');
      if (!exact) throw new Error('Runner 未返回该草案关联测试用例的精确通过结果');
      draft.status = 'verified'; draft.verifiedCommit = testRun.commit; draft.verifiedAt = now(); draft.verifiedBy = clean(actor, 160); draft.updatedAt = now();
      draft.testRunId = testRun.id;
      record.audit.unshift({ id: makeId('eng'), action: 'test.draft.verified', at: now(), draftId, testCaseId: draft.testCaseId, commit: testRun.commit, actor: clean(actor, 160) });
      return clone(draft);
    });
  }
  async activateVerifiedDraft(projectId, draftId, featureRegistry, actor = '工程负责人') {
    const draft = this.getTestDraft(projectId, draftId);
    if (!['verified', 'active'].includes(draft.status)) throw new Error('只有经过可信 Runner 逐用例验证的测试才能启用');
    const snapshot = featureRegistry.snapshot(projectId);
    const testCase = snapshot.testCases.find((item) => item.id === draft.testCaseId);
    if (!testCase?.lastResult || testCase.lastResult.status !== 'passed' || testCase.lastResult.commit !== draft.verifiedCommit) throw new Error('测试用例最近一次结果与草案验证 Commit 不一致，拒绝启用');
    if (draft.status === 'active' && testCase.enabled === true) return { draft, testCase };
    const updated = await featureRegistry.upsertTestCase(projectId, { ...testCase, enabled: true }, actor);
    await this.#mutate(projectId, (record) => {
      const current = record.testDrafts.find((item) => item.id === draftId);
      current.status = 'active'; current.activatedAt = now(); current.activatedBy = clean(actor, 160); current.updatedAt = now();
      record.audit.unshift({ id: makeId('eng'), action: 'test.draft.activated', at: now(), draftId, testCaseId: draft.testCaseId, commit: draft.verifiedCommit, actor: clean(actor, 160) });
    });
    return { draft: this.getTestDraft(projectId, draftId), testCase: updated };
  }

  async analyzeCausality(projectId, comparison, task, registry, runtimeEvidence) {
    const analysis = buildCausalAnalysis({ comparison, task, registry, runtimeEvidence });
    await this.#mutate(projectId, (record) => {
      record.causalAnalyses.unshift(analysis);
      record.causalAnalyses = record.causalAnalyses.slice(0, 100);
      record.audit.unshift({ id: makeId('eng'), action: 'causality.analyzed', at: analysis.analyzedAt, analysisId: analysis.id, comparisonId: comparison.id, taskId: task?.id || null });
    });
    return clone(analysis);
  }
  getCausalAnalysis(projectId, analysisId) { const found = this.records.get(projectId)?.causalAnalyses.find((item) => item.id === analysisId); if (!found) throw new Error('回归因果分析不存在'); return clone(found); }

  async proposeRepair(projectId, analysisId, registry, task = null) {
    const analysis = this.getCausalAnalysis(projectId, analysisId);
    const targets = analysis.findings.filter((item) => ['strong_association', 'likely_association'].includes(item.assessment));
    if (!targets.length) throw new Error('当前分析没有达到较强或高度关联门槛；证据不足或仅可能关联的异常必须先由人工完成根因排查');
    const allFiles = new Set();
    for (const finding of targets) {
      const feature = registry.features.find((item) => item.id === finding.featureId);
      (feature?.files || []).forEach((file) => allFiles.add(file));
    }
    const targetFeatureIds = new Set(targets.map((item) => item.featureId));
    const preferredCommand = (registry.testCases || []).find((testCase) => testCase.enabled !== false && (testCase.featureIds || []).some((featureId) => targetFeatureIds.has(featureId)) && SAFE_COMMANDS.has(testCase.command))?.command;
    const proposal = {
      id: makeId('repair'), projectId, analysisId, comparisonId: analysis.comparisonId,
      taskId: analysis.taskId, status: 'awaiting_human_approval',
      title: `修复 ${targets.length} 个疑似回归功能`,
      description: targets.map((item) => `${item.featureName}（${item.assessment}）：${item.conclusion}`).join('\n'),
      affectedFeatures: targets.map((item) => ({ featureId: item.featureId, name: item.featureName, associationScore: item.associationScore, assessment: item.assessment, evidence: item.evidence })),
      suggestedFiles: [...allFiles].slice(0, 80),
      verificationCommand: preferredCommand || 'npm test',
      acceptanceCriteria: [
        '定位并说明回归根因，区分本次变更、运行环境和外部依赖因素。',
        '修复不得降低未受影响功能的既有行为兼容性。',
        '为每个受影响功能补充或完善可重复的自动化回归测试。',
        '在隔离 Runner 中通过基线、变更和集成阶段验证，并提供逐用例结果。',
        '不得自动移动主分支或发布；必须经过人工审批。'
      ],
      guardrails: ['仅在隔离 Worktree 中修改', '不得直接改动主分支', '不得删除或跳过失败测试', '修复范围必须经过新的任务计划审批'],
      createdAt: now(), updatedAt: now()
    };
    const stored = await this.#mutate(projectId, (record) => {
      const existing = record.repairProposals.find((item) => item.analysisId === analysisId);
      if (existing) return clone(existing);
      record.repairProposals.unshift(proposal); record.repairProposals = record.repairProposals.slice(0, 100);
      record.audit.unshift({ id: makeId('eng'), action: 'repair.proposed', at: now(), proposalId: proposal.id, analysisId, actor: 'system' });
      return clone(proposal);
    });
    return clone(stored);
  }
  async approveRepair(projectId, proposalId, taskPlanner, actor = '工程负责人') {
    const proposal = this.records.get(projectId)?.repairProposals.find((item) => item.id === proposalId);
    if (!proposal) throw new Error('修复建议不存在');
    if (proposal.status === 'task_created' && proposal.repairTaskId) {
      return { proposal: clone(proposal), task: taskPlanner.get(projectId, proposal.repairTaskId) };
    }
    if (proposal.status !== 'awaiting_human_approval') throw new Error('修复建议已处理，不可重复审批');
    const description = `回归修复任务：${proposal.title}\n\n问题证据：\n${proposal.description}\n\n原始任务：${proposal.taskId || '无'}；差分比较：${proposal.comparisonId}`;
    const acceptanceCriteria = proposal.acceptanceCriteria.join('\n');
    const task = await taskPlanner.intake(projectId, {
      description, acceptanceCriteria,
      externalTaskId: `repair-${proposal.id}`,
      agentId: '', agentIds: [],
      verificationCommand: SAFE_COMMANDS.has(proposal.verificationCommand) ? proposal.verificationCommand : 'npm test'
    });
    await this.#mutate(projectId, (record) => {
      const current = record.repairProposals.find((item) => item.id === proposalId);
      current.status = 'task_created'; current.approvedAt = now(); current.approvedBy = clean(actor, 160); current.repairTaskId = task.id; current.updatedAt = now();
      record.audit.unshift({ id: makeId('eng'), action: 'repair.approved', at: now(), proposalId, repairTaskId: task.id, actor: clean(actor, 160) });
    });
    return { proposal: this.snapshot(projectId).repairProposals.find((item) => item.id === proposalId), task };
  }
}
