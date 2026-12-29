import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, chmodSync, renameSync, existsSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixture } from "../plugins/beyondcli/skills/beyondcli/scripts/simulation.mjs";
import { setup, advance } from "../plugins/beyondcli/skills/beyondcli/scripts/native.mjs";
import { openJournal } from "../plugins/beyondcli/skills/beyondcli/scripts/journal.mjs";

import { legacyStorage } from "../plugins/beyondcli/skills/beyondcli/scripts/storage-paths.mjs";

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

test("pre-0.3 private journal reopens its original revision and rejects ambiguous state", t => {
  const dir = sandbox(t);
  const binding = "a".repeat(64);
  const current = join(dir, "beyondcli.sqlite");
  const old = join(dir, legacyStorage.journal);
  const initial = openJournal(dir, binding, { initialize: true });
  assert.equal(initial.cas(binding, 0, { binding, rev: 1, runs: [] }), true);
  initial.close();
  renameSync(current, old);
  const resumed = openJournal(dir, binding);
  assert.equal(resumed.read(binding).rev, 1);
  assert.equal(resumed.cas(binding, 1, { binding, rev: 2, runs: [] }), true);
  resumed.close();
  assert.equal(existsSync(current), false);
  assert.throws(() => openJournal(dir, binding, { initialize: true }));
  writeFileSync(current, "not a journal", {mode: 0o600});
  assert.throws(() => openJournal(dir, binding));
});
