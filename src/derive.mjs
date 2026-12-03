// Where each session stands on the board. What is on disk (a slot, a waiter
// record, a hold, a reset) wins over what a session says about itself.

// How long a wait gets before the page flags it: in line for a bench, and for a reset.
export const LONG_WAIT_MS = { line: 20 * 60000, reset: 10 * 60000 };

// Where each self-reported phase belongs when nothing on disk says otherwise.
const HOME_OF = {
  reading: 'desk', implementing: 'desk', queued: 'line', building: 'bench',
  simulator: 'bench', 'waiting-for-user': 'door', done: 'garden',
};
const BENCH_PHASES = ['queued', 'building', 'simulator'];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};
// Worktree folders often end in a random suffix; drop it for display.
const pretty = (s) => s.replace(/-[0-9a-f]{6}$/, '');

// A queued command is often a long `sh -c` chain; name the scripts it runs instead.
export function summarize(command) {
  const steps = [];
  for (const m of command.matchAll(/(?:[\w.-]+\/)*([\w-]+\.sh)\b|xcodebuild\b|simctl boot\b/g)) {
    const step = m[1] || (m[0].startsWith('simctl') ? 'simulator' : 'xcodebuild');
    if (!steps.includes(step)) steps.push(step);
  }
  if (steps.length) return steps.join(', then ');
  return command.length > 120 ? `${command.slice(0, 117)}…` : command;
}

const NO_SLOTS = { count: 0, holders: [], waiters: [] };
const NO_LEASE = { holds: [], reset: null, lastReset: null };

// queue and lease are null when that resource is not configured. `others` names
// labels held by sessions elsewhere on the machine, so strangers get real titles.
export function derive({ board, roster, queue, lease, now = Date.now(), staleS = 600, others = new Map() }) {
  const q = queue || NO_SLOTS;
  const l = lease || NO_LEASE;
  const leaseWord = (lease?.name || 'database').toLowerCase();
  const known = new Set(roster.sessions.map((s) => s.label));
  const actors = roster.sessions.map((s) => ({ ...s, stranger: false }));
  // Anyone holding or waiting for a shared resource who is not on this board.
  const strangerLabels = [
    ...q.holders.map((h) => h.label), ...q.waiters.map((w) => w.label),
    ...l.holds.map((h) => h.label), ...(l.reset ? [l.reset.label] : []),
  ];
  for (const label of new Set(strangerLabels)) {
    if (known.has(label)) continue;
    actors.push({ id: `label:${label}`, label, title: others.get(label) || pretty(label), badge: '', added: null, phase: null, stranger: true });
  }

  // Resources are recorded by checkout folder. When several sessions share one (the
  // main checkout, say), what's held from it goes to the first of them: the
  // orchestrator when it is among them, since it is listed first.
  const owner = new Map();
  for (const a of actors) if (!owner.has(a.label)) owner.set(a.label, a.id);
  const allBusy = !!queue && q.holders.length >= q.count;
  const out = [];
  const ghosts = [];
  for (const a of actors) {
    const mine = owner.get(a.label) === a.id;
    const slots = mine ? q.holders.filter((h) => h.label === a.label) : [];
    const waiter = mine && q.waiters.find((w) => w.label === a.label);
    const hold = mine && l.holds.find((h) => h.label === a.label);
    const resetting = mine && !!l.reset && l.reset.label === a.label;
    let ph = a.phase;
    if (ph && a.added && ph.beat < a.added - 1000) ph = null; // left over from an earlier roster entry
    const heard = ph ? now - ph.beat : null;
    const exempt = ph && (ph.phase === 'waiting-for-user' || ph.phase === 'done');
    const silent = a.stranger ? false : ph ? (!exempt && heard > staleS * 1000) : (now - a.added > staleS * 1000);

    let place; let pose; let since; let state; let slot = null; let unconfirmed = false; let dozing = false;
    if (ph && ph.phase === 'waiting-for-user') {
      place = 'door'; pose = 'wave'; since = ph.since; state = ph.state || 'Waiting for you';
    } else if (slots.length) {
      const h = slots[0];
      slot = h.slot;
      const sim = ph && (ph.phase === 'simulator' || ph.phase === 'building') ? ph.phase === 'simulator'
        : !/(build|test)\.sh|xcodebuild/.test(h.command) && /simctl|simulator|test-ui/i.test(h.command);
      place = 'bench'; pose = sim ? 'sim' : 'build'; since = h.since;
      state = `Bench ${h.slot} · ${sim ? 'simulator' : 'building'}`;
    } else if (resetting) {
      const others = l.holds.filter((h) => h.label !== a.label);
      place = 'well'; pose = 'bucket'; since = l.reset.since;
      state = others.length ? `Wants a ${leaseWord} reset · waiting on ${plural(others.length, 'holder')}` : `Resetting the ${leaseWord}`;
    } else if (waiter) {
      place = 'line'; pose = 'wait'; since = waiter.since; state = 'In line for a bench';
    } else if (queue && ph && ph.phase === 'queued' && (allBusy || !silent)) {
      // A queue script that records no waiters: believe the session while every bench is busy.
      place = 'line'; pose = silent ? 'doze' : 'wait'; since = ph.since; unconfirmed = true; dozing = silent;
      state = 'In line for a bench (self-reported)';
    } else if (hold) {
      place = 'well'; since = hold.since;
      if (ph && ph.phase === 'done') { pose = 'rest'; state = `Done, but still holding the ${leaseWord}`; }
      else { pose = silent ? 'doze' : 'hold'; dozing = silent; state = `Holding the ${leaseWord}`; }
    } else if (silent) {
      place = 'nap'; pose = 'sleep'; since = ph ? ph.beat : a.added;
      state = a.source === 'app' ? 'Working, but nothing new lately'
        : ph ? `Not heard from (last said ${ph.phase})` : 'Never reported';
    } else if (ph && ph.phase === 'done') {
      place = 'garden'; pose = 'rest'; since = ph.since; state = ph.state || 'Done';
    } else {
      place = 'desk'; since = ph ? ph.since : a.added;
      const p = ph ? ph.phase : null;
      pose = p === 'reading' || !p ? 'read' : 'type';
      const word = p ? p[0].toUpperCase() + p.slice(1) : '';
      state = !p ? 'Not reported yet'
        : ph.state ? ph.state
          : !queue ? word
          : p === 'building' || p === 'simulator' ? `Says ${p}, holds no bench`
            : p === 'queued' ? 'Says queued, a bench is free'
              : word;
    }

    const home = ph && !queue && BENCH_PHASES.includes(ph.phase) ? 'desk' : ph && HOME_OF[ph.phase];
    // A phase the board made up from the app's record isn't something the session said.
    const says = ph && !ph.state && home !== place ? ph.phase : null;
    const holds = [];
    for (const h of slots) holds.push({ kind: 'bench', slot: h.slot, since: h.since, detail: summarize(h.command) });
    if (hold) holds.push({ kind: 'lease', since: hold.since, detail: hold.reason });
    if (resetting) holds.push({ kind: 'reset', since: l.reset.since, detail: `from ${l.reset.from}` });
    if (waiter) holds.push({ kind: 'line', since: waiter.since, detail: summarize(waiter.command) });

    out.push({
      id: a.id, label: a.label, title: a.title, badge: a.badge, stranger: a.stranger,
      source: a.source || 'roster', lead: !!a.lead, childCount: a.childCount || 0, branch: a.branch || '', prs: a.prs || [],
      place, pose, since, state, slot, unconfirmed, dozing, silent, says,
      phase: ph ? ph.phase : null, note: ph ? ph.note : '', heardAgo: heard, holds,
      waitingOn: resetting ? l.holds.filter((h) => h.label !== a.label).map((h) => h.label) : [],
      waitedLong: (place === 'line' && now - since >= LONG_WAIT_MS.line)
        || (pose === 'bucket' && now - since >= LONG_WAIT_MS.reset),
    });
    for (const h of slots) if (place !== 'bench' || h.slot !== slot) ghosts.push({ id: a.id, place: 'bench', slot: h.slot, away: place });
    if (hold && place !== 'well') ghosts.push({ id: a.id, place: 'well', role: 'hold', away: place });
    if (resetting && place !== 'well') ghosts.push({ id: a.id, place: 'well', role: 'reset', away: place });
  }

  // The line, in arrival order.
  const line = out.filter((a) => a.place === 'line').sort((x, y) => x.since - y.since);
  line.forEach((a, i) => { a.position = i + 1; a.state = `${ordinal(i + 1)} in line for a bench${a.unconfirmed ? ' (self-reported)' : ''}`; });

  const warnings = [];
  if (!roster.exists) warnings.push(`No roster for board "${board}" yet. Showing only who holds or waits for a shared resource.`);
  const labelCount = {};
  for (const s of roster.sessions) labelCount[s.label] = (labelCount[s.label] || 0) + 1;
  const anyHeld = new Set([...q.holders, ...q.waiters, ...l.holds].map((x) => x.label).concat(l.reset ? [l.reset.label] : []));
  for (const [label, n] of Object.entries(labelCount)) {
    if (n < 2 || !anyHeld.has(label)) continue;
    const first = roster.sessions.find((x) => x.label === label);
    warnings.push(`${n} sessions work in the ${label} folder. What's held from it is shown on ${first.title}.`);
  }

  return {
    board, now, staleAfterS: staleS,
    benches: queue ? { name: queue.name || 'Benches', count: q.count, busy: q.holders.length, waiting: line.length, waiterRecords: q.waiters.length } : null,
    database: lease ? {
      name: lease.name || 'Database',
      holders: l.holds.length,
      reset: l.reset ? { label: l.reset.label, since: l.reset.since, from: l.reset.from } : null,
      lastReset: l.lastReset,
    } : null,
    actors: out, ghosts, warnings,
  };
}
