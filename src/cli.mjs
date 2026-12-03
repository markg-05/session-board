// The session-board command. Roster commands are for a parent session, `phase`
// for a child, and `serve` / `snapshot` for whoever wants to look.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { serve, snapshot } from './server.mjs';
import { boards, keyValues, readText } from './sources.mjs';
import { readClaudeSessions } from './claude.mjs';
import { indexSessions, needsYou } from './scenes.mjs';

export const PHASES = ['reading', 'queued', 'building', 'simulator', 'waiting-for-user', 'implementing', 'done'];

const USAGE = `usage:
  session-board serve [--port N] [--board <name> | --scene <session id>]
  session-board list
  session-board phase [--id <session id>] <phase> [note...]
  session-board snapshot [--board <name> | --scene <session id>]
  session-board roster add --board <name> --id <session id> --title <text> --label <worktree folder> [--badge <word>]
  session-board roster remove --board <name> --id <session id>
  session-board roster clear --board <name>
  session-board roster list [--board <name>]

phases: ${PHASES.join(' ')}`;

class UsageError extends Error {}
const say = (msg) => process.stderr.write(`session-board: ${msg}\n`);
const nameOk = (s) => typeof s === 'string' && /^[A-Za-z0-9._-]+$/.test(s) && s !== '.' && s !== '..';
const oneLine = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();
const nowS = () => Number(process.env.SESSION_BOARD_NOW) || Math.floor(Date.now() / 1000);

function flags(args, allowed) {
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    const [k, v] = [args[i], args[i + 1]];
    if (!allowed.includes(k)) throw new UsageError(`unknown argument ${k}`);
    if (v === undefined) throw new UsageError(`${k} needs a value`);
    out[k.slice(2)] = v;
  }
  return out;
}

// Write through a temp file so the page never reads half a file.
function put(file, fields) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.tmp.${process.pid}.${Date.now()}`);
  fs.writeFileSync(tmp, `${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
  fs.renameSync(tmp, file);
}

// The same label the queue and lease scripts record: the checkout's folder name.
function myLabel() {
  if (process.env.SESSION_BOARD_LABEL) return process.env.SESSION_BOARD_LABEL;
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return path.basename(top);
  } catch {
    return path.basename(process.cwd());
  }
}

function pickBoard(config, board) {
  if (board != null) {
    if (!nameOk(board)) throw new UsageError('board name may use letters, digits, . _ - only');
    return board;
  }
  const all = boards(config.stateDir);
  if (all.length === 1) return all[0];
  throw new UsageError(all.length ? `pick a board with --board: ${all.join(', ')}` : 'no boards yet; pass --board <name>');
}

// The scene to open: a roster board, a session id, or (null) the busiest orchestrator.
function pickScene(f) {
  if (f.board != null && f.scene != null) throw new UsageError('pass --board or --scene, not both');
  if (f.board != null) {
    if (!nameOk(f.board)) throw new UsageError('board name may use letters, digits, . _ - only');
    return `board:${f.board}`;
  }
  if (f.scene != null && !/^local_[\w-]+$/.test(f.scene)) throw new UsageError('--scene takes a session id like local_1a2b3c');
  return f.scene ?? null;
}

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

// Projects, their orchestrators and each family tree, in plain text.
function list(config) {
  if (!config.claudeDir) return console.log('reading the Claude app is turned off (claudeSessions: false)');
  const index = indexSessions(readClaudeSessions(config.claudeDir));
  if (!index.projects.length) return console.log('no orchestrators found');
  const mark = (s) => (needsYou(s) ? '! ' : s.working ? '* ' : '  ');
  const tree = (s, depth) => {
    for (const c of index.childrenOf(s.id)) {
      console.log(`  ${'  '.repeat(depth)}${mark(c)}${c.title}  (${c.id}, ${ago(c.lastActivityAt)})`);
      tree(c, depth + 1);
    }
  };
  for (const p of index.projects) {
    console.log(`${p.name}  ${p.path}`);
    for (const o of p.orchestrators) {
      console.log(`  ${mark(o.session)}${o.session.title}  (${o.session.id}, ${ago(o.lastActivityAt)})`);
      tree(o.session, 1);
    }
  }
  console.log('\n! waiting for you   * working');
}

function rosterAdd(config, args) {
  const f = flags(args, ['--board', '--id', '--title', '--label', '--badge']);
  if (!f.board || !f.id || !f.title || !f.label) throw new UsageError('roster add needs --board, --id, --title and --label');
  if (!nameOk(f.board)) throw new UsageError('board name may use letters, digits, . _ - only');
  if (!nameOk(f.id)) throw new UsageError('session id may use letters, digits, . _ - only');
  if (!nameOk(f.label)) throw new UsageError('label is a checkout folder name (letters, digits, . _ -)');
  const badge = (f.badge || '').toLowerCase();
  if (badge && !/^[a-z0-9-]+$/.test(badge)) throw new UsageError('badge is one word, e.g. bell, keypad, camera, note, star');
  const dir = path.join(config.stateDir, 'boards', f.board, 'roster');
  for (const other of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (other !== f.id && !other.startsWith('.') && keyValues(readText(path.join(dir, other))).label === f.label) {
      say(`note: ${other} also uses label ${f.label}; its phase reports will reach both`);
    }
  }
  const previous = keyValues(readText(path.join(dir, f.id)));
  put(path.join(dir, f.id), { id: f.id, label: f.label, title: oneLine(f.title), badge, added: previous.added || nowS() });
  say(`${f.board}: ${f.id} (${f.label}) ${oneLine(f.title)}`);
}

function roster(config, [sub, ...args]) {
  if (sub === 'add') return rosterAdd(config, args);
  if (sub === 'remove') {
    const f = flags(args, ['--board', '--id']);
    if (!nameOk(f.board) || !nameOk(f.id)) throw new UsageError('roster remove needs --board and --id');
    for (const part of ['roster', 'phase']) fs.rmSync(path.join(config.stateDir, 'boards', f.board, part, f.id), { force: true });
    return say(`${f.board}: removed ${f.id}`);
  }
  if (sub === 'clear') {
    const f = flags(args, ['--board']);
    if (!nameOk(f.board)) throw new UsageError('roster clear needs --board');
    fs.rmSync(path.join(config.stateDir, 'boards', f.board), { recursive: true, force: true });
    return say(`cleared board ${f.board}`);
  }
  if (sub === 'list') {
    const f = flags(args, ['--board']);
    const names = f.board ? [pickBoard(config, f.board)] : boards(config.stateDir);
    if (!names.length) return console.log('no boards');
    for (const b of names) {
      console.log(`board ${b}`);
      const dir = path.join(config.stateDir, 'boards', b);
      for (const id of fs.existsSync(path.join(dir, 'roster')) ? fs.readdirSync(path.join(dir, 'roster')) : []) {
        if (id.startsWith('.')) continue;
        const r = keyValues(readText(path.join(dir, 'roster', id)));
        const p = keyValues(readText(path.join(dir, 'phase', id)));
        console.log(`  ${id.padEnd(24)} ${(r.label || '').padEnd(36)} ${(r.badge || '').padEnd(8)} ${(p.phase || '-').padEnd(16)} ${r.title || ''}`);
      }
    }
    return undefined;
  }
  throw new UsageError('roster add | remove | clear | list');
}

function phase(config, args) {
  let id = null;
  if (args[0] === '--id') {
    if (!nameOk(args[1])) throw new UsageError('phase --id needs a session id');
    [, id] = args;
    args = args.slice(2);
  }
  const [p, ...rest] = args;
  if (!PHASES.includes(p)) throw new UsageError(`phase is one of: ${PHASES.join(' ')}`);
  const note = oneLine(rest.join(' '));
  const label = myLabel();
  const t = nowS();
  // Always kept by label, so a board that finds sessions by itself can use it too.
  if (nameOk(label)) {
    const file = path.join(config.stateDir, 'phases', label);
    const before = keyValues(readText(file));
    put(file, { phase: p, since: before.phase === p && before.since ? before.since : t, beat: t, note });
  }
  let hits = 0;
  for (const b of boards(config.stateDir)) {
    const dir = path.join(config.stateDir, 'boards', b);
    for (const sid of fs.readdirSync(path.join(dir, 'roster'))) {
      if (sid.startsWith('.')) continue;
      const r = keyValues(readText(path.join(dir, 'roster', sid)));
      if (id ? sid !== id : r.label !== label) continue;
      const file = path.join(dir, 'phase', sid);
      const before = keyValues(readText(file));
      put(file, { phase: p, since: before.phase === p && before.since ? before.since : t, beat: t, note });
      hits += 1;
      say(`${b}: ${r.title || sid} is ${p}${note ? ` (${note})` : ''}`);
    }
  }
  if (!hits && !nameOk(label)) {
    say(`not recorded: the folder name "${label}" has characters the board can't use (letters, digits, . _ - only); pass --id to report against a roster entry`);
    process.exitCode = 1;
  } else if (!hits) say(`${label} is ${p}${note ? ` (${note})` : ''}`);
}

export function main(argv = process.argv.slice(2)) {
  const [cmd, ...args] = argv;
  try {
    const config = loadConfig();
    if (cmd === 'roster') roster(config, args);
    else if (cmd === 'phase') phase(config, args);
    else if (cmd === 'list') list(config);
    else if (cmd === 'serve') {
      const f = flags(args, ['--board', '--scene', '--port']);
      const port = f.port === undefined ? config.port : Number(f.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('bad port');
      serve(config, port, { fallback: pickScene(f) });
    } else if (cmd === 'snapshot') {
      const f = flags(args, ['--board', '--scene']);
      process.stdout.write(`${JSON.stringify(snapshot(config, pickScene(f)), null, 2)}\n`);
    } else {
      process.stderr.write(`${USAGE}\n`);
      process.exitCode = 2;
    }
  } catch (e) {
    say(e.message);
    if (e instanceof UsageError) process.stderr.write(`${USAGE}\n`);
    process.exitCode = 2;
  }
}
