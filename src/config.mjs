// Where the board keeps its own state and which shared resources it watches.
// The config file is optional; without it the board shows sessions only.
//
// ~/.config/session-board/config.json:
//   {
//     "resources": {
//       "slots": { "name": "Xcode benches", "dir": "~/Library/Caches/my-app-xcode-queue", "project": "~/code/my-app" },
//       "lease": { "name": "Database", "dir": "~/Library/Caches/my-app-db-lease", "project": "~/code/my-app" }
//     }
//   }
//
// A resource with a "project" appears only in that project's scenes.
// "claudeSessions": false stops the board reading the Claude app's session records.
//
// Environment overrides, mostly for tests and the demo:
//   SESSION_BOARD_CONFIG      another config file
//   SESSION_BOARD_DIR         the board's own state (rosters and phases)
//   SESSION_BOARD_SLOTS_DIR   the slots folder ("" turns the benches off)
//   SESSION_BOARD_LEASE_DIR   the lease folder ("" turns the well off)
//   SESSION_BOARD_CLAUDE_DIR  the app's session records ("" turns discovery off)
//   SESSION_BOARD_STALE_SECONDS
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CLAUDE_DIR } from './claude.mjs';

const HOME = os.homedir();
export const DEFAULT_PORT = 7420;

export const expand = (p) => (typeof p === 'string' && p.startsWith('~/') ? path.join(HOME, p.slice(2)) : p);

export function loadConfig(env = process.env) {
  const file = env.SESSION_BOARD_CONFIG || path.join(HOME, '.config', 'session-board', 'config.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`${file}: ${e.message}`);
  }
  const resources = raw.resources || {};
  const slotsDir = env.SESSION_BOARD_SLOTS_DIR ?? resources.slots?.dir;
  const leaseDir = env.SESSION_BOARD_LEASE_DIR ?? resources.lease?.dir;
  // false turns discovery off; true, or no setting, reads the app's usual folder.
  const fromFile = raw.claudeSessions === false ? '' : typeof raw.claudeSessions === 'string' ? raw.claudeSessions : DEFAULT_CLAUDE_DIR;
  const claudeDir = env.SESSION_BOARD_CLAUDE_DIR ?? fromFile;
  const resource = (r, dir, name) => ({ dir: expand(dir), name: r?.name || name, project: r?.project ? expand(r.project) : null });
  return {
    file,
    stateDir: expand(env.SESSION_BOARD_DIR || raw.stateDir || path.join(HOME, 'Library', 'Caches', 'session-board')),
    port: Number(raw.port) || DEFAULT_PORT,
    staleS: Number(env.SESSION_BOARD_STALE_SECONDS || raw.staleSeconds || 600),
    slots: slotsDir ? resource(resources.slots, slotsDir, 'Benches') : null,
    lease: leaseDir ? resource(resources.lease, leaseDir, 'Database') : null,
    claudeDir: claudeDir ? expand(claudeDir) : null,
  };
}
