import type { AgentTask } from '../types';

export function buildExecutionPlan(task: AgentTask) {
  return {
    goal: task.goal,
    steps: [
      { id: 'understand', name: '理解任务上下文' },
      { id: 'execute', name: '执行工具与模型调用' },
      { id: 'verify', name: '验证输出与完成条件' }
    ]
  };
}
