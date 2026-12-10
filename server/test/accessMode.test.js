import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('dashboard management APIs are open by default and token protection is opt-in', async () => {
  const source = await fs.readFile(path.join(root, 'server/index.js'), 'utf8');
  assert.match(source, /process\.env\.AUTH_MODE\s*\|\|\s*'open'/);
  assert.equal((source.match(/if\s*\(AUTH_MODE\s*!==\s*'token'\)\s*return\s+next\(\)/g) || []).length, 2, 'admin and agent API middleware are both opt-in');
});

test('model endpoint accepts both HTTP and HTTPS', async () => {
  const source = await fs.readFile(path.join(root, 'server/index.js'), 'utf8');
  assert.match(source, /\['http:',\s*'https:'\]\.includes\(parsed\.protocol\)/);
  assert.doesNotMatch(source, /模型 Base URL 必须使用 HTTPS/);
});

test('empty task list no longer triggers an administrator authorization dialog', async () => {
  const source = await fs.readFile(path.join(root, 'src/App.jsx'), 'utf8');
  assert.match(source, /const requireSafetyAdmin = \(\) => true/);
  assert.doesNotMatch(source, /if\s*\(!tasks\.length[^]*?onSetAdmin\(\)/);
});
