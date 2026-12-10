import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const nowIso = () => new Date().toISOString();
const clone = (value) => JSON.parse(JSON.stringify(value));
const clean = (value, max = 1000) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const stateDigest = (record) => sha(JSON.stringify({ schemaVersion: record.schemaVersion, projectId: record.projectId, policy: record.policy, latestReport: record.latestReport, issues: record.issues, scans: record.scans, auditBaseHash: record.auditBaseHash, auditBaseSequence: record.auditBaseSequence, auditSequence: record.auditSequence }));
const validProjectId = (value) => /^[a-zA-Z0-9_-]{1,120}$/.test(String(value || ''));
const SEVERITY_WEIGHT = { critical: 24, high: 15, medium: 7, low: 2, info: 0 };
const CONFIDENCE_FACTOR = { high: 1, medium: 0.7, low: 0.35 };
const OPEN_STATES = new Set(['open', 'acknowledged', 'in_progress', 'deferred', 'pending_confirmation']);
const ALLOWED_STATES = new Set(['acknowledged', 'in_progress', 'deferred', 'resolved', 'open']);

function issueFingerprint(item) {
  return sha(`${item.code}\0${item.featureId || ''}\0${item.assetId || ''}`).slice(0, 24);
}

function activeFeature(feature) {
  return feature?.status === 'active';
}

function createFinding(findings, input) {
  const item = {
    code: clean(input.code, 100),
    category: clean(input.category || 'feature-quality', 80),
    severity: ['critical', 'high', 'medium', 'low', 'info'].includes(input.severity) ? input.severity : 'medium',
    confidence: ['high', 'medium', 'low'].includes(input.confidence) ? input.confidence : 'medium',
    featureId: clean(input.featureId, 120),
    featureName: clean(input.featureName, 180),
    assetId: clean(input.assetId, 180),
    title: clean(input.title, 240),
    message: clean(input.message, 1200),
    recommendation: clean(input.recommendation, 1200),
    evidence: Array.isArray(input.evidence) ? input.evidence.slice(0, 20).map((entry) => ({
      label: clean(entry.label, 160), value: clean(entry.value, 500), source: clean(entry.source, 180)
    })) : [],
    evidenceClass: clean(input.evidenceClass || 'repository-scan', 80)
  };
  item.fingerprint = issueFingerprint(item);
  findings.set(item.fingerprint, item);
}

function freshnessDays(timestamp, nowMs) {
  const parsed = Date.parse(timestamp || '');
  return Number.isFinite(parsed) ? Math.max(0, (nowMs - parsed) / 86_400_000) : null;
}

function symbolKey(item) {
  return `${String(item.filePath || '').replaceAll('\\', '/')}::${String(item.qualifiedName || item.name || '')}`;
}

/**
 * Deterministic health assessment. It intentionally reports missing evidence separately
 * from confirmed failures; absence of runtime observation is never interpreted as proof of safety.
 */
export function assessProjectHealth({
  architecture = {}, registry = {}, assurance = {}, runtime = {}, git = {},
  policy = {}, nowMs = Date.now()
} = {}) {
  const testFreshnessDays = Math.max(1, Math.min(365, Number(policy.testFreshnessDays) || 30));
  const runtimeFreshnessDays = Math.max(1, Math.min(365, Number(policy.runtimeFreshnessDays) || 14));
  const activeFeatures = (registry.features || []).filter(activeFeature);
  const tests = registry.testCases || [];
  const contracts = assurance.contracts || [];
  const latestProofs = assurance.latestByFeature || {};
  const fileRows = architecture.files || [];
  const indexedPaths = new Set(fileRows.map((item) => String(item.path || '').replaceAll('\\', '/')));
  const graphNodes = architecture.callGraph?.nodes || [];
  const runtimeByFeature = new Map((runtime.features || []).map((item) => [item.featureId, item]));
  const findings = new Map();
  const coverage = {
    featureCount: activeFeatures.length,
    contractFeatures: 0,
    testedFeatures: 0,
    freshlyTestedFeatures: 0,
    runtimeObservedFeatures: 0,
    codeMappedFeatures: 0,
    proofCurrentFeatures: 0,
    enabledTestCases: 0,
    staleTestCases: 0,
    missingTestResults: 0,
    unmappedSourceFiles: 0
  };
  const allBoundFiles = new Set((registry.features || []).flatMap((feature) => (feature.files || []).map((file) => String(file).replaceAll('\\', '/'))));
  const allSymbols = architecture.callGraph?.nodes || [];
  const indexedSymbolFiles = new Set(allSymbols.map((node) => node.filePath));
  const gitHead = git.latestCommit?.hash || '';
  const canCompareHead = git.available && git.clean === true && Boolean(gitHead);

  for (const feature of activeFeatures) {
    const featureName = feature.name || feature.id;
    const featureTests = tests.filter((test) => test.enabled !== false && ((test.featureIds || []).includes(feature.id) || (feature.testCaseIds || []).includes(test.id)));
    const disabledTests = tests.filter((test) => test.enabled === false && ((test.featureIds || []).includes(feature.id) || (feature.testCaseIds || []).includes(test.id)));
    const contract = contracts.find((item) => item.featureId === feature.id && item.status === 'active');
    const proof = latestProofs[feature.id];
    const runtimeRow = runtimeByFeature.get(feature.id);
    const mappedFiles = (feature.files || []).filter((file) => indexedPaths.has(String(file).replaceAll('\\', '/')));
    const missingFiles = (feature.files || []).filter((file) => !indexedPaths.has(String(file).replaceAll('\\', '/')));
    const mappedSymbols = (feature.symbols || []).filter((symbol) => {
      if (!graphNodes.length) return true;
      const names = [symbol.name, symbol.qualifiedName].filter(Boolean).map(String);
      return allSymbols.some((node) => node.filePath === symbol.filePath && names.some((name) => node.name === name || node.qualifiedName === name || node.qualifiedName?.endsWith(`.${name}`)));
    });
    for (const file of feature.files || []) allBoundFiles.add(String(file).replaceAll('\\', '/'));

    if (feature.files?.length) {
      if (missingFiles.length) {
        createFinding(findings, {
          code: 'feature-source-drift', category: 'architecture-drift', severity: missingFiles.length === feature.files.length ? 'high' : 'medium', confidence: 'high',
          featureId: feature.id, featureName, assetId: feature.id,
          title: '功能档案引用了不存在的源文件',
          message: `${missingFiles.length}/${feature.files.length} 个绑定文件未出现在当前架构索引中。可能是文件被删除、重命名或索引尚未刷新。`,
          recommendation: '先重新扫描代码库；确认文件确已迁移/删除后，再更新功能档案绑定，避免残留映射。',
          evidence: missingFiles.slice(0, 12).map((file) => ({ label: '缺失文件', value: file, source: 'feature-registry vs architecture.files' }))
        });
      } else coverage.codeMappedFeatures += 1;
    }

    if (feature.symbols?.length && graphNodes.length) {
      const comparableSymbols = feature.symbols.filter((symbol) => indexedSymbolFiles.has(symbol.filePath));
      const missingSymbols = comparableSymbols.filter((symbol) => !mappedSymbols.includes(symbol));
      if (missingSymbols.length) {
        createFinding(findings, {
          code: 'feature-symbol-drift', category: 'architecture-drift', severity: 'medium', confidence: architecture.callGraphSummary?.truncated ? 'low' : 'medium',
          featureId: feature.id, featureName, assetId: feature.id,
          title: '功能档案中的代码符号与当前索引不一致',
          message: `${missingSymbols.length}/${feature.symbols.length} 个符号未在当前静态索引中找到。动态语言、解析失败或索引不完整也可能造成此情况。`,
          recommendation: '重新扫描并核对文件、符号重命名及语言解析能力；不要仅凭静态索引缺失直接删除功能绑定。',
          evidence: missingSymbols.slice(0, 12).map((symbol) => ({ label: '未匹配符号', value: `${symbol.filePath} :: ${symbol.qualifiedName || symbol.name}`, source: 'feature-registry vs callGraph.nodes' }))
        });
      }
    }

    if (!contract) {
      createFinding(findings, {
        code: 'feature-contract-missing', category: 'assurance', severity: 'medium', confidence: 'high',
        featureId: feature.id, featureName, assetId: feature.id,
        title: '缺少有效的功能契约',
        message: '该功能没有 active 状态的版本化验收契约，无法基于统一标准证明变更前后行为。',
        recommendation: '在功能完整性证明页面建立契约，绑定验收标准、历史测试和必要的运行时观测要求。',
        evidence: [{ label: '功能状态', value: feature.status || 'unknown' }]
      });
    } else coverage.contractFeatures += 1;

    if (!featureTests.length) {
      createFinding(findings, {
        code: 'feature-test-coverage-missing', category: 'test-health', severity: 'high', confidence: 'high',
        featureId: feature.id, featureName, assetId: feature.id,
        title: '功能缺少启用状态的历史测试',
        message: disabledTests.length ? `该功能关联 ${disabledTests.length} 个禁用测试，但没有可用于回归门禁的启用测试。` : '该功能没有关联启用的历史测试用例。',
        recommendation: '根据验收标准和受影响代码符号生成测试设计草案，经人工审核后在隔离 Worktree 中实现，并由可信 Runner 逐用例验证后启用。',
        evidence: [{ label: '启用测试', value: '0' }, { label: '禁用测试', value: String(disabledTests.length) }]
      });
    } else {
      coverage.testedFeatures += 1;
      let allFresh = true;
      for (const test of featureTests) {
        coverage.enabledTestCases += 1;
        const last = test.lastResult || null;
        if (!last) {
          allFresh = false;
          coverage.missingTestResults += 1;
          createFinding(findings, {
            code: 'test-never-verified', category: 'test-health', severity: 'medium', confidence: 'high',
            featureId: feature.id, featureName, assetId: test.id,
            title: '启用测试尚无逐用例验证结果',
            message: `测试“${test.name}”已启用，但没有可信 Runner 的逐用例结果记录。`,
            recommendation: '使用隔离 Runner 执行该 testCaseId，并保存精确 Git Commit 与逐用例结果；整套测试退出码不能替代逐用例归属。',
            evidence: [{ label: '测试 ID', value: test.id }, { label: '命令', value: test.command || '—' }]
          });
          continue;
        }
        if (['failed', 'error'].includes(last.status)) {
          allFresh = false;
          createFinding(findings, {
            code: 'test-last-result-failed', category: 'test-health', severity: 'high', confidence: 'high',
            featureId: feature.id, featureName, assetId: test.id,
            title: '历史测试最近一次执行失败',
            message: `测试“${test.name}”最近结果为 ${last.status}。这表明当前登记的测试验证存在失败，不直接证明生产功能已损坏。`,
            recommendation: '查看 Runner 日志和测试环境，判断是代码回归、测试本身失效还是环境故障；失败解决并重新通过后再关闭该债务项。',
            evidence: [{ label: '测试 ID', value: test.id }, { label: '结果时间', value: last.timestamp || '—' }, { label: 'Commit', value: last.commit || '未记录' }, { label: '摘要', value: last.summary || '—' }]
          });
          continue;
        }
        if (last.status !== 'passed') {
          allFresh = false;
          createFinding(findings, {
            code: 'test-result-not-passing', category: 'test-health', severity: 'medium', confidence: 'high',
            featureId: feature.id, featureName, assetId: test.id,
            title: '测试最近结果不是明确通过',
            message: `测试“${test.name}”最近结果为 ${last.status || 'unknown'}，不能作为当前版本通过证据。`,
            recommendation: '在可信 Runner 中重新执行并取得逐用例 passed 结果；跳过或运行中状态不计入有效覆盖。',
            evidence: [{ label: '测试 ID', value: test.id }, { label: '结果', value: last.status || 'unknown' }, { label: '时间', value: last.timestamp || '—' }]
          });
          continue;
        }
        const ageDays = freshnessDays(last.timestamp, nowMs);
        const commitMismatch = canCompareHead && last.commit && !String(gitHead).startsWith(String(last.commit)) && !String(last.commit).startsWith(String(gitHead));
        if (ageDays === null || ageDays > testFreshnessDays || commitMismatch) {
          allFresh = false;
          coverage.staleTestCases += 1;
          createFinding(findings, {
            code: 'test-evidence-stale', category: 'test-health', severity: 'medium', confidence: commitMismatch ? 'high' : 'medium',
            featureId: feature.id, featureName, assetId: test.id,
            title: '历史测试证据可能已过期',
            message: commitMismatch ? `测试最近通过于 Commit ${last.commit}，当前干净工作区 HEAD 为 ${gitHead}，不能直接证明当前版本行为。` : `测试最近一次通过距今 ${ageDays === null ? '未知时间' : `${Math.floor(ageDays)} 天`}，超过 ${testFreshnessDays} 天新鲜度策略。`,
            recommendation: '在当前候选 Commit 上重新执行精确逐用例回归；如测试不适用于当前环境，应更新测试契约并保留历史记录。',
            evidence: [{ label: '测试 ID', value: test.id }, { label: '最近结果', value: last.status }, { label: '最近时间', value: last.timestamp || '—' }, { label: '最近 Commit', value: last.commit || '未记录' }]
          });
        }
      }
      if (allFresh) coverage.freshlyTestedFeatures += 1;
    }

    if (runtimeRow?.observed) {
      coverage.runtimeObservedFeatures += 1;
      const runtimeAge = freshnessDays(runtimeRow.lastSeenAt, nowMs);
      if (runtimeAge === null || runtimeAge > runtimeFreshnessDays) {
        createFinding(findings, {
          code: 'runtime-evidence-stale', category: 'observability', severity: 'low', confidence: 'medium',
          featureId: feature.id, featureName, assetId: feature.id,
          title: '功能运行时证据已超出新鲜度窗口',
          message: `该功能最近一次可映射观测距今 ${runtimeAge === null ? '未知时间' : `${Math.floor(runtimeAge)} 天`}，超过 ${runtimeFreshnessDays} 天策略；这表示当前运行状态未知，不代表功能故障。`,
          recommendation: '检查部署环境是否仍上报 Trace；对低频功能可调整观测窗口或安排定期合成测试。',
          evidence: [{ label: '最近观测', value: runtimeRow.lastSeenAt || '无记录' }, { label: '跨度', value: `${runtime.windowHours || 24} 小时` }]
        });
      }
    } else {
      createFinding(findings, {
        code: 'runtime-observation-gap', category: 'observability', severity: 'low', confidence: 'low',
        featureId: feature.id, featureName, assetId: feature.id,
        title: '当前观测窗口缺少功能级运行证据',
        message: '当前所选观测窗口内没有映射到该功能的 Span。可能是低频功能、采样、埋点缺失或路径映射问题；不代表功能未使用或存在缺陷。',
        recommendation: '确认应用是否在关键业务路径上上报代码语义和 feature_id；对低频任务可延长观测窗口或使用专门的合成测试。',
        evidence: [{ label: '观测窗口', value: `${runtime.windowHours || 24} 小时` }, { label: '最后观测', value: runtimeRow?.lastSeenAt || '无记录' }]
      });
    }

    const proofStatus = proof?.status;
    const proofCommit = String(proof?.candidateCommit || '');
    const proofCommitMatches = Boolean(canCompareHead && proofCommit.length >= 7 && (String(gitHead).startsWith(proofCommit) || proofCommit.startsWith(String(gitHead))));
    if (proofStatus === 'passed' && proof?.featureEntry?.status === 'passed' && proofCommitMatches) coverage.proofCurrentFeatures += 1;
    else if (contract && !proof) {
      createFinding(findings, {
        code: 'feature-proof-missing', category: 'assurance', severity: 'low', confidence: 'high',
        featureId: feature.id, featureName, assetId: feature.id,
        title: '尚无当前版本的功能完整性证明',
        message: '功能已有契约，但尚未生成关联候选 Git Commit 的完整性证明。',
        recommendation: '在候选版本通过逐用例验证和运行时差分后生成版本完整性证明。',
        evidence: [{ label: '契约', value: `v${contract.version || 1}` }]
      });
    } else if (proof && canCompareHead && !proofCommitMatches) {
      createFinding(findings, {
        code: 'feature-proof-stale-commit', category: 'assurance', severity: 'medium', confidence: 'high',
        featureId: feature.id, featureName, assetId: proof.proofId || feature.id,
        title: '功能完整性证明缺少或未绑定当前 Commit',
        message: `证明绑定 ${proofCommit || '未知 Commit'}，当前干净工作区 HEAD 为 ${gitHead}；历史证明仍可审计，但不能作为当前代码版本的证明。`,
        recommendation: '在当前代码 Commit 上重新执行逐用例验证、运行时差分和功能完整性证明。',
        evidence: [{ label: '证明 ID', value: proof.proofId || '—' }, { label: '证明 Commit', value: proofCommit || '—' }, { label: '当前 HEAD', value: gitHead }]
      });
    } else if (proof && proofStatus !== 'passed') {
      createFinding(findings, {
        code: proofStatus === 'waived' ? 'feature-proof-waived' : 'feature-proof-not-currently-passed', category: 'assurance', severity: proofStatus === 'blocked' ? 'high' : 'medium', confidence: 'high',
        featureId: feature.id, featureName, assetId: proof.proofId || feature.id,
        title: proofStatus === 'waived' ? '最近完整性证明包含人工风险豁免' : '最近的功能完整性证明未通过',
        message: `最近证明状态为 ${proofStatus || 'unknown'}，${proofStatus === 'waived' ? '人工豁免不等于证据通过' : '不可作为当前功能安全通过依据'}。`,
        recommendation: '查看证明详细缺口，补齐当前 Commit 的精确测试、运行时和人工验收证据。',
        evidence: [{ label: '证明 ID', value: proof.proofId || '—' }, { label: '候选 Commit', value: proofCommit || '—' }, { label: '证明状态', value: proofStatus || 'unknown' }]
      });
    } else if (proof && !canCompareHead) {
      createFinding(findings, {
        code: 'feature-proof-currentness-unknown', category: 'assurance', severity: 'low', confidence: 'low',
        featureId: feature.id, featureName, assetId: proof.proofId || feature.id,
        title: '无法确认完整性证明是否对应当前 HEAD',
        message: 'Git 工作区不可用或存在未提交变更，平台不会将历史证明自动视为当前版本证明。',
        recommendation: '在干净的 Git 工作区中完成扫描，并为当前候选 Commit 重新生成证明。',
        evidence: [{ label: '证明 Commit', value: proofCommit || '—' }, { label: 'Git 工作区干净', value: String(git.clean) }]
      });
    }
  }

  for (const feature of (registry.features || []).filter((item) => item.status === 'needs_review')) {
    createFinding(findings, {
      code: 'feature-domain-unconfirmed', category: 'inventory', severity: 'medium', confidence: 'high',
      featureId: feature.id, featureName: feature.name || feature.id, assetId: feature.id,
      title: '自动发现的功能域尚未完成业务确认',
      message: '该功能域由代码结构自动发现，尚未由负责人确认其业务职责、边界和验收标准；它不会计入活跃业务功能的测试覆盖率。',
      recommendation: '在功能清单中确认业务职责、对外行为、关键依赖和责任人，再将状态调整为 active。',
      evidence: [{ label: '来源', value: feature.source || 'auto-discovered' }, { label: '文件数', value: String((feature.files || []).length) }]
    });
  }

  const orphanedFiles = fileRows.filter((file) => file.path && !allBoundFiles.has(file.path) && !String(file.path).startsWith('tests/') && !String(file.path).startsWith('__tests__/'));
  coverage.unmappedSourceFiles = orphanedFiles.length;
  if (activeFeatures.length && orphanedFiles.length > Math.max(8, Math.ceil(fileRows.length * 0.25))) {
    createFinding(findings, {
      code: 'source-files-unmapped-to-features', category: 'inventory', severity: 'low', confidence: 'low',
      assetId: 'unmapped-source-files', title: '部分源文件尚未绑定到业务功能',
      message: `${orphanedFiles.length}/${fileRows.length} 个源文件没有绑定到任何功能档案。基础设施、入口文件和共享组件可能本就属于横切资产，因此该项仅作为梳理提示。`,
      recommendation: '识别共享基础设施、适配器和业务模块，按真实业务边界补充功能绑定；不要为了提高映射率而强行归类。',
      evidence: orphanedFiles.slice(0, 15).map((file) => ({ label: '未绑定文件', value: file.path, source: 'architecture.files' }))
    });
  }

  const runtimeRegressions = (registry.runtimeComparisons || []).filter((comparison) => ['block', 'regression'].includes(comparison.gate) || (comparison.features || []).some((item) => item.status === 'regression'));
  for (const comparison of runtimeRegressions.slice(0, 20)) {
    for (const featureResult of comparison.features || []) {
      if (featureResult.status !== 'regression') continue;
      const feature = activeFeatures.find((item) => item.id === featureResult.featureId);
      createFinding(findings, {
        code: 'runtime-regression-open', category: 'behavior-drift', severity: 'critical', confidence: 'high',
        featureId: featureResult.featureId, featureName: feature?.name || featureResult.featureName, assetId: comparison.id,
        title: '功能级运行时差分发现回归',
        message: `${feature?.name || featureResult.featureName || featureResult.featureId} 在候选版本差分中被标记为 regression：${featureResult.reason || '指标退化'}。`,
        recommendation: '冻结相关集成候选，保留候选版本和 Trace 证据；定位根因后通过独立修复任务重新验证，或准备经验证的恢复候选。',
        evidence: [{ label: '差分 ID', value: comparison.id }, { label: '候选 Commit', value: comparison.candidateCommit || '—' }, { label: '比较时间', value: comparison.comparedAt || '—' }]
      });
    }
  }

  if (architecture.callGraphSummary?.truncated || architecture.callGraphSummary?.unresolvedCallSitesTruncated) {
    createFinding(findings, {
      code: 'code-index-incomplete', category: 'analysis-integrity', severity: 'high', confidence: 'high',
      assetId: 'call-graph-index', title: '静态代码影响索引不完整',
      message: '调用图或未解析调用证据触达索引容量上限，部分依赖关系可能未被分析。',
      recommendation: '提升索引容量或分区索引并重新扫描；在完整索引恢复前，不应仅依赖静态影响分析批准高风险修改。',
      evidence: [{ label: '节点数', value: String(architecture.callGraphSummary?.nodes || 0) }, { label: '边数', value: String(architecture.callGraphSummary?.edges || 0) }, { label: '未解析调用', value: String(architecture.callGraphSummary?.unresolvedCalls || 0) }]
    });
  }
  if ((architecture.parseErrors || 0) > 0) {
    createFinding(findings, {
      code: 'source-parser-diagnostics', category: 'analysis-integrity', severity: 'medium', confidence: 'medium',
      assetId: 'parser-diagnostics', title: '代码解析存在诊断项',
      message: `当前索引包含 ${architecture.parseErrors} 条解析诊断；相关文件的符号和依赖信息可能不完整。`,
      recommendation: '核对解析诊断是否来自真实语法错误、缺失类型依赖或解析器不支持的语法；修复后重新扫描。',
      evidence: [{ label: '解析诊断数', value: String(architecture.parseErrors) }, { label: 'AST 文件数', value: String(architecture.parserCoverage?.astFiles || 0) }]
    });
  }

  const rows = [...findings.values()];
  const activeFindings = rows.filter((item) => item.severity !== 'info');
  const scorePenalty = activeFindings.reduce((sum, item) => sum + (SEVERITY_WEIGHT[item.severity] || 0) * (CONFIDENCE_FACTOR[item.confidence] || 0.5), 0);
  const score = activeFeatures.length || activeFindings.length ? Math.max(0, Math.min(100, Math.round(100 - scorePenalty))) : null;
  const ratio = (numerator, denominator) => denominator ? Math.round(numerator / denominator * 100) : null;
  const dimensions = [
    { id: 'contracts', label: '功能契约覆盖', value: ratio(coverage.contractFeatures, coverage.featureCount), numerator: coverage.contractFeatures, denominator: coverage.featureCount, note: '活跃功能中拥有 active 契约的比例' },
    { id: 'tests', label: '功能测试覆盖', value: ratio(coverage.testedFeatures, coverage.featureCount), numerator: coverage.testedFeatures, denominator: coverage.featureCount, note: '至少关联一个启用测试的功能比例' },
    { id: 'freshness', label: '测试证据新鲜度', value: ratio(coverage.freshlyTestedFeatures, coverage.testedFeatures), numerator: coverage.freshlyTestedFeatures, denominator: coverage.testedFeatures, note: '关联启用测试且全部通过/未过期的功能比例' },
    { id: 'runtime', label: '运行时观测覆盖', value: ratio(coverage.runtimeObservedFeatures, coverage.featureCount), numerator: coverage.runtimeObservedFeatures, denominator: coverage.featureCount, note: '仅表示窗口内观测覆盖，不表示功能正确性' },
    { id: 'proofs', label: '当前完整性证明', value: ratio(coverage.proofCurrentFeatures, coverage.featureCount), numerator: coverage.proofCurrentFeatures, denominator: coverage.featureCount, note: '最近证明状态为 passed 的功能比例' },
    { id: 'codeMap', label: '代码绑定完整度', value: ratio(coverage.codeMappedFeatures, activeFeatures.filter((item) => (item.files || []).length).length), numerator: coverage.codeMappedFeatures, denominator: activeFeatures.filter((item) => (item.files || []).length).length, note: '已绑定源文件均能映射到当前架构索引的功能比例' }
  ];
  const counts = Object.fromEntries(['critical', 'high', 'medium', 'low'].map((severity) => [severity, activeFindings.filter((item) => item.severity === severity).length]));
  const evidenceGaps = activeFindings.filter((item) => ['low', 'medium'].includes(item.severity) || item.confidence === 'low').length;
  const status = counts.critical || counts.high >= 3 ? 'critical' : (counts.high > 0 || counts.medium > 0) ? 'attention' : (activeFeatures.length ? (counts.low > 0 ? 'insufficient_evidence' : 'healthy') : 'insufficient_evidence');
  return {
    generatedAt: new Date(nowMs).toISOString(), status, score,
    scoreMethod: score === null ? '尚无足够的业务功能或质量证据，暂不计算健康指数。' : '100 减去按严重度与证据置信度加权的未关闭问题惩罚；不是形式化质量概率。',
    summary: { activeFeatures: activeFeatures.length, findings: rows.length, critical: counts.critical, high: counts.high, medium: counts.medium, low: counts.low, evidenceGaps, ...coverage },
    dimensions, findings: rows.sort((a, b) => (SEVERITY_WEIGHT[b.severity] || 0) - (SEVERITY_WEIGHT[a.severity] || 0) || a.featureName.localeCompare(b.featureName)),
    git: { available: Boolean(git.available), clean: git.clean, latestCommit: git.latestCommit || null, headComparable: canCompareHead },
    limitations: [
      '健康分是基于当前规则、数据完整性与问题严重度的运营指标，不是代码正确率、缺陷概率或安全认证。',
      '功能未观测到运行 Span 只表示观测缺口，可能由采样、低频调用、环境差异或埋点缺失导致。',
      '测试超过新鲜度窗口表示证据可能过期，不表示测试本身失效；Commit 差异只有在 Git 工作区干净且存在可比较 HEAD 时才判断。',
      '静态符号不匹配可能来自语言/解析器能力边界，需人工确认后再修改功能绑定。',
      '源文件未绑定到功能可能属于共享基础设施或横切模块，不应为了覆盖率而强制归类。'
    ]
  };
}

export class HealthGovernance {
  constructor(dataDir, { broadcast = () => {}, signingKey = process.env.AGENTSTEWARD_AUDIT_HMAC_KEY || '' } = {}) {
    this.dataDir = path.resolve(dataDir);
    this.broadcast = broadcast;
    this.signingKey = String(signingKey || '');
    this.records = new Map();
    this.queues = new Map();
  }

  #file(projectId) {
    if (!validProjectId(projectId)) throw new Error('项目 ID 无效');
    return path.join(this.dataDir, 'health-governance', `${projectId}.json`);
  }

  #empty(projectId) {
    return { schemaVersion: 1, projectId, auditBaseSequence: 0, auditSequence: 0, updatedAt: nowIso(), policy: { testFreshnessDays: 30, runtimeFreshnessDays: 14 }, latestReport: null, issues: [], scans: [], audit: [], auditBaseHash: 'GENESIS', auditHead: 'GENESIS' };
  }

  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'health-governance'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      try {
        const data = JSON.parse(await fs.readFile(this.#file(project.id), 'utf8'));
        if (!data || data.projectId !== project.id || !Array.isArray(data.issues) || !Array.isArray(data.audit)) throw new Error('健康治理数据格式无效');
        const integrity = this.#verifyAudit(data);
        if (!integrity.valid) throw new Error(`健康治理审计链校验失败：${integrity.reason}`);
        this.records.set(project.id, { ...this.#empty(project.id), ...data, auditBaseSequence: data.auditBaseSequence ?? Math.max(0, (data.audit[0]?.sequence || 1) - 1), auditSequence: data.auditSequence ?? (data.audit.at(-1)?.sequence || 0) });
      } catch (error) {
        if (error.code !== 'ENOENT') {
          const locked = this.#empty(project.id);
          locked.integrity = { valid: false, reason: error.message, checkedAt: nowIso() };
          this.records.set(project.id, locked);
        }
      }
    }
  }

  #verifyAudit(record) {
    let previous = record.auditBaseHash || 'GENESIS';
    let previousSequence = null;
    if (record.audit?.length && Number.isSafeInteger(record.auditBaseSequence) && record.audit[0].sequence !== record.auditBaseSequence + 1) return { valid: false, reason: '治理审计首条记录与账本基准序号不一致' };
    for (let index = 0; index < (record.audit || []).length; index += 1) {
      const entry = record.audit[index];
      if (!Number.isSafeInteger(entry.sequence) || entry.sequence < 1 || (previousSequence !== null && entry.sequence < previousSequence)) return { valid: false, reason: `第 ${index + 1} 条治理审计记录序号倒退或无效` };
      previousSequence = entry.sequence;
      if (entry.previousHash !== previous) return { valid: false, reason: `第 ${index + 1} 条治理审计记录前序哈希不匹配` };
      const hashable = { ...entry };
      delete hashable.hash;
      delete hashable.signature;
      const expected = sha(`${previous}\n${JSON.stringify(hashable)}`);
      if (entry.hash !== expected) return { valid: false, reason: `第 ${index + 1} 条治理审计记录摘要不匹配` };
      if (entry.signatureRequired === true && !entry.signature) return { valid: false, reason: `第 ${index + 1} 条治理审计记录缺少必需的 HMAC 签名` };
      if (entry.signature) {
        if (!this.signingKey) return { valid: false, reason: '存在 HMAC 签名记录但当前未配置签名密钥' };
        if (typeof entry.signature !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.signature)) return { valid: false, reason: `第 ${index + 1} 条治理审计 HMAC 签名格式无效` };
        const signature = Buffer.from(crypto.createHmac('sha256', this.signingKey).update(entry.hash).digest('hex'), 'hex');
        const supplied = Buffer.from(entry.signature, 'hex');
        if (signature.length !== supplied.length || !crypto.timingSafeEqual(signature, supplied)) return { valid: false, reason: `第 ${index + 1} 条治理审计 HMAC 签名不匹配` };
      }
      previous = entry.hash;
    }
    if ((record.auditHead || 'GENESIS') !== previous) return { valid: false, reason: '治理审计账本头与记录尾部不一致' };
    if (record.auditSequence !== undefined && record.auditSequence !== (previousSequence || 0)) return { valid: false, reason: '治理审计总序号与记录尾部不一致' };
    const stateCommit = [...(record.audit || [])].reverse().find((entry) => entry.action === 'health.state.committed');
    if (stateCommit && stateCommit.detail?.stateHash !== stateDigest(record)) {
      return { valid: false, reason: '健康治理业务状态摘要与签名审计记录不一致，问题台账/策略/扫描数据可能被直接篡改' };
    }
    return { valid: true, stateIntegrity: stateCommit ? 'verified' : 'legacy-unverified', entries: record.audit.length, signedEntries: record.audit.filter((item) => item.signature).length, head: previous };
  }

  #append(record, action, subjectId, detail, actor = 'system') {
    const previousHash = record.auditHead || 'GENESIS';
    const sequence = Math.max(Number(record.auditSequence) || 0, Number(record.audit.at(-1)?.sequence) || 0) + 1;
    const entry = { sequence, at: nowIso(), actor: clean(actor, 120) || 'system', action: clean(action, 80), subjectId: clean(subjectId, 180), detail: clone(detail || {}), previousHash, signatureRequired: Boolean(this.signingKey) };
    entry.hash = sha(`${previousHash}\n${JSON.stringify(entry)}`);
    if (this.signingKey) entry.signature = crypto.createHmac('sha256', this.signingKey).update(entry.hash).digest('hex');
    record.audit.push(entry);
    if (record.audit.length > 5000) {
      const removed = record.audit.splice(0, record.audit.length - 5000);
      record.auditBaseHash = removed.at(-1)?.hash || record.auditBaseHash || 'GENESIS';
      record.auditBaseSequence = removed.at(-1)?.sequence || record.auditBaseSequence || 0;
    }
    record.auditHead = entry.hash;
    record.auditSequence = sequence;
    record.integrity = { valid: true, stateIntegrity: 'pending-commit', entries: record.audit.length, signedEntries: record.audit.filter((item) => item.signature).length, signatureConfigured: Boolean(this.signingKey), head: record.auditHead, checkedAt: nowIso() };
    return entry;
  }

  async #persist(projectId, record) {
    const file = this.#file(projectId);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      const handle = await fs.open(temp, 'w', 0o600);
      try {
        await handle.writeFile(JSON.stringify(record, null, 2));
        await handle.sync();
      } finally { await handle.close(); }
      await fs.chmod(temp, 0o600).catch(() => {});
      await fs.rename(temp, file);
      // Best-effort directory fsync makes the atomic rename more crash-durable on POSIX.
      try { const directory = await fs.open(path.dirname(file), 'r'); try { await directory.sync(); } finally { await directory.close(); } } catch { /* unsupported on some platforms */ }
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  async #loadAndVerifyDisk(projectId, current, { allowMissing = true } = {}) {
    try {
      const disk = JSON.parse(await fs.readFile(this.#file(projectId), 'utf8'));
      if (!disk || disk.projectId !== projectId || !Array.isArray(disk.audit) || !Array.isArray(disk.issues)) {
        throw new Error('健康治理磁盘账本结构无效');
      }
      const integrity = this.#verifyAudit(disk);
      if (!integrity.valid) throw new Error(integrity.reason);
      if (current && disk.auditHead !== (current.auditHead || 'GENESIS')) {
        throw new Error('健康治理磁盘账本头与当前内存版本不一致，疑似发生外部替换或并发写入');
      }
      return { record: disk, integrity: { ...integrity, checkedAt: nowIso(), signatureConfigured: Boolean(this.signingKey) } };
    } catch (error) {
      if (error.code === 'ENOENT' && allowMissing) {
        if (current && (current.audit?.length || 0) > 0) throw new Error('健康治理磁盘账本缺失，但内存中存在审计记录');
        return { record: null, integrity: { valid: true, entries: 0, signedEntries: 0, signatureConfigured: Boolean(this.signingKey), head: 'GENESIS', checkedAt: nowIso() } };
      }
      throw error;
    }
  }

  async verify(projectId) {
    const prior = this.queues.get(projectId) || Promise.resolve();
    const next = prior.then(async () => {
      const current = this.records.get(projectId) || this.#empty(projectId);
      try {
        const { record, integrity } = await this.#loadAndVerifyDisk(projectId, this.records.has(projectId) ? current : null);
        if (record && !this.records.has(projectId)) this.records.set(projectId, { ...this.#empty(projectId), ...record, integrity });
        else if (this.records.has(projectId)) current.integrity = integrity;
        return integrity;
      } catch (error) {
        current.integrity = { valid: false, reason: error.message, checkedAt: nowIso() };
        this.records.set(projectId, current);
        this.broadcast({ type: 'health.ledger.integrity_failed', projectId, reason: error.message });
        return current.integrity;
      }
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  async #mutate(projectId, fn) {
    const prior = this.queues.get(projectId) || Promise.resolve();
    const next = prior.then(async () => {
      let current = this.records.get(projectId) || this.#empty(projectId);
      if (current.integrity?.valid === false) throw new Error(`健康治理账本已锁定：${current.integrity.reason}`);
      try {
        const { record: diskRecord, integrity } = await this.#loadAndVerifyDisk(projectId, this.records.has(projectId) ? current : null);
        if (!this.records.has(projectId) && diskRecord) current = { ...this.#empty(projectId), ...diskRecord, integrity };
        else current.integrity = integrity;
      } catch (error) {
        current.integrity = { valid: false, reason: error.message, checkedAt: nowIso() };
        this.records.set(projectId, current);
        throw new Error(`健康治理账本已锁定：${error.message}`);
      }
      const result = await fn(current);
      const nextAuditSequence = Math.max(Number(current.auditSequence) || 0, Number(current.audit.at(-1)?.sequence) || 0) + 1;
      const committedState = { ...current, auditSequence: nextAuditSequence };
      if (current.audit.length >= 5000) {
        committedState.auditBaseHash = current.audit[0]?.hash || current.auditBaseHash || 'GENESIS';
        committedState.auditBaseSequence = current.audit[0]?.sequence || current.auditBaseSequence || 0;
      }
      this.#append(current, 'health.state.committed', 'health-state', { stateHash: stateDigest(committedState) }, 'system');
      current.updatedAt = nowIso();
      current.integrity = { valid: true, stateIntegrity: 'verified', entries: current.audit.length, signedEntries: current.audit.filter((item) => item.signature).length, signatureConfigured: Boolean(this.signingKey), head: current.auditHead, checkedAt: nowIso() };
      this.records.set(projectId, current);
      await this.#persist(projectId, current);
      return clone(result);
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  async scan(projectId, context = {}) {
    const report = assessProjectHealth(context);
    const scanId = `hscan_${crypto.randomBytes(6).toString('hex')}`;
    return this.#mutate(projectId, (record) => {
      const previousIssues = new Map(record.issues.map((item) => [item.fingerprint, item]));
      const present = new Set();
      const nextIssues = [];
      for (const finding of report.findings) {
        present.add(finding.fingerprint);
        const previous = previousIssues.get(finding.fingerprint);
        nextIssues.push({
          ...finding,
          id: previous?.id || `debt_${finding.fingerprint.slice(0, 16)}`,
          status: ['resolved', 'pending_confirmation'].includes(previous?.status) ? 'open' : (previous?.status || 'open'),
          firstSeenAt: previous?.firstSeenAt || report.generatedAt,
          lastSeenAt: report.generatedAt,
          occurrences: (previous?.occurrences || 0) + 1,
          absentScans: 0,
          owner: previous?.owner || '', dueDate: previous?.dueDate || null,
          notes: previous?.notes || [],
          previousStatus: ['resolved', 'pending_confirmation'].includes(previous?.status) ? 'reopened' : null,
          resolution: ['resolved', 'pending_confirmation'].includes(previous?.status) ? '' : (previous?.resolution || ''),
          pendingConfirmationAt: null,
          scanId
        });
      }
      for (const previous of record.issues) {
        if (present.has(previous.fingerprint)) continue;
        const absentScans = (previous.absentScans || 0) + 1;
        const next = { ...previous, absentScans, lastEvaluatedAt: report.generatedAt };
        if (OPEN_STATES.has(previous.status) && absentScans >= 2) {
          next.status = 'pending_confirmation';
          next.resolution = '连续两次健康扫描未复现，等待负责人核验后关闭';
          next.pendingConfirmationAt = report.generatedAt;
        }
        nextIssues.push(next);
      }
      const active = nextIssues.filter((item) => OPEN_STATES.has(item.status));
      const debtDays = (item) => Math.max(0, Math.floor((Date.parse(report.generatedAt) - Date.parse(item.firstSeenAt || report.generatedAt)) / 86_400_000));
      const debtScore = active.reduce((sum, item) => sum + (SEVERITY_WEIGHT[item.severity] || 0) * (CONFIDENCE_FACTOR[item.confidence] || 0.5) * (1 + Math.min(2, debtDays(item) / 30)), 0);
      report.summary.debtOpen = active.length;
      report.summary.debtOverdue = active.filter((item) => item.dueDate && Date.parse(item.dueDate) < Date.now()).length;
      report.summary.debtAgeDaysAvg = active.length ? Math.round(active.reduce((sum, item) => sum + debtDays(item), 0) / active.length) : 0;
      report.summary.debtPriorityScore = Math.round(debtScore);
      report.score = report.summary.activeFeatures || active.length ? Math.max(0, Math.min(100, Math.round(100 - debtScore))) : null;
      report.scoreMethod = report.score === null ? '尚无足够的业务功能或质量证据，暂不计算健康指数。' : '100 减去按严重度、证据置信度和债务年龄加权的未关闭问题惩罚；不是形式化质量概率。';
      const activeCritical = active.some((item) => item.severity === 'critical');
      const activeHigh = active.filter((item) => item.severity === 'high').length;
      const activeMedium = active.some((item) => item.severity === 'medium');
      const activeLow = active.some((item) => item.severity === 'low');
      report.status = activeCritical || activeHigh >= 3 ? 'critical'
        : activeHigh > 0 || activeMedium ? 'attention'
          : activeLow ? 'insufficient_evidence'
            : (report.summary.activeFeatures ? 'healthy' : 'insufficient_evidence');
      const priorReport = record.latestReport;
      report.trend = priorReport && Number.isFinite(priorReport.score) && Number.isFinite(report.score) ? {
        previousScore: priorReport.score,
        scoreDelta: report.score - priorReport.score,
        previousOpenDebt: priorReport.summary?.debtOpen ?? null,
        openDebtDelta: active.length - Number(priorReport.summary?.debtOpen || 0)
      } : null;
      const scan = { id: scanId, generatedAt: report.generatedAt, score: report.score, status: report.status, activeIssues: active.length, critical: active.filter((item) => item.severity === 'critical').length, high: active.filter((item) => item.severity === 'high').length, medium: active.filter((item) => item.severity === 'medium').length, low: active.filter((item) => item.severity === 'low').length };
      record.issues = nextIssues.sort((a, b) => (SEVERITY_WEIGHT[b.severity] || 0) - (SEVERITY_WEIGHT[a.severity] || 0) || a.firstSeenAt.localeCompare(b.firstSeenAt)).slice(0, 5000);
      record.scans.unshift(scan);
      record.scans = record.scans.slice(0, 200);
      record.latestReport = { ...report, scanId };
      this.#append(record, 'health.scan.completed', scanId, { score: report.score, status: report.status, activeIssues: active.length }, 'system');
      this.broadcast({ type: 'health.scan.completed', projectId, scan });
      return { scan, report: { ...report, issues: record.issues }, issues: record.issues };
    });
  }

  async updateIssue(projectId, issueId, input = {}) {
    const status = clean(input.status, 40);
    if (!ALLOWED_STATES.has(status)) throw new Error('问题状态不受支持');
    const rationale = clean(input.rationale, 1200);
    if (rationale.length < 8) throw new Error('请填写至少 8 个字符的处理说明');
    if (status === 'deferred' && !input.dueDate) throw new Error('延期处理必须设置复查日期');
    const actor = clean(input.actor || '工程负责人', 120);
    return this.#mutate(projectId, (record) => {
      const issue = record.issues.find((item) => item.id === issueId);
      if (!issue) throw new Error('技术债务记录不存在');
      if (status === 'resolved' && ['critical', 'high'].includes(issue.severity) && clean(input.resolutionEvidence, 1000).length < 8) throw new Error('高严重度问题关闭时必须提供至少 8 个字符的可复核解决证据');
      const before = { status: issue.status, owner: issue.owner, dueDate: issue.dueDate };
      issue.status = status;
      issue.owner = clean(input.owner ?? issue.owner, 120);
      issue.dueDate = input.dueDate ? new Date(input.dueDate).toISOString() : (status === 'resolved' ? null : issue.dueDate);
      issue.notes = [...(issue.notes || []), { at: nowIso(), actor, status, rationale, resolutionEvidence: clean(input.resolutionEvidence, 1000) }].slice(-100);
      issue.updatedAt = nowIso();
      if (status === 'resolved') issue.resolvedAt = nowIso();
      else issue.resolvedAt = null;
      this.#append(record, 'health.issue.updated', issue.id, { before, after: { status: issue.status, owner: issue.owner, dueDate: issue.dueDate }, rationale, resolutionEvidence: clean(input.resolutionEvidence, 1000) }, actor);
      this.broadcast({ type: 'health.issue.updated', projectId, issueId, status });
      return issue;
    });
  }

  async updatePolicy(projectId, input = {}) {
    return this.#mutate(projectId, (record) => {
      const next = {
        testFreshnessDays: Math.max(1, Math.min(365, Math.floor(Number(input.testFreshnessDays ?? record.policy.testFreshnessDays) || 30))),
        runtimeFreshnessDays: Math.max(1, Math.min(365, Math.floor(Number(input.runtimeFreshnessDays ?? record.policy.runtimeFreshnessDays) || 14)))
      };
      const before = record.policy;
      record.policy = next;
      this.#append(record, 'health.policy.updated', 'health-policy', { before, after: next }, clean(input.actor || '工程负责人', 120));
      return next;
    });
  }

  snapshot(projectId) {
    const record = this.records.get(projectId) || this.#empty(projectId);
    const activeIssues = record.issues.filter((item) => OPEN_STATES.has(item.status));
    return clone({
      projectId, updatedAt: record.updatedAt, policy: record.policy,
      integrity: { valid: record.integrity?.valid !== false, stateIntegrity: record.integrity?.stateIntegrity || (record.audit.some((item) => item.action === 'health.state.committed') ? 'verified' : 'legacy-unverified'), entries: record.audit.length, signedEntries: record.audit.filter((item) => item.signature).length, signatureConfigured: Boolean(this.signingKey), head: record.auditHead, checkedAt: record.integrity?.checkedAt || null, reason: record.integrity?.reason || null },
      latestReport: record.latestReport,
      issues: record.issues.slice(0, 1000),
      scans: record.scans.slice(0, 100),
      summary: { open: activeIssues.length, critical: activeIssues.filter((item) => item.severity === 'critical').length, high: activeIssues.filter((item) => item.severity === 'high').length, overdue: activeIssues.filter((item) => item.dueDate && Date.parse(item.dueDate) < Date.now()).length, auditEntries: record.audit.length }
    });
  }
}
