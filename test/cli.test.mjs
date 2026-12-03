// The command line and the config file, against throwaway folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { DEFAULT_CLAUDE_DIR } from '../src/claude.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'session-board');

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-cli-'));
  const env = {
    ...process.env,
    SESSION_BOARD_CONFIG: path.join(root, 'no-config.json'),
    SESSION_BOARD_DIR: path.join(root, 'state'),
    SESSION_BOARD_LABEL: 'wt-a',
    SESSION_BOARD_CLAUDE_DIR: path.join(root, 'claude'),
  };
  const run = (args, extra = {}) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const phaseFile = (board, id) => Object.fromEntries(
    fs.readFileSync(path.join(root, 'state', 'boards', board, 'phase', id), 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)),
  );
  return { root, run, phaseFile, done: () => fs.rmSync(root, { recursive: true }) };
}

test('a child finds its roster entry by label and keeps the phase start on repeat reports', () => {
  const sb = sandbox();
  assert.equal(sb.run(['roster', 'add', '--board', 'b1', '--id', 'local_1', '--title', 'One', '--label', 'wt-a', '--badge', 'Bell']).code, 0);
  assert.equal(sb.run(['phase', 'reading', 'looking', 'around'], { SESSION_BOARD_NOW: '1000' }).code, 0);
  assert.equal(sb.run(['phase', 'reading', 'still looking'], { SESSION_BOARD_NOW: '1300' }).code, 0);
  assert.deepEqual(sb.phaseFile('b1', 'local_1'), { phase: 'reading', since: '1000', beat: '1300', note: 'still looking' });
  sb.run(['phase', 'implementing'], { SESSION_BOARD_NOW: '1400' });
  assert.equal(sb.phaseFile('b1', 'local_1').since, '1400');
  assert.match(sb.run(['roster', 'list', '--board', 'b1']).out, /local_1 +wt-a +bell +implementing +One/);
  sb.done();
});

test('unknown phases and bad names are refused; a phase is kept by label without any roster', () => {
  const sb = sandbox();
  assert.equal(sb.run(['phase', 'dancing']).code, 2);
  assert.equal(sb.run(['roster', 'add', '--board', 'b1', '--id', '../x', '--title', 't', '--label', 'l']).code, 2);
  assert.equal(sb.run(['roster', 'add', '--board', 'b1', '--id', 'x']).code, 2);
  const unlisted = sb.run(['phase', 'reading', 'the spec'], { SESSION_BOARD_LABEL: 'nobody', SESSION_BOARD_NOW: '2000' });
  assert.equal(unlisted.code, 0);
  const spaced = sb.run(['phase', 'reading'], { SESSION_BOARD_LABEL: 'My App' });
  assert.equal(spaced.code, 1);
  assert.match(spaced.err, /not recorded/);
  const kept = fs.readFileSync(path.join(sb.root, 'state', 'phases', 'nobody'), 'utf8');
  assert.equal(kept, 'phase=reading\nsince=2000\nbeat=2000\nnote=the spec\n');
  sb.done();
});

function appRecord(dir, id, record) {
  const env = path.join(dir, 'acct', 'env');
  fs.mkdirSync(env, { recursive: true });
  fs.writeFileSync(path.join(env, `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, ...record }));
}

test('without a scene the board opens the most recently busy orchestrator, and zooms by id', () => {
  const sb = sandbox();
  const claude = path.join(sb.root, 'claude');
  const app = path.join(sb.root, 'app');
  const other = path.join(sb.root, 'other');
  fs.mkdirSync(app); fs.mkdirSync(other);
  const t = Date.now();
  appRecord(claude, 'old', { title: 'Old run', cwd: other, originCwd: other, lastActivityAt: t - 3600e3, createdAt: t - 7200e3 });
  appRecord(claude, 'old_kid', { title: 'Old kid', cwd: other, originCwd: other, spawnedFrom: { sessionId: 'local_old' }, lastActivityAt: t - 3600e3 });
  appRecord(claude, 'new', { title: 'New run', cwd: app, originCwd: app, lastActivityAt: t - 60e3, createdAt: t - 600e3 });
  appRecord(claude, 'kid', { title: 'Kid', cwd: app, originCwd: app, worktreeName: 'kid-wt', spawnedFrom: { sessionId: 'local_new' }, lastActivityAt: t - 30e3, createdAt: t - 500e3 });
  appRecord(claude, 'grandkid', { title: 'Grandkid', cwd: app, originCwd: app, spawnedFrom: { sessionId: 'local_kid' }, lastActivityAt: t - 20e3 });
  const config = path.join(sb.root, 'config.json');
  fs.mkdirSync(path.join(sb.root, 'lease', 'holds'), { recursive: true });
  fs.writeFileSync(config, JSON.stringify({ resources: { lease: { dir: path.join(sb.root, 'lease'), project: app } } }));

  const first = JSON.parse(sb.run(['snapshot'], { SESSION_BOARD_CONFIG: config }).out);
  assert.deepEqual([first.scene.id, first.scene.project.name], ['local_new', 'app']);
  assert.deepEqual(first.actors.map((a) => [a.title, a.lead, a.childCount]), [['New run', true, 1], ['Kid', false, 1]]);
  assert.deepEqual(first.nav.projects.map((p) => p.name), ['app', 'other']);
  assert.ok(first.database, 'the lease belongs to this project');

  const zoomed = JSON.parse(sb.run(['snapshot', '--scene', 'local_kid'], { SESSION_BOARD_CONFIG: config }).out);
  assert.deepEqual(zoomed.scene.crumbs.map((c) => c.title), ['New run', 'Kid']);
  assert.deepEqual(zoomed.actors.map((a) => a.title), ['Kid', 'Grandkid']);

  const elsewhere = JSON.parse(sb.run(['snapshot', '--scene', 'local_old'], { SESSION_BOARD_CONFIG: config }).out);
  assert.equal(elsewhere.database, null, 'a project-scoped lease stays out of other projects');

  assert.equal(sb.run(['snapshot', '--scene', 'nope']).code, 2);
  assert.match(sb.run(['list']).out, /app {2}.*\n {2} {2}New run.*\n {4} {2}Kid.*\n {6} {2}Grandkid/);
  sb.done();
});

test('snapshot shows benches and the well only when they are configured', () => {
  const sb = sandbox();
  sb.run(['roster', 'add', '--board', 'b1', '--id', 'local_1', '--title', 'One', '--label', 'wt-a']);
  const bare = JSON.parse(sb.run(['snapshot', '--board', 'b1']).out);
  assert.deepEqual([bare.benches, bare.database], [null, null]);
  const config = path.join(sb.root, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ resources: { slots: { name: 'Xcode benches', dir: path.join(sb.root, 'q') }, lease: { dir: path.join(sb.root, 'l') } } }));
  const full = JSON.parse(sb.run(['snapshot'], { SESSION_BOARD_CONFIG: config }).out);
  assert.deepEqual([full.benches.name, full.benches.count, full.database.name], ['Xcode benches', 2, 'Database']);
  const off = JSON.parse(sb.run(['snapshot'], { SESSION_BOARD_CONFIG: config, SESSION_BOARD_SLOTS_DIR: '' }).out);
  assert.equal(off.benches, null);
  sb.done();
});

test('config paths starting with ~/ resolve to the home folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-config-'));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ resources: { lease: { name: 'DB', dir: '~/some-lease' } } }));
  const c = loadConfig({ SESSION_BOARD_CONFIG: file });
  assert.equal(c.lease.dir, path.join(os.homedir(), 'some-lease'));
  assert.equal(c.slots, null);
  fs.writeFileSync(file, JSON.stringify({ claudeSessions: true }));
  assert.equal(loadConfig({ SESSION_BOARD_CONFIG: file }).claudeDir, DEFAULT_CLAUDE_DIR);
  fs.writeFileSync(file, JSON.stringify({ claudeSessions: false }));
  assert.equal(loadConfig({ SESSION_BOARD_CONFIG: file }).claudeDir, null);
  fs.writeFileSync(file, '{ not json');
  assert.throws(() => loadConfig({ SESSION_BOARD_CONFIG: file }), /config\.json/);
  fs.rmSync(dir, { recursive: true });
});
