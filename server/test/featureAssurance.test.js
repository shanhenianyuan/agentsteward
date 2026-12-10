import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { FeatureAssurance } from '../featureAssurance.js';

const exec = promisify(execFile);
const tempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-assurance-'));
async function git(cwd, args) { return (await exec('git', args, { cwd })).stdout.trim(); }
async function setup() {
  const dir = await tempDir();
  const repo = path.join(dir, 'repo');
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await git(repo, ['init']);
  await git(repo, ['config', 'user.email', 'assurance@example.test']);
  await git(repo, ['config', 'user.name', 'Assurance Test']);
  await fs.writeFile(path.join(repo, 'src', 'user.ts'), 'export function getUser(id: string) { return id; }\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-m', 'baseline']);
  const commit = await git(repo, ['rev-parse', 'HEAD']);
  const assurance = new FeatureAssurance(path.join(dir, 'data'));
  await assurance.init([{ id: 'p' }]);
  const feature = { id: 'feat_user', name: '用户查询', status: 'active', version: 1, files: ['src/user.ts'], symbols: [{ filePath: 'src/user.ts', name: 'getUser' }] };
  const registry = { features: [feature], testCases: [] };
  return { dir, repo, commit, assurance, feature, registry };
}

const taskFor = (commit) => ({ id: 'task_1', submissionCommit: commit, featureIds: ['feat_user'], changes: { changedPaths: ['src/user.ts'] } });
const verificationFor = (commit, testResults = []) => ({ status: 'passed', commit, runnerId: 'isolated-runner', finishedAt: new Date().toISOString(), testResults });

 test('creates a commit-bound feature proof with source fingerprints and valid hash ledger', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '查询结果仅包含当前授权用户的数据', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已对照产品验收规范和历史行为完成核验。', reviewer: 'reviewer' }, ctx.registry);
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'passed');
    assert.equal(result.proof.featureEntries[0].sourceFingerprints[0].filePath, 'src/user.ts');
    assert.equal((await ctx.assurance.getProof('p', result.proof.id)).verification.proofValid, true);
    assert.equal((await ctx.assurance.verifyLedger('p')).valid, true);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('missing contract requires explicit acknowledged waiver and cannot silently pass', async () => {
  const ctx = await setup();
  try {
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'review');
    assert.deepEqual(result.gapCodes, ['missing_contract']);
    await assert.rejects(() => ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '我确认当前证据缺口并承担风险。', acknowledgedGaps: [] }
    }), /逐条确认所有缺口证据 ID/);
    const waived = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '我确认当前证据缺口并承担风险，后续补齐功能契约。', acknowledgedGaps: ['missing_contract'], acknowledgedFindingIds: result.gapFindingIds }
    });
    assert.equal(waived.status, 'waived');
    assert.equal(waived.proof.waiver.acknowledgedGaps[0], 'missing_contract');
    assert.equal(waived.proof.waiver.acknowledgedFindingIds.length, 1);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('required test evidence must match exact candidate commit and failed test is non-waivable', async () => {
  const ctx = await setup();
  try {
    const testCase = { id: 'tc_user_get', name: '用户查询', enabled: true, featureIds: [ctx.feature.id] };
    ctx.registry.testCases.push(testCase);
    await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      requiredTestCaseIds: [testCase.id],
      acceptanceCriteria: [{ id: 'test_1', text: '查询接口返回授权用户信息', evidenceType: 'test', testCaseIds: [testCase.id] }]
    }, ctx.registry, 'reviewer');
    const missing = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(missing.status, 'review');
    const failed = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit, [{ testCaseId: testCase.id, status: 'failed' }]),
      registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '不能豁免明确失败的测试。', acknowledgedGaps: ['required_test_failed'] }
    });
    assert.equal(failed.status, 'blocked');
    assert.ok(failed.findings.some((item) => item.code === 'required_test_failed' && item.severity === 'block'));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('rejects candidate validation commit mismatch as a hard blocker', async () => {
  const ctx = await setup();
  try {
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor('f'.repeat(40)), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'blocked');
    assert.ok(result.findings.some((item) => item.code === 'integration_verification_mismatch'));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('contract digest and manual attestation are version-bound', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '系统保持原有用户查询权限边界', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await assert.rejects(() => ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: 0, rationale: '已完成充分的行为检查。', reviewer: 'reviewer' }, ctx.registry), /契约版本已变化/);
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已对照现有权限行为和验收标准完成检查。', reviewer: 'reviewer' }, ctx.registry);
    const updated = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '系统保持原有用户查询权限与审计边界', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    assert.equal(updated.version, contract.version + 1);
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'review', 'old attestation cannot satisfy updated contract');
    assert.ok(result.findings.some((item) => item.code === 'missing_manual_attestation'));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('runtime-required contract needs exact commit, environment, and sufficient samples', async () => {
  const ctx = await setup();
  try {
    await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      runtime: { required: true, environment: 'staging', serviceName: 'user-api', minSamples: 50 },
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询保持既定业务行为', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    // Runtime requirement is an independent contract requirement. An empty runtime data set must not pass.
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'review');
    assert.ok(result.findings.some((item) => item.code === 'runtime_evidence_missing'));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('detects tampering of the append-only assurance ledger and locks mutations', async () => {
  const ctx = await setup();
  try {
    await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询遵循既定权限要求', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    const file = path.join(ctx.dir, 'data', 'feature-assurance', 'p.json');
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    saved.ledger[0].data.featureId = 'tampered';
    await fs.writeFile(file, JSON.stringify(saved));
    await assert.rejects(() => ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_live', text: '检测到磁盘篡改后不能继续写入契约', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer'), /账本校验失败/);
    const inProcessVerification = await ctx.assurance.verifyLedger('p');
    assert.equal(inProcessVerification.valid, false, 'verification must re-read the on-disk ledger, not trust the in-memory copy');
    const restored = new FeatureAssurance(path.join(ctx.dir, 'data'));
    await restored.init([{ id: 'p' }]);
    assert.equal(restored.snapshot('p').ledger.valid, false);
    await assert.rejects(() => restored.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_2', text: '其它规则要求仍然满足', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer'), /账本校验失败/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('proof remains historically valid but becomes stale when its feature contract changes', async () => {
  const ctx = await setup();
  try {
    const first = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询遵循当前权限控制规则', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: first.version, rationale: '已对照产品验收标准和历史行为进行人工核验。', reviewer: 'reviewer' }, ctx.registry);
    const evaluated = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(evaluated.status, 'passed');
    await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询遵循当前权限控制规则并记录审计日志', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    const detail = await ctx.assurance.getProof('p', evaluated.proof.id, ctx.registry);
    assert.equal(detail.verification.proofValid, true);
    assert.equal(detail.verification.ledgerLinked, true);
    assert.equal(detail.verification.currentAgainstRegistry, false);
    assert.ok(detail.verification.staleFeatures.some((item) => item.reason.includes('契约')));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('proof verification requires a matching immutable ledger entry', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询必须保持访问权限边界', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已依据功能验收标准和代码调用边界完成人工核验。', reviewer: 'reviewer' }, ctx.registry);
    const evaluated = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    const file = path.join(ctx.dir, 'data', 'feature-assurance', 'p.json');
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    saved.proofs[0].candidateTree = 'tampered-tree';
    saved.proofs[0].proofDigest = 'tampered-digest';
    await fs.writeFile(file, JSON.stringify(saved));
    const restored = new FeatureAssurance(path.join(ctx.dir, 'data'));
    await restored.init([{ id: 'p' }]);
    const detail = await restored.getProof('p', evaluated.proof.id, ctx.registry);
    assert.equal(detail.verification.proofValid, false);
    assert.equal(detail.verification.ledgerLinked, false);
    assert.equal(detail.verification.ledgerValid, true);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('partial feature source fingerprints are visible and cannot be silently waived', async () => {
  const ctx = await setup();
  try {
    ctx.feature.files.push('src/missing-module.ts');
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询返回稳定且受授权的数据', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已经核验该功能的边界、输入输出和历史行为。', reviewer: 'reviewer' }, ctx.registry);
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'review');
    assert.ok(result.findings.some((item) => item.code === 'feature_fingerprint_incomplete'));
    assert.deepEqual(result.proof.featureEntries[0].unfingerprintedFiles, ['src/missing-module.ts']);
    await assert.rejects(() => ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '申请豁免不完整的代码源文件指纹验证并承担全部潜在回归风险。', acknowledgedGaps: ['feature_fingerprint_incomplete'] }
    }), /不可豁免/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('stale integration verification is not accepted as a current safety proof', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id, evidenceFreshnessHours: 24,
      acceptanceCriteria: [{ id: 'manual_1', text: '查询功能遵循当前产品规则', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已复核当前业务规则、权限边界与历史验收要求。', reviewer: 'reviewer' }, ctx.registry);
    const staleVerification = verificationFor(ctx.commit);
    staleVerification.finishedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: staleVerification, registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '尝试豁免过期集成验证结果并承担由此产生的全部风险。', acknowledgedGaps: ['stale_integration_verification'] }
    }).catch((error) => ({ error }));
    assert.match(result.error?.message || '', /不可豁免/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('runtime-required contract requires an explicit environment and service name', async () => {
  const ctx = await setup();
  try {
    await assert.rejects(() => ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      runtime: { required: true, environment: 'staging', minSamples: 50 },
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询保持业务功能完整', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer'), /必须明确指定候选部署环境和服务名/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});


test('manual attestation is idempotent for the same contract criterion version', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询应保持当前的权限边界和数据隔离', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    const payload = { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已根据当前功能约定和回归基线完成核验。', reviewer: 'reviewer' };
    const first = await ctx.assurance.attestCriterion('p', payload, ctx.registry);
    const second = await ctx.assurance.attestCriterion('p', payload, ctx.registry);
    assert.equal(first.id, second.id);
    assert.equal(ctx.assurance.snapshot('p').attestations.length, 1);
    assert.equal(ctx.assurance.snapshot('p').ledger.entries, 2, 'duplicate attestation does not append a second ledger entry');
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('risk waiver must acknowledge every individual finding, not only a shared gap code', async () => {
  const ctx = await setup();
  try {
    const secondFeature = { id: 'feat_profile', name: '用户资料', status: 'active', version: 1, files: ['src/user.ts'], symbols: [] };
    ctx.registry.features.push(secondFeature);
    const task = { ...taskFor(ctx.commit), featureIds: ['feat_user', 'feat_profile'] };
    const first = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task,
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(first.status, 'review');
    assert.equal(first.gapFindingIds.length, 2);
    await assert.rejects(() => ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task,
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '我确认两个功能当前都缺少契约，但只确认其中一个缺口。', acknowledgedGaps: ['missing_contract'], acknowledgedFindingIds: [first.gapFindingIds[0]] }
    }), /逐条确认所有缺口证据 ID/);
    const waived = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task,
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      riskWaiver: { reviewer: 'reviewer', rationale: '我已逐条审阅两个功能缺少契约的证据，确认当前例外并承担明确的交付风险。', acknowledgedGaps: ['missing_contract'], acknowledgedFindingIds: first.gapFindingIds }
    });
    assert.equal(waived.status, 'waived');
    assert.equal(waived.proof.waiver.acknowledgedFindingIds.length, 2);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('stale manual acceptance is a non-waivable evidence gap', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id, evidenceFreshnessHours: 24,
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询始终遵循授权隔离规则', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已根据产品验收标准、历史行为和权限边界完成确认。', reviewer: 'reviewer' }, ctx.registry);
    ctx.assurance.records.get('p').attestations[0].at = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry
    });
    assert.equal(result.status, 'review');
    assert.ok(result.findings.some((item) => item.code === 'stale_manual_attestation'));
    assert.equal(result.waivable, false);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('runtime contract blocks a candidate that exceeds configured error, latency, or business failure thresholds', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      runtime: { required: true, environment: 'staging', serviceName: 'user-api', minSamples: 20, maxErrorRateDelta: 0.05, maxP95IncreaseRatio: 0.3, maxBusinessFailureRateDelta: 0.03 },
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询必须保持既定业务行为和权限边界', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已对照当前功能行为、产品验收规范和权限边界完成核验。', reviewer: 'reviewer' }, ctx.registry);
    const runtimeComparison = {
      id: 'rdiff_threshold', candidateCommit: ctx.commit, comparedAt: new Date().toISOString(), gate: 'clear',
      features: [{
        featureId: ctx.feature.id, status: 'stable', environment: 'staging', serviceName: 'user-api', candidateCommit: ctx.commit,
        candidateEvidence: { reliable: true, identityUnchanged: false }, latencyEvidenceSaturated: false,
        baseline: { spanCount: 100 }, candidate: { spanCount: 100 },
        errorRateDelta: 0.07, p95IncreaseRatio: 1.05, businessFailureRateDelta: 0.01
      }]
    };
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      runtimeComparisons: [runtimeComparison]
    });
    assert.equal(result.status, 'blocked');
    assert.ok(result.findings.some((item) => item.code === 'runtime_threshold_exceeded' && item.severity === 'block'));
    assert.match(result.findings.find((item) => item.code === 'runtime_threshold_exceeded').message, /Span 错误率增加/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('runtime contract can require explicit business outcome telemetry', async () => {
  const ctx = await setup();
  try {
    const contract = await ctx.assurance.upsertContract('p', {
      featureId: ctx.feature.id,
      runtime: { required: false, environment: 'staging', serviceName: 'user-api', minSamples: 20, requireBusinessOutcome: true },
      acceptanceCriteria: [{ id: 'manual_1', text: '查询业务必须正确返回预期结果', evidenceType: 'manual' }]
    }, ctx.registry, 'reviewer');
    await ctx.assurance.attestCriterion('p', { featureId: ctx.feature.id, criterionId: 'manual_1', contractVersion: contract.version, rationale: '已经核验当前接口输入输出、业务规则和授权条件。', reviewer: 'reviewer' }, ctx.registry);
    const runtimeComparison = {
      id: 'rdiff_business', candidateCommit: ctx.commit, comparedAt: new Date().toISOString(), gate: 'clear',
      features: [{
        featureId: ctx.feature.id, status: 'stable', environment: 'staging', serviceName: 'user-api', candidateCommit: ctx.commit,
        candidateEvidence: { reliable: true, identityUnchanged: false }, latencyEvidenceSaturated: false,
        baseline: { spanCount: 100 }, candidate: { spanCount: 100 },
        errorRateDelta: 0.01, p95IncreaseRatio: 1.05, businessFailureRateDelta: null
      }]
    };
    const result = await ctx.assurance.evaluateCandidate('p', {
      repoPath: ctx.repo, candidateCommit: ctx.commit, task: taskFor(ctx.commit),
      integrationVerification: verificationFor(ctx.commit), registrySnapshot: ctx.registry,
      runtimeComparisons: [runtimeComparison]
    });
    assert.equal(result.status, 'review');
    assert.ok(result.findings.some((item) => item.code === 'runtime_evidence_inconclusive' && /业务结果埋点/.test(item.message)));
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('HMAC signing protects assurance ledger entries and requires the configured key to verify', async () => {
  const ctx = await setup();
  try {
    const signingKey = 'test-only-key-with-at-least-32-bytes-long';
    const signed = new FeatureAssurance(path.join(ctx.dir, 'signed-data'), { signingKey });
    await signed.init([{ id: 'signed_project' }]);
    const registry = { ...ctx.registry, features: [{ ...ctx.feature, id: 'feat_user' }] };
    await signed.upsertContract('signed_project', {
      featureId: 'feat_user',
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询必须符合授权规则和既有返回语义', evidenceType: 'manual' }]
    }, registry, 'reviewer');
    const verified = await signed.verifyLedger('signed_project');
    assert.equal(verified.valid, true);
    assert.equal(verified.signedEntries, 1);
    assert.equal(verified.signatureCoverage, 1);

    const wrongKey = new FeatureAssurance(path.join(ctx.dir, 'signed-data'), { signingKey: 'another-test-key-with-at-least-32-bytes' });
    await wrongKey.init([{ id: 'signed_project' }]);
    assert.equal(wrongKey.snapshot('signed_project').ledger.valid, false);
    assert.match(wrongKey.snapshot('signed_project').ledger.reason, /HMAC 签名验证失败/);

    const noKey = new FeatureAssurance(path.join(ctx.dir, 'signed-data'));
    await noKey.init([{ id: 'signed_project' }]);
    assert.equal(noKey.snapshot('signed_project').ledger.valid, false);
    assert.match(noKey.snapshot('signed_project').ledger.reason, /未配置 AGENTSTEWARD_AUDIT_HMAC_KEY/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('independent signed anchor detects removal or truncation of ledger tail', async () => {
  const ctx = await setup();
  try {
    const signingKey = 'anchor-test-key-with-at-least-32-bytes';
    const signed = new FeatureAssurance(path.join(ctx.dir, 'anchor-data'), { signingKey });
    await signed.init([{ id: 'anchor_project' }]);
    const registry = { ...ctx.registry, features: [{ ...ctx.feature, id: 'feat_user' }] };
    const contract = await signed.upsertContract('anchor_project', {
      featureId: 'feat_user',
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询必须符合产品既定的访问控制和结果语义', evidenceType: 'manual' }]
    }, registry, 'reviewer');
    await signed.attestCriterion('anchor_project', { featureId: 'feat_user', criterionId: 'manual_1', contractVersion: contract.version, rationale: '已经完成产品验收核对和权限行为复核。', reviewer: 'reviewer' }, registry);
    assert.equal(signed.snapshot('anchor_project').ledger.anchorStatus, 'signed');

    const recordPath = path.join(ctx.dir, 'anchor-data', 'feature-assurance', 'anchor_project.json');
    const record = JSON.parse(await fs.readFile(recordPath, 'utf8'));
    record.ledger.pop();
    record.ledgerHead = record.ledger.at(-1)?.hash || 'GENESIS';
    await fs.writeFile(recordPath, JSON.stringify(record));

    const restored = new FeatureAssurance(path.join(ctx.dir, 'anchor-data'), { signingKey });
    await restored.init([{ id: 'anchor_project' }]);
    assert.equal(restored.snapshot('anchor_project').ledger.valid, false);
    assert.match(restored.snapshot('anchor_project').ledger.reason, /独立账本锚点/);
    await restored.verifyLedger('anchor_project');
    const reloaded = new FeatureAssurance(path.join(ctx.dir, 'anchor-data'), { signingKey });
    await reloaded.init([{ id: 'anchor_project' }]);
    assert.equal(reloaded.snapshot('anchor_project').ledger.valid, false, 'verification must not re-anchor a tampered ledger');
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});

test('signed ledger cannot be downgraded by stripping entry signatures or deleting its anchor', async () => {
  const ctx = await setup();
  try {
    const signingKey = 'downgrade-test-key-with-at-least-32-bytes';
    const signed = new FeatureAssurance(path.join(ctx.dir, 'downgrade-data'), { signingKey });
    await signed.init([{ id: 'downgrade_project' }]);
    const registry = { ...ctx.registry, features: [{ ...ctx.feature, id: 'feat_user' }] };
    await signed.upsertContract('downgrade_project', {
      featureId: 'feat_user',
      acceptanceCriteria: [{ id: 'manual_1', text: '用户查询需要符合授权范围和稳定输出规则', evidenceType: 'manual' }]
    }, registry, 'reviewer');
    const root = path.join(ctx.dir, 'downgrade-data', 'feature-assurance');
    const recordPath = path.join(root, 'downgrade_project.json');
    const record = JSON.parse(await fs.readFile(recordPath, 'utf8'));
    delete record.ledger[0].signature;
    await fs.writeFile(recordPath, JSON.stringify(record));
    const noAnchor = path.join(root, 'anchors', 'downgrade_project.json');
    await fs.rm(noAnchor, { force: true });

    const restored = new FeatureAssurance(path.join(ctx.dir, 'downgrade-data'), { signingKey });
    await restored.init([{ id: 'downgrade_project' }]);
    assert.equal(restored.snapshot('downgrade_project').ledger.valid, false);
    assert.match(restored.snapshot('downgrade_project').ledger.reason, /缺少声明必需的 HMAC 签名/);
  } finally { await fs.rm(ctx.dir, { recursive: true, force: true }); }
});
