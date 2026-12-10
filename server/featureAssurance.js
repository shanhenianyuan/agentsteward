import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const clean = (value, max = 1200) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const clone = (value) => JSON.parse(JSON.stringify(value));
const validId = (value) => /^[a-zA-Z0-9_-]{1,120}$/.test(String(value || ''));
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function normalizeRelativePath(value) {
  const raw = clean(value, 500).replaceAll('\\', '/').replace(/^\.\//, '');
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.split('/').includes('..')) throw new Error(`非法仓库相对路径：${raw}`);
  const normalized = path.posix.normalize(raw);
  if (normalized === '.' || normalized.startsWith('../')) throw new Error(`非法仓库相对路径：${raw}`);
  return normalized;
}

function normalizeCriterion(item, index) {
  const source = typeof item === 'string' ? { text: item } : (item || {});
  const text = clean(source.text || source.description || source.title, 1000);
  if (text.length < 4) throw new Error(`第 ${index + 1} 条验收标准至少需要 4 个字符`);
  const evidenceType = ['test', 'manual', 'runtime'].includes(source.evidenceType) ? source.evidenceType : 'manual';
  return {
    id: clean(source.id || `criterion_${index + 1}`, 100),
    text,
    evidenceType,
    required: source.required !== false,
    testCaseIds: [...new Set((Array.isArray(source.testCaseIds) ? source.testCaseIds : []).map((item) => clean(item, 120)).filter(Boolean))].slice(0, 100)
  };
}

function contractDigest(contract) {
  const copy = { ...contract };
  delete copy.updatedAt;
  delete copy.createdAt;
  delete copy.updatedBy;
  return sha(stable(copy));
}

function assessRuntimeContract(comparison, result, contract, featureName, isFreshEvidence, criterionId = null) {
  const detail = { featureName, criterionId };
  if (!comparison || !result) return { code: 'runtime_evidence_missing', severity: 'review', ...detail, message: `功能 ${featureName} 缺少与候选 Commit 精确匹配的运行时差分证据。` };
  if (!isFreshEvidence(comparison.comparedAt, contract.evidenceFreshnessHours)) return { code: 'stale_runtime_evidence', severity: 'review', ...detail, message: `功能 ${featureName} 的运行时差分证据缺少时间戳或超过 ${contract.evidenceFreshnessHours} 小时有效期。` };
  if (result.status === 'regression') return { code: 'runtime_regression', severity: 'block', ...detail, message: `运行时差分确认功能 ${featureName} 存在回归：${result.reason || '指标退化'}。` };
  const minimum = Number(contract.runtime?.minSamples || 30);
  const baselineSamples = Number(result.baseline?.spanCount || 0);
  const candidateSamples = Number(result.candidate?.spanCount || 0);
  const environmentMatches = !contract.runtime?.environment || result.environment === contract.runtime.environment;
  const serviceMatches = !contract.runtime?.serviceName || result.serviceName === contract.runtime.serviceName;
  const commitMatches = result.candidateCommit === comparison.candidateCommit;
  const identityReliable = result.candidateEvidence?.reliable === true && result.candidateEvidence?.identityUnchanged !== true;
  if (comparison.gate !== 'clear' || result.status !== 'stable' || baselineSamples < minimum || candidateSamples < minimum || !environmentMatches || !serviceMatches || !commitMatches || !identityReliable || result.latencyEvidenceSaturated) {
    return { code: 'runtime_evidence_inconclusive', severity: 'review', ...detail, message: `功能 ${featureName} 的运行时证据未达到契约阈值（基线/候选样本、候选 Commit、服务、环境、版本身份或延迟分位数完整性不匹配），不能证明稳定。` };
  }
  const maxErrorDelta = Number(contract.runtime?.maxErrorRateDelta ?? 0.05);
  const maxP95Ratio = 1 + Number(contract.runtime?.maxP95IncreaseRatio ?? 0.3);
  const maxBusinessDelta = Number(contract.runtime?.maxBusinessFailureRateDelta ?? 0.03);
  const exceeded = [];
  if (Number.isFinite(Number(result.errorRateDelta)) && result.errorRateDelta !== null && Number(result.errorRateDelta) > maxErrorDelta) exceeded.push(`Span 错误率增加 ${(Number(result.errorRateDelta) * 100).toFixed(1)} 个百分点`);
  if (Number.isFinite(Number(result.p95IncreaseRatio)) && result.p95IncreaseRatio !== null && Number(result.p95IncreaseRatio) > maxP95Ratio) exceeded.push(`P95 延迟增加 ${Math.round((Number(result.p95IncreaseRatio) - 1) * 100)}%`);
  if (contract.runtime?.requireBusinessOutcome && (result.businessFailureRateDelta === null || result.businessFailureRateDelta === undefined || !Number.isFinite(Number(result.businessFailureRateDelta)))) {
    return { code: 'runtime_evidence_inconclusive', severity: 'review', ...detail, message: `功能 ${featureName} 的契约要求业务结果埋点，但当前候选版本缺少足够覆盖率的显式业务成功/失败观测。` };
  }
  if (Number.isFinite(Number(result.businessFailureRateDelta)) && result.businessFailureRateDelta !== null && Number(result.businessFailureRateDelta) > maxBusinessDelta) exceeded.push(`业务失败率增加 ${(Number(result.businessFailureRateDelta) * 100).toFixed(1)} 个百分点`);
  if (exceeded.length) return { code: 'runtime_threshold_exceeded', severity: 'block', ...detail, message: `功能 ${featureName} 超出功能契约的运行时退化阈值：${exceeded.join('；')}。` };
  return null;
}

export class FeatureAssurance {
  constructor(dataDir, { broadcast = () => {}, logger = console, signingKey = process.env.AGENTSTEWARD_AUDIT_HMAC_KEY || '' } = {}) {
    this.dataDir = path.resolve(dataDir);
    this.broadcast = broadcast;
    this.logger = logger;
    this.signingKey = String(signingKey || '');
    if (this.signingKey && Buffer.byteLength(this.signingKey, 'utf8') < 32) throw new Error('AGENTSTEWARD_AUDIT_HMAC_KEY 至少需要 32 字节');
    this.records = new Map();
    this.queues = new Map();
  }

  #file(projectId) {
    if (!validId(projectId)) throw new Error('项目 ID 无效');
    return path.join(this.dataDir, 'feature-assurance', `${projectId}.json`);
  }

  #anchorFile(projectId) {
    if (!validId(projectId)) throw new Error('项目 ID 无效');
    return path.join(this.dataDir, 'feature-assurance', 'anchors', `${projectId}.json`);
  }

  #empty(projectId) {
    return { schemaVersion: 1, projectId, contracts: [], proofs: [], attestations: [], ledger: [], ledgerHead: 'GENESIS', integrity: { valid: true, checkedAt: now(), reason: null }, updatedAt: now() };
  }

  async init(projects = []) {
    await fs.mkdir(path.join(this.dataDir, 'feature-assurance'), { recursive: true, mode: 0o700 });
    for (const project of projects) {
      try {
        const parsed = JSON.parse(await fs.readFile(this.#file(project.id), 'utf8'));
        const normalized = { ...this.#empty(project.id), ...parsed, contracts: Array.isArray(parsed.contracts) ? parsed.contracts : [], proofs: Array.isArray(parsed.proofs) ? parsed.proofs : [], attestations: Array.isArray(parsed.attestations) ? parsed.attestations : [], ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [] };
        try { normalized.anchor = JSON.parse(await fs.readFile(this.#anchorFile(project.id), 'utf8')); }
        catch (anchorError) { if (anchorError.code !== 'ENOENT') throw anchorError; normalized.anchor = null; }
        const integrity = this.#verifyLedgerData(normalized);
        normalized.integrity = { ...integrity, checkedAt: now() };
        this.records.set(project.id, normalized);
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`功能完整性账本 ${project.id} 读取失败：${error.message}`);
        this.records.set(project.id, this.#empty(project.id));
      }
    }
  }

  #verifyLedgerData(record) {
    let previousHash = 'GENESIS';
    let signedEntries = 0;
    let unsignedEntries = 0;
    for (let index = 0; index < (record.ledger || []).length; index += 1) {
      const item = record.ledger[index];
      const payload = { sequence: item.sequence, at: item.at, actor: item.actor, action: item.action, subjectId: item.subjectId, data: item.data, previousHash };
      if (Object.prototype.hasOwnProperty.call(item, 'signatureProtected')) payload.signatureProtected = Boolean(item.signatureProtected);
      const expected = sha(`${previousHash}\n${stable(payload)}`);
      if (item.previousHash !== previousHash || item.hash !== expected || item.sequence !== index + 1) {
        return { valid: false, reason: `账本第 ${index + 1} 条记录哈希或序号不匹配`, failedSequence: index + 1 };
      }
      if (item.signatureProtected && !item.signature) return { valid: false, reason: `账本第 ${index + 1} 条记录缺少声明必需的 HMAC 签名`, failedSequence: index + 1 };
      if (item.signature) {
        if (!this.signingKey) return { valid: false, reason: `账本第 ${index + 1} 条记录带有 HMAC 签名，但当前未配置 AGENTSTEWARD_AUDIT_HMAC_KEY`, failedSequence: index + 1 };
        const expectedSignature = crypto.createHmac('sha256', this.signingKey).update(item.hash).digest('hex');
        const actual = Buffer.from(String(item.signature), 'hex');
        const expectedBuffer = Buffer.from(expectedSignature, 'hex');
        if (actual.length !== expectedBuffer.length || !crypto.timingSafeEqual(actual, expectedBuffer)) return { valid: false, reason: `账本第 ${index + 1} 条记录 HMAC 签名验证失败`, failedSequence: index + 1 };
        signedEntries += 1;
      } else unsignedEntries += 1;
      previousHash = item.hash;
    }
    if (record.ledgerHead && record.ledgerHead !== previousHash) return { valid: false, reason: '账本头指针与最后一条记录不匹配', failedSequence: record.ledger.length };
    const anchor = record.anchor || null;
    if (!anchor && signedEntries > 0) return { valid: false, reason: '账本包含 HMAC 签名记录，但独立账本锚点缺失，可能发生了锚点删除或日志回滚', failedSequence: record.ledger.length };
    if (anchor) {
      const anchorPayload = { projectId: record.projectId, sequence: record.ledger.length, head: previousHash };
      if (anchor.projectId !== record.projectId || Number(anchor.sequence) !== record.ledger.length || anchor.head !== previousHash) {
        return { valid: false, reason: '独立账本锚点与当前事件数量或账本头不匹配，可能发生了日志截断或回滚', failedSequence: record.ledger.length };
      }
      if (anchor.signature) {
        if (!this.signingKey) return { valid: false, reason: '独立账本锚点带有 HMAC 签名，但当前未配置 AGENTSTEWARD_AUDIT_HMAC_KEY', failedSequence: record.ledger.length };
        const expectedAnchor = crypto.createHmac('sha256', this.signingKey).update(stable(anchorPayload)).digest('hex');
        const actual = Buffer.from(String(anchor.signature), 'hex');
        const expectedBuffer = Buffer.from(expectedAnchor, 'hex');
        if (actual.length !== expectedBuffer.length || !crypto.timingSafeEqual(actual, expectedBuffer)) return { valid: false, reason: '独立账本锚点 HMAC 签名验证失败', failedSequence: record.ledger.length };
      }
    }
    return { valid: true, reason: null, entries: record.ledger.length, signedEntries, unsignedEntries, signatureConfigured: Boolean(this.signingKey), signatureCoverage: record.ledger.length ? signedEntries / record.ledger.length : 0, anchorStatus: anchor ? (anchor.signature ? 'signed' : 'unsigned') : 'unanchored', anchorSequence: anchor?.sequence ?? null, head: previousHash };
  }

  async #git(repoPath, args) {
    const { stdout } = await execFileAsync('git', args, { cwd: repoPath, timeout: 15_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    return stdout.trim();
  }

  async #persist(projectId) {
    const record = this.records.get(projectId) || this.#empty(projectId);
    const target = this.#file(projectId);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const writeAtomic = async (filePath, contents) => {
      await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
      const temp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      const handle = await fs.open(temp, 'w', 0o600);
      try { await handle.writeFile(contents, 'utf8'); await handle.sync(); }
      finally { await handle.close(); }
      await fs.chmod(temp, 0o600).catch(() => {});
      await fs.rename(temp, filePath);
      try { const directory = await fs.open(path.dirname(filePath), 'r'); try { await directory.sync(); } finally { await directory.close(); } } catch { /* best-effort on Windows and restricted filesystems */ }
    };
    const persistedRecord = { ...record };
    delete persistedRecord.anchor;
    await writeAtomic(target, JSON.stringify(persistedRecord, null, 2));
    const anchorPayload = { projectId, sequence: record.ledger.length, head: record.ledgerHead || 'GENESIS' };
    const anchor = { ...anchorPayload, signature: this.signingKey ? crypto.createHmac('sha256', this.signingKey).update(stable(anchorPayload)).digest('hex') : null, updatedAt: now() };
    // The data file is committed before its separate anchor. A crash between writes fails closed on next startup.
    try {
      await writeAtomic(this.#anchorFile(projectId), JSON.stringify(anchor, null, 2));
      record.anchor = anchor;
    } catch (error) {
      record.integrity = { valid: false, checkedAt: now(), reason: `独立审计锚点持久化失败，账本已在当前进程中锁定：${error.message}` };
      throw new Error(`独立审计锚点持久化失败，安全写操作已锁定：${error.message}`);
    }
  }

  async #readPersistedRecord(projectId, fallback) {
    try {
      const parsed = JSON.parse(await fs.readFile(this.#file(projectId), 'utf8'));
      let anchor = null;
      try { anchor = JSON.parse(await fs.readFile(this.#anchorFile(projectId), 'utf8')); }
      catch (anchorError) { if (anchorError.code !== 'ENOENT') throw anchorError; }
      return { ...fallback, ...parsed, anchor, contracts: Array.isArray(parsed.contracts) ? parsed.contracts : [], proofs: Array.isArray(parsed.proofs) ? parsed.proofs : [], attestations: Array.isArray(parsed.attestations) ? parsed.attestations : [], ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [] };
    } catch (error) {
      if (error.code === 'ENOENT' && (fallback.ledger || []).length === 0) return fallback;
      throw error;
    }
  }

  async #mutate(projectId, fn) {
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      let record = this.records.get(projectId) || this.#empty(projectId);
      if (record.integrity?.valid === false) throw new Error(`功能完整性账本校验失败，已锁定变更操作：${record.integrity.reason}`);
      try {
        record = await this.#readPersistedRecord(projectId, record);
        const diskIntegrity = this.#verifyLedgerData(record);
        if (!diskIntegrity.valid) {
          record.integrity = { ...diskIntegrity, checkedAt: now() };
          this.records.set(projectId, record);
          throw new Error(`功能完整性账本校验失败，已锁定变更操作：${diskIntegrity.reason}`);
        }
      } catch (error) {
        if (/功能完整性账本校验失败/.test(error.message)) throw error;
        record.integrity = { valid: false, checkedAt: now(), reason: `写入前无法重新读取审计账本：${error.message}` };
        this.records.set(projectId, record);
        throw new Error(`写入前无法验证功能完整性账本，安全写操作已锁定：${error.message}`);
      }
      const result = await fn(record);
      record.updatedAt = now();
      this.records.set(projectId, record);
      await this.#persist(projectId);
      return result;
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  #append(record, action, subjectId, data, actor = 'system') {
    const previousHash = record.ledgerHead || 'GENESIS';
    const entry = {
      sequence: (record.ledger || []).length + 1,
      at: now(), actor: clean(actor, 160) || 'system', action: clean(action, 100),
      subjectId: clean(subjectId, 160), data: clone(data || {}), previousHash,
      signatureProtected: Boolean(this.signingKey)
    };
    entry.hash = sha(`${previousHash}\n${stable(entry)}`);
    if (this.signingKey) entry.signature = crypto.createHmac('sha256', this.signingKey).update(entry.hash).digest('hex');
    record.ledger.push(entry);
    record.ledgerHead = entry.hash;
    return entry;
  }

  snapshot(projectId) {
    const record = this.records.get(projectId) || this.#empty(projectId);
    const latestByFeature = new Map();
    for (const proof of record.proofs) for (const entry of (proof.featureEntries || [])) if (!latestByFeature.has(entry.featureId)) latestByFeature.set(entry.featureId, { proofId: proof.id, status: proof.status, candidateCommit: proof.candidateCommit, createdAt: proof.createdAt, featureEntry: entry });
    return clone({
      projectId, updatedAt: record.updatedAt,
      contracts: record.contracts,
      proofs: record.proofs.slice(0, 100),
      attestations: record.attestations.slice(0, 200),
      latestByFeature: Object.fromEntries(latestByFeature),
      ledger: { valid: record.integrity?.valid !== false, reason: record.integrity?.reason || null, entries: record.ledger.length, signedEntries: record.ledger.filter((item) => Boolean(item.signature)).length, unsignedEntries: record.ledger.filter((item) => !item.signature).length, signatureConfigured: Boolean(this.signingKey), signatureCoverage: record.ledger.length ? record.ledger.filter((item) => Boolean(item.signature)).length / record.ledger.length : 0, anchorStatus: record.anchor ? (record.anchor.signature ? 'signed' : 'unsigned') : 'unanchored', anchorSequence: record.anchor?.sequence ?? null, head: record.ledgerHead },
      summary: {
        contracts: record.contracts.length,
        activeContracts: record.contracts.filter((item) => item.status === 'active').length,
        proofs: record.proofs.length,
        passedProofs: record.proofs.filter((item) => item.status === 'passed').length,
        waivedProofs: record.proofs.filter((item) => item.status === 'waived').length,
        blockedProofs: record.proofs.filter((item) => item.status === 'blocked').length,
        manualAttestations: record.attestations.length
      }
    });
  }

  async upsertContract(projectId, input = {}, registrySnapshot, actor = '工程负责人') {
    const feature = registrySnapshot?.features?.find((item) => item.id === input.featureId);
    if (!feature) throw new Error('功能契约必须绑定现有功能清单中的功能');
    if (feature.status === 'needs_review') throw new Error('该功能仍处于待业务确认状态，请先在功能清单中完成业务确认');
    const acceptanceCriteria = (Array.isArray(input.acceptanceCriteria) ? input.acceptanceCriteria : []).slice(0, 50).map(normalizeCriterion);
    if (!acceptanceCriteria.length) throw new Error('功能契约至少需要一条可验证的验收标准');
    const testCases = registrySnapshot.testCases || [];
    const requiredTestCaseIds = [...new Set((Array.isArray(input.requiredTestCaseIds) ? input.requiredTestCaseIds : []).map((value) => clean(value, 120)).filter(Boolean))].slice(0, 200);
    for (const testCaseId of requiredTestCaseIds) {
      const testCase = testCases.find((item) => item.id === testCaseId);
      if (!testCase) throw new Error(`必需测试用例不存在：${testCaseId}`);
      if (!(testCase.featureIds || []).includes(feature.id)) throw new Error(`测试用例 ${testCaseId} 未绑定到功能 ${feature.name}`);
    }
    for (const criterion of acceptanceCriteria) {
      for (const testCaseId of criterion.testCaseIds) {
        const testCase = testCases.find((item) => item.id === testCaseId);
        if (!testCase || !(testCase.featureIds || []).includes(feature.id)) throw new Error(`验收标准 ${criterion.id} 引用了不存在或未绑定该功能的测试 ${testCaseId}`);
      }
      if (criterion.evidenceType === 'test' && !criterion.testCaseIds.length && !requiredTestCaseIds.length) throw new Error(`测试型验收标准 ${criterion.id} 必须关联至少一个历史测试用例`);
    }
    const runtime = {
      required: Boolean(input.runtime?.required),
      environment: clean(input.runtime?.environment, 100),
      serviceName: clean(input.runtime?.serviceName, 160),
      minSamples: Math.max(5, Math.min(10000, Number(input.runtime?.minSamples) || 30)),
      maxErrorRateDelta: Math.min(1, Math.max(0, Number(input.runtime?.maxErrorRateDelta ?? 0.05))),
      maxP95IncreaseRatio: Math.min(10, Math.max(0, Number(input.runtime?.maxP95IncreaseRatio ?? 0.3))),
      maxBusinessFailureRateDelta: Math.min(1, Math.max(0, Number(input.runtime?.maxBusinessFailureRateDelta ?? 0.03))),
      requireBusinessOutcome: Boolean(input.runtime?.requireBusinessOutcome)
    };
    const runtimeEvidenceRequired = runtime.required || runtime.requireBusinessOutcome || acceptanceCriteria.some((item) => item.required && item.evidenceType === 'runtime');
    if (runtimeEvidenceRequired && (!runtime.environment || !runtime.serviceName)) throw new Error('要求运行时证明时，必须明确指定候选部署环境和服务名，不能使用任意环境的混合数据');
    const contract = await this.#mutate(projectId, (record) => {
      const previous = record.contracts.find((item) => item.featureId === feature.id) || null;
      const next = {
        id: previous?.id || makeId('fc'), featureId: feature.id, featureName: feature.name,
        featureVersion: feature.version || 1, version: (previous?.version || 0) + 1,
        status: input.status === 'draft' ? 'draft' : 'active',
        acceptanceCriteria, requiredTestCaseIds, runtime,
        evidenceFreshnessHours: Math.max(1, Math.min(8760, Number(input.evidenceFreshnessHours) || 720)),
        createdAt: previous?.createdAt || now(), updatedAt: now(), updatedBy: clean(actor, 160)
      };
      next.digest = contractDigest(next);
      const index = record.contracts.findIndex((item) => item.featureId === feature.id);
      if (index >= 0) record.contracts[index] = next; else record.contracts.unshift(next);
      this.#append(record, previous ? 'contract.updated' : 'contract.created', next.id, { featureId: feature.id, version: next.version, digest: next.digest, requiredTestCaseIds, runtime }, actor);
      return next;
    });
    this.broadcast({ type: 'assurance.contract.updated', projectId, featureId: feature.id, contract });
    return clone(contract);
  }

  async attestCriterion(projectId, { featureId, criterionId, decision = 'accepted', rationale, reviewer, contractVersion }, registrySnapshot) {
    const record = this.records.get(projectId) || this.#empty(projectId);
    const contract = record.contracts.find((item) => item.featureId === featureId && item.status === 'active');
    if (!contract) throw new Error('功能尚未配置有效契约');
    if (Number(contractVersion) !== Number(contract.version)) throw new Error('功能契约版本已变化，请刷新后重新确认');
    const criterion = contract.acceptanceCriteria.find((item) => item.id === criterionId);
    if (!criterion || criterion.evidenceType !== 'manual') throw new Error('指定验收标准不存在或不属于人工确认类型');
    if (decision !== 'accepted') throw new Error('当前只支持明确接受验收标准；异议应通过修改契约或记录风险处理');
    if (clean(rationale, 2000).length < 12) throw new Error('人工验收依据至少需要 12 个字符');
    const actor = clean(reviewer, 160);
    if (!actor) throw new Error('必须提供审核人');
    const feature = registrySnapshot?.features?.find((item) => item.id === featureId);
    if (!feature) throw new Error('功能档案不存在');
    return this.#mutate(projectId, (current) => {
      const currentContract = current.contracts.find((item) => item.featureId === featureId && item.status === 'active');
      if (!currentContract || Number(currentContract.version) !== Number(contractVersion) || currentContract.digest !== contract.digest) {
        throw new Error('功能契约在确认过程中发生变化，请刷新后重新确认');
      }
      const currentCriterion = currentContract.acceptanceCriteria.find((item) => item.id === criterionId);
      if (!currentCriterion || currentCriterion.evidenceType !== 'manual') throw new Error('验收标准已变化或不再属于人工确认类型');
      const duplicate = current.attestations.find((item) => item.featureId === featureId && item.criterionId === criterionId && item.contractVersion === currentContract.version && item.contractDigest === currentContract.digest && item.decision === 'accepted');
      if (duplicate) return duplicate;
      const item = {
        id: makeId('att'), featureId, criterionId, contractId: currentContract.id, contractVersion: currentContract.version,
        contractDigest: currentContract.digest, decision, rationale: clean(rationale, 2000), reviewer: actor, at: now()
      };
      current.attestations.unshift(item);
      current.attestations = current.attestations.slice(0, 1000);
      this.#append(current, 'criterion.attested', item.id, { featureId, criterionId, contractVersion, decision, rationale: item.rationale }, actor);
      return item;
    });
  }

  async evaluateCandidate(projectId, {
    repoPath, candidateCommit, candidateTree = '', task = {}, integrationVerification = {},
    registrySnapshot, runtimeComparisons = [], actor = 'system', riskWaiver = null
  } = {}) {
    if (!/^[a-f0-9]{40,64}$/i.test(String(candidateCommit || ''))) throw new Error('功能完整性证明必须绑定有效候选 Git Commit');
    const record = this.records.get(projectId) || this.#empty(projectId);
    const before = this.#verifyLedgerData(record);
    if (!before.valid) {
      record.integrity = { ...before, checkedAt: now() };
      this.records.set(projectId, record);
      throw new Error(`功能完整性账本校验失败，禁止生成证明：${before.reason}`);
    }
    const changedPaths = new Set(task.changes?.changedPaths || []);
    const featureIds = [...new Set((task.featureIds || []).map((value) => clean(value, 120)).filter(Boolean))];
    const features = (registrySnapshot?.features || []).filter((feature) => featureIds.includes(feature.id) || (feature.files || []).some((file) => changedPaths.has(file)));
    const findings = [];
    const isFreshEvidence = (timestamp, maxAgeHours) => {
      const parsed = Date.parse(timestamp || '');
      if (!Number.isFinite(parsed) || parsed > Date.now() + 5 * 60_000) return false;
      return Date.now() - parsed <= Math.max(1, Number(maxAgeHours) || 720) * 60 * 60_000;
    };
    if (!features.length) findings.push({ code: 'unmapped_feature_scope', severity: 'review', message: '任务没有映射到任何已登记功能，无法证明功能级变更完整性。' });
    if (integrationVerification.status !== 'passed' || integrationVerification.commit !== candidateCommit) {
      findings.push({ code: 'integration_verification_mismatch', severity: 'block', message: '集成候选验证未通过，或 Runner 返回的验证 Commit 与待审批候选 Commit 不一致。' });
    }
    const exactResults = new Map((integrationVerification.testResults || []).map((item) => [item.testCaseId, item]));
    const testCases = registrySnapshot?.testCases || [];
    const featureEntries = [];
    const sourceFingerprints = [];

    for (const feature of features) {
      if (feature.status !== 'active') findings.push({ code: 'feature_not_confirmed', severity: 'review', featureId: feature.id, featureName: feature.name, message: `功能 ${feature.name} 尚未处于已确认的 active 状态。` });
      const contract = record.contracts.find((item) => item.featureId === feature.id && item.status === 'active');
      if (!contract) {
        findings.push({ code: 'missing_contract', severity: 'review', featureId: feature.id, featureName: feature.name, message: '该受影响功能没有已启用的功能契约。' });
        featureEntries.push({ featureId: feature.id, featureName: feature.name, status: 'review', contractId: null, contractDigest: null, tests: [], criteria: [], runtime: null });
        continue;
      }
      const contractForDigest = { ...contract }; delete contractForDigest.digest; const recalculatedContractDigest = contractDigest(contractForDigest);
      const contractDigestValid = recalculatedContractDigest === contract.digest;
      if (!contractDigestValid) findings.push({ code: 'contract_digest_mismatch', severity: 'review', featureId: feature.id, featureName: feature.name, message: '功能契约摘要校验失败，契约内容可能在账本之外发生变化。' });
      const contractCurrent = Number(contract.featureVersion) === Number(feature.version || 1);
      if (!contractCurrent) findings.push({ code: 'stale_contract', severity: 'review', featureId: feature.id, featureName: feature.name, message: `功能契约绑定版本 ${contract.featureVersion}，当前功能档案版本为 ${feature.version || 1}。` });
      if (!isFreshEvidence(integrationVerification.finishedAt, contract.evidenceFreshnessHours)) {
        findings.push({ code: 'stale_integration_verification', severity: 'review', featureId: feature.id, featureName: feature.name, message: `功能 ${feature.name} 的候选集成验证证据缺失或超过 ${contract.evidenceFreshnessHours} 小时有效期，需要重新执行可信 Runner。` });
      }
      const criterionResults = [];
      for (const criterion of contract.acceptanceCriteria.filter((item) => item.required)) {
        if (criterion.evidenceType === 'manual') {
          const attestation = record.attestations.find((item) => item.featureId === feature.id && item.criterionId === criterion.id && item.contractVersion === contract.version && item.contractDigest === contract.digest && item.decision === 'accepted');
          const attestationFresh = attestation && isFreshEvidence(attestation.at, contract.evidenceFreshnessHours);
          if (!attestation) findings.push({ code: 'missing_manual_attestation', severity: 'review', featureId: feature.id, featureName: feature.name, criterionId: criterion.id, message: `验收标准“${criterion.text}”缺少当前契约版本的人工验收记录。` });
          else if (!attestationFresh) findings.push({ code: 'stale_manual_attestation', severity: 'review', featureId: feature.id, featureName: feature.name, criterionId: criterion.id, message: `验收标准“${criterion.text}”的人工确认已超过 ${contract.evidenceFreshnessHours} 小时有效期，需要重新核验。` });
          criterionResults.push({ criterionId: criterion.id, evidenceType: 'manual', status: !attestation ? 'missing' : attestationFresh ? 'accepted' : 'stale', attestationId: attestation?.id || null, attestedAt: attestation?.at || null });
        } else if (criterion.evidenceType === 'test') {
          const ids = criterion.testCaseIds.length ? criterion.testCaseIds : contract.requiredTestCaseIds;
          for (const testCaseId of ids) {
            const testCase = testCases.find((item) => item.id === testCaseId);
            const result = exactResults.get(testCaseId);
            const status = !testCase || testCase.enabled === false ? 'missing' : result?.status || 'missing';
            if (status === 'failed' || status === 'error') findings.push({ code: 'required_test_failed', severity: 'block', featureId: feature.id, featureName: feature.name, testCaseId, message: `必需测试 ${testCase?.name || testCaseId} 在集成候选中${status === 'failed' ? '失败' : '执行错误'}。` });
            else if (status !== 'passed') findings.push({ code: 'missing_test_evidence', severity: 'review', featureId: feature.id, featureName: feature.name, testCaseId, message: `必需测试 ${testCase?.name || testCaseId} 未获得候选 Commit 的逐用例通过结果。` });
            criterionResults.push({ criterionId: criterion.id, evidenceType: 'test', testCaseId, status, commit: integrationVerification.commit || null });
          }
        } else if (criterion.evidenceType === 'runtime') {
          const runtime = runtimeComparisons.find((item) => item.candidateCommit === candidateCommit && (item.features || []).some((entry) => entry.featureId === feature.id));
          const result = runtime?.features?.find((entry) => entry.featureId === feature.id) || null;
          const runtimeFinding = assessRuntimeContract(runtime, result, contract, feature.name, isFreshEvidence, criterion.id);
          if (runtimeFinding) findings.push({ ...runtimeFinding, featureId: feature.id });
          criterionResults.push({ criterionId: criterion.id, evidenceType: 'runtime', status: runtimeFinding ? runtimeFinding.severity === 'block' ? 'regression' : 'inconclusive' : 'stable', comparisonId: runtime?.id || null, candidateCommit });
        }
      }
      for (const testCaseId of contract.requiredTestCaseIds) {
        const testCase = testCases.find((item) => item.id === testCaseId);
        const result = exactResults.get(testCaseId);
        const status = !testCase || testCase.enabled === false ? 'missing' : result?.status || 'missing';
        if (status === 'failed' || status === 'error') {
          if (!findings.some((item) => item.code === 'required_test_failed' && item.testCaseId === testCaseId)) findings.push({ code: 'required_test_failed', severity: 'block', featureId: feature.id, featureName: feature.name, testCaseId, message: `功能必需测试 ${testCase?.name || testCaseId} 在集成候选中${status === 'failed' ? '失败' : '执行错误'}。` });
        } else if (status !== 'passed' && !findings.some((item) => item.code === 'missing_test_evidence' && item.testCaseId === testCaseId)) {
          findings.push({ code: 'missing_test_evidence', severity: 'review', featureId: feature.id, featureName: feature.name, testCaseId, message: `功能必需测试 ${testCase?.name || testCaseId} 未获得候选 Commit 的逐用例通过结果。` });
        }
      }
      if ((contract.runtime?.required || contract.runtime?.requireBusinessOutcome) && !contract.acceptanceCriteria.some((item) => item.required && item.evidenceType === 'runtime')) {
        const runtime = runtimeComparisons.find((item) => item.candidateCommit === candidateCommit && (item.features || []).some((entry) => entry.featureId === feature.id));
        const result = runtime?.features?.find((entry) => entry.featureId === feature.id) || null;
        const runtimeFinding = assessRuntimeContract(runtime, result, contract, feature.name, isFreshEvidence);
        if (runtimeFinding) findings.push({ ...runtimeFinding, featureId: feature.id });
      }
      const configuredFiles = [...new Set((feature.files || []).map((item) => normalizeRelativePath(item)))];
      const fingerprints = await this.#fingerprintFeature(repoPath, candidateCommit, feature);
      sourceFingerprints.push(...fingerprints);
      const fingerprintedPaths = new Set(fingerprints.map((item) => item.filePath));
      const unfingerprintedFiles = configuredFiles.filter((filePath) => !fingerprintedPaths.has(filePath));
      if (!configuredFiles.length || !fingerprints.length) findings.push({ code: 'unmapped_feature_scope', severity: 'review', featureId: feature.id, featureName: feature.name, message: '功能档案没有可验证的源文件绑定，无法生成代码版本指纹。' });
      else if (unfingerprintedFiles.length || configuredFiles.length > 300) findings.push({ code: 'feature_fingerprint_incomplete', severity: 'review', featureId: feature.id, featureName: feature.name, message: `功能代码指纹不完整：${unfingerprintedFiles.length} 个文件未能绑定到候选 Commit${configuredFiles.length > 300 ? '，且文件数量超过单功能 300 个指纹上限' : ''}。` });
      const runtimeResult = runtimeComparisons.find((item) => item.candidateCommit === candidateCommit)?.features?.find((item) => item.featureId === feature.id) || null;
      featureEntries.push({
        featureId: feature.id, featureName: feature.name, featureVersion: feature.version || 1,
        status: findings.some((item) => item.featureId === feature.id && item.severity === 'block') ? 'blocked' : findings.some((item) => item.featureId === feature.id) ? 'review' : 'passed',
        contractId: contract.id, contractVersion: contract.version, contractDigest: contract.digest,
        acceptanceCriteria: criterionResults, requiredTestCaseIds: contract.requiredTestCaseIds,
        runtime: runtimeResult ? { status: runtimeResult.status, reason: runtimeResult.reason || null } : null,
        sourceFingerprints: fingerprints, unfingerprintedFiles, fingerprintCompleteness: configuredFiles.length ? fingerprints.length / configuredFiles.length : 0
      });
    }

    const sourceTree = candidateTree || await this.#git(repoPath, ['rev-parse', `${candidateCommit}^{tree}`]);
    for (const finding of findings) {
      finding.findingId = `gap_${sha(stable({ code: finding.code, featureId: finding.featureId || '', criterionId: finding.criterionId || '', testCaseId: finding.testCaseId || '', message: finding.message || '' })).slice(0, 20)}`;
    }
    const blockers = findings.filter((item) => item.severity === 'block');
    const reviews = findings.filter((item) => item.severity === 'review');
    const waivableCodes = new Set(['missing_contract', 'missing_test_evidence', 'missing_manual_attestation', 'runtime_evidence_missing', 'runtime_evidence_inconclusive']);
    const waivable = blockers.length === 0 && reviews.every((item) => waivableCodes.has(item.code));
    let status = blockers.length ? 'blocked' : reviews.length ? 'review' : 'passed';
    const waiver = riskWaiver && typeof riskWaiver === 'object' ? riskWaiver : null;
    let waiverRecord = null;
    if (status === 'review' && waiver) {
      const rationale = clean(waiver.rationale, 2000);
      const reviewer = clean(waiver.reviewer || actor, 160);
      const acknowledgedFindingIds = new Set(Array.isArray(waiver.acknowledgedFindingIds) ? waiver.acknowledgedFindingIds.map((item) => clean(item, 120)) : []);
      const gapCodes = [...new Set(reviews.map((item) => item.code))];
      const gapFindingIds = reviews.map((item) => item.findingId);
      if (gapCodes.some((code) => !waivableCodes.has(code))) throw new Error(`存在不可豁免的功能完整性缺口：${gapCodes.filter((code) => !waivableCodes.has(code)).join(', ')}`);
      const unacknowledged = reviews.filter((item) => !acknowledgedFindingIds.has(item.findingId));
      if (rationale.length < 20 || !reviewer || unacknowledged.length) throw new Error(`功能完整性风险豁免无效：必须填写至少 20 字理由，并逐条确认所有缺口证据 ID：${unacknowledged.map((item) => `${item.code}@${item.findingId}`).join(', ')}`);
      status = 'waived';
      waiverRecord = { reviewer, rationale, acknowledgedGaps: gapCodes, acknowledgedFindingIds: gapFindingIds, at: now() };
    }
    const proofBase = {
      id: makeId('proof'), projectId, taskId: task.id, safetyTaskId: task.id,
      candidateCommit, candidateTree: sourceTree, submissionCommit: task.submissionCommit || null,
      targetHead: task.targetHead || null, environment: clean(task.environment || '', 100),
      createdAt: now(), actor: clean(actor, 160), status,
      featureEntries, findings, waiver: waiverRecord,
      integrationVerification: { status: integrationVerification.status || 'unknown', commit: integrationVerification.commit || null, runnerId: integrationVerification.runnerId || null, finishedAt: integrationVerification.finishedAt || null },
      sourceFingerprintDigest: sha(stable(sourceFingerprints)),
      contractSetDigest: sha(stable(featureEntries.map((item) => ({ featureId: item.featureId, contractId: item.contractId, contractVersion: item.contractVersion, contractDigest: item.contractDigest })))),
      evidenceSummary: { impactedFeatures: features.length, passedFeatures: featureEntries.filter((item) => item.status === 'passed').length, reviewFeatures: featureEntries.filter((item) => item.status === 'review').length, blockedFeatures: featureEntries.filter((item) => item.status === 'blocked').length, findings: findings.length }
    };
    proofBase.proofDigest = sha(stable(proofBase));
    const saved = await this.#mutate(projectId, (current) => {
      current.proofs.unshift(proofBase);
      current.proofs = current.proofs.slice(0, 500);
      this.#append(current, 'proof.generated', proofBase.id, { taskId: task.id, candidateCommit, status, proofDigest: proofBase.proofDigest, findings: findings.map((item) => ({ code: item.code, severity: item.severity, featureId: item.featureId || null })) }, actor);
      return proofBase;
    });
    this.broadcast({ type: 'assurance.proof.generated', projectId, taskId: task.id, proof: saved });
    return { status, proof: clone(saved), findings, waivable, gapCodes: [...new Set(reviews.map((item) => item.code))], gapFindingIds: reviews.map((item) => item.findingId), gapFindings: reviews.map((item) => ({ findingId: item.findingId, code: item.code, featureId: item.featureId || null, featureName: item.featureName || null, criterionId: item.criterionId || null, testCaseId: item.testCaseId || null, message: item.message })) };
  }

  async #fingerprintFeature(repoPath, commit, feature) {
    const files = [...new Set((feature.files || []).map((item) => normalizeRelativePath(item)))].slice(0, 300);
    const result = [];
    for (const filePath of files) {
      try {
        const { stdout } = await execFileAsync('git', ['rev-parse', `${commit}:${filePath}`], { cwd: repoPath, timeout: 10_000, maxBuffer: 256 * 1024 });
        const blob = stdout.trim();
        if (/^[a-f0-9]{40,64}$/i.test(blob)) result.push({ filePath, blob });
      } catch { /* deleted or unavailable in candidate tree; omitted and reported if all are missing */ }
    }
    return result;
  }

  async verifyLedger(projectId) {
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      const current = this.records.get(projectId) || this.#empty(projectId);
      // A failed ledger remains locked for the lifetime of this process. Do not
      // allow a later disk rewrite to silently clear the incident state.
      if (current.integrity?.valid === false) return clone(current.integrity);
      let record = current;
      try {
        const parsed = JSON.parse(await fs.readFile(this.#file(projectId), 'utf8'));
        let anchor = null;
        try { anchor = JSON.parse(await fs.readFile(this.#anchorFile(projectId), 'utf8')); }
        catch (anchorError) { if (anchorError.code !== 'ENOENT') throw anchorError; }
        record = { ...current, ...parsed, anchor, contracts: Array.isArray(parsed.contracts) ? parsed.contracts : [], proofs: Array.isArray(parsed.proofs) ? parsed.proofs : [], attestations: Array.isArray(parsed.attestations) ? parsed.attestations : [], ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [] };
      } catch (error) {
        if (error.code !== 'ENOENT' || (current.ledger || []).length > 0) {
          const integrity = { valid: false, checkedAt: now(), reason: `无法从磁盘读取完整性账本或独立锚点：${error.message}` };
          current.integrity = integrity;
          this.records.set(projectId, current);
          return clone(integrity);
        }
      }
      const integrity = this.#verifyLedgerData(record);
      record.integrity = { ...integrity, checkedAt: now() };
      this.records.set(projectId, record);
      // Verification is read-only. Never rewrite an anchor after checking it;
      // doing so could bless an altered state as a new baseline.
      return clone(integrity);
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  async getProof(projectId, proofId, registrySnapshot = null) {
    const record = this.records.get(projectId) || this.#empty(projectId);
    const proof = record.proofs.find((item) => item.id === proofId);
    if (!proof) throw new Error('功能完整性证明不存在');
    const { proofDigest, ...base } = proof;
    const valid = sha(stable(base)) === proofDigest;
    const ledger = this.#verifyLedgerData(record);
    const ledgerEntry = record.ledger.find((item) => item.action === 'proof.generated' && item.subjectId === proof.id && item.data?.proofDigest === proofDigest && item.data?.candidateCommit === proof.candidateCommit);
    const currentContracts = new Map((record.contracts || []).map((item) => [item.featureId, item]));
    const currentFeatures = new Map((registrySnapshot?.features || []).map((item) => [item.id, item]));
    const staleFeatures = [];
    for (const entry of proof.featureEntries || []) {
      const currentContract = currentContracts.get(entry.featureId);
      const currentFeature = currentFeatures.get(entry.featureId);
      if (entry.contractId && (!currentContract || currentContract.status !== 'active' || currentContract.id !== entry.contractId || currentContract.version !== entry.contractVersion || currentContract.digest !== entry.contractDigest)) {
        staleFeatures.push({ featureId: entry.featureId, featureName: entry.featureName, reason: '功能契约已被更新或停用' });
      } else if (!entry.contractId && currentContract?.status === 'active') {
        staleFeatures.push({ featureId: entry.featureId, featureName: entry.featureName, reason: '证明生成时缺少契约，当前已补充契约' });
      }
      if (currentFeature && Number(currentFeature.version || 1) !== Number(entry.featureVersion || 1)) {
        staleFeatures.push({ featureId: entry.featureId, featureName: entry.featureName, reason: '功能档案版本已变化' });
      }
    }
    const current = Boolean(proof.featureEntries?.length) && staleFeatures.length === 0 && proof.featureEntries.every((entry) => currentFeatures.has(entry.featureId));
    return {
      proof: clone(proof),
      verification: {
        proofValid: valid, ledgerValid: ledger.valid, ledgerReason: ledger.reason,
        ledgerLinked: Boolean(ledgerEntry), ledgerSequence: ledgerEntry?.sequence || null,
        currentAgainstRegistry: current, staleFeatures,
        candidateCommit: proof.candidateCommit, proofDigest
      }
    };
  }
}
