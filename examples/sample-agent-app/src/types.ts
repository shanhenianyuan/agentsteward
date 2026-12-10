export interface AgentTask {
  id: string;
  goal: string;
  acceptanceCriteria?: string[];
}

export interface AgentResult {
  taskId: string;
  status: 'completed' | 'failed';
  steps: Array<{ id: string; name: string }>;
}
