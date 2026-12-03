// Readers for everything the board shows. They only read; entries the owning
// scripts would reap (a dead pid, a hold whose checkout is gone) are left out
// here rather than deleted.
import fs from 'node:fs';
import path from 'node:path';

export const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const mtime = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return null; } };
const list = (d) => { try { return fs.readdirSync(d).filter((n) => !n.startsWith('.')); } catch { return []; } };
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// The board's own files are `key=value` lines.
export function keyValues(text) {
  const out = {};
  for (const line of (text || '').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0 && !(line.slice(0, i) in out)) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

// ---- slots: a fixed number of exclusive slots, plus a line of waiters -------
// The layout xcode-queue.sh writes:
//   slots             the slot count (default 2)
//   slot-<n>/pid      the holder's pid
//   slot-<n>/owner    "<label> pid <pid> since HH:MM:SS: <command>"
//   waiting-<pid>     the same line, for a run waiting for a slot

function parseOwner(text) {
  const m = /^(\S+) pid (\d+) since (\d{1,2}:\d\d:\d\d): ?([\s\S]*)$/.exec((text || '').trim());
  return m ? { label: m[1], pid: Number(m[2]), clock: m[3], command: m[4] } : null;
}

export function readSlots(dir) {
  const count = parseInt((readText(path.join(dir, 'slots')) || '').trim(), 10) || 2;
  const holders = [];
  const waiters = [];
  for (const name of list(dir)) {
    let m = /^slot-(\d+)$/.exec(name);
    if (m) {
      const d = path.join(dir, name);
      const pid = parseInt((readText(path.join(d, 'pid')) || '').trim(), 10);
      if (!alive(pid)) continue;
      const owner = parseOwner(readText(path.join(d, 'owner')));
      holders.push({
        slot: Number(m[1]), pid, label: owner ? owner.label : '?',
        command: owner ? owner.command : '', since: mtime(path.join(d, 'owner')) ?? mtime(d),
      });
      continue;
    }
    m = /^waiting-(\d+)$/.exec(name);
    if (m) {
      const pid = Number(m[1]);
      if (!alive(pid)) continue;
      const f = path.join(dir, name);
      const owner = parseOwner(readText(f));
      if (!owner) continue;
      waiters.push({ pid, label: owner.label, command: owner.command, since: mtime(f) });
    }
  }
  holders.sort((a, b) => a.slot - b.slot);
  waiters.sort((a, b) => a.since - b.since);
  return { count: Math.max(count, ...holders.map((h) => h.slot)), holders, waiters };
}

// ---- lease: shared holds, plus one exclusive reset ---------------------------
// The layout db-lease.sh writes:
//   holds/<label>     line 1 the holder's checkout, line 2 "since HH:MM:SS: <reason>"
//   resetting         line 1 the pid, line 2 "<label> since HH:MM:SS, from <checkout>"
//   last-reset        "<date> <time> by <label> from <checkout> (<branch>)"

export function readLease(dir) {
  const holds = [];
  for (const label of list(path.join(dir, 'holds'))) {
    const f = path.join(dir, 'holds', label);
    const [checkout = '', line2 = ''] = (readText(f) || '').split('\n');
    if (!checkout || !exists(checkout)) continue;
    const m = /^since (\S+): ?(.*)$/.exec(line2);
    holds.push({ label, checkout, reason: m ? m[2] : line2, since: mtime(f) });
  }
  holds.sort((a, b) => a.since - b.since);
  let reset = null;
  const rtext = readText(path.join(dir, 'resetting'));
  if (rtext) {
    const [pidLine = '', line2 = ''] = rtext.split('\n');
    if (alive(parseInt(pidLine, 10))) {
      const m = /^(\S+) since (\S+), from (.*)$/.exec(line2);
      reset = { label: m ? m[1] : line2.split(' ')[0], from: m ? m[3] : '', since: mtime(path.join(dir, 'resetting')) };
    }
  }
  const text = (readText(path.join(dir, 'last-reset')) || '').trim();
  const m = /^(\S+ \S+) by (\S+) from (.*?)(?: \(([^)]*)\))?$/.exec(text);
  const lastReset = !text ? null : m ? { text, at: m[1], by: m[2], from: m[3], branch: m[4] || '' } : { text };
  return { holds, reset, lastReset };
}

// ---- phases reported with `session-board phase`, by checkout label -------------
//   phases/<label>    phase, since, beat, note

export function readReportedPhase(stateDir, label) {
  if (!label || !/^[A-Za-z0-9._-]+$/.test(label)) return null;
  const p = keyValues(readText(path.join(stateDir, 'phases', label)));
  if (!p.phase) return null;
  return { phase: p.phase, since: Number(p.since) * 1000, beat: Number(p.beat) * 1000, note: p.note || '' };
}

// ---- the board's own rosters and phases ----------------------------------------
//   boards/<board>/roster/<session id>   id, label, title, badge, added
//   boards/<board>/phase/<session id>    phase, since, beat, note

export function boards(stateDir) {
  return list(path.join(stateDir, 'boards')).filter((n) => exists(path.join(stateDir, 'boards', n, 'roster')));
}

export function readBoard(stateDir, board) {
  const root = path.join(stateDir, 'boards', board);
  const sessions = [];
  for (const id of list(path.join(root, 'roster'))) {
    const r = keyValues(readText(path.join(root, 'roster', id)));
    if (!r.label) continue;
    const p = keyValues(readText(path.join(root, 'phase', id)));
    const added = Number(r.added) * 1000 || mtime(path.join(root, 'roster', id));
    let phase = null;
    if (p.phase) {
      phase = { phase: p.phase, since: Number(p.since) * 1000, beat: Number(p.beat) * 1000, note: p.note || '' };
    }
    sessions.push({ id, label: r.label, title: r.title || r.label, badge: r.badge || '', added, phase });
  }
  sessions.sort((a, b) => a.added - b.added || a.id.localeCompare(b.id));
  return { exists: exists(path.join(root, 'roster')), sessions };
}
