// In-memory observations only. Never use this fixture for a real approval.
import { setup, advance } from "./native.mjs";

export function fixture() {
  const config = {
    enabled: true, readConsent: true, owner: "owner", project: "guide",
    env: "sandbox", envOwner: "owner", envRead: true, dependencies: true,
    repo: "sample", envRepo: "sample", repoRead: true, localEdit: true,
    base: "a".repeat(40), envHead: "a".repeat(40),
    kind: "page", space: "private", record: "journal", private: true,
    recordOwner: "owner", recordRead: true, recordWrite: true, atomic: true,
    writeConsent: true, create: true, observe: true, verify: true,
    independent: true, usageApproved: true,
  };
  const plan = {
    request: "first", base: config.base,
    tasks: ["search", "guide", "release"].map((id, i) => ({
      id, worker: "writer-" + id, reviewer: "tester-" + id,
      files: [id + ".md"], needs: i === 2 ? ["search", "guide"] : [],
      brief: String(i).repeat(64),
    })),
  };
  const journal = { binding: setup(config).binding, rev: 0, runs: [] };
  const jobs = new Map();
  const host = {
    inspect: () => config,
    read: () => structuredClone(journal),
    cas: (binding, rev, value) => {
      if (journal.rev !== rev || journal.binding !== binding) return false;
      Object.assign(journal, value);
      return true;
    },
    approval: scope => ({ allowed: scope.action === "execute", scope,
      ref: "consent-" + scope.action, until: Date.now() + 60000 }),
    create: job => {
      const thread = "thread-" + jobs.size;
      jobs.set(job.id, { thread, status: "running" });
      return { id: job.id, thread };
    },
    observe: job => jobs.has(job.id) ? { job, ...jobs.get(job.id) } : null,
    verify: job => {
      const r = jobs.get(job.id);
      return { base: config.base, sha: r.sha, diff: r.diff, files: job.files,
        inputs: job.inputs, clean: true, regular: true, singleParent: true };
    },
    checks: (key, task, sha) => ({ sha, ref: "checks-" + task, verdict: "pass" }),
  };
  const complete = (job, changes = {}) => {
    const r = jobs.get(job.id);
    const token = String(plan.tasks.findIndex(t => t.id === job.task) + 1);
    Object.assign(r, { status: "completed", actor: job.actor, workspace: "space-" + r.thread,
      evidence: "proof-" + r.thread, base: job.base, files: job.files,
      sha: token.repeat(40), diff: token.repeat(64), verdict: "pass" }, changes);
  };
  const active = () => journal.runs.flatMap(r => r.rows.map(row =>
    row.attempts.at(-1)?.active).filter(Boolean));
  return { config, plan, host, journal, jobs, complete, active };
}

export async function simulate() {
  const f = fixture();
  const tick = () => advance(f.host, f.plan);
  await tick();
  await tick();
  const reserved = f.active().map(job => job.task);
  const replay = await tick();
  const count = f.jobs.size;
  for (let i = 0; i < 12; i++) {
    for (const job of f.active()) f.complete(job);
    const { status } = await tick();
    if (status === "awaiting_owner") return {
      synthetic: true, reserved, replay: replay.status, jobsAfterReplay: count,
      reviews: f.jobs.size - count, dependency: "release held", status,
      dispatched: false, remoteWrite: false,
    };
  }
  throw new Error("simulation_failed");
}
