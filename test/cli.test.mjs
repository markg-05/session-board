// The command line and the config file, against throwaway folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'session-board');

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-cli-'));
  const env = {
    ...process.env,
    SESSION_BOARD_CONFIG: path.join(root, 'no-config.json'),
    SESSION_BOARD_DIR: path.join(root, 'state'),
    SESSION_BOARD_LABEL: 'wt-a',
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

test('unknown phases and bad names are refused; an unlisted child is told, not failed', () => {
  const sb = sandbox();
  assert.equal(sb.run(['phase', 'dancing']).code, 2);
  assert.equal(sb.run(['roster', 'add', '--board', 'b1', '--id', '../x', '--title', 't', '--label', 'l']).code, 2);
  assert.equal(sb.run(['roster', 'add', '--board', 'b1', '--id', 'x']).code, 2);
  const unlisted = sb.run(['phase', 'done'], { SESSION_BOARD_LABEL: 'nobody' });
  assert.equal(unlisted.code, 0);
  assert.match(unlisted.err, /no board lists label nobody/);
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
  fs.writeFileSync(file, '{ not json');
  assert.throws(() => loadConfig({ SESSION_BOARD_CONFIG: file }), /config\.json/);
  fs.rmSync(dir, { recursive: true });
});
