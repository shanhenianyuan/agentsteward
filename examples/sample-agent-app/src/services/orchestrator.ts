import type { AgentTask, AgentResult } from '../types';
import { buildExecutionPlan } from './planner';
import { runQualityGate } from './qualityGate';

export class AgentOrchestrator {
  constructor(private readonly dependencies: { tools: unknown }) {}

  async execute(task: AgentTask): Promise<AgentResult> {
    const plan = buildExecutionPlan(task);
    const result = { taskId: task.id, status: 'completed' as const, steps: plan.steps };
    await runQualityGate(result);
    return result;
  }
}
