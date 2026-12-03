// Reading the Claude app's session records, against made-up records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isWorking, readClaudeSessions } from '../src/claude.mjs';

const NOW = Date.parse('2026-12-03T10:00:00Z');
const s = (n) => NOW - n * 1000;

test('a turn is running when replies came after the last summary', () => {
  assert.equal(isWorking({ lastActivityAt: s(60), lastTurnEdgeAt: s(70), latestUserFrameAt: s(70), postTurnSummaryFor: 'a', lastAssistantUuid: 'b' }, NOW), true);
});

test('activity alone does not mean working when the last turn was summarised', () => {
  // The app bumps activity for things like a merged PR.
  assert.equal(isWorking({ lastActivityAt: s(600), lastTurnEdgeAt: s(1200), latestUserFrameAt: s(1240), postTurnSummaryFor: 'b', lastAssistantUuid: 'b' }, NOW), false);
});

test('a turn that just started on your message counts as working', () => {
  assert.equal(isWorking({ lastActivityAt: s(10), lastTurnEdgeAt: s(10), latestUserFrameAt: s(11), postTurnSummaryFor: 'b', lastAssistantUuid: 'b' }, NOW), true);
  assert.equal(isWorking({ lastActivityAt: s(900), lastTurnEdgeAt: s(900), latestUserFrameAt: s(903), postTurnSummaryFor: 'b', lastAssistantUuid: 'b' }, NOW), false);
});

test('without summaries, activity after the last edge means working', () => {
  assert.equal(isWorking({ lastActivityAt: s(30), lastTurnEdgeAt: s(300) }, NOW), true);
  assert.equal(isWorking({ lastActivityAt: s(300), lastTurnEdgeAt: s(300) }, NOW), false);
});

test('a record left mid-turn for hours is not working', () => {
  assert.equal(isWorking({ lastActivityAt: s(7 * 3600), lastTurnEdgeAt: s(8 * 3600), postTurnSummaryFor: 'a', lastAssistantUuid: 'b' }, NOW), false);
});

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-claude-'));
  const env = path.join(dir, 'account-1', 'env-1');
  fs.mkdirSync(path.join(env, 'deleted_abc'), { recursive: true });
  const write = (id, record) => fs.writeFileSync(path.join(env, `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, ...record }));
  return { dir, env, write, done: () => fs.rmSync(dir, { recursive: true }) };
}

test('records are read for the fields the board shows and nothing else', () => {
  const st = store();
  st.write('parent', {
    title: 'Triage', cwd: '/code/app', originCwd: '/code/app', createdAt: s(900), lastActivityAt: s(60), lastTurnEdgeAt: s(60),
    postTurnSummary: { status_category: 'blocked', status_detail: 'Asked which fix', needs_action: 'Pick a fix', summarizes_uuid: 'x' },
    postTurnSummaryFor: 'x', lastAssistantUuid: 'x', enabledMcpTools: { secret: true }, pendingSystemReminder: 'private',
    prs: [{ prNumber: 7, url: 'https://github.com/o/r/pull/7', state: 'OPEN', branch: 'b' }, { prNumber: 'x' }],
  });
  st.write('child', {
    title: 'Fix login', cwd: '/code/app/.claude/worktrees/fix-login-1a2b3c', worktreeName: 'fix-login-1a2b3c',
    originCwd: '/code/app', spawnedFrom: { sessionId: 'local_parent', name: 'fix-login' }, isArchived: false, branch: 'claude/fix-login',
  });
  fs.writeFileSync(path.join(st.env, 'local_broken.json'), '{ nope');
  fs.writeFileSync(path.join(st.env, 'notes.txt'), 'ignored');
  fs.writeFileSync(path.join(st.env, 'deleted_abc', 'local_gone.json'), JSON.stringify({ sessionId: 'local_gone' }));

  const got = readClaudeSessions(st.dir, NOW).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(got.map((x) => x.id), ['local_child', 'local_parent']);
  const [child, parent] = got;
  assert.deepEqual([child.parentId, child.label, child.project, child.branch], ['local_parent', 'fix-login-1a2b3c', '/code/app', 'claude/fix-login']);
  assert.deepEqual([parent.label, parent.status.needsAction, parent.working], ['app', 'Pick a fix', false]);
  assert.deepEqual(parent.prs, [{ number: 7, url: 'https://github.com/o/r/pull/7', state: 'OPEN' }]);
  assert.equal(JSON.stringify(got).includes('private'), false);
  assert.equal(JSON.stringify(got).includes('secret'), false);
  st.done();
});

test('a record is read again only when it changes', () => {
  const st = store();
  st.write('one', { title: 'First', cwd: '/x' });
  const file = path.join(st.env, 'local_one.json');
  const mtime = new Date(Math.floor(Date.now() / 1000) * 1000 - 60000);
  fs.utimesSync(file, mtime, mtime);
  assert.equal(readClaudeSessions(st.dir, NOW)[0].title, 'First');
  st.write('one', { title: 'Other', cwd: '/x' }); // same size
  fs.utimesSync(file, mtime, mtime);
  assert.equal(readClaudeSessions(st.dir, NOW)[0].title, 'First', 'unchanged mtime and size: cached');
  fs.utimesSync(file, new Date(mtime.getTime() + 5000), new Date(mtime.getTime() + 5000));
  assert.equal(readClaudeSessions(st.dir, NOW)[0].title, 'Other');
  st.done();
});
