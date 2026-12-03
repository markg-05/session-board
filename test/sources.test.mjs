// The readers for the slot and lease folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readLease, readSlots } from '../src/sources.mjs';


function deadPid() {
  return spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString() * 1;
}

test('readSlots skips slots and waiters whose process has died', () => {
  const q = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-queue-'));
  const dead = deadPid();
  fs.writeFileSync(path.join(q, 'slots'), '2\n');
  for (const [slot, pid] of [[1, process.pid], [2, dead]]) {
    fs.mkdirSync(path.join(q, `slot-${slot}`));
    fs.writeFileSync(path.join(q, `slot-${slot}`, 'pid'), `${pid}\n`);
    fs.writeFileSync(path.join(q, `slot-${slot}`, 'owner'), `wt-${slot} pid ${pid} since 23:01:02: sh -c ios/scripts/build.sh\n`);
  }
  fs.writeFileSync(path.join(q, `waiting-${process.pid}`), `wt-w pid ${process.pid} since 23:05:00: sh -c ios/scripts/test.sh\n`);
  fs.writeFileSync(path.join(q, `waiting-${dead}`), `wt-gone pid ${dead} since 23:05:00: true\n`);
  const r = readSlots(q);
  assert.equal(r.count, 2);
  assert.deepEqual(r.holders.map((h) => [h.slot, h.label]), [[1, 'wt-1']]);
  assert.deepEqual(r.waiters.map((w) => w.label), ['wt-w']);
  fs.rmSync(q, { recursive: true });
});

test('readLease skips holds whose checkout is gone and resets whose process died', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-lease-'));
  fs.mkdirSync(path.join(d, 'holds'));
  fs.writeFileSync(path.join(d, 'holds', 'wt-here'), `${d}\nsince 23:10:36: testing against seeded data\n`);
  fs.writeFileSync(path.join(d, 'holds', 'wt-gone'), `${d}/no-such-checkout\nsince 23:10:36: gone\n`);
  fs.writeFileSync(path.join(d, 'resetting'), `${deadPid()}\nwt-r since 23:11:44, from /x\n`);
  fs.writeFileSync(path.join(d, 'last-reset'), '2026-12-02 23:41:08 by wt-r from /x/wt-r (claude/branch)\n');
  let r = readLease(d);
  assert.deepEqual(r.holds.map((h) => [h.label, h.reason]), [['wt-here', 'testing against seeded data']]);
  assert.equal(r.reset, null);
  assert.deepEqual(r.lastReset, { text: '2026-12-02 23:41:08 by wt-r from /x/wt-r (claude/branch)', at: '2026-12-02 23:41:08', by: 'wt-r', from: '/x/wt-r', branch: 'claude/branch' });
  fs.writeFileSync(path.join(d, 'resetting'), `${process.pid}\nwt-r since 23:11:44, from /x/wt-r\n`);
  r = readLease(d);
  assert.deepEqual([r.reset.label, r.reset.from], ['wt-r', '/x/wt-r']);
  fs.rmSync(d, { recursive: true });
});
