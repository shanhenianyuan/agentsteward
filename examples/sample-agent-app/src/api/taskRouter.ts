import type { AgentOrchestrator } from '../services/orchestrator';
import type { AgentTask } from '../types';

export function createTaskRouter(orchestrator: AgentOrchestrator) {
  return {
    async submit(task: AgentTask) {
      if (!task.goal?.trim()) throw new Error('Task goal is required');
      return orchestrator.execute(task);
    }
  };
}
