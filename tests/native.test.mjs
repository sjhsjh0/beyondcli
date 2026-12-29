import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fixture } from "../plugins/beyondcli/skills/beyondcli/scripts/simulation.mjs";
import { setup, advance } from "../plugins/beyondcli/skills/beyondcli/scripts/native.mjs";

const tick = f => advance(f.host, f.plan);
const next = async (f, status) => assert.equal((await tick(f)).status, status);
const one = () => {
  const f = fixture();
  f.plan.tasks.length = 1;
  return f;
};
const grant = scope => ({ scope, allowed: true, until: Date.now() + 30000,
  ref: [scope.action, scope.task, scope.attempt].filter(Boolean).join("-") });
async function submit(f, changes = {}) {
  await next(f, "reserved");
  f.complete(f.active()[0], changes);
  return tick(f);
}

test("CLI blocks host actions and distinguishes synthetic observations", () => {
  const cli = process.env.BEYONDCLI_TEST_CLI || "plugins/beyondcli/skills/beyondcli/scripts/k.mjs";
  for (const op of ["setup", "dots", "dots-demo"]) {
    const r = spawnSync(process.execPath, [cli, op], { encoding: "utf8" });
    const data = JSON.parse(r.stdout);
    assert.equal(data.dispatched, false);
    assert.equal(data.remoteWrite, false);
    if (op === "dots-demo") {
      assert.equal(r.status, 0);
      assert.equal(data.synthetic, true);
      assert.equal(data.reviews, 2);
      assert.equal(data.status, "awaiting_owner");
    } else {
      assert.equal(r.status, 2);
      assert.equal(data.reason, "native_host_required");
    }
  }
});

test("private Page and a separately verified file work without default creation", () => {
  const { config } = fixture();
  const ready = setup(config);
  assert.equal(ready.status, "ready");
  assert.deepEqual(setup(structuredClone(config)), ready);
  delete config.space;
  assert.equal(setup(config).status, "blocked");
  config.kind = "file";
  assert.equal(setup(config).status, "blocked");
  config.durable = true;
  assert.equal(setup(config).status, "ready");
  assert.notEqual(setup(config).binding, ready.binding);
});

test("missing or denied prerequisites never touch state or echo private observations", async () => {
  for (const field of Object.keys(fixture().config)) {
    const f = fixture();
    delete f.config[field];
    f.config.untrusted = "sensitive-example";
    let read = false;
    f.host.read = () => { read = true; };
    const r = await tick(f);
    assert.equal(r.status, "blocked", field);
    assert.ok(!JSON.stringify(r).includes("sensitive-example"));
    assert.equal(read, false);
    assert.equal(f.jobs.size, 0);
  }
  for (const patch of [{ private: false }, { envOwner: "other" }, { record: "owner" },
    { envRepo: "other" }, { readConsent: "true" }, { usageApproved: false }])
    assert.equal(setup({ ...fixture().config, ...patch }).status, "blocked");
});

test("owner authorization must be current and match the exact plan", async () => {
  for (const invalid of [null, { allowed: false }, { until: 0 }, { scope: {} }, { ref: "" }]) {
    const f = one();
    f.host.approval = scope => invalid && { ...grant(scope), ...invalid };
    await next(f, "blocked");
    assert.equal(f.jobs.size + f.journal.rev, 0);
  }
});

test("reject cycles, path aliases, unsupported fields and shared reviewers", async () => {
  for (const patch of [{ needs: ["release"] }, { files: ["../key"] },
    { files: ["Search.md"] }, { files: ["search.md/a"] }, { files: [".git/config"] },
    { reviewer: "writer-guide" }, { brief: "raw-text" }, { secret: "raw-text" }]) {
    const f = fixture();
    Object.assign(f.plan.tasks[1], patch);
    await next(f, "blocked");
    assert.equal(f.jobs.size + f.journal.rev, 0);
  }
});

test("two slots include pending reviews and survive competing callers", async () => {
  const f = fixture();
  f.plan.tasks[2].needs = [];
  await Promise.all(Array.from({ length: 10 }, () => tick(f)));
  assert.equal(f.jobs.size, 1);
  await next(f, "reserved");
  await next(f, "waiting");
  assert.equal(f.jobs.size, 2);
  f.complete(f.active()[0]);
  await next(f, "verified");
  await next(f, "reserved");
  await next(f, "waiting");
  assert.deepEqual(f.active().map(j => j.role), ["reviewer", "worker"]);
  assert.equal(new Set(f.active().map(j => j.thread)).size, 2);
});

test("dependencies wait for exact approvals and carry pinned read-only results", async () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) {
    for (const j of f.active()) f.complete(j);
    await tick(f);
  }
  assert.equal(f.jobs.size, 4);
  assert.equal((await tick(f)).status, "awaiting_owner");
  f.host.approval = scope => scope.action === "execute" ?
    { ...grant(scope), ref: "consent-execute" } : grant(scope);
  await next(f, "task_accepted");
  await next(f, "task_accepted");
  const permit = f.host.approval;
  f.host.approval = scope => scope.action === "accept" ? null : permit(scope);
  await next(f, "blocked");
  f.host.approval = permit;
  await next(f, "reserved");
  assert.deepEqual(f.active()[0].inputs.map(i => i.sha), ["1".repeat(40), "2".repeat(40)]);
  f.complete(f.active()[0]);
  await next(f, "verified");
  assert.equal((await submit(f)).status, "verified");
  await next(f, "task_accepted");
  await next(f, "accepted");
  await next(f, "accepted");
  assert.equal(f.jobs.size, 6);
});

test("lost replies and restarts reconcile claims without a new create", async () => {
  const f = one();
  const create = f.host.create;
  f.host.create = job => { create(job); throw new Error("private-error"); };
  assert.ok(!JSON.stringify(await tick(f)).includes("private-error"));
  f.host = { ...f.host, create };
  f.journal.runs = JSON.parse(JSON.stringify(f.journal.runs));
  await next(f, "observed");
  await next(f, "waiting");
  assert.equal(f.jobs.size, 1);
  f.plan.tasks[0].files = ["other.md"];
  assert.equal((await tick(f)).reason, "request_changed");
  f.plan.request = "other";
  assert.equal((await tick(f)).reason, "project_busy");
});

test("unconfirmed writes, absent receipts, changes to defaults or parent stay held", async () => {
  const f = one();
  const cas = f.host.cas;
  f.host.cas = () => false;
  await next(f, "blocked");
  f.host.cas = cas;
  f.host.create = () => undefined;
  await next(f, "reserved");
  await next(f, "reconcile_task");
  f.config.record = "alternate";
  await next(f, "blocked");
  f.config.record = "journal";
  f.config.base = f.config.envHead = "b".repeat(40);
  assert.equal((await tick(f)).reason, "base_changed");
  assert.equal(f.jobs.size, 0);
});

test("revocation persists until observed termination and never silently resumes", async () => {
  const f = one();
  await next(f, "reserved");
  const permit = f.host.approval;
  f.host.approval = () => null;
  await next(f, "cancellation_pending");
  f.host.approval = permit;
  await next(f, "cancellation_pending");
  f.complete(f.active()[0], { status: "cancelled" });
  await next(f, "cancelled");
  await next(f, "cancelled");
  assert.equal(f.jobs.size, 1);
});

test("missing Git proof, wrong owner, SHA, path, workspace or thread cannot pass", async () => {
  for (const patch of [{ base: "b".repeat(40) }, { actor: "tester-search" },
    { files: ["elsewhere"] }, { thread: "unknown" }, { sha: "short" }, { evidence: "" }]) {
    const f = one();
    assert.equal((await submit(f, patch)).status, "blocked");
  }
  const f = one();
  f.host.verify = () => ({ clean: false });
  assert.equal((await submit(f)).status, "blocked");
  for (const patch of [{ actor: "writer-search" }, { thread: "thread-0" },
    { workspace: "space-thread-0" }, { evidence: "proof-thread-0" },
    { sha: "f".repeat(40) }, { diff: "f".repeat(64) }]) {
    const g = one();
    assert.equal((await submit(g)).status, "verified");
    assert.equal((await submit(g, patch)).status, "blocked");
  }
});

test("repairs require fresh authorization and never exceed two", async () => {
  const f = one();
  f.host.approval = scope => scope.action === "retry" ? null : grant(scope);
  await submit(f);
  assert.equal((await submit(f, { verdict: "fail" })).status, "failed");
  await next(f, "awaiting_retry");
  f.host.approval = grant;
  for (let i = 0; i < 2; i++)
    assert.equal((await submit(f, { status: "failed" })).status, "failed");
  await next(f, "repair_limit");
  assert.equal(f.jobs.size, 4);
});

test("CI proof must match the tested SHA before an owner can accept", async () => {
  const f = one();
  f.host.approval = grant;
  await submit(f);
  await submit(f);
  f.host.checks = () => null;
  await next(f, "awaiting_ci");
  f.host.checks = () => ({ sha: "c".repeat(40), ref: "ci", verdict: "pass" });
  await next(f, "blocked");
  f.host.checks = (key, task, sha) => ({ sha, ref: "ci", verdict: "fail" });
  await next(f, "failed");
});

test("one README change and independent checkout use real Git objects with simulated tasks", async t => {
  const { inspectCheckout } = await import("../plugins/beyondcli/skills/beyondcli/scripts/queue.mjs");
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, rmSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "beyondcli-proof-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const writer = join(root, "writer"), reviewer = join(root, "reviewer");
  const git = (...args) => execFileSync("git", ["-c", "user.email=fixture@example.invalid",
    "-c", "user.name=Fixture", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null" } }).trim();
  git("init", "-q", "--template=", "-b", "main", writer);
  const write = text => {
    writeFileSync(join(writer, "README.md"), text);
    git("-C", writer, "add", "README.md");
    git("-C", writer, "commit", "-qm", "Document setup");
    return git("-C", writer, "rev-parse", "HEAD");
  };
  const f = one();
  const base = write("Example\n");
  f.config.base = f.config.envHead = f.plan.base = base;
  const files = f.plan.tasks[0].files = ["README.md"];
  f.config.repoRead = false;
  await next(f, "blocked");
  assert.equal(f.jobs.size, 0);
  f.config.repoRead = true;
  const dirs = { worker: writer, reviewer };
  f.host.verify = job => ({ ...inspectCheckout(dirs[job.role], base, files), inputs: [] });
  await next(f, "reserved");
  const sha = write("Example\nRun the offline demo.\n");
  const proof = inspectCheckout(writer, base, files);
  const { createHash } = await import("node:crypto");
  const raw = execFileSync("git", ["-C", writer, "diff", "--binary", "--full-index",
    "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", base, sha, "--"],
    { env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
  assert.equal(proof.diff, createHash("sha256").update(raw).digest("hex"));
  f.complete(f.active()[0], { sha, diff: proof.diff });
  await next(f, "verified");
  await next(f, "reserved");
  git("-C", writer, "worktree", "add", "--detach", "-q", reviewer, sha);
  assert.equal(readFileSync(join(reviewer, "README.md"), "utf8"), "Example\nRun the offline demo.\n");
  assert.deepEqual(inspectCheckout(reviewer, base, files), proof);
  f.complete(f.active()[0], { sha, diff: proof.diff });
  await next(f, "verified");
  await next(f, "awaiting_owner");
  await next(f, "awaiting_owner");
  assert.equal(f.jobs.size, 2);
  writeFileSync(join(reviewer, "extra"), "unexpected");
  assert.throws(() => inspectCheckout(reviewer, base, files));
});

test("missing host methods and reused execution grants cannot authorize work", async () => {
  const f = one();
  const observe = f.host.observe;
  delete f.host.observe;
  assert.equal((await tick(f)).reason, "incomplete_host");
  assert.equal(f.jobs.size, 0);
  f.host.observe = observe;
  f.host.approval = grant;
  await submit(f);
  await submit(f);
  await next(f, "task_accepted");
  await next(f, "accepted");
  f.plan.request = "different";
  assert.equal((await tick(f)).reason, "replayed_approval");
  assert.equal(f.jobs.size, 2);
});

test("dependency authorization and CI are checked again after winning a claim", async () => {
  for (const which of ["ci", "owner"]) {
    const f = fixture();
    f.plan.tasks.length = 2;
    f.plan.tasks[1].needs = ["search"];
    f.host.approval = grant;
    await submit(f);
    await submit(f);
    await next(f, "task_accepted");
    const cas = f.host.cas;
    f.host.cas = (...args) => {
      const saved = cas(...args);
      if (which === "ci") f.host.checks = () => null;
      else f.host.approval = scope => scope.action === "accept" ? null : grant(scope);
      return saved;
    };
    await next(f, "blocked");
    assert.equal(f.jobs.size, 2);
  }
});

test("an acceptance reference cannot authorize a second plan", async () => {
  const f = one();
  f.host.approval = grant;
  await submit(f);
  await submit(f);
  await next(f, "task_accepted");
  await next(f, "accepted");
  f.plan.request = "second";
  f.host.approval = scope => ({ ...grant(scope), ref: "accept-search" });
  await next(f, "blocked");
  assert.equal(f.jobs.size, 2);
});

test("a revoked repair grant blocks its pending review", async () => {
  const f = one();
  f.host.approval = grant;
  await submit(f, { status: "failed" });
  await submit(f);
  f.host.approval = scope => scope.action === "retry" ? null : grant(scope);
  await next(f, "blocked");
  assert.equal(f.jobs.size, 2);
});
