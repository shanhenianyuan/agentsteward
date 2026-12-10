import { randomUUID } from 'node:crypto';

/**
 * Minimal framework-neutral AgentSteward client. No third-party dependency.
 * Inject one instance in your Agent runtime and propagate its context to children.
 */
export class AgentStewardClient {
  constructor({
    baseUrl,
    token,
    projectId,
    agentId,
    agentName,
    agentRole = 'coder',
    teamId,
    parentAgentId,
    taskId = null,
    planningTaskId = null,
    worktreePath = null,
    traceId = randomUUID(),
    parentSpanId = null,
    timeoutMs = 5000,
    failOpen = true
  }) {
    if (!baseUrl || !token || !projectId || !agentId) {
      throw new Error('baseUrl, token, projectId and agentId are required');
    }
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.failOpen = failOpen;
    this.context = {
      projectId, agentId, agentName, agentRole, teamId, parentAgentId, taskId, planningTaskId, worktreePath,
      traceId, parentSpanId
    };
  }

  child(overrides = {}) {
    return new AgentStewardClient({
      baseUrl: this.baseUrl,
      token: this.token,
      timeoutMs: this.timeoutMs,
      failOpen: this.failOpen,
      ...this.context,
      ...overrides,
      parentAgentId: overrides.parentAgentId ?? this.context.agentId,
      traceId: overrides.traceId ?? this.context.traceId
    });
  }

  async send(path, payload, { keepalive = false, failClosed = false } = {}) {
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`
        },
        body: JSON.stringify({ ...this.context, ...payload }),
        signal: AbortSignal.timeout(this.timeoutMs),
        keepalive
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 300);
        if (this.failOpen && !failClosed) return { accepted: false, dropped: true, status: response.status, error: detail };
        throw new Error(`AgentSteward request failed: ${response.status} ${detail}`);
      }
      return response.json();
    } catch (error) {
      if (this.failOpen && !failClosed) return { accepted: false, dropped: true, error: error?.message || String(error) };
      throw error;
    }
  }


  /**
   * Task intake must happen before any code write. The platform returns a plan that
   * requires human approval before it issues an isolated writable worktree.
   */
  receiveTask({ description, acceptanceCriteria, externalTaskId, agentIds, verificationCommand } = {}) {
    return this.send('/api/agent/tasks/intake', {
      description, acceptanceCriteria, externalTaskId,
      agentIds: agentIds || [this.context.agentId], verificationCommand
    }, { failClosed: true });
  }

  async getTaskPlan(planningTaskId = this.context.planningTaskId) {
    if (!planningTaskId) throw new Error('planningTaskId is required');
    const response = await fetch(`${this.baseUrl}/api/agent/tasks?projectId=${encodeURIComponent(this.context.projectId)}`, {
      headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (!response.ok) throw new Error(`AgentSteward task plan query failed: ${response.status}`);
    const data = await response.json();
    const task = (data.tasks || []).find((item) => item.id === planningTaskId || item.externalTaskId === planningTaskId);
    if (!task) throw new Error('Task plan not found');
    return task;
  }

  reportTaskProgress({ planningTaskId = this.context.planningTaskId, ...progress } = {}) {
    if (!planningTaskId) throw new Error('planningTaskId is required');
    return this.send(`/api/agent/tasks/${encodeURIComponent(planningTaskId)}/progress`, progress, { failClosed: true });
  }

  completePlannedTask(planningTaskId = this.context.planningTaskId) {
    if (!planningTaskId) throw new Error('planningTaskId is required');
    return this.send(`/api/agent/tasks/${encodeURIComponent(planningTaskId)}/complete`, {}, { failClosed: true });
  }

  bindApprovedTask({ safetyTaskId, planningTaskId = this.context.planningTaskId, worktreePath } = {}) {
    if (!safetyTaskId || !worktreePath) throw new Error('approved safetyTaskId and worktreePath are required');
    this.context.taskId = safetyTaskId;
    this.context.planningTaskId = planningTaskId;
    this.context.worktreePath = worktreePath;
    return this;
  }

  report(payload) {
    return this.send('/api/agent/events', payload);
  }

  /**
   * Mandatory pre-write guard. Unlike telemetry methods, this check always fails closed:
   * a missing/unreachable policy service must not silently authorize an agent write.
   * Call this immediately before every file write, patch application, shell edit, or code tool.
 * Also poll getSafetyAlerts() in the Agent orchestration loop and stop on shouldPause.
   */
  async assertWriteAllowed({ taskId = this.context.taskId, filePath }) {
    if (!taskId || !filePath) throw new Error('安全写入检查必须提供 taskId 和 filePath');
    const response = await fetch(`${this.baseUrl}/api/safety/guard/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ ...this.context, taskId, filePath }),
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.allowed) {
      const error = new Error(`${result.reason || `AgentSteward write denied (${response.status})`}. ${result.instruction || 'Stop all write operations and ask the orchestrator for review.'}`);
      error.name = 'AgentStewardSafetyError'; error.code = 'AGENTSTEWARD_WRITE_BLOCKED';
      error.severity = result.alerts?.some((item) => item.severity === 'critical') ? 'critical' : 'high';
      error.alerts = result.alerts || [];
      throw error;
    }
    return result;
  }

  /**
   * Acquire a per-file exclusive lease, run one bounded write operation, then release it.
   * The callback must perform only the named file's write/patch operation. Re-run the guard
   * before every additional file or destructive shell edit. Leases expire after 60 seconds.
   */
  async withWriteLease({ taskId = this.context.taskId, filePath }, operation) {
    if (typeof operation !== 'function') throw new TypeError('withWriteLease requires an operation callback');
    const guard = await this.assertWriteAllowed({ taskId, filePath });
    const leaseToken = guard.writeLease?.token;
    if (!leaseToken) throw new Error('AgentSteward did not issue a write lease; refuse to execute the write');
    let operationFailed = false;
    try {
      return await operation({ writeLease: guard.writeLease, guard });
    } catch (error) {
      operationFailed = true;
      throw error;
    } finally {
      try {
        await this.releaseWriteLease({ taskId, filePath, leaseToken });
      } catch (releaseError) {
        if (!operationFailed) throw releaseError;
      }
    }
  }

  async releaseWriteLease({ taskId = this.context.taskId, filePath, leaseToken }) {
    if (!taskId || !filePath || !leaseToken) throw new Error('释放文件租约必须提供 taskId、filePath 和 leaseToken');
    const response = await fetch(`${this.baseUrl}/api/safety/guard/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ ...this.context, taskId, filePath, leaseToken }),
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `AgentSteward write lease release failed (${response.status})`);
    return result;
  }

  async getSafetyAlerts({ taskId = this.context.taskId } = {}) {
    const query = new URLSearchParams({ projectId: this.context.projectId, agentId: this.context.agentId });
    if (taskId) query.set('taskId', taskId);
    const response = await fetch(`${this.baseUrl}/api/safety/agent/alerts?${query}`, {
      headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (!response.ok) throw new Error(`AgentSteward safety alert query failed: ${response.status}`);
    return response.json();
  }

  heartbeat(payload = {}) {
    return this.send('/api/agent/heartbeat', payload);
  }

  reportTestResult(result) {
    return this.send('/api/quality/results', result);
  }

  reportSarif(sarif) {
    return this.send('/api/quality/sarif', { sarif });
  }

  /**
   * Emit one completed span with a stable trace/span relationship.
   * Call child() before delegation so every sub-agent shares the same traceId.
   */
  async withSpan(name, operation, { attributes = {}, filePath = null, task = null, phase = 'execution' } = {}) {
    const spanId = randomUUID().replaceAll('-', '').slice(0, 16);
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    const spanContext = new AgentStewardClient({
      baseUrl: this.baseUrl, token: this.token, timeoutMs: this.timeoutMs, failOpen: this.failOpen,
      ...this.context, parentAgentId: this.context.parentAgentId, parentSpanId: spanId
    });
    await this.report({
      type: 'agent.span.start', traceId: this.context.traceId,
      spanId, parentSpanId: this.context.parentSpanId,
      action: '开始执行', phase, status: 'running', toolName: name,
      task, filePath, summary: `${name} started`, attributes
    });
    try {
      const result = await operation(spanContext);
      await this.report({
        type: 'trace.span', traceId: this.context.traceId,
        spanId, parentSpanId: this.context.parentSpanId,
        action: '执行完成', phase, status: 'completed', toolName: name,
        task, filePath, timestamp: startedAt, durationMs: Date.now() - startedMs,
        summary: `${name} completed`, attributes
      });
      return result;
    } catch (error) {
      await this.report({
        type: 'trace.span', traceId: this.context.traceId,
        spanId, parentSpanId: this.context.parentSpanId,
        action: '执行失败', phase, status: 'failed', toolName: name,
        task, filePath, timestamp: startedAt, durationMs: Date.now() - startedMs,
        summary: `${name} failed`, description: error?.message || String(error), attributes
      }).catch(() => {});
      throw error;
    }
  }
}

// Example: parent orchestrator passes child context to its delegated agent.
// const monitor = new AgentStewardClient({
//   baseUrl: process.env.AGENTSTEWARD_URL,
//   token: process.env.AGENT_OBSERVABILITY_TOKEN,
//   projectId: process.env.AGENTSTEWARD_PROJECT_ID,
//   agentId: 'orchestrator-01',
//   agentName: '研发编排器',
//   agentRole: 'planner',
//   teamId: 'delivery-swarm'
// });
// await monitor.withSpan('implement-feature', async (context) => {
//   const coder = context.child({ agentId: 'coder-01', agentName: '编码智能体', agentRole: 'coder' });
//   // Wrap each atomic file write/patch: preflight + exclusive file lease + guaranteed release.
//   await coder.withWriteLease({ taskId: 'run-001', filePath: 'src/features/auth/service.ts' }, async ({ writeLease }) => {
//     await actualAgentFileTool.write('src/features/auth/service.ts', patch);
//     await coder.report({
//       taskId: 'run-001', task: '实现鉴权改造', action: '修改',
//       phase: 'implementation', status: 'running', filePath: 'src/features/auth/service.ts',
//       summary: `已修改鉴权服务；租约到期时间 ${writeLease.expiresAt}`
//     });
//   });
//   // Delegate to the actual Agent framework here.
// });
