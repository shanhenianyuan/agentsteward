import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOtlpTraces, traceTree } from '../telemetry.js';

test('OTLP JSON spans retain trace, parent, agent and file context', () => {
  const spans = normalizeOtlpTraces({
    resourceSpans: [{
      resource: { attributes: [
        { key: 'agentsteward.project_id', value: { stringValue: 'prj_test' } },
        { key: 'agentsteward.agent_id', value: { stringValue: 'agent-1' } }
      ] },
      scopeSpans: [{ spans: [{
        traceId: 'trace-1', spanId: 'span-1', parentSpanId: 'span-parent', name: 'write-file',
        startTimeUnixNano: '1795824000000000000', endTimeUnixNano: '1795824000123000000',
        attributes: [{ key: 'code.filepath', value: { stringValue: 'src/main.ts' } }],
        status: { code: 2, message: 'failed' }
      }] }]
    }]
  });
  assert.equal(spans.length, 1);
  assert.equal(spans[0].projectId, 'prj_test');
  assert.equal(spans[0].agentId, 'agent-1');
  assert.equal(spans[0].parentSpanId, 'span-parent');
  assert.equal(spans[0].filePath, 'src/main.ts');
  assert.equal(spans[0].status, 'failed');
  assert.equal(spans[0].durationMs, 123);
});

test('trace tree assembles parent-child spans and preserves orphan spans', () => {
  const tree = traceTree([
    { spanId: 'child', parentSpanId: 'root', timestamp: '2026-01-01T00:00:01Z' },
    { spanId: 'root', parentSpanId: null, timestamp: '2026-01-01T00:00:00Z' },
    { spanId: 'orphan', parentSpanId: 'missing', timestamp: '2026-01-01T00:00:02Z' }
  ]);
  assert.equal(tree.length, 2);
  assert.equal(tree.find((node) => node.spanId === 'root').children[0].spanId, 'child');
  assert.ok(tree.some((node) => node.spanId === 'orphan'));
});

test('trace lifecycle uses the latest state per span instead of historical start events', async () => {
  const { summarizeTraceEvents } = await import('../telemetry.js');
  const traces = summarizeTraceEvents([
    { id: 'done', type: 'trace.span', traceId: 'trace-life', spanId: 'span-1', status: 'completed', timestamp: '2026-11-28T10:00:00.000Z', receivedAt: '2026-11-28T10:00:02.000Z', durationMs: 1400, agentId: 'coder' },
    { id: 'start', type: 'agent.span.start', traceId: 'trace-life', spanId: 'span-1', status: 'running', timestamp: '2026-11-28T10:00:00.000Z', receivedAt: '2026-11-28T10:00:00.000Z', agentId: 'coder' }
  ]);
  assert.equal(traces.length, 1);
  assert.equal(traces[0].status, 'completed');
  assert.equal(traces[0].spanCount, 1);
  assert.equal(traces[0].durationMs, 1400);
});

test('trace lifecycle remains running when latest span has no terminal event', async () => {
  const { summarizeTraceEvents } = await import('../telemetry.js');
  const traces = summarizeTraceEvents([
    { id: 'start', type: 'agent.span.start', traceId: 'trace-active', spanId: 'span-1', status: 'running', timestamp: '2026-11-28T10:00:00.000Z', agentId: 'coder' }
  ]);
  assert.equal(traces[0].status, 'running');
});


test('trace last activity reflects ingest time when spans preserve their original start timestamp', async () => {
  const { summarizeTraceEvents } = await import('../telemetry.js');
  const traces = summarizeTraceEvents([
    { id: 'span-done', type: 'trace.span', traceId: 'trace-received', spanId: 'span-1', status: 'completed', timestamp: '2026-11-28T10:00:00.000Z', receivedAt: '2026-11-28T10:00:03.000Z', durationMs: 3000 }
  ]);
  assert.equal(traces[0].lastActivityAt, '2026-11-28T10:00:03.000Z');
});


test('OTLP service name is not falsely treated as a unique Agent identity', () => {
  const spans = normalizeOtlpTraces({
    resourceSpans: [{
      resource: { attributes: [
        { key: 'agentsteward.project_id', value: { stringValue: 'prj_test' } },
        { key: 'service.name', value: { stringValue: 'worker-service' } }
      ] },
      scopeSpans: [{ spans: [{ traceId: 'trace-service', spanId: 'span-service', name: 'database.query' }] }]
    }]
  });
  assert.equal(spans[0].agentId, null);
  assert.equal(spans[0].agentName, 'worker-service');
});


test('OTLP source symbol, feature, test and service resource attributes are preserved', () => {
  const spans = normalizeOtlpTraces({
    resourceSpans: [{
      resource: { attributes: [
        { key: 'agentsteward.project_id', value: { stringValue: 'prj_attrs' } },
        { key: 'service.name', value: { stringValue: 'billing-api' } },
        { key: 'service.version', value: { stringValue: '3.4.1' } },
        { key: 'deployment.environment.name', value: { stringValue: 'staging' } },
        { key: 'vcs.revision', value: { stringValue: 'abcdef1234567890' } }
      ] },
      scopeSpans: [{ spans: [{
        traceId: 'trace-code-attrs', spanId: 'span-code-attrs', name: 'InvoiceService.create',
        attributes: [
          { key: 'code.filepath', value: { stringValue: 'src/invoice/service.ts' } },
          { key: 'code.function.name', value: { stringValue: 'create' } },
          { key: 'code.namespace', value: { stringValue: 'InvoiceService' } },
          { key: 'code.lineno', value: { intValue: 42 } },
          { key: 'agentsteward.feature_id', value: { stringValue: 'feat_invoice' } },
          { key: 'test.case.id', value: { stringValue: 'tc_invoice_create' } }
        ]
      }] }]
    }]
  });
  assert.equal(spans[0].codeFilePath, 'src/invoice/service.ts');
  assert.equal(spans[0].codeFunctionName, 'create');
  assert.equal(spans[0].codeNamespace, 'InvoiceService');
  assert.equal(spans[0].codeLine, 42);
  assert.equal(spans[0].featureId, 'feat_invoice');
  assert.equal(spans[0].testCaseId, 'tc_invoice_create');
  assert.equal(spans[0].serviceVersion, '3.4.1');
  assert.equal(spans[0].environment, 'staging');
  assert.equal(spans[0].serviceCommit, 'abcdef1234567890');
});


test('OTLP event snapshot strips absolute host paths and non-allowlisted attributes while preserving in-memory mapping path', () => {
  const spans = normalizeOtlpTraces({
    resourceSpans: [{
      resource: { attributes: [
        { key: 'agentsteward.project_id', value: { stringValue: 'prj_privacy' } },
        { key: 'service.version', value: { stringValue: '1.2.3' } }
      ] },
      scopeSpans: [{ spans: [{
        traceId: 'trace-privacy', spanId: 'span-privacy', name: 'privatePathCheck',
        attributes: [
          { key: 'code.filepath', value: { stringValue: '/home/alice/private/project/src/auth.ts' } },
          { key: 'code.function.name', value: { stringValue: 'authenticate' } },
          { key: 'authorization', value: { stringValue: 'Bearer secret-token' } },
          { key: 'db.statement', value: { stringValue: 'select * from private_table' } }
        ]
      }] }]
    }]
  });
  assert.equal(spans[0].codeFilePath, '/home/alice/private/project/src/auth.ts');
  assert.equal(spans[0].filePath, 'auth.ts');
  assert.equal(spans[0].attributes['code.function.name'], 'authenticate');
  assert.equal('code.filepath' in spans[0].attributes, false);
  assert.equal('authorization' in spans[0].attributes, false);
  assert.equal('db.statement' in spans[0].attributes, false);
});
