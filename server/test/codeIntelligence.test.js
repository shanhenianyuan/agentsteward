import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCodeFile, parserAvailability } from '../codeIntelligence.js';

test('JavaScript and TypeScript parser extracts declarations, exports and imports', () => {
  const parsed = parseCodeFile('src/service.ts', [
    "import { Client } from './client.js';",
    'export interface User { id: string }',
    'export const loadUser = async (id: string) => { return id; };',
    'class InternalService { run() { return new Client(); } }'
  ].join('\n'));
  if (!parserAvailability().typescript) {
    assert.equal(parsed.parser, 'heuristic');
    return;
  }
  assert.equal(parsed.parser, 'typescript-compiler-api');
  assert.ok(parsed.imports.includes('./client.js'));
  assert.ok(parsed.symbols.some((symbol) => symbol.name === 'User' && symbol.exported));
  assert.ok(parsed.symbols.some((symbol) => symbol.name === 'loadUser' && symbol.exported));
  assert.ok(parsed.symbols.some((symbol) => symbol.name === 'InternalService' && !symbol.exported));
});

test('non-JavaScript languages are explicitly marked as heuristic', () => {
  const parsed = parseCodeFile('src/service.py', 'def greet(name):\n    return name', [{ name: 'greet', type: 'function', line: 1 }], []);
  assert.equal(parsed.parser, 'heuristic');
  assert.equal(parsed.confidence, 'low');
});

test('compiler-backed call graph resolves imported aliases and direct callers when TypeScript is available', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { buildTypeScriptCallGraph } = await import('../codeIntelligence.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-callgraph-'));
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'auth.ts'), 'export function loadUser(id: string) { return id; }\n');
    await fs.writeFile(path.join(root, 'src', 'handler.ts'), "import { loadUser as getUser } from './auth';\nexport function handleRequest() { return getUser('u-1'); }\n");
    const graph = await buildTypeScriptCallGraph(root, ['src/auth.ts', 'src/handler.ts']);
    if (!parserAvailability().typescript) {
      assert.equal(graph.available, false);
      return;
    }
    assert.equal(graph.available, true);
    assert.ok(graph.nodes.some((node) => node.id === 'src/auth.ts#loadUser'));
    assert.ok(graph.edges.some((edge) => edge.callerId === 'src/handler.ts#handleRequest' && edge.calleeId === 'src/auth.ts#loadUser'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('compiler index respects tsconfig path aliases and records class method call chains', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { buildTypeScriptCallGraph } = await import('../codeIntelligence.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-path-alias-'));
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', baseUrl: '.', paths: { '@/*': ['src/*'] } }
    }));
    await fs.writeFile(path.join(root, 'src', 'auth.ts'), [
      'export class AuthService {',
      '  private normalize(id: string) { return id.trim(); }',
      '  public getUser(id: string) { return this.normalize(id); }',
      '  public asArrow = (id: string) => this.getUser(id);',
      '}'
    ].join('\n'));
    await fs.writeFile(path.join(root, 'src', 'handler.ts'), [
      "import { AuthService } from '@/auth';",
      'export function handleRequest(service: AuthService) { return service.getUser("u"); }'
    ].join('\n'));
    const graph = await buildTypeScriptCallGraph(root, ['src/auth.ts', 'src/handler.ts']);
    assert.equal(graph.available, true);
    assert.ok(graph.fileEdges.some((edge) => edge.source === 'src/handler.ts' && edge.target === 'src/auth.ts'));
    assert.ok(graph.edges.some((edge) => edge.callerId === 'src/handler.ts#handleRequest' && edge.calleeId === 'src/auth.ts#AuthService.getUser'));
    assert.ok(graph.edges.some((edge) => edge.callerId === 'src/auth.ts#AuthService.getUser' && edge.calleeId === 'src/auth.ts#AuthService.normalize'));
    assert.ok(graph.nodes.some((node) => node.id === 'src/auth.ts#AuthService.asArrow'));
    assert.equal(graph.nodes.find((node) => node.id === 'src/auth.ts#AuthService.normalize')?.exported, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('parsed class members expose stable qualified symbol identities and keep private API private', () => {
  if (!parserAvailability().typescript) return;
  const parsed = parseCodeFile('src/account.ts', [
    'export class AccountService {',
    '  private normalize(value: string) { return value.trim(); }',
    '  public load(value: string) { return this.normalize(value); }',
    '  public refresh = () => this.load("x");',
    '  public render() { const localHelper = () => this.load("nested"); return localHelper(); }',
    '}'
  ].join('\n'));
  const hidden = parsed.symbols.find((symbol) => symbol.qualifiedName === 'AccountService.normalize');
  const load = parsed.symbols.find((symbol) => symbol.qualifiedName === 'AccountService.load');
  const refresh = parsed.symbols.find((symbol) => symbol.qualifiedName === 'AccountService.refresh');
  const localHelper = parsed.symbols.find((symbol) => symbol.qualifiedName === 'AccountService.render.localHelper');
  assert.equal(hidden?.exported, false);
  assert.equal(load?.exported, true);
  assert.equal(refresh?.exported, true);
  assert.equal(localHelper?.exported, false);
  assert.ok(load?.id.endsWith('#AccountService.load'));
});

test('compiler index captures interface, type, enum, property and constant references beyond function calls', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { buildTypeScriptCallGraph } = await import('../codeIntelligence.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-reference-graph-'));
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'contracts.ts'), [
      'export interface UserContract { id: string; status: string }',
      'export type UserId = string;',
      'export enum AccountState { Active, Disabled }',
      'export const ACTIVE_LABEL = "active";'
    ].join('\n'));
    await fs.writeFile(path.join(root, 'src', 'view.ts'), [
      "import { UserContract, UserId, AccountState, ACTIVE_LABEL } from './contracts';",
      'export function renderUser(id: UserId, user: UserContract) {',
      '  return user.status === AccountState.Active ? ACTIVE_LABEL + id : "disabled";',
      '}'
    ].join('\n'));
    const graph = await buildTypeScriptCallGraph(root, ['src/contracts.ts', 'src/view.ts']);
    assert.equal(graph.available, true);
    assert.ok(graph.nodes.some((node) => node.id === 'src/contracts.ts#UserContract' && node.type === 'interface'));
    assert.ok(graph.nodes.some((node) => node.id === 'src/contracts.ts#UserId' && node.type === 'type'));
    assert.ok(graph.nodes.some((node) => node.id === 'src/contracts.ts#AccountState' && node.type === 'enum'));
    assert.ok(graph.nodes.some((node) => node.id === 'src/contracts.ts#ACTIVE_LABEL' && node.type === 'constant'));
    const references = graph.referenceEdges.filter((edge) => edge.callerId === 'src/view.ts#renderUser');
    assert.ok(references.some((edge) => edge.calleeId === 'src/contracts.ts#UserContract'));
    assert.ok(references.some((edge) => edge.calleeId === 'src/contracts.ts#UserId'));
    assert.ok(references.some((edge) => edge.calleeId === 'src/contracts.ts#AccountState'));
    assert.ok(references.some((edge) => edge.calleeId === 'src/contracts.ts#ACTIVE_LABEL'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('compiler graph excludes ordinary local variables but keeps local function blocks', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { buildTypeScriptCallGraph } = await import('../codeIntelligence.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agentsteward-local-symbols-'));
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'service.ts'), [
      'export function handle() {',
      '  const response = fetch("/api");',
      '  const retries = 3;',
      '  const normalize = (value: string) => value.trim();',
      '  return normalize(String(retries)) + String(response);',
      '}'
    ].join('\n'));
    const graph = await buildTypeScriptCallGraph(root, ['src/service.ts']);
    assert.equal(graph.available, true);
    assert.ok(graph.nodes.some((node) => node.id === 'src/service.ts#handle'));
    assert.ok(graph.nodes.some((node) => node.id === 'src/service.ts#handle.normalize'));
    assert.ok(!graph.nodes.some((node) => node.qualifiedName === 'handle.response'));
    assert.ok(!graph.nodes.some((node) => node.qualifiedName === 'handle.retries'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
