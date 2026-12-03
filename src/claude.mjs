// Reads the Claude desktop app's own record of each Code session:
//   <claude-code-sessions>/<account>/<environment>/local_<id>.json
//
// The format belongs to the app and is not documented, so this is the only file
// that knows it. It copies out only the fields the board shows, skips anything it
// can't make sense of, and never writes. Records are re-read only when they change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CLAUDE_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions');

// A record that still looks mid-turn after this long was left that way (the app quit, say).
const ABANDONED_MS = 6 * 3600000;
const listDirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
const listFiles = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// Whether a turn is running. The app keeps no flag for it, so this reads hints:
//   - replies written since the last after-turn summary: a turn is under way;
//   - the last turn edge came with your message, moments ago: a turn just started;
//   - with no summaries at all, activity after the last turn edge.
// Activity alone isn't enough when a summary exists: the app also bumps it for
// things like a merged PR.
export function isWorking(r, now = Date.now()) {
  const act = num(r.lastActivityAt);
  const edge = num(r.lastTurnEdgeAt);
  const user = num(r.latestUserFrameAt);
  if (act == null || edge == null || now - act > ABANDONED_MS) return false;
  const justStarted = user != null && Math.abs(user - edge) < 5000 && now - edge < 60000;
  const summarized = typeof r.postTurnSummaryFor === 'string' ? r.postTurnSummaryFor : null;
  const latest = typeof r.lastAssistantUuid === 'string' ? r.lastAssistantUuid : null;
  if (summarized && latest) return summarized !== latest || justStarted;
  return act - edge > 3000 || justStarted;
}

export function pick(r, now = Date.now()) {
  if (!r || typeof r !== 'object' || typeof r.sessionId !== 'string' || !/^local_[\w-]+$/.test(r.sessionId)) return null;
  const s = r.postTurnSummary && typeof r.postTurnSummary === 'object' ? r.postTurnSummary : {};
  const cwd = str(r.cwd, 1000);
  return {
    id: r.sessionId,
    title: str(r.title, 200).trim() || 'Untitled session',
    parentId: r.spawnedFrom && typeof r.spawnedFrom.sessionId === 'string' ? r.spawnedFrom.sessionId : null,
    cwd,
    project: str(r.originCwd, 1000) || cwd,
    label: str(r.worktreeName, 200) || (cwd ? path.basename(cwd) : ''),
    branch: str(r.branch, 200),
    archived: r.isArchived === true,
    createdAt: num(r.createdAt),
    lastActivityAt: num(r.lastActivityAt) ?? num(r.createdAt),
    turnEdgeAt: num(r.lastTurnEdgeAt) ?? num(r.lastActivityAt) ?? num(r.createdAt),
    working: isWorking(r, now),
    status: {
      category: str(s.status_category, 40),
      detail: str(s.status_detail, 300),
      needsAction: str(s.needs_action, 300),
    },
    awaitingPerson: r.interruptedAwaitingPerson != null,
    prs: (Array.isArray(r.prs) ? r.prs : [])
      .filter((p) => p && Number.isInteger(p.prNumber))
      .map((p) => ({ number: p.prNumber, url: /^https:\/\//.test(p.url) ? str(p.url, 300) : '', state: str(p.state, 20) })),
  };
}

const cache = new Map(); // file -> { mtimeMs, size, record }

// Returns one picked session per record. `working` is worked out fresh each call,
// since it depends on the time as well as the file.
export function readClaudeSessions(dir, now = Date.now()) {
  const out = [];
  const seen = new Set();
  for (const account of listDirs(dir)) {
    for (const env of listDirs(path.join(dir, account))) {
      const folder = path.join(dir, account, env);
      for (const name of listFiles(folder)) {
        if (!/^local_[\w-]+\.json$/.test(name)) continue;
        const file = path.join(folder, name);
        seen.add(file);
        let st;
        try { st = fs.statSync(file); } catch { continue; }
        let hit = cache.get(file);
        if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
          let record = null;
          try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { record = null; }
          // Keep only what pick() reads, so the cache never holds the rest of the record.
          hit = { mtimeMs: st.mtimeMs, size: st.size, record: record && slim(record) };
          cache.set(file, hit);
        }
        const session = hit.record && pick(hit.record, now);
        if (session) out.push(session);
      }
    }
  }
  for (const file of cache.keys()) if (file.startsWith(dir) && !seen.has(file)) cache.delete(file);
  return out;
}

const KEPT = ['sessionId', 'title', 'spawnedFrom', 'cwd', 'originCwd', 'worktreeName', 'branch', 'isArchived', 'createdAt',
  'lastActivityAt', 'lastTurnEdgeAt', 'latestUserFrameAt', 'postTurnSummary', 'postTurnSummaryFor', 'lastAssistantUuid',
  'interruptedAwaitingPerson', 'prs'];
function slim(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  for (const k of KEPT) if (k in r) out[k] = r[k];
  if (out.spawnedFrom && typeof out.spawnedFrom === 'object') out.spawnedFrom = { sessionId: out.spawnedFrom.sessionId };
  if (out.postTurnSummary && typeof out.postTurnSummary === 'object') {
    const { status_category, status_detail, needs_action } = out.postTurnSummary;
    out.postTurnSummary = { status_category, status_detail, needs_action };
  }
  return out;
}
