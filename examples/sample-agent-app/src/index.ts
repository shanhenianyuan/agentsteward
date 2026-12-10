import { AgentOrchestrator } from './services/orchestrator';
import { ToolRegistry } from './services/toolRegistry';
import { createTaskRouter } from './api/taskRouter';

const tools = new ToolRegistry();
const orchestrator = new AgentOrchestrator({ tools });

export const app = createTaskRouter(orchestrator);
