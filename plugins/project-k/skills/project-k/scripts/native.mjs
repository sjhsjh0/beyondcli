// Reference contract for a trusted host. No service endpoints or ambient credentials.
import { createHash } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";

const validId = x => typeof x === "string" && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(x);
const sha = x => typeof x === "string" && /^[a-f0-9]{40}$/.test(x);
const digest = x => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const unique = a => new Set(a).size === a.length;
const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const exact = (obj, keys) => obj && same(Object.keys(obj).sort(), keys.split(" ").sort());
const stop = reason => ({ status: "blocked", reason });
const requireEvidence = ok => { if (!ok) throw new Error("unverified"); };

export function setup(o = {}) {
  if (o?.enabled !== true) return stop("enable_account_plugin");
  if (o.readConsent !== true) return stop("confirm_owner_read_consent");
  if (![o.owner, o.project].every(validId)) return stop("select_private_project");
  if (!validId(o.env) || o.envOwner !== o.owner || o.envRead !== true || o.dependencies !== true)
    return stop("select_and_check_saved_environment");
  if (!validId(o.repo) || o.repo !== o.envRepo || !sha(o.base) ||
      o.envHead !== o.base || o.repoRead !== true || o.localEdit !== true)
    return stop("verify_repository_access_and_head");
  const page = o.kind === "page" && validId(o.space);
  const file = o.kind === "file" && o.durable === true && o.space === undefined;
  const ids = [o.owner, o.project, o.env, o.repo, o.record, ...(page ? [o.space] : [])];
  if ((!page && !file) || !ids.every(validId) || !unique(ids) || o.private !== true ||
      o.recordOwner !== o.owner || o.recordRead !== true || o.atomic !== true ||
      o.writeConsent !== true || o.recordWrite !== true)
    return stop("verify_private_atomic_journal");
  if (["create", "observe", "independent", "verify", "usageApproved"]
      .some(k => o[k] !== true)) return stop("verify_native_tasks_review_and_usage");
  return { status: "ready", binding: hash([o.kind, ...ids]), base: o.base };
}

function validate(plan) {
  requireEvidence(exact(plan, "request base tasks") && validId(plan.request) && sha(plan.base));
  requireEvidence(Array.isArray(plan.tasks) && plan.tasks.length > 0 && plan.tasks.length <= 32);
  const seen = new Set(), roles = new Set(), paths = [];
  for (const t of plan.tasks) {
    requireEvidence(exact(t, "id worker reviewer files needs brief") &&
      [t.id, t.worker, t.reviewer].every(validId) && digest(t.brief) && !seen.has(t.id));
    for (const role of [t.worker, t.reviewer]) {
      requireEvidence(!roles.has(role));
      roles.add(role);
    }
    requireEvidence(Array.isArray(t.needs) && unique(t.needs) && t.needs.every(n => seen.has(n)));
    seen.add(t.id);
    requireEvidence(Array.isArray(t.files) && t.files.length > 0 && t.files.length <= 32);
    for (const f of t.files) {
      requireEvidence(typeof f === "string" && f.length <= 240 &&
        f.split("/").every(s => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(s) && !s.endsWith(".")));
      const path = f.toLowerCase();
      requireEvidence(!paths.some(p => p === path || p.startsWith(path + "/") || path.startsWith(p + "/")));
      paths.push(path);
    }
  }
}

export function planKey(binding, plan) {
  requireEvidence(digest(binding));
  validate(plan);
  return hash([binding, plan]);
}

const current = row => row.attempts.at(-1);
const approved = (decision, expected, now) =>
  decision?.allowed === true && validId(decision.ref) &&
  Number.isSafeInteger(decision.until) && decision.until > now && same(decision.scope, expected);

// One bounded transition per tick. Only a confirmed reservation winner may create.
// A missing reply leaves a durable claim that can only be observed, never resent.
export async function advance(host, request) {
  try {
    const plan = structuredClone(request);
    const o = structuredClone(await host.inspect());
    const ready = setup(o);
    if (ready.status !== "ready") return ready;
    if (["read", "cas", "approval", "create", "observe", "verify", "checks"]
        .some(k => typeof host[k] !== "function")) return stop("incomplete_host");
    if (ready.base !== plan.base) return stop("base_changed");
    const { binding } = ready;
    const key = planKey(binding, plan);
    const snapshot = structuredClone(await host.read(binding));
    requireEvidence(snapshot?.binding === binding && Number.isSafeInteger(snapshot.rev) &&
      snapshot.rev >= 0 && Array.isArray(snapshot.runs));
    const runs = snapshot.runs;
    let run = runs.find(r => r.request === plan.request);
    if (run && (run.key !== key || !same(run.plan, plan))) return stop("request_changed");
    const save = async () => {
      const next = { binding, rev: snapshot.rev + 1, runs };
      return await host.cas(binding, snapshot.rev, structuredClone(next)) === true &&
        same(next, await host.read(binding));
    };
    const persist = async status => await save() ? { status } : stop("reconcile_journal");
    if (!run) {
      if (runs.some(r => !r.closed)) return stop("project_busy");
      run = { plan, request: plan.request, key, rows: plan.tasks.map(() => ({ attempts: [] })) };
      runs.push(run);
    }
    if (run.closed) return { status: run.closed };
    const rows = run.rows;
    const locate = id => rows[plan.tasks.findIndex(t => t.id === id)];
    const done = row => current(row)?.accepted;
    const decision = async scope => {
      const result = await host.approval(structuredClone(scope));
      return approved(result, scope, Date.now()) ? result.ref : null;
    };
    const owner = o.owner;
    const scope = { owner, key, action: "execute" };
    const permit = await decision(scope);
    if (!permit || (run.permit && permit !== run.permit) || run.stopped) {
      if (!run.permit) return stop("execution_not_approved");
      if (!run.stopped) {
        run.stopped = true;
        return persist("cancellation_pending");
      }
      // A revoked run holds its slots until all issued jobs are terminal.
      for (const row of rows) {
        const job = current(row)?.active;
        if (!job) continue;
        const r = await host.observe(job);
        if (!same(r?.job, job) || !validId(r.thread) || r.actor !== job.actor ||
            r.base !== job.base || !validId(r.evidence) ||
            (job.thread && job.thread !== r.thread) ||
            !["cancelled", "failed", "completed"].includes(r.status))
          return persist("cancellation_pending");
        current(row).terminal = { ...job, thread: r.thread, status: r.status, evidence: r.evidence };
        delete current(row).active;
      }
      run.closed = "cancelled";
      return persist(run.closed);
    }
    const usedGrant = ref => runs.some(r => r.permit === ref || r.rows.some(entry =>
      entry.attempts.some(previous => previous.retry === ref || previous.accepted === ref)));
    if (!run.permit && usedGrant(permit)) return stop("replayed_approval");
    run.permit = permit;
    const approvalsCurrent = async () => {
      for (const [i, row] of rows.entries()) {
        const a = current(row);
        if (a?.retry && !a.failed && await decision(a.repairScope) !== a.retry) return false;
        if (!a?.accepted) continue;
        const ci = await host.checks(key, plan.tasks[i].id, a.result.sha);
        if (!same(ci, { sha: a.result.sha, ref: a.ci, verdict: "pass" }) ||
            await decision(a.acceptScope) !== a.accepted) return false;
      }
      return true;
    };
    if (!await approvalsCurrent()) return stop("dependency_approval_changed");
    if (rows.every(done)) {
      run.closed = "accepted";
      return persist(run.closed);
    }
    const attempts = runs.flatMap(r => r.rows.flatMap(row => row.attempts));
    const used = attempts.flatMap(a =>
      [a.active?.thread, a.workerThread, a.reviewThread, a.terminal?.thread]).filter(Boolean);
    const evidence = new Set(attempts.flatMap(a => [a.evidence, a.review, a.terminal?.evidence]));
    const active = rows.filter(r => current(r)?.active).length;
    let hold = "waiting";
    for (const [i, t] of plan.tasks.entries()) {
      const row = rows[i];
      if (done(row) || !t.needs.every(n => done(locate(n)))) continue;
      const a = current(row);
      if (a?.active) {
        const job = a.active;
        const r = await host.observe(job);
        if (!r) return { status: "reconcile_task" };
        requireEvidence(same(r.job, job) && validId(r.thread) &&
          (job.thread ? r.thread === job.thread : !used.includes(r.thread)));
        if (r.status === "running") {
          if (!job.thread) { job.thread = r.thread; return persist("observed"); }
          continue;
        }
        requireEvidence(validId(r.evidence) && !evidence.has(r.evidence) &&
          r.actor === job.actor && r.base === job.base);
        if (["failed", "cancelled"].includes(r.status)) {
          a.terminal = { thread: r.thread, status: r.status, evidence: r.evidence };
          a.failed = r.evidence;
        } else {
          requireEvidence(r.status === "completed" && r.actor === job.actor &&
            validId(r.workspace) && r.base === job.base && sha(r.sha) && r.sha !== job.base &&
            digest(r.diff) && same(r.files, t.files));
          // Recompute from actual Git objects, never accept a worker's own summary.
          const proof = await host.verify(job, r.thread);
          requireEvidence(same(proof, {
            base: job.base, sha: r.sha, diff: r.diff, files: t.files,
            clean: true, regular: true, singleParent: true, inputs: job.inputs,
          }));
          if (job.role === "worker") {
            Object.assign(a, { workerThread: r.thread, workspace: r.workspace,
              result: { sha: r.sha, diff: r.diff }, evidence: r.evidence });
          } else {
            requireEvidence(r.workspace !== a.workspace && r.sha === a.result.sha &&
              r.diff === a.result.diff && r.evidence !== a.evidence &&
              ["pass", "fail"].includes(r.verdict));
            a.reviewThread = r.thread;
            a.review = r.evidence;
            if (r.verdict === "fail") a.failed = r.evidence;
          }
        }
        a.receipts.push({ ...job, thread: r.thread });
        delete a.active;
        return persist(a.failed ? "failed" : "verified");
      }
      if (a?.review && !a.failed) {
        const ci = await host.checks(key, t.id, a.result.sha);
        if (!ci) { hold = "awaiting_ci"; continue; }
        requireEvidence(ci.sha === a.result.sha && validId(ci.ref) &&
          ["pass", "fail"].includes(ci.verdict));
        if (ci.verdict === "fail") {
          a.failed = ci.ref;
          return persist("failed");
        }
        const acceptScope = { owner, key, action: "accept", task: t.id,
          ...a.result, review: a.review, ci: ci.ref };
        const ref = await decision(acceptScope);
        if (!ref || usedGrant(ref)) { hold = "awaiting_owner"; continue; }
        a.acceptScope = acceptScope;
        a.ci = ci.ref;
        a.accepted = ref;
        return persist("task_accepted");
      }
      if (active >= 2) continue;
      let retry, repair;
      if (a?.failed) {
        if (row.attempts.length >= 3) { hold = "repair_limit"; continue; }
        repair = { owner, key, task: t.id, action: "retry",
          failure: a.failed, attempt: row.attempts.length + 1 };
        retry = await decision(repair);
        if (!retry || usedGrant(retry)) { hold = "awaiting_retry"; continue; }
      }
      const attempt = !a || retry ? { receipts: [], retry: retry || null } : a;
      if (repair) attempt.repairScope = repair;
      if (attempt !== a) row.attempts.push(attempt);
      const role = attempt.result ? "reviewer" : "worker";
      const job = {
        key, task: t.id, attempt: row.attempts.length, role, actor: t[role],
        env: o.env, repo: o.repo, base: plan.base, files: t.files, brief: t.brief,
        inputs: t.needs.map(n => current(locate(n)).result),
        target: attempt.result || null,
      };
      job.id = hash(job);
      attempt.active = job;
      if (!await save()) return stop("reconcile_journal");
      const check = setup(await host.inspect());
      if (!same(check, ready) || await decision(scope) !== permit ||
          !await approvalsCurrent() ||
          !same(await host.read(binding), { ...snapshot, rev: snapshot.rev + 1 }))
        return stop("reconcile_task");
      // Discovery and completion always run through observe, even after a normal reply.
      const receipt = await host.create(structuredClone(job));
      if (receipt) {
        requireEvidence(receipt.id === job.id && validId(receipt.thread) && !used.includes(receipt.thread));
        job.thread = receipt.thread;
        snapshot.rev++;
        return persist("reserved");
      }
      return { status: "reserved" };
    }
    return { status: hold };
  } catch {
    return stop("unverified_or_uncertain");
  }
}
