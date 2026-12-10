export const DEFAULT_QUALITY_POLICY = Object.freeze({
  blockOnHigh: true,
  maxMedium: 0,
  requireTests: false,
  minCoverage: null
});

function finiteNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function normalizeQualityPolicy(policy = {}, current = DEFAULT_QUALITY_POLICY) {
  const maxMedium = finiteNumber(policy.maxMedium, current.maxMedium);
  const coverage = policy.minCoverage == null || policy.minCoverage === ''
    ? null : finiteNumber(policy.minCoverage, current.minCoverage);
  return {
    blockOnHigh: policy.blockOnHigh === undefined ? current.blockOnHigh : Boolean(policy.blockOnHigh),
    maxMedium: Math.max(0, Math.min(1000, maxMedium ?? 0)),
    requireTests: policy.requireTests === undefined ? current.requireTests : Boolean(policy.requireTests),
    minCoverage: coverage == null ? null : Math.max(0, Math.min(100, coverage))
  };
}

export function evaluateQualityGate({ quality = {}, latestTestRun = null, policy = {} } = {}) {
  const effective = normalizeQualityPolicy(policy);
  const issues = quality.issues || [];
  const high = Number.isFinite(quality.critical) ? Math.max(0, quality.critical) : issues.filter((item) => ['critical', 'high'].includes(item.severity)).length;
  const medium = Number.isFinite(quality.warnings) ? Math.max(0, quality.warnings) : issues.filter((item) => item.severity === 'medium').length;
  const total = Number.isFinite(quality.total) ? Math.max(0, quality.total) : issues.length;
  const blockers = [];
  const warnings = [];

  if (effective.blockOnHigh && high > 0) blockers.push(`存在 ${high} 项高危质量问题`);
  if (medium > effective.maxMedium) blockers.push(`中危问题 ${medium} 项，超过门禁阈值 ${effective.maxMedium}`);
  if (effective.requireTests && !latestTestRun) blockers.push('尚无关联测试结果');
  if (latestTestRun?.status === 'running') {
    if (effective.requireTests) blockers.push('测试仍在执行，尚未获得最终结果');
    else warnings.push('自动化测试仍在执行，当前门禁结果不是最终结论');
  }
  if (latestTestRun?.status === 'failed') blockers.push('最近一次测试运行失败');
  if (latestTestRun?.status === 'error') blockers.push('最近一次测试运行异常');
  if (latestTestRun?.status === 'skipped' && effective.requireTests) blockers.push('测试被跳过，但当前策略要求必须执行测试');
  if (effective.minCoverage != null && latestTestRun?.coverage == null) {
    blockers.push('尚未提供测试覆盖率，无法验证最低覆盖率门槛');
  } else if (latestTestRun?.coverage != null && effective.minCoverage != null && latestTestRun.coverage < effective.minCoverage) {
    blockers.push(`测试覆盖率 ${latestTestRun.coverage}% 低于门槛 ${effective.minCoverage}%`);
  }
  if (!latestTestRun && !effective.requireTests) warnings.push('未接收到自动化测试结果，门禁仅基于静态规则初筛');
  if (quality.source === 'heuristic' || quality.includesHeuristics) warnings.push('静态检查包含启发式规则，不等价于完整 SAST');

  const status = blockers.length ? 'failed' : warnings.length ? 'warning' : 'passed';
  return {
    status,
    label: status === 'passed' ? '通过' : status === 'warning' ? '有条件通过' : '阻断',
    blockers, warnings,
    metrics: { high, medium, total, tests: latestTestRun?.status || 'missing' },
    policy: effective,
    evaluatedAt: new Date().toISOString()
  };
}

export function normalizeTestResult(payload = {}) {
  const status = ['passed', 'failed', 'error', 'skipped', 'running'].includes(payload.status)
    ? payload.status : 'error';
  const numeric = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : null;
  };
  let reportUrl = null;
  if (payload.reportUrl) {
    try {
      const url = new URL(String(payload.reportUrl));
      if (url.protocol === 'https:' && !url.username && !url.password) {
        for (const key of [...url.searchParams.keys()]) if (/(?:token|key|secret|password|auth|credential)/i.test(key)) url.searchParams.delete(key);
        reportUrl = url.toString();
      }
    } catch { /* report URLs are optional and must be valid HTTPS */ }
  }
  return {
    id: String(payload.id || `test_${Date.now()}`).slice(0, 120),
    projectId: String(payload.projectId || '').slice(0, 120),
    runId: payload.runId ? String(payload.runId).slice(0, 160) : null,
    traceId: payload.traceId ? String(payload.traceId).slice(0, 160) : null,
    agentId: payload.agentId ? String(payload.agentId).slice(0, 160) : null,
    suite: String(payload.suite || payload.name || '项目测试').slice(0, 160),
    command: redactText(String(payload.command || '').slice(0, 500)),
    status,
    total: numeric(payload.total), passed: numeric(payload.passed), failed: numeric(payload.failed),
    skipped: numeric(payload.skipped), coverage: numeric(payload.coverage, { max: 100 }),
    durationMs: numeric(payload.durationMs), summary: redactText(String(payload.summary || '').slice(0, 2000)),
    reportUrl,
    timestamp: payload.timestamp && Number.isFinite(Date.parse(payload.timestamp)) ? new Date(payload.timestamp).toISOString() : new Date().toISOString()
  };
}

const SEVERITY_MAP = { error: 'high', warning: 'medium', note: 'low', none: 'info' };

function redactText(value) {
  return String(value || '')
    .replace(/((?:api[_-]?key|(?:access[_-]?)?token|authorization|secret|password|credential)\s*[:=]\s*)([\"']?)[^\s\"',;]+/gi, '$1$2[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]');
}

/** Normalize SARIF 2.1.0 run results into a compact, platform-neutral finding model. */
export function normalizeSarifReport(payload = {}, { projectId = '', scanner = '' } = {}) {
  if (payload.version && payload.version !== '2.1.0') throw new Error('仅支持 SARIF 2.1.0');
  const runs = Array.isArray(payload.runs) ? payload.runs : [];
  if (!runs.length) throw new Error('SARIF 报告缺少 runs');
  const findings = [];
  const scanners = new Set();
  for (const run of runs.slice(0, 20)) {
    const tool = run.tool?.driver || {};
    const toolName = String(tool.name || scanner || 'SARIF Scanner').slice(0, 100);
    scanners.add(toolName);
    const rules = new Map((tool.rules || []).map((rule) => [rule.id, rule]));
    for (const result of (run.results || []).slice(0, 10_000)) {
      const rule = rules.get(result.ruleId) || {};
      const level = String(result.level || rule.defaultConfiguration?.level || 'warning').toLowerCase();
      const securityScore = Number(rule.properties?.['security-severity']);
      const severity = Number.isFinite(securityScore)
        ? (securityScore >= 9 ? 'high' : securityScore >= 4 ? 'medium' : 'low')
        : (SEVERITY_MAP[level] || 'medium');
      const location = result.locations?.[0]?.physicalLocation;
      const region = location?.region || {};
      const uri = String(location?.artifactLocation?.uri || '').slice(0, 1000);
      const message = String(result.message?.text || result.message?.markdown || result.ruleId || '未提供问题描述').slice(0, 2000);
      const ruleId = String(result.ruleId || rule.id || 'unknown-rule').slice(0, 200);
      const startLine = Number(region.startLine);
      const endLine = Number(region.endLine);
      const line = Number.isFinite(startLine) && startLine > 0 ? Math.floor(startLine) : 1;
      const lineEnd = Number.isFinite(endLine) && endLine >= line ? Math.floor(endLine) : line;
      findings.push({
        id: `sarif:${toolName}:${ruleId}:${uri}:${line}`.slice(0, 500),
        scanner: toolName,
        ruleId,
        filePath: uri,
        line,
        endLine: lineEnd,
        title: String(rule.shortDescription?.text || rule.name || ruleId).slice(0, 240),
        message,
        severity,
        category: String(rule.properties?.category || 'external-sast').slice(0, 100),
        confidence: 'scanner-reported',
        source: 'sarif',
        advice: String(rule.fullDescription?.text || '').slice(0, 1000),
        fingerprint: result.fingerprints?.['primaryLocationLineHash'] || result.partialFingerprints?.['primaryLocationLineHash'] || null
      });
    }
  }
  const counts = findings.reduce((summary, item) => {
    summary[item.severity] = (summary[item.severity] || 0) + 1;
    return summary;
  }, {});
  return {
    projectId: String(projectId || '').slice(0, 120),
    scanners: [...scanners],
    findings: findings.slice(0, 10_000),
    counts,
    total: findings.length,
    timestamp: new Date().toISOString()
  };
}
