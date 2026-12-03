// The page and its JSON state, on 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaudeSessions } from './claude.mjs';
import { derive } from './derive.mjs';
import { crumbs, indexSessions, sceneSessions } from './scenes.mjs';
import { boards, readBoard, readLease, readReportedPhase, readSlots } from './sources.mjs';

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'board.html');
const BOARD_NAME = /^[A-Za-z0-9._-]+$/;

function samePath(a, b) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return !!a && !!b && real(a) === real(b);
}

// Scene ids: a session id (local_…) for a discovered tree, or board:<name> for a roster.
export function snapshot(config, sceneId, { now = Date.now(), fallback = null } = {}) {
  const sessions = config.claudeDir ? readClaudeSessions(config.claudeDir, now) : [];
  const index = indexSessions(sessions);
  const rosterBoards = boards(config.stateDir);
  const valid = (id) => typeof id === 'string'
    && ((id.startsWith('board:') && BOARD_NAME.test(id.slice(6))) || index.byId.has(id));
  let id = [sceneId, fallback].find(valid)
    || index.orchestrators[0]?.session.id
    || (rosterBoards[0] ? `board:${rosterBoards[0]}` : null);

  let roster = { exists: true, sessions: [] };
  let scene = { id: null, kind: 'empty', title: 'Nothing to show yet', project: null, crumbs: [] };
  if (id && id.startsWith('board:')) {
    const name = id.slice(6);
    roster = readBoard(config.stateDir, name);
    scene = { id, kind: 'roster', title: name, project: null, crumbs: [{ id, title: name }] };
  } else if (id) {
    const built = sceneSessions(index, id, {
      reportedPhase: (label) => readReportedPhase(config.stateDir, label), now, staleS: config.staleS,
    });
    roster = { exists: true, sessions: built.sessions };
    const project = built.lead.project;
    scene = {
      id, kind: 'app', title: built.lead.title,
      project: project ? { name: path.basename(project), path: project } : null,
      crumbs: crumbs(index, id),
    };
  }

  // A resource tied to a project shows only in that project's scenes.
  const shows = (r) => r && (!r.project || scene.kind !== 'app' || samePath(r.project, scene.project?.path));
  const inScene = new Set(roster.sessions.map((s) => s.label));
  const others = new Map();
  for (const s of [...sessions].sort((a, b) => (a.lastActivityAt ?? 0) - (b.lastActivityAt ?? 0))) {
    if (!s.archived && s.label && !inScene.has(s.label)) others.set(s.label, s.title);
  }

  const state = derive({
    board: scene.title, now, staleS: config.staleS, roster, others,
    queue: shows(config.slots) ? { ...readSlots(config.slots.dir), name: config.slots.name } : null,
    lease: shows(config.lease) ? { ...readLease(config.lease.dir), name: config.lease.name } : null,
  });

  const nav = {
    projects: index.projects.map((p) => ({
      name: p.name,
      path: p.path,
      needsYou: p.orchestrators.reduce((n, o) => n + o.needsYou, 0),
      orchestrators: p.orchestrators.map((o) => ({
        id: o.session.id, title: o.session.title, needsYou: o.needsYou, working: o.working,
        size: o.size, lastActivityAt: o.lastActivityAt,
      })),
    })),
    boards: rosterBoards.map((b) => ({ id: `board:${b}`, title: b })),
  };
  return { ...state, scene, nav };
}

export function serve(config, port, { fallback = null } = {}) {
  const server = http.createServer((req, res) => {
    // Only answer to this machine's own names, so another website cannot read the board.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    try {
      if (url.pathname === '/') {
        res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(fs.readFileSync(PAGE));
      } else if (url.pathname === '/favicon.ico') {
        res.writeHead(204, headers).end(); // the page sets its own icon
      } else if (url.pathname === '/api/state') {
        const body = snapshot(config, url.searchParams.get('scene'), { fallback });
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      } else {
        res.writeHead(404, headers).end('not found');
      }
    } catch (e) {
      res.writeHead(500, headers).end(String(e && e.message));
    }
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `session-board: port ${port} is in use; pass --port <N>` : `session-board: ${e.message}`);
    process.exit(1);
  });
  // The first read of the app's records is the slow one; do it before anyone waits.
  if (config.claudeDir) readClaudeSessions(config.claudeDir);
  server.listen(port, '127.0.0.1', () => {
    console.error(`session-board: http://127.0.0.1:${server.address().port}/ (Ctrl-C stops)`);
  });
  return server;
}
