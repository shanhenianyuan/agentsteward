import fs from 'node:fs/promises';
import path from 'node:path';

const SAFE_EVENT_FIELDS = [
  'id', 'timestamp', 'receivedAt', 'projectId', 'type', 'source', 'agentId', 'agentName', 'agentRole',
  'teamId', 'traceId', 'spanId', 'parentSpanId', 'parentAgentId', 'toolName', 'taskId',
  'runId', 'task', 'metrics', 'action', 'phase', 'status', 'filePath', 'lineStart',
  'lineEnd', 'summary', 'description', 'patch', 'attribution', 'analysis', 'risk', 'scanResult',
  'operationId', 'commitSha', 'durationMs', 'attributes', 'testResult', 'gate'
];

/**
 * Append-only JSONL event journal. Each project has an independent log so a
 * malformed/truncated record cannot prevent other projects from recovering.
 * Source contents are deliberately not persisted; a patch and metadata are.
 */
export class EventStore {
  constructor(directory, { maxEvents = 3000 } = {}) {
    this.directory = directory;
    this.maxEvents = maxEvents;
    this.queues = new Map();
  }

  fileFor(projectId) {
    if (!/^prj_[a-zA-Z0-9_-]+$/.test(String(projectId))) throw new Error('非法项目 ID');
    return path.join(this.directory, `${projectId}.jsonl`);
  }

  async init() {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await fs.chmod(this.directory, 0o700).catch(() => {});
  }

  async load(projectId) {
    const file = this.fileFor(projectId);
    let raw;
    try { raw = await fs.readFile(file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const byId = new Map();
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (event?.id && event.projectId === projectId) byId.set(event.id, { ...event, content: '' });
      } catch { /* ignore a partially written final line */ }
    }
    return [...byId.values()].slice(-this.maxEvents).reverse();
  }

  append(projectId, event) {
    const file = this.fileFor(projectId);
    const compact = {};
    for (const key of SAFE_EVENT_FIELDS) {
      if (event[key] !== undefined) compact[key] = event[key];
    }
    if (typeof compact.patch === 'string') compact.patch = compact.patch.slice(0, 80_000);
    if (typeof compact.description === 'string') compact.description = compact.description.slice(0, 8_000);
    if (typeof compact.summary === 'string') compact.summary = compact.summary.slice(0, 2_000);
    if (compact.scanResult) {
      const json = JSON.stringify(compact.scanResult);
      if (Buffer.byteLength(json) > 1_000_000) compact.scanResult = { ...compact.scanResult, findings: (compact.scanResult.findings || []).slice(0, 500), truncatedForJournal: true };
    }
    const line = `${JSON.stringify(compact)}\n`;
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      await fs.appendFile(file, line, { encoding: 'utf8', mode: 0o600 });
      await fs.chmod(file, 0o600);
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  compact(projectId, events) {
    const file = this.fileFor(projectId);
    const previous = this.queues.get(projectId) || Promise.resolve();
    const next = previous.then(async () => {
      const temporary = `${file}.${process.pid}.tmp`;
      const rows = events.slice(0, this.maxEvents).reverse().map((event) => {
        const compact = {};
        for (const key of SAFE_EVENT_FIELDS) if (event[key] !== undefined) compact[key] = event[key];
        if (typeof compact.patch === 'string') compact.patch = compact.patch.slice(0, 80_000);
        if (compact.scanResult && Buffer.byteLength(JSON.stringify(compact.scanResult)) > 1_000_000) compact.scanResult = { ...compact.scanResult, findings: (compact.scanResult.findings || []).slice(0, 500), truncatedForJournal: true };
        return JSON.stringify(compact);
      });
      await fs.writeFile(temporary, rows.length ? `${rows.join('\n')}\n` : '', { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporary, file);
    });
    this.queues.set(projectId, next.catch(() => {}));
    return next;
  }

  async flush() {
    await Promise.all([...this.queues.values()]);
  }
}
