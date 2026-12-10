import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { analyzeCodeImpact } from './impactAnalysis.js';

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const clean = (value, max = 1200) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const clone = (value) => JSON.parse(JSON.stringify(value));
const pathSafe = (value) => {
  const raw = clean(value, 500).replaceAll('\\', '/').replace(/^\.\//, '');
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.split('/').includes('..')) throw new Error(`计划中包含非法路径：${raw}`);
  return path.posix.normalize(raw);
};
const safeCommands = new Set(['npm test', 'npm run lint', 'npm run typecheck', 'npm run build', 'pnpm test', 'yarn test', 'pytest', 'python -m pytest']);
const redactSource = (value) => String(value || '').replace(/((?:api[_-]?key|(?:access[_-]?)?token|authorization|secret|password|credential)\s*[:=]\s*)([\"']?)[^\s\"',;]+/gi, '$1$2[REDACTED]').replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]').replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');

function unique(values) { return [...new Set((values || []).filter(Boolean))]; }
function scoreWords(text, candidate) {
  const normalize = (value) => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}_./-]+/gu, ' ');
  const source = normalize(text);
  const terms = normalize(candidate).split(/\s+/).filter((item) => item.length > 1);
  return terms.reduce((score, term) => score + (source.includes(term) ? Math.min(5, term.length) : 0), 0);
}

function compactCallGraph(callGraph = {}, seedFiles = [], maxNodes = 1200, maxEdges = 3600) {
  const allNodes = Array.isArray(callGraph.nodes) ? callGraph.nodes : [];
  const allEdges = Array.isArray(callGraph.edges) ? callGraph.edges : [];
  const allReferenceEdges = Array.isArray(callGraph.referenceEdges) ? callGraph.referenceEdges : [];
  if (!callGraph.available || !allNodes.length) return { available: false, parser: callGraph.parser || 'unknown', nodes: [], edges: [], referenceEdges: [], unresolvedCalls: callGraph.unresolvedCalls || 0, note: callGraph.reason || '函数调用图不可用' };
  const seedSet = new Set(seedFiles);
  const nodeById = new Map(allNodes.map((node) => [node.id, node]));
  const adjacency = new Map();
  for (const edge of [...allEdges, ...allReferenceEdges]) {
    if (!edge.callerId || !edge.calleeId) continue;
    if (!adjacency.has(edge.callerId)) adjacency.set(edge.callerId, []);
    if (!adjacency.has(edge.calleeId)) adjacency.set(edge.calleeId, []);
    adjacency.get(edge.callerId).push(edge.calleeId);
    adjacency.get(edge.calleeId).push(edge.callerId);
  }
  const seedNodes = allNodes.filter((node) => seedSet.has(node.filePath))
    .sort((a, b) => Number(Boolean(b.exported)) - Number(Boolean(a.exported)) || a.filePath.localeCompare(b.filePath) || (a.line || 0) - (b.line || 0));
  const queue = seedNodes.slice(0, Math.min(seedNodes.length, maxNodes)).map((node) => ({ id: node.id, depth: 0 }));
  const selected = new Set(queue.map((item) => item.id));
  let index = 0;
  while (index < queue.length && selected.size < maxNodes) {
    const current = queue[index++];
    if (current.depth >= 3) continue;
    for (const nextId of adjacency.get(current.id) || []) {
      if (selected.has(nextId) || !nodeById.has(nextId)) continue;
      selected.add(nextId);
      queue.push({ id: nextId, depth: current.depth + 1 });
      if (selected.size >= maxNodes) break;
    }
  }
  const fallbackNodes = seedNodes.length ? [] : allNodes.slice(0, Math.min(120, maxNodes));
  if (!selected.size) fallbackNodes.forEach((node) => selected.add(node.id));
  const relatedUnresolvedCallSites = Array.isArray(callGraph.unresolvedCallSites) ? callGraph.unresolvedCallSites.filter((site) => selected.has(site.callerId)) : [];
  return {
    available: true, parser: callGraph.parser || 'unknown',
    nodes: allNodes.filter((node) => selected.has(node.id)).slice(0, maxNodes),
    edges: allEdges.filter((edge) => selected.has(edge.callerId) && selected.has(edge.calleeId)).slice(0, maxEdges),
    referenceEdges: allReferenceEdges.filter((edge) => selected.has(edge.callerId) && selected.has(edge.calleeId)).slice(0, maxEdges),
    unresolvedCalls: callGraph.unresolvedCalls || 0,
    unresolvedCallSites: relatedUnresolvedCallSites.slice(0, 1200),
    unresolvedCallSitesTruncated: Boolean(callGraph.unresolvedCallSitesTruncated || relatedUnresolvedCallSites.length > 1200),
    totalNodes: allNodes.length, totalEdges: allEdges.length, totalReferenceEdges: allReferenceEdges.length,
    sourceIndexTruncated: Boolean(callGraph.truncated),
    contextTruncated: selected.size < allNodes.length || allEdges.length > maxEdges || allReferenceEdges.length > maxEdges || relatedUnresolvedCallSites.length > 1200,
    truncated: Boolean(callGraph.truncated),
    seedFiles: [...seedSet].slice(0, 40)
  };
}

function compactFileEdges(fileEdges = [], seedFiles = [], maxEdges = 1400) {
  const all = Array.isArray(fileEdges) ? fileEdges : [];
  const related = new Set(seedFiles);
  let frontier = new Set(seedFiles);
  for (let depth = 0; depth < 3 && frontier.size; depth += 1) {
    const next = new Set();
    for (const edge of all) {
      if (frontier.has(edge.source) || frontier.has(edge.target)) {
        if (!related.has(edge.source)) next.add(edge.source);
        if (!related.has(edge.target)) next.add(edge.target);
      }
    }
    next.forEach((file) => related.add(file));
    frontier = next;
  }
  return all.filter((edge) => related.has(edge.source) || related.has(edge.target)).slice(0, maxEdges);
}
function normalizeBlock(item = {}) {
  return {
    name: clean(item.name || item.symbol || item.block, 160),
    type: clean(item.type || 'logic', 60),
    operation: ['modify', 'add', 'remove', 'refactor', 'review'].includes(item.operation) ? item.operation : 'modify',
    reason: clean(item.reason || item.purpose, 800),
    lineStart: Number.isFinite(Number(item.lineStart)) ? Math.max(1, Math.floor(Number(item.lineStart))) : null,
    lineEnd: Number.isFinite(Number(item.lineEnd)) ? Math.max(1, Math.floor(Number(item.lineEnd))) : null,
    verifiedAgainstSource: Boolean(item.verifiedAgainstSource)
  };
}

export class TaskPlanner {
  constructor({ dataDir, manager, safetyManager, featureRegistry, runtimeEvidenceProvider = null, broadcast = () => {}, modelPlanner = null, logger = console }) {
    this.dataDir = path.resolve(dataDir);
    this.manager = manager;
    this.safetyManager = safetyManager;
    this.featureRegistry = featureRegistry;
    this.runtimeEvidenceProvider = runtimeEvidenceProvider;
    this.broadcast = broadcast;
    this.modelPlanner = modelPlanner;
    this.logger = logger;
    this.projects = new Map();
    this.queues = new Map();
  }

  #file(projectId) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(String(projectId || ''))) throw new Error('项目 ID 无效');
    return path.join(this.dataDir, 'task-plans', `${projectId}.json`);
  }
  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'task-plans'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      try { this.projects.set(project.id, JSON.parse(await fs.readFile(this.#file(project.id), 'utf8'))); }
      catch (error) { if (error.code !== 'ENOENT') throw error; this.projects.set(project.id, { projectId: project.id, tasks: [] }); }
    }
  }
  async #persist(projectId) {
    const target = this.#file(projectId);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(this.projects.get(projectId), null, 2), { mode: 0o600 });
    await fs.chmod(temporary, 0o600).catch(() => {});
    await fs.rename(temporary, target);
  }
  async #mutate(projectId, fn) {
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      const record = this.projects.get(projectId) || { projectId, tasks: [] };
      const result = await fn(record);
      this.projects.set(projectId, record);
      await this.#persist(projectId);
      return result;
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }
  list(projectId) { return clone((this.projects.get(projectId)?.tasks || []).slice(0, 200)); }

  async syncSafetyState(projectId) {
    if (!this.safetyManager.getTask) return this.list(projectId);
    const plans = this.projects.get(projectId)?.tasks || [];
    const updates = [];
    for (const plan of plans) {
      if (!plan.safetyTaskId) continue;
      const safetyTask = this.safetyManager.getTask(projectId, plan.safetyTaskId);
      if (!safetyTask || !['frozen', 'blocked'].includes(safetyTask.status) || plan.status === safetyTask.status) continue;
      updates.push({ planId: plan.id, status: safetyTask.status, reason: safetyTask.freezeReason || safetyTask.status });
    }
    if (updates.length) {
      await this.#mutate(projectId, (record) => {
        for (const update of updates) {
          const current = record.tasks.find((item) => item.id === update.planId);
          if (!current) continue;
          current.status = update.status;
          current.safetyTaskStatus = update.status;
          current.warnings.unshift(`安全引擎状态同步：${update.reason}`);
          current.updatedAt = now();
        }
      });
      for (const update of updates) this.broadcast({ type: 'task.plan.safety-state', projectId, taskId: update.planId, status: update.status, reason: update.reason });
    }
    return this.list(projectId);
  }

  async markThawed(projectId, safetyTaskId, safetyTask, reviewer = '工程负责人') {
    const planTask = (this.projects.get(projectId)?.tasks || []).find((item) => item.safetyTaskId === safetyTaskId);
    if (!planTask) return null;
    if (safetyTask?.status !== 'running') throw new Error('安全任务尚未由人工解除冻结，不能恢复规划任务');
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planTask.id);
      current.status = 'developing';
      current.safetyTaskStatus = 'running';
      current.thawedAt = now();
      current.thawedBy = clean(reviewer, 160);
      current.warnings.unshift('安全任务已由人工解除冻结，继续执行原批准计划；如需扩大范围，必须重新审批计划。');
      current.updatedAt = now();
    });
    this.broadcast({ type: 'task.plan.thawed', projectId, taskId: planTask.id, task: this.get(projectId, planTask.id) });
    return this.get(projectId, planTask.id);
  }
  get(projectId, taskId) {
    const task = (this.projects.get(projectId)?.tasks || []).find((item) => item.id === taskId || item.externalTaskId === taskId);
    if (!task) throw new Error('任务计划不存在');
    return clone(task);
  }

  #buildHeuristicPlan(input, architecture, features) {
    const description = `${input.description || ''} ${input.acceptanceCriteria || ''}`;
    const files = architecture.files || [];
    const modules = [...(architecture.modules || [])].map((module) => ({ ...module, score: scoreWords(description, `${module.name} ${module.path} ${(module.files || []).map((item) => item.path).join(' ')}`) })).sort((a, b) => b.score - a.score);
    let chosenModules = modules.filter((item) => item.score > 0).slice(0, 3);
    if (!chosenModules.length) chosenModules = modules.slice(0, Math.min(2, modules.length));
    const candidates = files.map((file) => ({ ...file, score: scoreWords(description, `${file.path} ${(file.symbols || []).map((item) => item.name).join(' ')}`) + (chosenModules.some((item) => item.name === file.module) ? 2 : 0) })).sort((a, b) => b.score - a.score);
    const selectedFiles = candidates.filter((item) => item.score > 0).slice(0, 8);
    if (!selectedFiles.length) selectedFiles.push(...candidates.slice(0, 3));
    const existingChanges = selectedFiles.map((file) => ({
      filePath: file.path, changeType: 'modify', purpose: '候选修改点：需 Agent 结合具体需求进一步确认，不应直接假设需要改动整个文件。',
      blocks: (file.symbols || []).slice(0, 8).map((symbol) => ({ name: symbol.qualifiedName || symbol.name, type: symbol.type, operation: 'review', reason: '候选代码块，需要结合需求和调用关系确认是否修改。', lineStart: symbol.line || null, lineEnd: symbol.endLine || null, verifiedAgainstSource: true })),
      confidence: 'low'
    }));
    const matchedFeatures = features.filter((feature) => chosenModules.some((module) => module.name === feature.name || module.path === feature.modulePath) || (feature.files || []).some((file) => selectedFiles.some((candidate) => candidate.path === file)));
    return {
      intentSummary: '本地结构分析已生成候选开发计划；当前未使用大模型进行业务语义确认，Agent 必须补全精确代码块和新文件设计。',
      planSource: 'structural-heuristic', confidence: 'low',
      existingChanges,
      newFiles: [],
      featureChanges: matchedFeatures.map((feature) => ({ featureId: feature.id, name: feature.name, changeType: 'modify', before: feature.description, after: '待 Agent 补充本次任务完成后的业务行为变化。', files: selectedFiles.filter((item) => feature.files.includes(item.path)).map((item) => item.path), rationale: '结构依赖命中，需要验证该功能域是否受影响。' })),
      implementationSteps: ['根据需求和现有模块结构补充准确的代码块级修改计划', '明确新增文件、公共接口、数据结构与依赖变化', '标明必须保持不变的既有功能行为'],
      regressionConcerns: ['结构匹配不能替代完整业务语义分析', '候选文件和符号仅用于辅助定位，不代表平台批准修改'],
      nonFunctionalRequirements: ['保持现有 API/导出接口兼容，除非任务明确要求变更', '新增功能不得改变未列入任务范围的功能行为'],
      watchpoints: ['仅可修改经人工批准的计划文件', '逐个代码块报告修改目的和受影响功能', '新增文件必须先补充到计划并重新审批']
    };
  }

  #normalizePlan(raw, architecture) {
    const fileSet = new Set((architecture.files || []).map((item) => item.path));
    const existingChanges = [];
    for (const item of (Array.isArray(raw.existingChanges) ? raw.existingChanges : []).slice(0, 100)) {
      let filePath;
      try { filePath = pathSafe(item.filePath); } catch { continue; }
      if (!fileSet.has(filePath)) continue;
      const currentFile = architecture.files.find((file) => file.path === filePath);
      const symbolNames = new Set((currentFile?.symbols || []).flatMap((symbol) => [symbol.name, symbol.qualifiedName].filter(Boolean))); 
      const blocks = (Array.isArray(item.blocks) ? item.blocks : []).slice(0, 50).map(normalizeBlock).filter((block) => block.name);
      for (const block of blocks) block.verifiedAgainstSource = symbolNames.has(block.name);
      existingChanges.push({ filePath, changeType: ['modify', 'delete', 'refactor'].includes(item.changeType) ? item.changeType : 'modify', purpose: clean(item.purpose, 1000), blocks, confidence: clean(item.confidence || 'model-proposed', 30) });
    }
    const newFiles = [];
    for (const item of (Array.isArray(raw.newFiles) ? raw.newFiles : []).slice(0, 100)) {
      let filePath;
      try { filePath = pathSafe(item.filePath); } catch { continue; }
      if (fileSet.has(filePath)) continue;
      newFiles.push({ filePath, purpose: clean(item.purpose, 1000), language: clean(item.language || path.extname(filePath).slice(1), 40), blocks: (Array.isArray(item.blocks) ? item.blocks : []).slice(0, 50).map(normalizeBlock).filter((block) => block.name) });
    }
    const featureChanges = (Array.isArray(raw.featureChanges) ? raw.featureChanges : []).slice(0, 100).map((item) => ({
      featureId: clean(item.featureId, 120), name: clean(item.name, 160), changeType: ['new', 'modify', 'remove'].includes(item.changeType) ? item.changeType : 'modify',
      before: clean(item.before, 1200), after: clean(item.after, 1200), files: (Array.isArray(item.files) ? item.files : []).map((value) => { try { return pathSafe(value); } catch { return ''; } }).filter(Boolean), rationale: clean(item.rationale, 1200)
    }));
    return {
      intentSummary: clean(raw.intentSummary || raw.summary || '任务计划待完善', 2000),
      planSource: clean(raw.planSource || 'model', 60), confidence: ['high', 'medium', 'low'].includes(raw.confidence) ? raw.confidence : 'medium',
      existingChanges, newFiles, featureChanges,
      implementationSteps: (raw.implementationSteps || []).slice(0, 30).map((item) => clean(item, 800)).filter(Boolean),
      regressionConcerns: (raw.regressionConcerns || []).slice(0, 40).map((item) => clean(item, 800)).filter(Boolean),
      nonFunctionalRequirements: (raw.nonFunctionalRequirements || []).slice(0, 40).map((item) => clean(item, 800)).filter(Boolean),
      watchpoints: (raw.watchpoints || []).slice(0, 40).map((item) => clean(item, 800)).filter(Boolean)
    };
  }

  #impactAnalysis(plan, architecture, registry, runtimeEvidence = null) {
    const plannedPaths = unique([...plan.existingChanges.map((item) => item.filePath), ...plan.newFiles.map((item) => item.filePath)]);
    const graphImpact = analyzeCodeImpact({
      architecture, registry, runtimeEvidence,
      target: { files: plannedPaths, existingChanges: plan.existingChanges }
    });
    const directFeatures = graphImpact.affectedFeatures.filter((item) => item.relationship === 'direct');
    const indirectFeatures = graphImpact.affectedFeatures.filter((item) => item.relationship !== 'direct');
    const featureImpact = graphImpact.affectedFeatures.map((item) => ({
      featureId: item.featureId, name: item.name, status: item.status,
      relationship: item.relationship === 'direct' ? 'direct-code-impact' : item.relationship === 'transitive-call' ? 'transitive-call-impact' : item.relationship === 'contract-reference' ? 'contract-reference-impact' : 'dependency-impact',
      files: [...item.directFiles, ...item.dependentFiles], affectedSymbols: item.affectedSymbols,
      testCaseIds: item.testCaseIds, priority: item.priority, confidence: item.confidence, runtimeEvidence: item.runtimeEvidence
    }));
    const missingTestFeatures = graphImpact.untestedFeatures;
    const risks = [...graphImpact.risks];
    if (!plannedPaths.length) risks.push({ code: 'no-code-targets', level: 'high', message: '计划未给出可验证的代码文件范围，不能进入开发阶段。' });
    if (plan.existingChanges.some((item) => item.changeType === 'delete')) risks.push({ code: 'file-deletion', level: 'high', message: '计划包含既有文件删除，需要确认所有调用方已迁移并保留兼容方案。' });
    if (plan.existingChanges.some((item) => item.blocks.some((block) => ['function', 'class', 'method', 'interface', 'type', 'enum', 'constant', 'property', 'schema'].includes(String(block.type).toLowerCase())))) risks.push({ code: 'logic-or-contract-change', level: 'medium', message: '计划触及函数逻辑或类型/数据契约代码块，必须执行调用链、符号引用传播分析和关联功能回归。' });
    const unverifiedBlocks = plan.existingChanges.flatMap((item) => item.blocks).filter((block) => !block.verifiedAgainstSource);
    const hasBlockPlan = plan.existingChanges.some((item) => item.blocks.length) || plan.newFiles.some((item) => item.blocks.length);
    const filesMissingBlockPlan = [...plan.existingChanges, ...plan.newFiles].filter((item) => !item.blocks?.length).map((item) => item.filePath);
    if (!hasBlockPlan || unverifiedBlocks.length || filesMissingBlockPlan.length) {
      const messages = [];
      if (!hasBlockPlan) messages.push('计划没有精确到函数、类、接口或逻辑代码块');
      if (filesMissingBlockPlan.length) messages.push(`${filesMissingBlockPlan.length} 个计划文件没有逐文件代码块清单：${filesMissingBlockPlan.slice(0, 6).join(', ')}`);
      if (unverifiedBlocks.length) messages.push(`${unverifiedBlocks.length} 个代码块名称无法在当前源文件符号索引中核实`);
      risks.push({ code: 'code-block-evidence-gap', level: 'high', message: `${messages.join('；')}。必须补充真实代码位置或说明新增符号。` });
    }
    if (!plan.featureChanges.length && featureImpact.length) risks.push({ code: 'missing-functional-delta', level: 'high', message: '调用图识别到既有功能受影响，但计划没有说明这些功能开发前后的行为变化。' });
    if (plan.existingChanges.some((item) => /api|route|controller|schema|model|migration/i.test(item.filePath))) risks.push({ code: 'contract-or-data-change', level: 'high', message: '计划可能涉及 API 契约或数据结构，必须检查兼容性与数据迁移回滚。' });
    if (featureImpact.length > 4) risks.push({ code: 'wide-feature-impact', level: 'high', message: `调用链和依赖关系识别到 ${featureImpact.length} 个受影响功能域，建议拆分任务或逐项审批。` });
    if (missingTestFeatures.length) risks.push({ code: 'regression-test-gap', level: 'high', message: `${missingTestFeatures.length} 个受影响功能域缺少可关联历史测试：${missingTestFeatures.slice(0, 6).map((item) => item.name).join('、')}。` });
    if (plan.confidence === 'low') risks.push({ code: 'low-plan-confidence', level: 'high', message: '当前计划来自结构启发式匹配或模型证据不足，需要 Agent 补充代码块级分析。' });

    const high = risks.filter((item) => item.level === 'high').length;
    const medium = risks.filter((item) => item.level === 'medium').length;
    const riskScore = Math.min(100, high * 20 + medium * 8 + Math.min(20, graphImpact.summary.impactedFeatures * 2));
    const riskLevel = riskScore >= 55 ? 'high' : riskScore >= 25 ? 'medium' : 'low';
    const functionalDelta = {
      added: plan.featureChanges.filter((item) => item.changeType === 'new').map((item) => ({ name: item.name, after: item.after, files: item.files })),
      changed: plan.featureChanges.filter((item) => item.changeType === 'modify').map((item) => ({ name: item.name, before: item.before, after: item.after, files: item.files })),
      removed: plan.featureChanges.filter((item) => item.changeType === 'remove').map((item) => ({ name: item.name, before: item.before, rationale: item.rationale })),
      unchanged: (registry.features || []).filter((feature) => !featureImpact.some((item) => item.featureId === feature.id)).map((feature) => feature.name)
    };
    return {
      analyzedAt: now(), riskLevel, riskScore, risks,
      graphSummary: graphImpact.summary,
      graphIndex: graphImpact.index,
      runtimeEvidence: graphImpact.runtimeEvidence,
      affectedSymbols: graphImpact.affectedSymbols.slice(0, 250),
      affectedFiles: graphImpact.affectedFiles.slice(0, 250),
      graph: { nodes: graphImpact.graph.nodes.slice(0, 120), edges: graphImpact.graph.edges.slice(0, 300) },
      affectedFeatures: featureImpact,
      impactedTestCases: graphImpact.impactedTestCases,
      missingTestFeatures,
      regressionCoverage: graphImpact.summary.regressionCoverage,
      functionalDelta,
      conclusion: risks.length ? '调用链和功能依赖分析发现需要在开发前处理的兼容性或回归风险；必须补齐测试或由授权负责人明确接受风险。' : '当前静态依赖图未发现显著影响范围；动态调用与运行时行为仍需通过测试和人工审查确认。'
    };
  }

  async intake(projectId, input = {}) {
    const project = this.manager.getProject(projectId);
    const description = clean(input.description, 5000);
    const acceptanceCriteria = clean(input.acceptanceCriteria, 5000);
    if (description.length < 8) throw new Error('开发任务描述至少需要 8 个字符');
    if (acceptanceCriteria.length < 8) throw new Error('必须明确填写验收标准，并说明不能破坏的既有行为');
    const externalTaskId = clean(input.externalTaskId || input.taskId, 160);
    const exists = this.list(projectId).find((item) => externalTaskId && item.externalTaskId === externalTaskId && !['rejected', 'integrated'].includes(item.status));
    if (exists) return exists;
    const dashboard = await this.manager.dashboard(projectId);
    const indexedArchitecture = this.manager.indexCache?.get?.(projectId)?.architecture || dashboard.architecture;
    const registry = await this.featureRegistry.ensure(projectId, dashboard.architecture);
    const sourceFiles = indexedArchitecture.files || dashboard.architecture.files || [];
    const taskText = `${description} ${acceptanceCriteria}`;
    const sourceCandidates = sourceFiles.map((file) => ({ file, score: scoreWords(taskText, `${file.path} ${(file.symbols || []).map((symbol) => `${symbol.name} ${symbol.qualifiedName || ''}`).join(' ')}`) })).sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));
    const selectedCandidates = sourceCandidates.filter((item) => item.score > 0).slice(0, 24);
    const sourceFocus = selectedCandidates.length ? selectedCandidates : sourceCandidates.slice(0, 12);
    const relevantPaths = sourceFocus.map((item) => item.file.path);
    const focusedGraph = compactCallGraph(indexedArchitecture.callGraph || {}, relevantPaths);
    const focusedFileEdges = compactFileEdges(indexedArchitecture.fileEdges || dashboard.architecture.fileEdges || [], relevantPaths);
    const impactPreview = analyzeCodeImpact({
      architecture: { ...indexedArchitecture, fileEdges: focusedFileEdges, callGraph: focusedGraph },
      registry, runtimeEvidence: this.runtimeEvidenceProvider?.(projectId, indexedArchitecture) || null, target: { files: relevantPaths.slice(0, 12) }
    });
    const relevantTests = new Set(impactPreview.impactedTestCases.map((item) => item.id));
    const rankedFeatures = [...registry.features].sort((a, b) => {
      const aMatch = (a.files || []).some((file) => relevantPaths.includes(file)) ? 1 : 0;
      const bMatch = (b.files || []).some((file) => relevantPaths.includes(file)) ? 1 : 0;
      return bMatch - aMatch;
    });
    const rankedTests = [...registry.testCases].sort((a, b) => Number(relevantTests.has(b.id)) - Number(relevantTests.has(a.id)));
    const codeIndex = {
      modules: dashboard.architecture.modules.slice(0, 100).map((module) => ({ name: module.name, path: module.path, dependencies: module.dependencies, usedBy: module.usedBy, files: module.files.map((file) => file.path) })),
      files: sourceCandidates.slice(0, 350).map(({ file }) => ({ path: file.path, module: file.module, language: file.language, lines: file.lines, imports: file.imports, symbols: (file.symbols || []).slice(0, 60).map((symbol) => ({ id: symbol.id, name: symbol.name, qualifiedName: symbol.qualifiedName || symbol.name, type: symbol.type, line: symbol.line, endLine: symbol.endLine, exported: symbol.exported })) })),
      edges: (dashboard.architecture.edges || []).slice(0, 1000),
      fileEdges: focusedFileEdges,
      callGraphSummary: indexedArchitecture.callGraphSummary || dashboard.architecture.callGraphSummary,
      callGraph: focusedGraph
    };
    const sourceSnippets = [];
    for (const candidate of sourceFocus.slice(0, 8)) {
      try {
        const file = await this.manager.getFile(projectId, candidate.file.path);
        sourceSnippets.push({ filePath: file.path, language: file.language, content: redactSource(file.content).slice(0, 5500) });
      } catch { /* private or concurrently removed files are omitted */ }
    }
    const context = {
      project: { id: project.id, name: project.name },
      task: { description, acceptanceCriteria },
      codeIndex,
      sourceSnippets,
      likelyImpactPreview: { summary: impactPreview.summary, affectedSymbols: impactPreview.affectedSymbols.slice(0, 180), affectedFeatures: impactPreview.affectedFeatures.slice(0, 120), impactedTestCases: impactPreview.impactedTestCases.slice(0, 160), risks: impactPreview.risks.slice(0, 30), limitations: impactPreview.limitations, runtimeEvidence: { summary: impactPreview.runtimeEvidence?.summary, changedCodeSymbols: impactPreview.runtimeEvidence?.changedCodeSymbols?.slice(0, 80), affectedCodeSymbols: impactPreview.runtimeEvidence?.affectedCodeSymbols?.slice(0, 120), affectedNestedEdges: impactPreview.runtimeEvidence?.affectedNestedEdges?.slice(0, 80), limitations: ['运行时 Span 仅表示指定窗口和版本的已观测执行证据，不代表测试覆盖或完整运行路径。'] } },
      features: rankedFeatures.slice(0, 300).map((feature) => ({ id: feature.id, name: feature.name, description: feature.description, status: feature.status, files: feature.files, symbols: (feature.symbols || []).slice(0, 80), testCaseIds: feature.testCaseIds })),
      historicalTestCases: rankedTests.slice(0, 300).map((item) => ({ id: item.id, name: item.name, description: item.description, expectedBehavior: item.expectedBehavior, featureIds: item.featureIds, filePaths: item.filePaths, symbols: item.symbols, priority: item.priority, enabled: item.enabled }))
    };
    let rawPlan;
    let modelError = null;
    if (this.modelPlanner) {
      try { rawPlan = await this.modelPlanner(context); }
      catch (error) { modelError = clean(error.message, 500); }
    }
    const plan = this.#normalizePlan(rawPlan || this.#buildHeuristicPlan(input, dashboard.architecture, registry.features), dashboard.architecture);
    if (modelError) plan.regressionConcerns.unshift(`大模型规划失败，回退到结构启发式方案：${modelError}`);
    const impact = this.#impactAnalysis(plan, indexedArchitecture, registry, this.runtimeEvidenceProvider?.(projectId, indexedArchitecture) || null);
    const planningTaskId = makeId('plan');
    let runtimeBaseline = null;
    const baselineFeatureIds = impact.affectedFeatures.map((item) => item.featureId).filter(Boolean);
    if (baselineFeatureIds.length && typeof this.featureRegistry.captureRuntimeBaseline === 'function') {
      try {
        runtimeBaseline = await this.featureRegistry.captureRuntimeBaseline(projectId, {
          featureIds: baselineFeatureIds, taskId: planningTaskId, windowHours: 24, minSamples: 30,
          label: `开发前基线 · ${description.slice(0, 80)}`
        });
      } catch (error) {
        // The task intake remains visible, but an unavailable baseline is explicit and must not be treated as a safe result.
        runtimeBaseline = { status: 'capture-error', reason: clean(error.message, 500), items: [] };
      }
    }
    const task = {
      id: planningTaskId, externalTaskId: externalTaskId || null,
      projectId, projectName: project.name,
      description, acceptanceCriteria,
      requestedByAgentId: clean(input.agentId || input.requestedByAgentId, 160),
      agentIds: unique((Array.isArray(input.agentIds) ? input.agentIds : [input.agentId]).map((item) => clean(item, 160))).filter(Boolean).slice(0, 50),
      teamId: clean(input.teamId, 160), traceId: clean(input.traceId, 160),
      verificationCommand: safeCommands.has(input.verificationCommand) ? input.verificationCommand : null,
      status: 'plan_review',
      plan, impact, runtimeBaselineId: runtimeBaseline?.id || null, runtimeBaselineStatus: runtimeBaseline?.status || (baselineFeatureIds.length ? 'unavailable' : 'no-affected-feature'), runtimeBaselineSummary: runtimeBaseline ? { status: runtimeBaseline.status, capturedAt: runtimeBaseline.capturedAt, features: runtimeBaseline.items?.length || 0, sampleFeatures: runtimeBaseline.items?.filter((item) => item.baselineAvailable).length || 0, testBaselineCount: runtimeBaseline.testBaselineCount || 0, minSamples: runtimeBaseline.minSamples, reason: runtimeBaseline.reason || null } : null, runtimeDifferential: null,
      createdAt: now(), updatedAt: now(),
      progress: [], warnings: [], liveChangeEvents: [],
      noteToAgent: [...plan.watchpoints, ...impact.risks.map((item) => item.message)],
      safetyTaskId: null, featureProposalId: null
    };
    await this.#mutate(projectId, (record) => { record.tasks.unshift(task); record.tasks = record.tasks.slice(0, 200); });
    this.broadcast({ type: 'task.plan.created', projectId, task: clone(task) });
    return clone(task);
  }

  async approvePlan(projectId, planId, input = {}) {
    const task = (this.projects.get(projectId)?.tasks || []).find((item) => item.id === planId);
    if (!task) throw new Error('任务计划不存在');
    if (task.status !== 'plan_review') throw new Error(`当前计划状态 ${task.status} 不允许审批`);
    const paths = unique([
      ...task.plan.existingChanges.map((item) => item.filePath),
      ...task.plan.newFiles.map((item) => item.filePath)
    ]);
    if (!paths.length) throw new Error('计划没有明确文件范围。请要求 Agent 补充文件及代码块级计划后重新提交');
    if (task.plan.confidence === 'low' && input.acceptLowConfidence !== true) throw new Error('当前计划置信度较低，必须先要求 Agent 补充精确修改代码块，或由管理员显式接受低置信度风险');
    if (task.impact.riskLevel === 'high' && input.acceptHighRisk !== true) throw new Error('计划风险较高。请处理高风险项或由管理员显式接受并填写风险理由');
    if ((input.acceptLowConfidence === true || input.acceptHighRisk === true) && clean(input.riskRationale, 300).length < 8) throw new Error('接受低置信度或高风险计划必须填写至少 8 个字符的风险接受理由');
    const regressionCases = task.impact.impactedTestCases.filter((item) => item.enabled !== false);
    const verificationCommand = safeCommands.has(input.verificationCommand) ? input.verificationCommand : (task.verificationCommand || regressionCases[0]?.command || null);
    if (!verificationCommand) throw new Error('必须配置受信任 Runner 的验证命令；没有历史测试时应先补充测试用例');
    const safetyTask = await this.safetyManager.createTask(projectId, {
      description: task.description,
      acceptanceCriteria: task.acceptanceCriteria,
      allowedPaths: paths,
      agentIds: task.agentIds,
      verificationCommand,
      regressionTestCases: regressionCases.map((item) => ({ id: item.id, name: item.name, description: item.description, expectedBehavior: item.expectedBehavior, command: item.command, selector: item.selector, featureIds: item.featureIds, priority: item.priority })),
      changePlan: [
        ...task.plan.existingChanges.map((item) => ({ filePath: item.filePath, changeType: item.changeType, blocks: item.blocks })),
        ...task.plan.newFiles.map((item) => ({ filePath: item.filePath, changeType: 'add', blocks: item.blocks }))
      ],
      planningTaskId: task.id,
      featureIds: task.impact.affectedFeatures.map((item) => item.featureId)
    });
    const proposal = await this.featureRegistry.proposeTaskChanges(projectId, task.id, task.plan.featureChanges);
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planId);
      current.status = safetyTask.status === 'running' ? 'developing' : safetyTask.status;
      current.safetyTaskId = safetyTask.id;
      current.worktreePath = safetyTask.worktreePath;
      current.baselineVerification = safetyTask.baselineVerification;
      current.baselineRegressionVerification = safetyTask.baselineRegressionVerification;
      current.featureProposalId = proposal.id;
      current.allowedPaths = paths;
      current.noteToAgent = [
        `只允许在隔离工作树 ${safetyTask.worktreePath} 修改代码。`,
        '每次写入前必须调用 /api/safety/guard/check 获取文件租约。',
        '只允许修改获批计划中的文件；发现需要新增或修改其它文件时，必须暂停并提交计划变更申请。',
        ...current.plan.watchpoints,
        `功能级影响分析：${current.impact.graphSummary?.impactedFeatures || 0} 个功能、${current.impact.graphSummary?.directCallers || 0} 个直接调用方、${current.impact.graphSummary?.transitiveCallers || 0} 个间接调用方。`,
        `运行时证据：${current.impact.runtimeEvidence?.summary?.totalSpans || 0} 个 Span、${current.impact.runtimeEvidence?.changedCodeSymbols?.length || 0} 个变更符号在观测窗口内有执行记录；无观测不能推断功能未使用。`,
        '修改公共符号时必须保证现有调用方兼容；不可只验证新功能，还必须运行受影响功能的历史回归用例。',
        ...current.impact.risks.map((item) => item.message)
      ];
      current.updatedAt = now();
    });
    const result = this.get(projectId, planId);
    this.broadcast({ type: 'task.plan.approved', projectId, task: result });
    return { task: result, safetyTask };
  }

  async reportProgress(projectId, planId, input = {}) {
    const planTask = (this.projects.get(projectId)?.tasks || []).find((item) => item.id === planId || item.safetyTaskId === planId);
    if (!planTask) throw new Error('任务计划不存在');
    if (!['developing', 'running'].includes(planTask.status)) throw new Error(`任务状态 ${planTask.status} 不接受进度报告`);
    const reporter = clean(input.agentId, 160);
    if (planTask.agentIds?.length && !planTask.agentIds.includes(reporter)) throw new Error('当前 Agent 未被分配到该开发任务，拒绝接收进度报告');
    const filePath = input.filePath ? pathSafe(input.filePath) : '';
    const symbolName = clean(input.symbolName || input.blockName, 160);
    const expectedFiles = new Set(planTask.allowedPaths || []);
    const planItem = [...planTask.plan.existingChanges, ...planTask.plan.newFiles].find((item) => item.filePath === filePath);
    const expectedSymbols = new Set((planItem?.blocks || []).map((block) => block.name));
    const action = clean(input.action || 'modify', 80).toLowerCase();
    const isCodeWrite = ['modify', 'add', 'create', 'delete', 'remove', 'refactor', 'write', 'patch'].includes(action);
    const deviates = Boolean(filePath && !expectedFiles.has(filePath));
    const missingBlockEvidence = Boolean(filePath && isCodeWrite && !symbolName);
    const unplannedBlock = Boolean(symbolName && planItem && !expectedSymbols.has(symbolName));
    const progress = {
      id: makeId('prog'), at: now(), agentId: clean(input.agentId, 160), phase: clean(input.phase || 'implementation', 80),
      filePath: filePath || null, symbolName: symbolName || null, action: clean(input.action || 'modify', 80),
      summary: clean(input.summary || input.description, 1000), status: deviates || unplannedBlock || missingBlockEvidence ? 'deviation' : 'aligned',
      reason: deviates ? '文件不在已批准计划范围内' : missingBlockEvidence ? '代码写入进度缺少代码块/符号标识，无法与已批准计划核对' : unplannedBlock ? '报告的代码块未出现在已批准代码块清单中' : null
    };
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planTask.id);
      current.progress.unshift(progress); current.progress = current.progress.slice(0, 500); current.updatedAt = now();
      if (deviates || unplannedBlock || missingBlockEvidence) { current.status = 'frozen'; current.warnings.unshift(progress.reason); }
    });
    if (deviates || unplannedBlock || missingBlockEvidence) {
      await this.safetyManager.freezeTask(projectId, planTask.safetyTaskId, `任务计划偏离：${progress.reason}。${filePath} ${symbolName}`, { filePath, agentId: progress.agentId });
    }
    this.broadcast({ type: 'task.plan.progress', projectId, taskId: planTask.id, progress });
    return { progress, task: this.get(projectId, planTask.id), allowed: !deviates && !unplannedBlock && !missingBlockEvidence };
  }

  async auditLiveFile({ project, task, relative, action, changeRecord = null }) {
    const planTask = (this.projects.get(project.id)?.tasks || []).find((item) => item.safetyTaskId === task.id);
    if (!planTask || !['developing', 'running'].includes(planTask.status)) return;
    if (/(?:\.swp|\.swo|~|\.tmp|\.orig|\.rej)$/.test(relative)) return;
    const expected = new Set(planTask.allowedPaths || []);
    if (changeRecord) {
      const event = {
        id: makeId('live'), observedAt: changeRecord.observedAt || now(), filePath: relative, action,
        severity: changeRecord.severity || 'unknown', blocking: Boolean(changeRecord.blocking),
        summary: clean(changeRecord.summary, 500), lineDelta: changeRecord.lineDelta || null,
        counts: changeRecord.counts || null,
        symbols: (changeRecord.symbolChanges || []).slice(0, 80).map((item) => ({
          kind: item.kind, name: clean(item.qualifiedName || item.name, 180), type: clean(item.type, 40),
          exported: Boolean(item.exported), planned: Boolean(item.planned), blockPlanStatus: clean(item.blockPlanStatus, 40),
          lineStart: Number(item.lineStart) || null, lineEnd: Number(item.lineEnd) || null
        }))
      };
      await this.#mutate(project.id, (record) => {
        const current = record.tasks.find((item) => item.id === planTask.id);
        if (!current) return;
        current.liveChangeEvents = [event, ...(current.liveChangeEvents || []).filter((item) => item.id !== event.id)].slice(0, 200);
        if (event.blocking) {
          current.status = 'frozen'; current.updatedAt = now();
          current.warnings.unshift(`实时变更监督发现高风险代码块变化：${relative} · ${event.summary}`);
        }
      });
      this.broadcast({ type: 'task.plan.change-observed', projectId: project.id, taskId: planTask.id, event });
    }
    if (!expected.has(relative)) {
      await this.#mutate(project.id, (record) => {
        const current = record.tasks.find((item) => item.id === planTask.id);
        current.status = 'frozen'; current.updatedAt = now();
        current.warnings.unshift(`文件系统检测到未列入开发计划的变更：${relative}`);
      });
      await this.safetyManager.freezeTask(project.id, task.id, `文件系统检测到未列入开发计划的文件变化：${relative} (${action})`, { filePath: relative });
      this.broadcast({ type: 'task.plan.drift', projectId: project.id, taskId: planTask.id, filePath: relative, action });
    }
  }

  async submitForReview(projectId, planId) {
    const planTask = (this.projects.get(projectId)?.tasks || []).find((item) => item.id === planId || item.safetyTaskId === planId);
    if (!planTask?.safetyTaskId) throw new Error('该任务尚未获得开发计划审批');
    const safetyTask = await this.safetyManager.submitTask(projectId, planTask.safetyTaskId);
    const actual = new Set(safetyTask.changes?.changedPaths || []);
    const expected = new Set(planTask.allowedPaths || []);
    const unplanned = [...actual].filter((item) => !expected.has(item));
    const missing = [...expected].filter((item) => !actual.has(item));
    const comparison = { actualPaths: [...actual], expectedPaths: [...expected], unplannedPaths: unplanned, untouchedPlannedPaths: missing, aligned: unplanned.length === 0 };
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planTask.id);
      current.status = safetyTask.status === 'awaiting_approval' ? 'awaiting_approval' : safetyTask.status;
      current.submission = comparison; current.safetyTaskStatus = safetyTask.status; current.updatedAt = now();
    });
    await this.featureRegistry.recordTestRun(projectId, {
      taskId: planTask.id, stage: 'change-regression', status: safetyTask.changes?.regressionVerification?.status || safetyTask.changes?.verification?.status || 'error',
      command: safetyTask.changes?.regressionVerification?.command || safetyTask.changes?.verification?.command,
      commit: safetyTask.submissionCommit, featureIds: planTask.impact.affectedFeatures.map((item) => item.featureId),
      testCaseIds: planTask.impact.impactedTestCases.map((item) => item.id),
      summary: safetyTask.changes?.regressionVerification?.output || safetyTask.changes?.verification?.output || '未获得回归测试结果',
      durationMs: safetyTask.changes?.regressionVerification?.durationMs || safetyTask.changes?.verification?.durationMs,
      testResults: safetyTask.changes?.regressionVerification?.testResults || safetyTask.changes?.verification?.testResults || []
    });
    let runtimeDifferential = null;
    if (planTask.runtimeBaselineId && typeof this.featureRegistry.compareRuntimeBaseline === 'function') {
      try {
        runtimeDifferential = this.featureRegistry.compareRuntimeBaseline(projectId, planTask.runtimeBaselineId, { candidateCommit: safetyTask.submissionCommit || '' });
        await this.featureRegistry.persistRuntimeComparison?.(projectId, runtimeDifferential);
        await this.#mutate(projectId, (record) => {
          const current = record.tasks.find((item) => item.id === planTask.id);
          if (current) { current.runtimeDifferential = runtimeDifferential; current.updatedAt = now(); }
        });
        if (runtimeDifferential.gate === 'block') {
          const reason = `功能级运行时差分发现明确回归：${runtimeDifferential.summary.regressions} 项受影响功能退化。${runtimeDifferential.features.filter((item) => item.status === 'regression').slice(0, 4).map((item) => `${item.featureName}：${item.reason}`).join('；')}`;
          await this.safetyManager.freezeTask(projectId, planTask.safetyTaskId, reason, { runtimeComparisonId: runtimeDifferential.id, regressionFeatures: runtimeDifferential.features.filter((item) => item.status === 'regression').map((item) => item.featureId) });
          await this.#mutate(projectId, (record) => {
            const current = record.tasks.find((item) => item.id === planTask.id);
            if (current) { current.status = 'frozen'; current.safetyTaskStatus = 'frozen'; current.freezeReason = reason; current.warnings.unshift(reason); current.updatedAt = now(); }
          });
        } else if (runtimeDifferential.gate === 'manual_review' && runtimeDifferential.features.some((item) => item.status === 'watch' || (item.status === 'insufficient' && Number(item.candidate?.spanCount || 0) > 0))) {
          await this.safetyManager.createAlert(projectId, {
            taskId: planTask.safetyTaskId, severity: 'medium', category: 'runtime_differential_review',
            title: '功能运行指标需要人工复核',
            message: '变更前后运行样本不足或存在指标波动，不能将其视为稳定通过。请结合服务版本、测试结果和部署环境确认。',
            actionRequired: '核对运行基线与候选版本、补充样本或执行功能回归后再审批',
            findings: runtimeDifferential.features.filter((item) => item.status !== 'stable').slice(0, 20).map((item) => ({ code: 'runtime_diff_inconclusive', severity: 'medium', message: `${item.featureName}：${item.reason}` }))
          });
        }
      } catch (error) {
        await this.#mutate(projectId, (record) => {
          const current = record.tasks.find((item) => item.id === planTask.id);
          if (current) { current.runtimeDifferential = { status: 'analysis-error', gate: 'manual_review', reason: clean(error.message, 500) }; current.warnings.unshift(`运行时差分分析失败：${clean(error.message, 300)}`); current.updatedAt = now(); }
        });
      }
    }
    if (unplanned.length) await this.safetyManager.freezeTask(projectId, planTask.safetyTaskId, `实际提交包含计划外文件：${unplanned.join(', ')}`, { unplannedPaths: unplanned });
    this.broadcast({ type: 'task.plan.submitted', projectId, taskId: planTask.id, task: this.get(projectId, planTask.id), runtimeDifferential });
    return { task: this.get(projectId, planTask.id), safetyTask, comparison };
  }

  async markApproved(projectId, safetyTaskId, approvedSafetyTask, reviewer = '工程负责人') {
    const planTask = (this.projects.get(projectId)?.tasks || []).find((item) => item.safetyTaskId === safetyTaskId);
    if (!planTask) return null;
    if (approvedSafetyTask?.status !== 'approved' || !approvedSafetyTask?.promotionCommit) throw new Error('缺少已批准的候选提交凭证');
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planTask.id);
      current.status = 'approved';
      current.promotionCommit = approvedSafetyTask.promotionCommit;
      current.promotionRef = approvedSafetyTask.promotionRef;
      current.targetBranch = approvedSafetyTask.targetBranch;
      current.integrationVerification = approvedSafetyTask.integrationVerification;
      current.reviewer = clean(reviewer, 160);
      current.approvedAt = approvedSafetyTask.approvedAt || now();
      current.updatedAt = now();
      current.noteToAgent = [...(current.noteToAgent || []), '候选提交已批准，但尚未验证实际合入目标分支；在 PR 真正合并并经过平台校验前，功能清单不会更新。'];
    });
    this.broadcast({ type: 'task.plan.promotion-approved', projectId, taskId: planTask.id, task: this.get(projectId, planTask.id) });
    return this.get(projectId, planTask.id);
  }

  async markIntegrated(projectId, safetyTaskId, reviewer, integrationReceipt = null) {
    const planTask = (this.projects.get(projectId)?.tasks || []).find((item) => item.safetyTaskId === safetyTaskId);
    if (!planTask) return null;
    if (!integrationReceipt?.verified || !integrationReceipt?.branchHead || !integrationReceipt?.promotionCommit) throw new Error('只有经 Git 目标分支验证的实际合入凭证，才能更新正式功能清单');
    let proposal = null;
    if (planTask.featureProposalId) {
      try { proposal = await this.featureRegistry.applyTaskProposal(projectId, planTask.featureProposalId, reviewer); }
      catch (error) { this.logger.warn('Feature registry proposal remains pending:', error.message); }
    }
    await this.#mutate(projectId, (record) => {
      const current = record.tasks.find((item) => item.id === planTask.id);
      current.status = 'integrated'; current.integratedAt = now(); current.reviewer = clean(reviewer, 160);
      current.integrationReceipt = clone(integrationReceipt);
      current.featureProposalApplied = Boolean(proposal); current.updatedAt = now();
    });
    return this.get(projectId, planTask.id);
  }
}
