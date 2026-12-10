/**
 * Lightweight AgentSteward source-level span annotations for Node.js services.
 * Requires @opentelemetry/api in the instrumented application (not in AgentSteward).
 * Call inside an active OTel span; the helper never creates a span on its own.
 */
import { trace } from '@opentelemetry/api';

const safeRelativePath = (value) => {
  const normalized = String(value || '').replaceAll('\\', '/').replace(/^\.\//, '').trim();
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized) || normalized.split('/').includes('..')) {
    throw new Error('AgentSteward code.filepath must be a workspace-relative path without traversal');
  }
  return normalized;
};

export function annotateActiveCodeSpan({
  filePath,
  functionName,
  namespace,
  line,
  featureId,
  testCaseId,
  serviceCommit
} = {}) {
  const span = trace.getActiveSpan();
  if (!span) return false;

  const attributes = {};
  if (filePath) attributes['code.filepath'] = safeRelativePath(filePath);
  if (functionName) attributes['code.function.name'] = String(functionName).slice(0, 300);
  if (namespace) attributes['code.namespace'] = String(namespace).slice(0, 300);
  if (Number.isInteger(Number(line)) && Number(line) > 0) attributes['code.lineno'] = Number(line);
  if (featureId) attributes['agentsteward.feature_id'] = String(featureId).slice(0, 120);
  if (testCaseId) attributes['test.case.id'] = String(testCaseId).slice(0, 120);
  if (serviceCommit) attributes['vcs.revision'] = String(serviceCommit).trim().slice(0, 80);

  span.setAttributes(attributes);
  return true;
}

export async function withCodeEvidence(metadata, operation) {
  if (typeof operation !== 'function') throw new TypeError('operation must be a function');
  annotateActiveCodeSpan(metadata);
  return operation();
}
