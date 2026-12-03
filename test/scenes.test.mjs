// Family trees, hats and how the app's status turns into a place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derive } from '../src/derive.mjs';
import { appPhase, assignHats, crumbs, indexSessions, sceneSessions } from '../src/scenes.mjs';

const NOW = Date.parse('2026-12-03T10:00:00Z');
const min = (n) => NOW - n * 60000;

function session(id, extra = {}) {
  return {
    id, title: id, parentId: null, cwd: '/code/app', project: '/code/app', label: id, branch: '', archived: false,
    createdAt: min(100), lastActivityAt: min(5), turnEdgeAt: min(5), working: false,
    status: { category: 'completed', detail: '', needsAction: '' }, awaitingPerson: false, prs: [], ...extra,
  };
}

const tree = () => [
  session('local_root', { title: 'Triage', label: 'app', lastActivityAt: min(30) }),
  session('local_a', { parentId: 'local_root', createdAt: min(90), working: true, lastActivityAt: min(1) }),
  session('local_b', { parentId: 'local_root', createdAt: min(80), status: { category: 'blocked', detail: '', needsAction: 'Approve the plan' } }),
  session('local_gone', { parentId: 'local_root', archived: true }),
  session('local_a1', { parentId: 'local_a', createdAt: min(20) }),
  session('local_solo', { project: '/code/other', lastActivityAt: min(2) }),
  session('local_old', { project: '/code/other', archived: true, lastActivityAt: min(500) }),
  session('local_old_kid', { parentId: 'local_old', project: '/code/other', lastActivityAt: min(400) }),
];

test('orchestrators are the tops of trees with open sessions, grouped by project', () => {
  const index = indexSessions(tree());
  assert.deepEqual(index.orchestrators.map((o) => o.session.id), ['local_root', 'local_old']);
  assert.deepEqual(index.projects.map((p) => [p.name, p.orchestrators.length]), [['app', 1], ['other', 1]]);
  const root = index.orchestrators[0];
  assert.deepEqual([root.size, root.needsYou, root.working, root.lastActivityAt], [3, 1, 1, min(1)]);
  assert.deepEqual(index.childrenOf('local_root').map((s) => s.id), ['local_a', 'local_b'], 'archived children are left out');
});

test('a scene is its lead and the children still open, with a trail back up', () => {
  const index = indexSessions(tree());
  const scene = sceneSessions(index, 'local_root', { now: NOW });
  assert.deepEqual(scene.sessions.map((s) => [s.id, s.lead, s.childCount]), [['local_root', true, 2], ['local_a', false, 1], ['local_b', false, 0]]);
  assert.equal(scene.sessions[0].badge, 'crown');
  assert.deepEqual(crumbs(index, 'local_a1').map((c) => c.id), ['local_root', 'local_a', 'local_a1']);
});

test('a session keeps its hat when you zoom into it, and its children never share it', () => {
  const index = indexSessions(tree());
  const top = sceneSessions(index, 'local_root', { now: NOW });
  const hatInTop = top.sessions.find((s) => s.id === 'local_a').badge;
  const zoomed = sceneSessions(index, 'local_a', { now: NOW });
  assert.equal(zoomed.sessions[0].badge, hatInTop);
  assert.notEqual(zoomed.sessions[1].badge, hatInTop);
});

test('hats are unique among siblings and stay put when another sibling arrives', () => {
  const kids = Array.from({ length: 6 }, (_, i) => session(`local_k${i}`));
  const first = assignHats(kids.slice(0, 5));
  const later = assignHats(kids);
  assert.equal(new Set(first.values()).size, 5);
  for (const [id, hat] of first) assert.equal(later.get(id), hat);
  assert.equal([...later.values()].includes('crown'), false);
});

test("the app's status picks the place", () => {
  const place = (s, reported = null) => {
    const out = derive({ board: 't', now: NOW, staleS: 600, roster: { exists: true, sessions: [{ id: s.id, label: s.label, title: s.id, badge: '', added: s.createdAt, phase: appPhase(s, reported, NOW, 600), source: 'app' }] }, queue: null, lease: null });
    return [out.actors[0].place, out.actors[0].state];
  };
  assert.deepEqual(place(session('local_x', { status: { category: 'blocked', detail: '', needsAction: 'Pick one' } })), ['door', 'Waiting for you']);
  assert.deepEqual(place(session('local_x', { awaitingPerson: true })), ['door', 'Waiting for you']);
  assert.deepEqual(place(session('local_x', { status: { category: 'review_ready', detail: '', needsAction: '' } })), ['garden', 'Ready for review']);
  assert.deepEqual(place(session('local_x')), ['garden', 'Done']);
  assert.deepEqual(place(session('local_x', { status: { category: '', detail: '', needsAction: '' } })), ['garden', 'Idle']);
  assert.deepEqual(place(session('local_x', { working: true, lastActivityAt: min(2) })), ['desk', 'Working']);
  assert.deepEqual(place(session('local_x', { working: true, lastActivityAt: min(25), turnEdgeAt: min(30) })), ['nap', 'Working, but nothing new lately']);
  // A phase it reported during this turn adds detail.
  const queued = { phase: 'reading', since: min(2), beat: min(1), note: 'the spec' };
  assert.deepEqual(place(session('local_x', { working: true, lastActivityAt: min(1), turnEdgeAt: min(3) }), queued), ['desk', 'Reading']);
  // A phase from before this turn is ignored.
  const stale = { phase: 'reading', since: min(40), beat: min(40), note: '' };
  assert.deepEqual(place(session('local_x', { working: true, lastActivityAt: min(1), turnEdgeAt: min(3) }), stale), ['desk', 'Working']);
});

test('a loop in the parent links does not hang', () => {
  const index = indexSessions([session('local_a', { parentId: 'local_b' }), session('local_b', { parentId: 'local_a' })]);
  const scene = sceneSessions(index, 'local_a', { now: NOW });
  assert.equal(scene.sessions[0].id, 'local_a');
  assert.equal(crumbs(index, 'local_a').length <= 21, true);
});

test('a record with no start time still gets its place', () => {
  const index = indexSessions([session('local_x', { createdAt: null, status: { category: 'blocked', detail: '', needsAction: 'Pick one' } })]);
  const { sessions } = sceneSessions(index, 'local_x', { now: NOW });
  const out = derive({ board: 't', now: NOW, staleS: 600, roster: { exists: true, sessions }, queue: null, lease: null });
  assert.equal(out.actors[0].place, 'door');
});

test('when sessions share a checkout folder, its hold goes to the orchestrator only', () => {
  const index = indexSessions([
    session('local_root', { label: 'app' }),
    session('local_kid', { parentId: 'local_root', label: 'app', working: true, lastActivityAt: min(1) }),
  ]);
  const { sessions } = sceneSessions(index, 'local_root', { now: NOW });
  const out = derive({
    board: 't', now: NOW, staleS: 600, roster: { exists: true, sessions }, queue: null,
    lease: { holds: [{ label: 'app', checkout: '/', reason: 'testing', since: min(10) }], reset: null, lastReset: null },
  });
  assert.deepEqual(out.actors.map((a) => [a.id, a.place]), [['local_root', 'well'], ['local_kid', 'desk']]);
  assert.match(out.warnings[0], /2 sessions work in the app folder/);
});
