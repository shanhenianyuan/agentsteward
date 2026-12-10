import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateQualityGate,
  normalizeQualityPolicy,
  normalizeSarifReport,
  normalizeTestResult
} from '../qualityPolicy.js';

test('quality policy clamps invalid thresholds and keeps defaults', () => {
  const policy = normalizeQualityPolicy({ maxMedium: -5, minCoverage: 140, requireTests: true });
  assert.equal(policy.maxMedium, 0);
  assert.equal(policy.minCoverage, 100);
  assert.equal(policy.requireTests, true);
  assert.equal(policy.blockOnHigh, true);
});

test('quality gate blocks high severity and failed test results', () => {
  const gate = evaluateQualityGate({
    quality: { issues: [{ severity: 'high' }, { severity: 'medium' }] },
    latestTestRun: { status: 'failed' },
    policy: { blockOnHigh: true, maxMedium: 5 }
  });
  assert.equal(gate.status, 'failed');
  assert.equal(gate.metrics.high, 1);
  assert.ok(gate.blockers.some((item) => item.includes('高危')));
  assert.ok(gate.blockers.some((item) => item.includes('测试运行失败')));
});

test('test result normalizer bounds coverage and rejects unsafe report urls', () => {
  const result = normalizeTestResult({ status: 'passed', coverage: 130, reportUrl: 'javascript:alert(1)' });
  assert.equal(result.coverage, 100);
  assert.equal(result.reportUrl, null);
});

test('SARIF 2.1.0 findings normalize scanner severity, location and message', () => {
  const report = normalizeSarifReport({
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Semgrep', rules: [{ id: 'js.eval', shortDescription: { text: 'Dynamic execution' } }] } },
      results: [{
        ruleId: 'js.eval', level: 'error', message: { text: 'Avoid eval' },
        locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app.js' }, region: { startLine: 12 } } }]
      }]
    }]
  }, { projectId: 'prj_test' });
  assert.equal(report.projectId, 'prj_test');
  assert.equal(report.scanners[0], 'Semgrep');
  assert.equal(report.findings[0].severity, 'high');
  assert.equal(report.findings[0].filePath, 'src/app.js');
  assert.equal(report.findings[0].line, 12);
  assert.equal(report.counts.high, 1);
});

test('SARIF parser rejects unsupported versions', () => {
  assert.throws(() => normalizeSarifReport({ version: '1.0', runs: [] }));
});

test('quality gate does not pass while required tests are still running', () => {
  const gate = evaluateQualityGate({
    quality: { issues: [] },
    latestTestRun: { status: 'running' },
    policy: { requireTests: true }
  });
  assert.equal(gate.status, 'failed');
  assert.ok(gate.blockers.some((item) => item.includes('仍在执行')));
});

test('SARIF uses security-severity and clamps malformed source locations', () => {
  const report = normalizeSarifReport({
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'CodeQL', rules: [{ id: 'js/path', properties: { 'security-severity': '9.8' } }] } },
      results: [{
        ruleId: 'js/path', level: 'note', message: { text: 'Path traversal' },
        locations: [{ physicalLocation: { artifactLocation: { uri: 'src/path.ts' }, region: { startLine: 'invalid', endLine: -8 } } }]
      }]
    }]
  });
  assert.equal(report.findings[0].severity, 'high');
  assert.equal(report.findings[0].line, 1);
  assert.equal(report.findings[0].endLine, 1);
});


test('quality gate blocks when a required coverage threshold has no coverage report', () => {
  const gate = evaluateQualityGate({
    quality: { issues: [] },
    latestTestRun: { status: 'passed', total: 100, passed: 100, coverage: null },
    policy: { minCoverage: 80 }
  });
  assert.equal(gate.status, 'failed');
  assert.ok(gate.blockers.some((item) => item.includes('尚未提供测试覆盖率')));
});


test('quality gate evaluates full aggregate counts even when visible finding list is capped', () => {
  const gate = evaluateQualityGate({
    quality: { issues: [{ severity: 'high' }], critical: 37, warnings: 3, total: 400 },
    policy: { blockOnHigh: true, maxMedium: 2 }
  });
  assert.equal(gate.metrics.high, 37);
  assert.equal(gate.metrics.medium, 3);
  assert.equal(gate.metrics.total, 400);
  assert.equal(gate.status, 'failed');
});


test('test reports redact credentials from command and summary and remove signed URL query secrets', () => {
  const result = normalizeTestResult({
    status: 'passed', command: 'API_KEY=sk-12345678901234567890 npm test',
    summary: 'request authorization=Bearer-secret done',
    reportUrl: 'https://ci.example/report?access_token=topsecret&job=42'
  });
  assert.doesNotMatch(result.command, /12345678901234567890/);
  assert.doesNotMatch(result.summary, /Bearer-secret/);
  assert.doesNotMatch(result.reportUrl, /topsecret/);
  assert.match(result.reportUrl, /job=42/);
});
