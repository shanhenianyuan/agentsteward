import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLiveCodeChange } from '../liveChangeMonitor.js';

const filePath = 'src/service.js';
const source = [
  'export function stable(value) {',
  '  return value + 1;',
  '}',
  '',
  'export function legacyLookup(id) {',
  '  return cache[id];',
  '}'
].join('\n');

const changedStable = [
  'export function stable(value) {',
  '  return value + 2;',
  '}',
  '',
  'export function legacyLookup(id) {',
  '  return cache[id];',
  '}'
].join('\n');

test('approved function body change is matched to the approved code block', () => {
  const result = analyzeLiveCodeChange({
    filePath, beforeContent: source, afterContent: changedStable,
    changePlan: [{ filePath, changeType: 'modify', blocks: [{ name: 'stable', type: 'function', operation: 'modify' }] }]
  });
  assert.equal(result.counts.modifiedSymbols, 1);
  assert.equal(result.symbolChanges[0].planned, true);
  assert.equal(result.symbolChanges[0].blockPlanStatus, 'approved');
  assert.equal(result.blocking, false);
});

test('unplanned exported function deletion is critical and blocking', () => {
  const after = source.split('\n').slice(0, 3).join('\n');
  const result = analyzeLiveCodeChange({ filePath, beforeContent: source, afterContent: after });
  assert.equal(result.counts.removedExports, 1);
  assert.equal(result.severity, 'critical');
  assert.equal(result.blocking, true);
});

test('explicitly planned internal function removal is not mistaken for accidental deletion', () => {
  const before = 'function internalHelper() { return true; }\nexport function legacyLookup(id) { return cache[id]; }';
  const after = 'export function legacyLookup(id) { return cache[id]; }';
  const result = analyzeLiveCodeChange({
    filePath, beforeContent: before, afterContent: after,
    changePlan: [{ filePath, changeType: 'modify', blocks: [{ name: 'internalHelper', type: 'function', operation: 'remove' }] }]
  });
  assert.equal(result.counts.removedSymbols, 1);
  assert.equal(result.symbolChanges[0].planned, true);
  assert.equal(result.blocking, false);
});

test('candidate review block is distinguished from an explicit approval', () => {
  const result = analyzeLiveCodeChange({
    filePath, beforeContent: source, afterContent: changedStable,
    changePlan: [{ filePath, changeType: 'modify', blocks: [{ name: 'stable', type: 'function', operation: 'review' }] }]
  });
  assert.equal(result.counts.reviewSymbols, 1);
  assert.equal(result.symbolChanges[0].blockPlanStatus, 'candidate-review');
  assert.equal(result.severity, 'medium');
  assert.equal(result.blocking, false);
});

test('unplanned exported signature change is high risk and blocks the task', () => {
  const after = source.replace('function stable(value)', 'function stable(value, mode)');
  const result = analyzeLiveCodeChange({ filePath, beforeContent: source, afterContent: after });
  assert.equal(result.severity, 'high');
  assert.equal(result.blocking, true);
});

test('deleting an entire unplanned source file is critical', () => {
  const result = analyzeLiveCodeChange({ filePath, beforeContent: source, afterContent: '', action: '删除' });
  assert.equal(result.fileStatus, 'deleted');
  assert.equal(result.severity, 'critical');
  assert.equal(result.blocking, true);
});

test('missing baseline does not fabricate deleted symbols or line deltas', () => {
  const result = analyzeLiveCodeChange({ filePath, beforeContent: '', afterContent: '', action: '删除', baselineAvailable: false });
  assert.equal(result.fileStatus, 'deleted-baseline-unavailable');
  assert.equal(result.lineDelta, null);
  assert.equal(result.counts.removedSymbols, 0);
  assert.equal(result.blocking, false);
});

test('source Diff preview redacts common API key values', () => {
  const before = 'export const token = "old";';
  const after = 'export const token = "sk-live-secret-value-1234567890";';
  const result = analyzeLiveCodeChange({ filePath: 'src/token.js', beforeContent: before, afterContent: after });
  const preview = result.diffPreview.map((item) => item.text).join('\n');
  assert.match(preview, /REDACTED/);
  assert.equal(preview.includes('sk-live-secret-value-1234567890'), false);
});

test('Go exported function declarations are available to heuristic symbol monitoring', () => {
  const before = 'package service\n\nfunc GetRecord(id string) string {\n  return id\n}\n';
  const result = analyzeLiveCodeChange({ filePath: 'service/records.go', beforeContent: before, afterContent: '', action: '修改' });
  assert.equal(result.counts.removedExports, 1);
  assert.equal(result.severity, 'critical');
  assert.equal(result.blocking, true);
});


test('planned public export deletion still blocks pending caller compatibility review', () => {
  const after = source.split('\n').slice(0, 3).join('\n');
  const result = analyzeLiveCodeChange({
    filePath, beforeContent: source, afterContent: after,
    changePlan: [{ filePath, changeType: 'modify', blocks: [{ name: 'legacyLookup', type: 'function', operation: 'remove' }] }]
  });
  assert.equal(result.counts.plannedRemovedExports, 1);
  assert.equal(result.severity, 'high');
  assert.equal(result.blocking, true);
});

test('public signature changes block even when the code block is in the approved plan', () => {
  const before = 'export function calculate(\n  value: number,\n  mode: string\n): number { return value; }';
  const after = 'export function calculate(\n  value: number,\n  mode: boolean\n): number { return value; }';
  const result = analyzeLiveCodeChange({
    filePath: 'src/calculate.ts', beforeContent: before, afterContent: after,
    changePlan: [{ filePath: 'src/calculate.ts', changeType: 'modify', blocks: [{ name: 'calculate', type: 'function', operation: 'modify' }] }]
  });
  assert.equal(result.counts.exportSignatureChanges, 1);
  assert.equal(result.severity, 'high');
  assert.equal(result.blocking, true);
});

test('Diff preview is omitted when PEM private-key material is present', () => {
  const before = 'export const key = "safe";';
  const after = 'export const key = "-----BEGIN PRIVATE KEY-----\nMIIEv...";';
  const result = analyzeLiveCodeChange({ filePath: 'src/keys.ts', beforeContent: before, afterContent: after });
  assert.deepEqual(result.diffPreview, []);
});


test('planned whole-file deletion is still blocked for caller and regression review', () => {
  const result = analyzeLiveCodeChange({
    filePath, beforeContent: source, afterContent: '', action: '删除',
    changePlan: [{ filePath, changeType: 'delete', blocks: [] }]
  });
  assert.equal(result.plannedFileDeletion, true);
  assert.equal(result.counts.unplannedRemovedExports, 0);
  assert.equal(result.counts.plannedRemovedExports, 2);
  assert.equal(result.severity, 'high');
  assert.equal(result.blocking, true);
});

test('Python public function deletion is recognized as exported in heuristic mode', () => {
  const before = 'def stable_lookup(record_id):\n    return record_id\n\ndef _private_helper():\n    return True\n';
  const result = analyzeLiveCodeChange({ filePath: 'service/lookup.py', beforeContent: before, afterContent: 'def _private_helper():\n    return True\n' });
  assert.equal(result.counts.removedExports, 1);
  assert.equal(result.severity, 'critical');
  assert.equal(result.blocking, true);
});
