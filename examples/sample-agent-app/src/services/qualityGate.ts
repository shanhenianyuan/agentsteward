import type { AgentResult } from '../types';

export async function runQualityGate(result: AgentResult) {
  const failed = result.steps.some((step) => !step.id || !step.name);
  if (failed) throw new Error('Execution plan contains an incomplete step');
  return { accepted: true, checkedAt: new Date().toISOString() };
}
