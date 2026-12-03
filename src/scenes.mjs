// Turns the app's sessions into family trees: projects, the orchestrators in each,
// and a scene for any session that has children of its own.
import path from 'node:path';

// Hats for discovered sessions. The orchestrator always wears the crown.
export const HATS = ['bell', 'keypad', 'camera', 'note', 'star', 'heart', 'leaf', 'moon', 'flower', 'key', 'flag', 'bolt', 'sun', 'drop'];

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Someone is waiting on you when the turn has ended and its summary asks for you.
export function needsYou(s) {
  return !s.working && (s.awaitingPerson || s.status.category === 'blocked' || !!s.status.needsAction);
}

export function indexSessions(sessions) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const kids = new Map();
  for (const s of sessions) {
    if (s.archived || !s.parentId || !byId.has(s.parentId)) continue;
    if (!kids.has(s.parentId)) kids.set(s.parentId, []);
    kids.get(s.parentId).push(s);
  }
  for (const list of kids.values()) list.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id));
  const childrenOf = (id) => kids.get(id) || [];
  const descendants = (id) => childrenOf(id).flatMap((c) => [c, ...descendants(c.id)]);

  // An orchestrator is the top of a tree with at least one session still open below it.
  const orchestrators = sessions
    .filter((s) => !(s.parentId && byId.has(s.parentId)) && childrenOf(s.id).length > 0)
    .map((s) => {
      const tree = [s, ...descendants(s.id)].filter((x) => !x.archived);
      return {
        session: s,
        lastActivityAt: Math.max(...tree.map((x) => x.lastActivityAt ?? 0)),
        size: tree.length - (s.archived ? 0 : 1),
        needsYou: tree.filter(needsYou).length,
        working: tree.filter((x) => x.working).length,
      };
    })
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt);

  // Tabs keep their places: projects A to Z, and orchestrators newest first.
  // (`orchestrators` itself stays busiest first, to pick the scene to open.)
  const projects = [];
  for (const o of orchestrators) {
    const key = o.session.project || '(no folder)';
    let p = projects.find((x) => x.path === key);
    if (!p) { p = { path: key, name: path.basename(key) || key, orchestrators: [] }; projects.push(p); }
    p.orchestrators.push(o);
  }
  projects.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  for (const p of projects) {
    p.orchestrators = [...p.orchestrators].sort((a, b) => (b.session.createdAt ?? 0) - (a.session.createdAt ?? 0) || a.session.id.localeCompare(b.session.id));
  }

  return { byId, childrenOf, descendants, orchestrators, projects };
}

// Hats stay put: siblings are taken in the order they started, and each takes the
// first free hat from a starting point picked by its id. `reserved` keeps the
// parent's hat off its children, so a parent and child never look alike.
export function assignHats(sessions, reserved = []) {
  const taken = new Set(reserved);
  const hats = new Map();
  for (const s of sessions) {
    const start = hash(s.id) % HATS.length;
    let pickHat = null;
    for (let i = 0; i < HATS.length && !pickHat; i++) {
      const h = HATS[(start + i) % HATS.length];
      if (!taken.has(h)) pickHat = h;
    }
    hats.set(s.id, pickHat || `beanie-${s.id}`);
    if (pickHat) taken.add(pickHat);
  }
  return hats;
}

// What the board would show if the session had reported a phase itself.
// A phase it did report during the current turn adds detail while it works.
export function appPhase(s, reported, now, staleS) {
  const edge = s.turnEdgeAt ?? s.lastActivityAt ?? s.createdAt ?? now;
  if (!s.working) {
    if (needsYou(s)) {
      return { phase: 'waiting-for-user', since: edge, beat: edge, note: s.status.needsAction || s.status.detail, state: 'Waiting for you' };
    }
    const c = s.status.category;
    const state = c === 'review_ready' ? 'Ready for review' : c === 'completed' ? 'Done' : 'Idle';
    return { phase: 'done', since: edge, beat: edge, note: s.status.detail, state };
  }
  // Quiet is judged by whichever is newer: the report or the app's own activity.
  if (reported && reported.beat >= edge - 2000) return { ...reported, beat: Math.max(reported.beat, s.lastActivityAt ?? 0) };
  return { phase: 'implementing', since: edge, beat: s.lastActivityAt ?? edge, note: '', state: 'Working' };
}

// A session's hat is the same in every scene: the top of a tree wears the crown,
// and everyone else the hat they get among their siblings.
export function hatOf(index, id, memo = new Map()) {
  if (memo.has(id)) return memo.get(id);
  const s = index.byId.get(id);
  let hat = 'crown';
  memo.set(id, hat); // a loop in the parent links ends here instead of recursing forever
  if (s && s.parentId && index.byId.has(s.parentId)) {
    hat = assignHats(index.childrenOf(s.parentId), [hatOf(index, s.parentId, memo)]).get(id) || hat;
  }
  memo.set(id, hat);
  return hat;
}

export function crumbs(index, id) {
  const out = [];
  for (let s = index.byId.get(id); s; s = s.parentId ? index.byId.get(s.parentId) : null) {
    out.unshift({ id: s.id, title: s.title });
    if (out.length > 20) break;
  }
  return out;
}

// The scene for one session: it, plus its children still open.
export function sceneSessions(index, id, { reportedPhase = () => null, now = Date.now(), staleS = 600 } = {}) {
  const lead = index.byId.get(id);
  if (!lead) return null;
  const members = index.childrenOf(lead.id);
  const leadHat = hatOf(index, lead.id);
  const hats = assignHats(members, [leadHat]);
  const toActor = (s, isLead) => ({
    id: s.id,
    label: s.label,
    title: s.title,
    badge: isLead ? leadHat : hats.get(s.id),
    added: s.createdAt ?? null, // unknown, rather than 'just now', which would hide every phase
    phase: appPhase(s, reportedPhase(s.label), now, staleS),
    source: 'app',
    lead: isLead,
    childCount: index.childrenOf(s.id).length,
    branch: s.branch,
    prs: s.prs,
  });
  return {
    lead,
    sessions: [toActor(lead, true), ...members.map((s) => toActor(s, false))],
  };
}
