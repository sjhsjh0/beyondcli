import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  renameSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { legacyStorage } from "../plugins/beyondcli/skills/beyondcli/scripts/storage-paths.mjs";

const cli =
  process.env.BEYONDCLI_TEST_CLI ||
  fileURLToPath(
    new URL(
      "../plugins/beyondcli/skills/beyondcli/scripts/k.mjs",
      import.meta.url,
    ),
  );
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "beyondcli-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "control");
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "",
  };
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: root, env, encoding: "utf8" },
    ).trim();
  git("init", "-q", "--template=", "-b", "main", cwd);
  const run = (op, input, dir = cwd) => {
    const p = spawnSync(process.execPath, [cli, op], {
      cwd: dir,
      env,
      encoding: "utf8",
      input: typeof input === "string" ? input : JSON.stringify(input),
    });
    assert.ok([0, 1].includes(p.status), p.stderr);
    const result = JSON.parse(p.status ? p.stderr : p.stdout);
    assert.equal(result.dispatched, false);
    assert.equal(result.remoteWrite, false);
    return result;
  };
  const commit = (name, body, parent) => {
    writeFileSync(join(cwd, name), body);
    git("-C", cwd, "add", "--", name);
    return git(
      "-C",
      cwd,
      "commit-tree",
      git("-C", cwd, "write-tree"),
      ...(parent ? ["-p", parent] : []),
      "-m",
      "fixture",
    );
  };
  const base = commit("seed", "one");
  git("-C", cwd, "update-ref", "HEAD", base);
  const state = () => run("status");
  let rev = 0;
  const input = (op, fields = {}, id = "a") => ({
    op,
    id,
    request: "r" + rev,
    rev,
    ...fields,
  });
  const write = (op, fields = {}, id = "a") => {
    const out = run("apply", input(op, fields, id));
    assert.equal(out.error, undefined, JSON.stringify(out));
    assert.equal(out.rev, ++rev);
    return out;
  };
  const reject = (error, op, fields = {}, id = "a") => {
    const out = run("apply", input(op, fields, id));
    assert.equal(out.error, error);
    assert.equal(state().rev, rev);
  };
  const intake = (id = "a", needs = [], files = [id + ".txt"]) =>
    write(
      "intake",
      { channel: "mail", external: id, title: "Task " + id, files, needs },
      id,
    );
  const auth = (
    id = "a",
    worker = "writer-" + id,
    reviewer = "reader-" + id,
    head = base,
  ) =>
    write(
      "authorize",
      { worker, reviewer, evidence: "ok-" + rev, base: head },
      id,
    );
  const claim = (id = "a") => write("claim", {}, id);
  const start = () => {
    intake();
    auth();
    claim();
  };
  const verify = (sha, verdict = "pass") =>
    write("qa", { sha, reviewer: "reader-a", verdict, evidence: "qa-" + rev });
  const result = (sha) => write("result", { sha, worker: "writer-a" });
  return {
    cwd,
    root,
    base,
    git,
    run,
    env,
    commit,
    state,
    input,
    write,
    reject,
    intake,
    auth,
    claim,
    start,
    verify,
    result,
  };
}

test("tools and temporary offline demo from the real entry point", (t) => {
  const { run, cwd } = fixture(t);
  assert.equal(Object.keys(run("tools").actions).length, 8);
  const d = run("demo");
  assert.equal(d.synthetic, true);
  assert.deepEqual(d.reserved, ["search", "guide"]);
  assert.equal(d.replayAssignments, 0);
  assert.equal(d.rev, 14);
  assert.equal(existsSync(join(cwd, ".git/beyondcli-v1")), false);
});

test("empty read, malformed data and scope traversal do not seed state", (t) => {
  const { run, reject, input, cwd } = fixture(t);
  assert.equal(run("apply", "{").error, "invalid_request_or_storage");
  assert.equal(run("apply", "X".repeat(16385)).error, "input_too_large");
  for (const p of ["../x", "/a", ".git/config", "a\\b", "x/../y", "*.ts"]) {
    reject("invalid_input", "intake", {
      title: "x",
      channel: "mail",
      external: "id",
      files: [p],
      needs: [],
    });
  }
  assert.equal(
    run("apply", { ...input("claim"), force: true }).error,
    "invalid_fields",
  );
  assert.equal(existsSync(join(cwd, ".git/beyondcli-v1")), false);
});

test("stable intake ID, normalized source duplicates, request conflict and stale revision", (t) => {
  const { intake, reject, state, run } = fixture(t);
  intake();
  const first = state().events[0];
  assert.equal(run("apply", first).replay, true);
  assert.equal(
    run("apply", { ...first, title: "other" }).error,
    "request_conflict",
  );
  assert.equal(
    run("apply", { ...first, request: "different" }).error,
    "stale_revision",
  );
  reject(
    "duplicate_source",
    "intake",
    { channel: "mail", external: "a", title: "x", files: ["x"], needs: [] },
    "new",
  );
  reject(
    "unknown_dependency",
    "intake",
    {
      channel: "mail",
      external: "n",
      title: "x",
      files: ["x"],
      needs: ["missing"],
    },
    "new",
  );
});

test("eight independent processes produce one reservation and no replay handoff", async (t) => {
  const { intake, auth, cwd, env, input, state } = fixture(t);
  intake();
  auth();
  const r = input("claim");
  const calls = Array.from(
    { length: 8 },
    () =>
      new Promise((resolve, reject) => {
        const p = spawn(process.execPath, [cli, "apply"], { cwd, env });
        let output = "",
          err = "";
        p.stdout.on("data", (b) => (output += b));
        p.stderr.on("data", (b) => (err += b));
        p.on("error", reject);
        p.on("close", (code) =>
          code ? reject(new Error(err)) : resolve(JSON.parse(output)),
        );
        p.stdin.end(JSON.stringify(r));
      }),
  );
  const replies = await Promise.all(calls);
  assert.equal(replies.filter((x) => x.handoff).length, 1);
  assert.equal(replies.filter((x) => x.replay).length, 7);
  assert.equal(state().rev, 3);
});

test("two-slot cap, file conflict, worker conflict and linked worktree share one queue", (t) => {
  const { git, root, cwd, intake, auth, claim, run, reject, write } =
    fixture(t);
  intake();
  auth();
  claim();
  intake("dup", [], ["A.txt"]);
  auth("dup");
  reject("files_busy", "claim", {}, "dup");
  intake("busy");
  auth("busy", "reader-a");
  reject("identity_busy", "claim", {}, "busy");
  intake("b");
  auth("b");
  claim("b");
  intake("c");
  auth("c");
  reject("slots_full", "claim", {}, "c");
  const second = join(root, "other");
  git("-C", cwd, "worktree", "add", "--detach", "-q", second, "HEAD");
  assert.equal(
    run("status", undefined, second).tasks.filter((x) => x.phase === "working")
      .length,
    2,
  );
  write("revoke", { evidence: "stop" }, "b");
  assert.equal(claim("c").handoff.task, "c");
});

test("wrong actor, bad ancestry, missing commit, scope and base drift fail closed", (t) => {
  const { start, commit, base, reject, git, cwd, write } = fixture(t);
  start();
  const worker = "writer-a";
  const bad = commit("other", "two", base);
  reject("scope_changed", "result", { worker, sha: bad });
  reject("wrong_worker_or_phase", "result", { worker: "someone", sha: bad });
  reject("wrong_parent", "result", { worker, sha: base });
  reject("git_check_failed", "result", { worker, sha: "0".repeat(40) });
  git("-C", cwd, "update-ref", "HEAD", bad);
  reject("base_changed", "result", { worker, sha: bad });
  write("revoke", { evidence: "stopped" });
  reject("revoked", "claim");
});

test("exact result, distinct reviewer, repair, CI failure, new authorization, local decision", (t) => {
  const {
    intake,
    auth,
    base,
    reject,
    commit,
    result,
    verify,
    claim,
    write,
    state,
  } = fixture(t);
  intake();
  reject("not_authorized", "claim");
  reject("independent_reviewer_required", "authorize", {
    worker: "x",
    reviewer: "x",
    base,
    evidence: "x",
  });
  auth();
  claim();
  const a = commit("a.txt", "broken", base);
  result(a);
  reject("wrong_reviewer_or_phase", "qa", {
    sha: a,
    verdict: "pass",
    reviewer: "writer-a",
    evidence: "x",
  });
  reject("qa_required", "ci", { sha: a, verdict: "pass", evidence: "x" });
  verify(a, "fail");
  reject("not_authorized", "claim");
  auth();
  assert.equal(claim().handoff.parent, a);
  const b = commit("a.txt", "better", a);
  result(b);
  verify(b);
  reject("wrong_revision", "ci", { sha: a, verdict: "pass", evidence: "x" });
  write("ci", { sha: b, verdict: "fail", evidence: "fail-ci" });
  auth();
  claim();
  const c = commit("a.txt", "good", b);
  result(c);
  verify(c);
  reject("missing_checks", "accept", { sha: c, evidence: "accept" });
  write("ci", { sha: c, verdict: "pass", evidence: "green" });
  reject("evidence_reused", "accept", { sha: c, evidence: "green" });
  reject("wrong_revision", "accept", { sha: b, evidence: "accept" });
  assert.equal(write("accept", { sha: c, evidence: "accept" }).accepted, c);
  assert.equal(state().tasks[0].attempts, 3);
});

test("dependencies need accepted ancestor; revoke cascades and old claims cannot restart", (t) => {
  const {
    start,
    intake,
    base,
    commit,
    result,
    verify,
    write,
    reject,
    git,
    cwd,
    auth,
    claim,
    state,
    run,
  } = fixture(t);
  start();
  intake("b", ["a"]);
  intake("c", ["b"]);
  const grant = { base, worker: "w", reviewer: "q", evidence: "grant" };
  reject("dependency_pending", "authorize", grant, "b");
  const sha = commit("a.txt", "done", base);
  result(sha);
  verify(sha);
  write("ci", { sha, verdict: "pass", evidence: "green" });
  write("accept", { sha, evidence: "yes" });
  reject("dependency_not_in_base", "authorize", grant, "b");
  git("-C", cwd, "update-ref", "HEAD", sha);
  auth("b", "w", "q", sha);
  claim("b");
  const prior = state().events.at(-1);
  assert.deepEqual(write("revoke", { evidence: "stop" }).revoked, [
    "a",
    "b",
    "c",
  ]);
  assert.equal(run("apply", prior).handoff, undefined);
  assert.ok(state().tasks.every((t) => t.phase === "revoked"));
});

test("altered persisted state stops processing", (t) => {
  const { start, run, cwd } = fixture(t);
  start();
  const db = new DatabaseSync(join(cwd, ".git/beyondcli-v1/queue.sqlite"));
  db.exec("UPDATE events SET state='[]' WHERE rev=3");
  db.close();
  assert.equal(run("status").error, "invalid_history");
});

test("symlink state is rejected", (t) => {
  const { run, cwd, root } = fixture(t);
  symlinkSync(root, join(cwd, ".git/beyondcli-v1"));
  assert.equal(run("status").error, "unsafe_state_dir");
});

test("concurrent distinct requests compare the same revision before writing", async (t) => {
  const { intake, auth, cwd, env, input, state } = fixture(t);
  intake();
  auth();
  intake("b");
  auth("b");
  const replies = await Promise.all(
    ["a", "b"].map(
      (id) =>
        new Promise((resolve, reject) => {
          const p = spawn(process.execPath, [cli, "apply"], { cwd, env });
          let output = "",
            err = "";
          p.stdout.on("data", (b) => (output += b));
          p.stderr.on("data", (b) => (err += b));
          p.on("error", reject);
          p.on("close", (code) => resolve(JSON.parse(code ? err : output)));
          p.stdin.end(
            JSON.stringify(input("claim", { request: "reserve-" + id }, id)),
          );
        }),
    ),
  );
  assert.equal(replies.filter((x) => x.handoff).length, 1);
  assert.equal(replies.filter((x) => x.error === "stale_revision").length, 1);
  assert.equal(state().rev, 5);
});

test("withdrawal after QA blocks delayed CI and owner acceptance", (t) => {
  const { start, base, commit, result, verify, write, reject } = fixture(t);
  start();
  const sha = commit("a.txt", "ok", base);
  result(sha);
  verify(sha);
  write("revoke", { evidence: "stop" });
  reject("revoked", "ci", { sha, verdict: "pass", evidence: "late-ci" });
  reject("revoked", "accept", { sha, evidence: "late-decision" });
});

test("repair budget stops after the initial result and two fixes", (t) => {
  const { intake, auth, base, commit, result, verify, claim, reject } =
    fixture(t);
  intake();
  let parent = base;
  for (let i = 0; i < 3; i++) {
    auth();
    claim();
    parent = commit("a.txt", String(i), parent);
    result(parent);
    verify(parent, "fail");
  }
  reject("repair_scope", "authorize", {
    worker: "writer-a",
    reviewer: "reader-a",
    base,
    evidence: "extra",
  });
});

test("existing queue is reopened in place and competing stores fail closed", (t) => {
  const { cwd, intake, state, auth, run } = fixture(t);
  intake();
  const saved = state();
  const old = join(cwd, ".git", legacyStorage.queue);
  const current = join(cwd, ".git", "beyondcli-v1");
  renameSync(current, old);
  assert.deepEqual(state(), saved);
  auth();
  assert.equal(state().rev, 2);
  assert.equal(existsSync(current), false);
  mkdirSync(current);
  assert.equal(run("status").error, "ambiguous_state_paths");
  assert.equal(existsSync(join(old, "queue.sqlite")), true);
});
test("missing legacy queue database cannot be silently replaced", (t) => {
  const { cwd, run, input } = fixture(t);
  mkdirSync(join(cwd, ".git", legacyStorage.queue));
  const result = run("apply", input("intake", { channel:"mail", external:"a", title:"Task a", files:["a.txt"], needs:[] }));
  assert.equal(result.error, "state_missing");
  assert.equal(existsSync(join(cwd, ".git", "beyondcli-v1")), false);
});
