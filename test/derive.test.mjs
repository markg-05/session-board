// Where each session stands on the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derive, LONG_WAIT_MS } from '../src/derive.mjs';

const NOW = Date.parse('2026-12-02T23:30:00Z');
const min = (n) => NOW - n * 60000;

function session(id, label, { phase, since = 5, heard = since, note = '', added = 60 } = {}) {
  return {
    id, label, title: id, badge: '', added: min(added),
    phase: phase ? { phase, since: min(since), beat: min(heard), note } : null,
  };
}

function board({ sessions = [], count = 2, holders = [], waiters = [], holds = [], reset = null, slots = true, lease = true } = {}) {
  return derive({
    board: 'test', now: NOW, staleS: 600,
    roster: { exists: true, sessions },
    queue: !slots ? null : {
      count,
      holders: holders.map(([slot, label, ago, command = 'sh -c ios/scripts/build.sh']) => ({ slot, label, pid: 1, command, since: min(ago) })),
      waiters: waiters.map(([label, ago]) => ({ label, pid: 1, command: '', since: min(ago) })),
    },
    lease: !lease ? null : {
      holds: holds.map(([label, ago]) => ({ label, checkout: '/', reason: 'testing', since: min(ago) })),
      reset: reset ? { label: reset[0], since: min(reset[1]), from: '/' } : null,
      lastReset: null,
    },
  });
}
const find = (s, id) => s.actors.find((a) => a.id === id);

test('a session holding a bench stands at it, whatever its phase says', () => {
  const s = board({ sessions: [session('a', 'wt-a', { phase: 'implementing', heard: 40 })], holders: [[1, 'wt-a', 3]] });
  const a = find(s, 'a');
  assert.equal(a.place, 'bench');
  assert.equal(a.slot, 1);
  assert.equal(a.says, 'implementing');
  assert.equal(a.pose, 'build');
});

test('the bench pose follows the phase, then the queued command', () => {
  const sim = board({ sessions: [session('a', 'wt-a', { phase: 'simulator' })], holders: [[1, 'wt-a', 3]] });
  assert.equal(find(sim, 'a').pose, 'sim');
  const boot = board({ sessions: [session('a', 'wt-a')], holders: [[1, 'wt-a', 3, 'sh -c xcrun simctl boot X; sleep 5']] });
  assert.equal(find(boot, 'a').pose, 'sim');
});

test('waiting for the user wins the doorstep and leaves ghosts on what it holds', () => {
  const s = board({
    sessions: [session('a', 'wt-a', { phase: 'waiting-for-user', heard: 45 })],
    holders: [[2, 'wt-a', 10]], holds: [['wt-a', 30]],
  });
  const a = find(s, 'a');
  assert.equal(a.place, 'door');
  assert.equal(a.silent, false, 'waiting for the user never goes quiet');
  assert.deepEqual(s.ghosts.map((g) => [g.place, g.slot ?? g.role]).sort(), [['bench', 2], ['well', 'hold']]);
});

test('the line runs in arrival order, mixing waiter records and self-reports', () => {
  const s = board({
    sessions: [
      session('a', 'wt-a', { phase: 'queued', since: 5 }),
      session('b', 'wt-b', { phase: 'reading', since: 30 }),
      session('c', 'wt-c', { phase: 'queued', since: 12 }),
    ],
    holders: [[1, 'other-1', 40], [2, 'other-2', 40]],
    waiters: [['wt-a', 25], ['wt-b', 8]],
  });
  assert.deepEqual(['a', 'c', 'b'].map((id) => find(s, id).position), [1, 2, 3]);
  assert.equal(find(s, 'c').unconfirmed, true);
  assert.equal(find(s, 'a').unconfirmed, false);
});

test('a quiet self-reported queue stays in line only while every bench is busy', () => {
  const quiet = session('a', 'wt-a', { phase: 'queued', since: 30 });
  const busy = board({ sessions: [quiet], holders: [[1, 'x', 5], [2, 'y', 5]] });
  assert.equal(find(busy, 'a').place, 'line');
  assert.equal(find(busy, 'a').pose, 'doze');
  const free = board({ sessions: [quiet], holders: [[1, 'x', 5]] });
  assert.equal(find(free, 'a').place, 'nap');
  const fresh = board({ sessions: [session('a', 'wt-a', { phase: 'queued', since: 1 })], holders: [[1, 'x', 5]] });
  assert.equal(find(fresh, 'a').place, 'line');
});

test('a reset request waits by the well on everyone else holding it', () => {
  const s = board({
    sessions: [session('r', 'wt-r', { phase: 'implementing' }), session('h', 'wt-h', { phase: 'reading' })],
    holds: [['wt-r', 20], ['wt-h', 40], ['outsider', 50]], reset: ['wt-r', 11],
  });
  const r = find(s, 'r');
  assert.equal(r.place, 'well');
  assert.equal(r.pose, 'bucket');
  assert.deepEqual(r.waitingOn.sort(), ['outsider', 'wt-h']);
  assert.equal(r.waitedLong, 11 * 60000 >= LONG_WAIT_MS.reset);
  assert.equal(find(s, 'h').place, 'well');
  assert.equal(s.actors.find((a) => a.label === 'outsider').stranger, true);
});

test('done but still holding the database stays at the well', () => {
  const s = board({ sessions: [session('a', 'wt-a', { phase: 'done', heard: 50 })], holds: [['wt-a', 60]] });
  assert.equal(find(s, 'a').place, 'well');
  assert.match(find(s, 'a').state, /still holding/);
});

test('quiet sessions nap; done sessions rest in the garden however long ago', () => {
  const s = board({
    sessions: [
      session('q', 'wt-q', { phase: 'implementing', since: 30, heard: 11 }),
      session('d', 'wt-d', { phase: 'done', since: 90, added: 120 }),
      session('f', 'wt-f', { phase: 'implementing', since: 30, heard: 9 }),
    ],
  });
  assert.equal(find(s, 'q').place, 'nap');
  assert.equal(find(s, 'd').place, 'garden');
  assert.equal(find(s, 'f').place, 'desk');
});

test('a phase written before the roster entry is ignored', () => {
  const s = board({ sessions: [session('a', 'wt-a', { phase: 'done', since: 90, added: 5 })] });
  assert.equal(find(s, 'a').phase, null);
  assert.equal(find(s, 'a').place, 'desk');
  const later = board({ sessions: [session('a', 'wt-a', { phase: 'done', since: 90, added: 120 })] });
  assert.equal(find(later, 'a').place, 'garden', 'a stale phase is dropped, not a fresh one');
});

test('a session that never reports naps once the quiet time passes', () => {
  assert.equal(find(board({ sessions: [session('a', 'wt-a', { added: 5 })] }), 'a').place, 'desk');
  assert.equal(find(board({ sessions: [session('a', 'wt-a', { added: 15 })] }), 'a').place, 'nap');
});

test('long waits in line are flagged', () => {
  const s = board({
    sessions: [session('a', 'wt-a'), session('b', 'wt-b')],
    holders: [[1, 'x', 5], [2, 'y', 5]], waiters: [['wt-a', 25], ['wt-b', 3]],
  });
  assert.equal(find(s, 'a').waitedLong, true);
  assert.equal(find(s, 'b').waitedLong, false);
});

test('without a slots resource, bench phases stay at the desk and there are no benches', () => {
  const s = board({
    slots: false,
    sessions: [session('q', 'wt-q', { phase: 'queued' }), session('b', 'wt-b', { phase: 'building' })],
  });
  assert.equal(s.benches, null);
  assert.deepEqual([find(s, 'q').place, find(s, 'b').place], ['desk', 'desk']);
  assert.deepEqual([find(s, 'q').says, find(s, 'b').pose], [null, 'type']);
});

test('without a lease resource there is no well', () => {
  const s = board({ lease: false, sessions: [session('a', 'wt-a', { phase: 'reading' })] });
  assert.equal(s.database, null);
  assert.equal(find(s, 'a').place, 'desk');
});
