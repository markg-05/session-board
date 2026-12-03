#!/usr/bin/env node
// A made-up night of Claude Code sessions, played out on the board. Everything
// lives in a temporary folder: fake app session records, a slots folder, a lease
// folder and the board's own state. Your config and real folders are never read.
//
//   node demo/demo.mjs [--port N]          set up, serve, play the steps in a loop; Ctrl-C cleans up
//   node demo/demo.mjs setup <dir>         just the pile-up, in <dir>; prints the environment to serve it
//   node demo/demo.mjs step <dir> 1|2|3
//   node demo/demo.mjs teardown <dir>
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'session-board');
const MIN = 60000;
let T0 = Date.now();
const ago = (m) => T0 - m * MIN;
const hms = (m) => new Date(ago(m)).toTimeString().slice(0, 8);

function env(D) {
  return {
    SESSION_BOARD_CONFIG: path.join(D, 'config.json'),
    SESSION_BOARD_DIR: path.join(D, 'board'),
    SESSION_BOARD_CLAUDE_DIR: path.join(D, 'claude'),
    SESSION_BOARD_SLOTS_DIR: path.join(D, 'queue'),
    SESSION_BOARD_LEASE_DIR: path.join(D, 'lease'),
  };
}

const project = (D, name) => path.join(D, 'projects', name);
const backdate = (file, m) => { const t = new Date(ago(m)); fs.utimesSync(file, t, t); };

// ---- the cast ---------------------------------------------------------------------
// id, title, parent, project, worktree label
const CAST = [
  ['release', 'Ship the 2.0 release', null, 'my-app', 'my-app'],
  ['checkout', 'Checkout flow fix', 'release', 'my-app', 'checkout-fix-3a9f1c'],
  ['login', 'Login screen', 'release', 'my-app', 'login-screen-77b2e0'],
  ['photos', 'Photo upload', 'release', 'my-app', 'photo-upload-c41d88'],
  ['notes', 'Notes editor', 'release', 'my-app', 'notes-editor-0e5b9a'],
  ['ratings', 'Ratings widget', 'release', 'my-app', 'ratings-widget-91f3d2'],
  ['onboarding', 'Onboarding copy', 'release', 'my-app', 'onboarding-copy-5c2a17'],
  ['push', 'Push notifications', 'release', 'my-app', 'push-alerts-b8e604'],
  ['pricing', 'Pricing page wording', 'release', 'my-app', 'pricing-copy-2f7c3b'],
  ['photos-review', 'Review the upload PR', 'photos', 'my-app', 'review-upload-d1a0f4'],
  ['photos-limits', 'Upload size limits', 'photos', 'my-app', 'upload-limits-6b93ce'],
  ['docs', 'Docs refresh', null, 'docs-site', 'docs-site'],
  ['docs-api', 'API reference pass', 'docs', 'docs-site', 'api-reference-4e1f2a'],
  ['docs-guides', 'Getting started guide', 'docs', 'docs-site', 'getting-started-8d3b51'],
  ['docs-search', 'Search box', 'docs', 'docs-site', 'search-box-a7c90e'],
];
const label = (id) => CAST.find((c) => c[0] === id)[4];

// working: a turn under way since `since`, last active `active` minutes ago.
// idle: the turn ended `since` minutes ago with an after-turn summary.
function record(D, id, state) {
  const [, title, parent, proj, wt] = CAST.find((c) => c[0] === id);
  const root = project(D, proj);
  const cwd = wt === proj ? root : path.join(root, '.claude', 'worktrees', wt);
  fs.mkdirSync(cwd, { recursive: true });
  const r = {
    sessionId: `local_demo-${id}`, title, cwd, originCwd: root, createdAt: ago(state.created ?? 90),
    ...(wt === proj ? {} : { worktreeName: wt, branch: `claude/${wt}` }),
    ...(parent ? { spawnedFrom: { sessionId: `local_demo-${parent}` } } : {}),
    prs: state.pr ? [{ prNumber: state.pr, url: `https://github.com/example/${proj}/pull/${state.pr}`, state: state.prState || 'OPEN' }] : [],
  };
  if (state.working) {
    Object.assign(r, {
      lastTurnEdgeAt: ago(state.since), lastActivityAt: ago(state.active ?? 0), latestUserFrameAt: ago(state.since + 1),
      postTurnSummaryFor: 'before', lastAssistantUuid: 'now',
    });
  } else {
    Object.assign(r, {
      lastTurnEdgeAt: ago(state.since), lastActivityAt: ago(state.since), latestUserFrameAt: ago(state.since + 2),
      postTurnSummaryFor: 'last', lastAssistantUuid: 'last',
      postTurnSummary: { status_category: state.status || 'completed', status_detail: state.detail || '', needs_action: state.needs || '' },
    });
  }
  const dir = path.join(D, 'claude', 'demo-account', 'demo-env');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `local_demo-${id}.json`), JSON.stringify(r, null, 2));
}

// ---- the shared resources ------------------------------------------------------------
function sleeper(D) {
  const child = spawn('sleep', ['86400'], { detached: true, stdio: 'ignore' });
  child.unref();
  const file = path.join(D, 'pids.json');
  const pids = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  fs.writeFileSync(file, JSON.stringify([...pids, child.pid]));
  return child.pid;
}
function slot(D, n, id, m, command) {
  const dir = path.join(D, 'queue', `slot-${n}`);
  fs.mkdirSync(dir, { recursive: true });
  const pid = sleeper(D);
  fs.writeFileSync(path.join(dir, 'pid'), `${pid}\n`);
  fs.writeFileSync(path.join(dir, 'owner'), `${label(id)} pid ${pid} since ${hms(m)}: ${command}\n`);
  backdate(path.join(dir, 'owner'), m);
}
function free(D, n) {
  const dir = path.join(D, 'queue', `slot-${n}`);
  try { process.kill(Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')), 'SIGTERM'); } catch { /* already gone */ }
  fs.rmSync(dir, { recursive: true, force: true });
}
function waiter(D, id, m) {
  const pid = sleeper(D);
  const file = path.join(D, 'queue', `waiting-${pid}`);
  fs.writeFileSync(file, `${label(id)} pid ${pid} since ${hms(m)}: sh -c scripts/build.sh\n`);
  backdate(file, m);
  fs.writeFileSync(path.join(D, `waiter-${id}`), String(pid));
}
function unwait(D, id) {
  const pid = fs.readFileSync(path.join(D, `waiter-${id}`), 'utf8');
  fs.rmSync(path.join(D, 'queue', `waiting-${pid}`), { force: true });
}
function hold(D, id, m, reason) {
  const file = path.join(D, 'lease', 'holds', label(id));
  fs.writeFileSync(file, `${project(D, 'my-app')}\nsince ${hms(m)}: ${reason}\n`);
  backdate(file, m);
}
const release = (D, id) => fs.rmSync(path.join(D, 'lease', 'holds', label(id)), { force: true });
function reported(D, id, phase, m, note = '') {
  spawnSync(process.execPath, [BIN, 'phase', phase, note], {
    env: { ...process.env, ...env(D), SESSION_BOARD_LABEL: label(id), SESSION_BOARD_NOW: String(Math.floor(ago(m) / 1000)) },
    stdio: 'ignore',
  });
}

// ---- the night -------------------------------------------------------------------
// The demo only ever clears a folder it made itself, marked with this file, so
// pointing it at a real folder can't delete anything.
const MARKER = '.session-board-demo';
function ours(D) {
  if (!fs.existsSync(D) || fs.existsSync(path.join(D, MARKER))) return;
  if (fs.readdirSync(D).length) throw new Error(`${D} is not empty and wasn't made by the demo; pick a new or empty folder`);
}

export function teardown(D) {
  ours(D);
  const file = path.join(D, 'pids.json');
  if (fs.existsSync(file)) for (const pid of JSON.parse(fs.readFileSync(file, 'utf8'))) { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
  for (const part of ['claude', 'board', 'queue', 'lease', 'projects', 'pids.json', 'config.json']) fs.rmSync(path.join(D, part), { recursive: true, force: true });
  for (const f of fs.existsSync(D) ? fs.readdirSync(D) : []) if (f.startsWith('waiter-')) fs.rmSync(path.join(D, f));
}

export function setup(D) {
  teardown(D);
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(path.join(D, MARKER), 'Made by session-board demo/demo.mjs. Safe to delete.\n');
  for (const dir of ['claude', 'board', 'queue', 'lease/holds']) fs.mkdirSync(path.join(D, dir), { recursive: true });
  fs.mkdirSync(project(D, 'my-app'), { recursive: true });
  fs.writeFileSync(path.join(D, 'queue', 'slots'), '2\n');
  fs.writeFileSync(path.join(D, 'config.json'), JSON.stringify({
    resources: {
      slots: { name: 'Xcode benches', project: project(D, 'my-app') },
      lease: { name: 'Database', project: project(D, 'my-app') },
    },
  }, null, 2));

  record(D, 'release', { working: true, since: 50, active: 1, created: 95 });
  record(D, 'checkout', { working: true, since: 7, active: 1 });
  slot(D, 1, 'checkout', 6, 'sh -c scripts/build.sh; scripts/test.sh');
  hold(D, 'checkout', 40, 'testing checkout against seeded carts');
  record(D, 'login', { working: true, since: 14, active: 2 });
  slot(D, 2, 'login', 9, 'sh -c xcrun simctl boot 659E; while [ -f sim-hold ]; do sleep 5; done');
  record(D, 'photos', { working: true, since: 33, active: 2 });
  waiter(D, 'photos', 31);
  hold(D, 'photos', 35, 'seeded photos for the upload tests');
  record(D, 'notes', { working: true, since: 25, active: 3 });
  waiter(D, 'notes', 24);
  record(D, 'ratings', { working: true, since: 19, active: 18 });
  reported(D, 'ratings', 'queued', 18); // its queue script records no waiters, and it has gone quiet
  record(D, 'onboarding', { working: true, since: 12, active: 1 });
  waiter(D, 'onboarding', 6);
  reported(D, 'onboarding', 'reading', 12, 'the onboarding screens');
  record(D, 'push', { working: true, since: 20, active: 1 });
  fs.writeFileSync(path.join(D, 'lease', 'resetting'), `${sleeper(D)}\n${label('push')} since ${hms(11)}, from ${project(D, 'my-app')}\n`);
  backdate(path.join(D, 'lease', 'resetting'), 11);
  record(D, 'pricing', { since: 7, status: 'blocked', needs: 'Which pricing wording do you prefer?' });
  hold(D, 'pricing', 28, 'checking plans against seeded prices');
  record(D, 'photos-review', { since: 15, status: 'completed', detail: 'Two small fixes suggested' });
  record(D, 'photos-limits', { working: true, since: 9, active: 1 });

  record(D, 'docs', { since: 3, status: 'completed', detail: 'Started three docs sessions', created: 60 });
  record(D, 'docs-api', { working: true, since: 8, active: 4 });
  record(D, 'docs-guides', { since: 4, status: 'blocked', needs: 'Keep the old install steps?' });
  record(D, 'docs-search', { since: 20, status: 'review_ready', detail: 'Search box PR ready', pr: 58 });
}

export function step(D, n) {
  if (n === 1) { // the checkout build finishes but keeps its hold; photos gets bench 1; you answer the pricing question
    free(D, 1);
    record(D, 'checkout', { since: 0, status: 'completed', detail: 'Tests green, PR open', pr: 41 });
    unwait(D, 'photos'); slot(D, 1, 'photos', 0, 'sh -c scripts/build.sh');
    record(D, 'photos', { working: true, since: 33, active: 0 });
    record(D, 'pricing', { working: true, since: 0, active: 0 });
    record(D, 'docs-guides', { working: true, since: 0, active: 0 });
  } else if (n === 2) { // holders let go, the reset runs, the simulator check ends and notes gets bench 2
    for (const id of ['checkout', 'photos', 'pricing']) release(D, id);
    fs.rmSync(path.join(D, 'lease', 'resetting'), { force: true });
    fs.writeFileSync(path.join(D, 'lease', 'last-reset'), `${new Date(T0).toISOString().slice(0, 19).replace('T', ' ')} by ${label('push')} from ${project(D, 'my-app')} (claude/${label('push')})\n`);
    free(D, 2);
    record(D, 'login', { since: 0, status: 'review_ready', detail: 'Login PR ready', pr: 42 });
    unwait(D, 'notes'); slot(D, 2, 'notes', 0, 'sh -c scripts/test.sh');
    record(D, 'photos-limits', { since: 0, status: 'completed', detail: 'Limit set to 20 MB' });
  } else if (n === 3) { // photos and notes finish; onboarding takes a bench; ratings never claims the free one
    free(D, 1); record(D, 'photos', { since: 0, status: 'review_ready', detail: 'Upload PR ready', pr: 43 });
    unwait(D, 'onboarding'); slot(D, 1, 'onboarding', 0, 'sh -c scripts/build.sh');
    free(D, 2); record(D, 'notes', { since: 0, status: 'completed', detail: 'Editor saves drafts' });
    record(D, 'docs-api', { since: 0, status: 'completed', detail: 'Reference regenerated' });
  } else {
    throw new Error('step is 1, 2 or 3');
  }
}

// ---- the command -----------------------------------------------------------------
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const [cmd, dirArg, n] = process.argv.slice(2);
if (cmd === 'setup' && dirArg) {
  setup(path.resolve(dirArg));
  console.log(Object.entries(env(path.resolve(dirArg))).map(([k, v]) => `${k}=${v}`).join(' '));
} else if (cmd === 'step' && dirArg && n) {
  step(path.resolve(dirArg), Number(n));
} else if (cmd === 'teardown' && dirArg) {
  if (!fs.existsSync(path.join(path.resolve(dirArg), MARKER))) throw new Error(`${dirArg} wasn't made by the demo; not deleting it`);
  teardown(path.resolve(dirArg));
  fs.rmSync(path.resolve(dirArg), { recursive: true, force: true });
} else if (cmd === undefined || cmd === '--port') {
  const port = cmd === '--port' ? Number(dirArg) : 7421;
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'session-board-demo-'));
  setup(D);
  const server = spawn(process.execPath, [BIN, 'serve', '--port', String(port)], { env: { ...process.env, ...env(D) }, stdio: 'inherit' });
  const stop = () => { server.kill(); teardown(D); fs.rmSync(D, { recursive: true, force: true }); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  for (;;) {
    for (const s of [1, 2, 3]) { await pause(14000); T0 = Date.now(); step(D, s); }
    await pause(16000); T0 = Date.now(); setup(D);
  }
} else {
  console.error(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(2);
}
