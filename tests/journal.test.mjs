import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, chmodSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixture } from "../plugins/project-k/skills/project-k/scripts/simulation.mjs";
import { setup, advance } from "../plugins/project-k/skills/project-k/scripts/native.mjs";
import { openJournal } from "../plugins/project-k/skills/project-k/scripts/journal.mjs";

function sandbox(t) {
  const folder = mkdtempSync(join(tmpdir(), "private-journal-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("two independent SQLite handles reject stale writes and reopen the same job", async t => {
  const root = sandbox(t);
  const f = fixture();
  f.plan.tasks.length = 1;
  delete f.config.space;
  Object.assign(f.config, { kind: "file", durable: true });
  const { binding } = setup(f.config);
  const init = { initialize: true };
  assert.throws(() => openJournal(root, binding));
  const db = openJournal(root, binding, init);
  const peer = openJournal(root, binding);
  assert.throws(() => openJournal(root, binding, init));
  assert.equal((await advance({ ...f.host, ...db }, f.plan)).status, "reserved");
  assert.equal(peer.cas(binding, 0, { binding, rev: 1, runs: [] }), false);
  db.close();
  peer.close();
  const restarted = openJournal(root, binding);
  assert.equal((await advance({ ...f.host, ...restarted }, f.plan)).status, "waiting");
  assert.equal(f.jobs.size, 1);
  assert.equal(restarted.read(binding).rev, 2);
  restarted.close();
  assert.throws(() => openJournal(root, "0".repeat(64)));
});

test("reject public, linked and repository paths before creating state", t => {
  const dir = sandbox(t);
  const init = path => openJournal(path, "a".repeat(64), { initialize: true });
  chmodSync(dir, 0o755);
  assert.throws(() => init(dir));
  chmodSync(dir, 0o700);
  symlinkSync(dir, join(dir, "alias"));
  assert.throws(() => init(join(dir, "alias")));
  mkdirSync(join(dir, ".git"));
  assert.throws(() => init(dir));
  assert.throws(() => openJournal(resolve("."), "a".repeat(64)));
});
