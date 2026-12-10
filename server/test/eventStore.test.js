import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventStore } from '../eventStore.js';

test('event journal appends, restores newest-first and deduplicates analysis updates', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-events-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new EventStore(dir, { maxEvents: 20 });
  await store.init();
  await store.append('prj_test', { id: 'evt_1', projectId: 'prj_test', timestamp: '2026-11-28T00:00:00.000Z', summary: 'first', content: 'must not persist' });
  await store.append('prj_test', { id: 'evt_2', projectId: 'prj_test', timestamp: '2026-11-28T00:00:01.000Z', summary: 'second' });
  await store.append('prj_test', { id: 'evt_1', projectId: 'prj_test', timestamp: '2026-11-28T00:00:00.000Z', summary: 'first', analysis: { risk: 'low' } });
  await store.flush();
  const events = await store.load('prj_test');
  assert.equal(events.length, 2);
  assert.equal(events[0].id, 'evt_2');
  assert.equal(events[1].analysis.risk, 'low');
  assert.equal(events[1].content, '');
});

test('event journal compacts atomically to retention limit', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-compact-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new EventStore(dir, { maxEvents: 2 });
  await store.init();
  await store.append('prj_compact', { id: 'evt_1', projectId: 'prj_compact', summary: 'one' });
  await store.append('prj_compact', { id: 'evt_2', projectId: 'prj_compact', summary: 'two' });
  await store.append('prj_compact', { id: 'evt_3', projectId: 'prj_compact', summary: 'three' });
  await store.compact('prj_compact', [
    { id: 'evt_3', projectId: 'prj_compact', summary: 'three' },
    { id: 'evt_2', projectId: 'prj_compact', summary: 'two' },
    { id: 'evt_1', projectId: 'prj_compact', summary: 'one' }
  ]);
  await store.flush();
  const events = await store.load('prj_compact');
  assert.deepEqual(events.map((event) => event.id), ['evt_3', 'evt_2']);
});

test('event journal preserves receive time separately from event time', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-received-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new EventStore(dir);
  await store.init();
  await store.append('prj_received', {
    id: 'evt_old', projectId: 'prj_received', timestamp: '2026-11-01T00:00:00.000Z',
    receivedAt: '2026-11-28T00:00:00.000Z'
  });
  const [event] = await store.load('prj_received');
  assert.equal(event.timestamp, '2026-11-01T00:00:00.000Z');
  assert.equal(event.receivedAt, '2026-11-28T00:00:00.000Z');
});
