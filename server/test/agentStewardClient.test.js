import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentStewardClient } from '../../examples/agent-hook/agentStewardClient.mjs';

test('AgentSteward SDK propagates trace and parent context across child agents and spans', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ accepted: true }) };
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const client = new AgentStewardClient({
    baseUrl: 'http://localhost:4174', token: 'test-token', projectId: 'prj_test',
    agentId: 'orchestrator', agentName: 'Orchestrator', traceId: 'trace-1'
  });
  await client.withSpan('delegate', async (spanContext) => {
    const coder = spanContext.child({ agentId: 'coder-1', agentName: 'Coder' });
    await coder.report({ taskId: 'task-1', summary: 'working' });
  });

  assert.equal(requests.length, 3);
  assert.equal(requests[0].type, 'agent.span.start');
  assert.equal(requests[2].type, 'trace.span');
  assert.equal(requests[0].spanId, requests[2].spanId);
  assert.equal(requests[1].traceId, 'trace-1');
  assert.equal(requests[1].parentAgentId, 'orchestrator');
  assert.equal(requests[1].parentSpanId, requests[0].spanId);
  assert.equal(requests[0].parentAgentId, undefined);
});

test('AgentSteward SDK defaults to fail-open when observability endpoint is unavailable', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('connection refused'); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const client = new AgentStewardClient({
    baseUrl: 'http://localhost:4174', token: 'test-token', projectId: 'prj_test', agentId: 'coder-1'
  });
  let operationRan = false;
  await client.withSpan('do-work', async () => { operationRan = true; return 'ok'; });
  assert.equal(operationRan, true);
});


test('AgentSteward SDK always releases an exclusive file lease after a bounded write', async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    if (String(url).endsWith('/api/safety/guard/check')) {
      return { ok: true, json: async () => ({ allowed: true, writeLease: { token: 'lease-token', expiresAt: new Date(Date.now() + 60000).toISOString() } }) };
    }
    if (String(url).endsWith('/api/safety/guard/release')) return { ok: true, json: async () => ({ released: true }) };
    throw new Error(`Unexpected endpoint: ${url}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const client = new AgentStewardClient({
    baseUrl: 'http://localhost:4174', token: 'test-token', projectId: 'prj_test', agentId: 'coder-1', taskId: 'task-1'
  });
  const result = await client.withWriteLease({ filePath: 'src/feature/a.js' }, async ({ writeLease }) => {
    assert.equal(writeLease.token, 'lease-token');
    return 'written';
  });
  assert.equal(result, 'written');
  assert.deepEqual(calls.map((call) => call.url.split('/').slice(-3).join('/')), ['safety/guard/check', 'safety/guard/release']);
  assert.equal(calls[1].body.leaseToken, 'lease-token');
});

test('AgentSteward SDK releases the file lease even when the actual write throws', async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    if (String(url).endsWith('/api/safety/guard/check')) return { ok: true, json: async () => ({ allowed: true, writeLease: { token: 'lease-token' } }) };
    return { ok: true, json: async () => ({ released: true }) };
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const client = new AgentStewardClient({ baseUrl: 'http://localhost:4174', token: 'test-token', projectId: 'prj_test', agentId: 'coder-1' });
  await assert.rejects(() => client.withWriteLease({ taskId: 'task-1', filePath: 'src/feature/a.js' }, async () => { throw new Error('write failed'); }), /write failed/);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].endsWith('/api/safety/guard/release'));
});

test('Agent task intake and plan lookup use the dedicated authenticated task API', async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/agent/tasks/intake')) {
      return { ok: true, json: async () => ({ accepted: true, task: { id: 'plan-1' } }) };
    }
    if (String(url).includes('/api/agent/tasks?projectId=')) {
      return { ok: true, json: async () => ({ tasks: [{ id: 'plan-1', status: 'plan_review' }] }) };
    }
    throw new Error(`Unexpected endpoint: ${url}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const client = new AgentStewardClient({
    baseUrl: 'http://localhost:4174', token: 'agent-secret', projectId: 'prj_test', agentId: 'coder-1'
  });
  const intake = await client.receiveTask({ description: 'Add a settings page', acceptanceCriteria: 'Existing settings API remains compatible' });
  assert.equal(intake.task.id, 'plan-1');
  const plan = await client.getTaskPlan('plan-1');
  assert.equal(plan.status, 'plan_review');
  assert.match(calls[0].url, /\/api\/agent\/tasks\/intake$/);
  assert.match(calls[1].url, /\/api\/agent\/tasks\?projectId=/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer agent-secret');
});
