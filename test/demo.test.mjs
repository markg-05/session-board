// The demo must never delete a folder it didn't make.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'demo.mjs');
const run = (...args) => spawnSync(process.execPath, [DEMO, ...args], { encoding: 'utf8' });

test('setup and teardown refuse a folder the demo did not make', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-demo-'));
  fs.writeFileSync(path.join(dir, 'config.json'), 'mine');
  assert.notEqual(run('setup', dir).status, 0);
  assert.notEqual(run('teardown', dir).status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), 'mine');
  fs.rmSync(dir, { recursive: true });
});

test('a folder the demo made can be set up again and torn down', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-demo-')), 'night');
  assert.equal(run('setup', dir).status, 0);
  assert.equal(run('setup', dir).status, 0);
  assert.equal(run('teardown', dir).status, 0);
  assert.equal(fs.existsSync(dir), false);
});
