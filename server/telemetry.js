function attributesToObject(attributes = []) {
  const output = {};
  for (const item of attributes || []) {
    if (!item?.key) continue;
    const value = item.value || {};
    output[item.key] = value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? value;
  }
  return output;
}


const SAFE_TRACE_ATTRIBUTE_KEYS = new Set([
  'code.function.name', 'code.function', 'code.namespace', 'code.lineno', 'code.line',
  'agentsteward.feature_id', 'test.case.id', 'agentsteward.test_case_id',
  'service.version', 'vcs.revision', 'deployment.revision', 'service.commit', 'deployment.environment.name', 'deployment.environment',
  'agentsteward.action', 'agentsteward.phase', 'agentsteward.agent_id', 'agent.id',
  'agentsteward.agent_name', 'agent.name', 'agentsteward.agent_role', 'agent.role',
  'agentsteward.team_id', 'agentsteward.task_id', 'task.id', 'agentsteward.run_id', 'run.id',
  'agentsteward.tool_name', 'tool.name', 'agentsteward.outcome', 'app.outcome'
]);

function safeAttributeSnapshot(attributes = {}) {
  const safe = {};
  for (const [key, rawValue] of Object.entries(attributes || {})) {
    if (!SAFE_TRACE_ATTRIBUTE_KEYS.has(key)) continue;
    if (rawValue === null || rawValue === undefined || typeof rawValue === 'object') continue;
    safe[key] = typeof rawValue === 'string' ? rawValue.slice(0, 500) : rawValue;
  }
  return safe;
}

function safeEventFilePath(rawPath) {
  const raw = String(rawPath || '').trim();
  if (!raw) return null;
  const normalized = raw.replaceAll('\\', '/').replace(/^file:\/\//i, '');
  const absolute = normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized) || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(normalized);
  const unsafeRelative = normalized.split('/').includes('..');
  if (absolute || unsafeRelative) return normalized.split('/').filter(Boolean).at(-1)?.slice(0, 240) || null;
  return normalized.replace(/^\.\//, '').slice(0, 1000) || null;
}

function nanosToIso(value) {
  if (!value) return new Date().toISOString();
  try {
    const millis = Number(BigInt(String(value)) / 1_000_000n);
    return Number.isFinite(millis) ? new Date(millis).toISOString() : new Date().toISOString();
  } catch { return new Date().toISOString(); }
}

/** Convert OTLP/HTTP JSON ExportTraceServiceRequest into AgentSteward spans. */
export function normalizeOtlpTraces(payload, fallbackProjectId = '') {
  const output = [];
  for (const resourceSpan of payload?.resourceSpans || []) {
    const resource = attributesToObject(resourceSpan.resource?.attributes);
    const projectId = String(resource['agentsteward.project_id'] || resource['project.id'] || fallbackProjectId || '');
    const serviceName = resource['service.name'] || resource['service_name'] || 'otel-service';
    const agentId = resource['agentsteward.agent_id'] || resource['agent.id'] || null;
    const agentName = resource['agentsteward.agent_name'] || resource['agent.name'] || serviceName;
    const teamId = resource['agentsteward.team_id'] || resource['agent.team_id'] || null;
    for (const scopeSpan of resourceSpan.scopeSpans || resourceSpan.instrumentationLibrarySpans || []) {
      for (const span of scopeSpan.spans || []) {
        const attributes = attributesToObject(span.attributes);
        const startTime = nanosToIso(span.startTimeUnixNano);
        const endTime = nanosToIso(span.endTimeUnixNano);
        const durationMs = Math.max(0, new Date(endTime).getTime() - new Date(startTime).getTime());
        const statusCode = span.status?.code;
        const rawCodeFilePath = attributes['code.filepath'] || attributes['file.path'] || resource['code.filepath'] || null;
        output.push({
          projectId: String(attributes['agentsteward.project_id'] || attributes['project.id'] || projectId),
          type: 'trace.span', source: 'otel',
          traceId: span.traceId || null, spanId: span.spanId || null,
          parentSpanId: span.parentSpanId || null,
          agentId: attributes['agentsteward.agent_id'] || attributes['agent.id'] || agentId,
          agentName: attributes['agentsteward.agent_name'] || attributes['agent.name'] || agentName,
          agentRole: attributes['agentsteward.agent_role'] || attributes['agent.role'] || null,
          teamId: attributes['agentsteward.team_id'] || teamId,
          taskId: attributes['agentsteward.task_id'] || attributes['task.id'] || null,
          runId: attributes['agentsteward.run_id'] || attributes['run.id'] || null,
          toolName: attributes['agentsteward.tool_name'] || attributes['tool.name'] || null,
          task: attributes['agentsteward.task'] || attributes['task.name'] || span.name,
          // Keep the raw path only in the in-memory mapping field. The event-store
          // filePath is a repository-relative path or a basename, never a host path.
          filePath: safeEventFilePath(rawCodeFilePath),
          codeFilePath: rawCodeFilePath,
          codeFunctionName: attributes['code.function.name'] || attributes['code.function'] || resource['code.function.name'] || null,
          codeNamespace: attributes['code.namespace'] || resource['code.namespace'] || null,
          codeLine: attributes['code.lineno'] || attributes['code.line'] || resource['code.lineno'] || null,
          featureId: attributes['agentsteward.feature_id'] || null,
          testCaseId: attributes['test.case.id'] || attributes['agentsteward.test_case_id'] || null,
          serviceName: String(serviceName || '').slice(0, 160),
          serviceVersion: attributes['service.version'] || resource['service.version'] || null,
          serviceCommit: attributes['vcs.revision'] || attributes['deployment.revision'] || attributes['service.commit'] || resource['vcs.revision'] || resource['deployment.revision'] || resource['service.commit'] || null,
          environment: attributes['deployment.environment.name'] || attributes['deployment.environment'] || resource['deployment.environment.name'] || resource['deployment.environment'] || null,
          action: attributes['agentsteward.action'] || '执行',
          phase: attributes['agentsteward.phase'] || 'execution',
          status: statusCode === 2 ? 'failed' : 'completed',
          businessOutcome: ['success', 'failure'].includes(attributes['agentsteward.outcome'] || attributes['app.outcome']) ? (attributes['agentsteward.outcome'] || attributes['app.outcome']) : 'unknown',
          timestamp: startTime, durationMs,
          summary: span.name || 'OpenTelemetry span',
          description: span.status?.message || '',
          attributes: safeAttributeSnapshot(attributes),
          metrics: {
            durationMs,
            statusCode: statusCode ?? 0,
            spanKind: span.kind ?? 0
          }
        });
      }
    }
  }
  return output.filter((span) => span.projectId && span.traceId && span.spanId);
}

export function traceTree(spans = []) {
  const byId = new Map();
  for (const span of spans) {
    if (!span?.spanId) continue;
    const existing = byId.get(span.spanId);
    if (!existing || new Date(span.timestamp) >= new Date(existing.timestamp)) byId.set(span.spanId, { ...span, children: [] });
  }
  const roots = [];
  for (const span of byId.values()) {
    const parent = span.parentSpanId ? byId.get(span.parentSpanId) : null;
    if (parent && parent.spanId !== span.spanId) parent.children.push(span);
    else roots.push(span);
  }
  const seen = new Set();
  const sort = (nodes) => nodes.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)).forEach((node) => {
    if (seen.has(node.spanId)) return;
    seen.add(node.spanId);
    sort(node.children);
  });
  sort(roots);
  // Malformed cyclic parent references must not make spans disappear.
  for (const span of byId.values()) if (!seen.has(span.spanId)) roots.push({ ...span, parentSpanId: null, children: [] });
  return roots;
}


/** Summarize trace lifecycles using the latest state per span/task, not every historical event. */
export function summarizeTraceEvents(events = [], { limit = 12, eventLimit = 30 } = {}) {
  const grouped = new Map();
  for (const event of events) {
    if (!event?.traceId) continue;
    if (!grouped.has(event.traceId)) grouped.set(event.traceId, []);
    grouped.get(event.traceId).push(event);
  }

  return [...grouped.entries()].map(([traceId, items]) => {
    const ordered = [...items].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const spans = ordered.filter((item) => item.type === 'trace.span' && item.spanId);
    const latestUnits = new Map();
    for (const item of ordered) {
      const unitKey = item.spanId
        ? `span:${item.spanId}`
        : item.taskId
          ? `task:${item.agentId || 'unknown'}:${item.taskId}`
          : `event:${item.id}`;
      const previous = latestUnits.get(unitKey);
      const itemObservedAt = Date.parse(item.receivedAt || item.timestamp) || 0;
      const previousObservedAt = previous ? (Date.parse(previous.receivedAt || previous.timestamp) || 0) : -1;
      if (!previous || itemObservedAt >= previousObservedAt) latestUnits.set(unitKey, item);
    }
    const unitStates = [...latestUnits.values()];
    const failed = unitStates.some((item) => ['failed', 'error'].includes(item.status));
    const running = unitStates.some((item) => ['running', 'working', 'active'].includes(item.status));
    const start = Date.parse(ordered[0]?.timestamp || Date.now());
    const end = Math.max(start, ...ordered.map((item) => Date.parse(item.timestamp) || start));
    const lastObservedEvent = [...items].sort((a, b) => (Date.parse(a.receivedAt || a.timestamp) || 0) - (Date.parse(b.receivedAt || b.timestamp) || 0)).at(-1);
    const agentIds = [...new Set(ordered.map((item) => item.agentId).filter(Boolean))];
    return {
      traceId,
      taskId: ordered.find((item) => item.taskId)?.taskId || null,
      task: ordered.find((item) => item.task)?.task || ordered[0]?.summary || '未命名任务',
      status: failed ? 'failed' : running ? 'running' : 'completed',
      agents: agentIds,
      agentCount: agentIds.length,
      eventCount: items.length,
      spanCount: spans.length,
      durationMs: Math.max(0, ...ordered.map((item) => Number(item.durationMs || 0)), end - start),
      startedAt: ordered[0]?.timestamp,
      lastActivityAt: lastObservedEvent?.receivedAt || ordered[ordered.length - 1]?.timestamp,
      tree: traceTree(spans),
      events: ordered.slice(-eventLimit).reverse()
    };
  }).sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt)).slice(0, limit);
}
