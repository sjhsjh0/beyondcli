import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sha = (value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const label = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(value);
const worker = (value) => typeof value === "string" && /^\/?[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(value);
const states = new Set(["PASS", "FAIL", "BLOCKED", "PENDING"]);

// Pure recommendation. The host verifies authorization, fresh evidence and
// durable claims separately. No agent, Git, network or Pages operations here.
export function planPrQaLoop(input) {
  const plan = (state, reason, extra = {}) => ({ state, reason, ...extra });
  const stop = (reason) => plan("needs_owner", reason);
  const { binding: b, live, repairs, authorization } = input ?? {};
  if (!b || !live || !Array.isArray(repairs) ||
      !label(b.cardId) || !label(b.runId) || !(typeof b.planHash === "string" && /^[0-9a-f]{64}$/.test(b.planHash)) ||
      typeof b.repository !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(b.repository) ||
      !Number.isSafeInteger(b.pr) || b.pr < 1 || !label(b.branch) ||
      !worker(b.implementationWorkerId) || !worker(b.qaWorkerId) ||
      b.qaWorkerId === b.implementationWorkerId || !sha(b.initialSha) ||
      !sha(b.approvedBaseSha)) return stop("invalid_binding");
  if (authorization !== "current_and_in_scope") return stop("authorization_required");
  if (live.repository !== b.repository || live.pr !== b.pr ||
      live.branch !== b.branch || live.baseSha !== b.approvedBaseSha ||
      live.prState !== "open" || !sha(live.headSha)) return stop("pr_binding_changed");
  if (repairs.length > 2) return stop("invalid_history");

  let expected = b.initialSha;
  let pending = false;
  const failures = new Set();
  const seen = new Set([expected]);
  const key = (kind, head) => [kind, b.repository, b.pr, b.cardId, b.runId, b.planHash, head].join("|");
  for (const repair of repairs) {
    if (!repair || pending || repair.fromSha !== expected ||
        repair.actionKey !== key("repair", expected) ||
        repair.workerId !== b.implementationWorkerId ||
        !label(repair.fingerprint) || failures.has(repair.fingerprint) ||
        !["claimed", "started", "verified"].includes(repair.state)) return stop("invalid_history");
    failures.add(repair.fingerprint);
    if (repair.state !== "verified") {
      if (repair.resultSha != null) return stop("invalid_history");
      pending = true;
      continue;
    }
    if (!sha(repair.resultSha) || seen.has(repair.resultSha)) return stop("invalid_history");
    expected = repair.resultSha;
    seen.add(expected);
  }

  if (pending) {
    return live.headSha === expected
      ? plan("repair_in_progress", "claim_exists_check_receipt", { headSha: expected })
      : stop("repair_result_needs_reconciliation");
  }
  if (live.headSha !== expected) return stop("unexpected_head");
  const work = (state, reason, kind, workerId) => plan(state, reason, {
    headSha: expected, workerId, actionKey: key(kind, expected),
  });
  for (const evidence of [live.qa, live.ci]) {
    if (evidence != null && (!sha(evidence.sha) || !states.has(evidence.status))) {
      return stop("invalid_evidence");
    }
  }
  const qa = live.qa?.sha === expected ? live.qa : null;
  const ci = live.ci?.sha === expected ? live.ci : null;
  if (qa && qa.workerId !== b.qaWorkerId) return stop("qa_worker_mismatch");
  if (qa?.status === "BLOCKED" || ci?.status === "BLOCKED") return stop("verification_blocked");
  if (qa?.status === "FAIL") {
    if (!label(qa.fingerprint) || qa.inApprovedScope !== true) return stop("failure_unclassified_or_out_of_scope");
    if (failures.has(qa.fingerprint)) return stop("repeated_failure");
    if (repairs.length >= 2) return stop("repair_budget_exhausted");
    return { ...work("repair_requested", "verified_qa_failure", "repair", b.implementationWorkerId), fingerprint: qa.fingerprint };
  }
  if (qa?.status === "PENDING") return plan("waiting_for_qa", "qa_in_progress", { headSha: expected });
  if (!qa) return work("qa_requested", "current_head_lacks_qa", "qa", b.qaWorkerId);
  if (ci?.status === "FAIL") return stop("ci_failure_without_qa_failure");
  if (ci?.status !== "PASS") return plan("waiting_for_ci", "current_head_lacks_ci_pass", { headSha: expected });
  return plan("merge_approval_pending", "same_head_qa_and_ci_pass", { headSha: expected });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const body = readFileSync(0, "utf8");
    if (Buffer.byteLength(body) > 64 * 1024) throw new Error("input too large");
    process.stdout.write(JSON.stringify(planPrQaLoop(JSON.parse(body))) + "\n");
  } catch {
    process.stderr.write("Invalid PR QA loop input\n");
    process.exitCode = 2;
  }
}
