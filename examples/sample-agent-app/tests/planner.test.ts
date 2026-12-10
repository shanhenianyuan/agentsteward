import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildExecutionPlan } from '../src/services/planner';

test('planner creates an execution plan for a task', () => {
  const plan = buildExecutionPlan({ id: 'task-1', goal: 'summarize repository' });
  assert.equal(plan.goal, 'summarize repository');
  assert.equal(plan.steps.length, 3);
});
