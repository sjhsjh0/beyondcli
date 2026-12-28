// Only synthetic inputs. No dispatch, storage, network calls or Git writes.
import assert from "node:assert/strict";
import { planPrQaLoop } from "./pr-qa-loop.mjs";

type Task = {
  page: { pageId: string; cardId: string };
  plan: { taskId: string; files: string[] };
  dependsOn: string[];
};
type Attempt = { task: Task; phase: string; cancel?: boolean };
type Project = { attempts: Attempt[] };

// Unmodified scheduling predicates. The host normally owns the queue.
function overlap(a: string, b: string) {
  const key = (path: string) =>
    path.normalize("NFC").toLowerCase().replace(/\/?$/, "/");
  return key(a).startsWith(key(b)) || key(b).startsWith(key(a));
}
function conflict(a: Task, b: Task) {
  return (
    a.page.pageId === b.page.pageId ||
    a.page.cardId === b.page.cardId ||
    a.plan.taskId === b.plan.taskId ||
    a.plan.files.some((x) => b.plan.files.some((y) => overlap(x, y)))
  );
}
const occupied = (a: Attempt) =>
  ["reserved", "running", "qa_reserved", "qa_running"].includes(a.phase);
const eligible = (project: Project, a: Attempt) =>
  !a.cancel &&
  (a.phase === "qa_pending" ||
    (a.phase === "queued" &&
      a.task.dependsOn.every((taskId) =>
        project.attempts.some(
          (x) => x.task.plan.taskId === taskId && x.phase === "passed",
        ),
      )));

// This fixture models a single queue snapshot in memory.
function fixture(taskId: string, file: string, dependsOn: string[] = []): Attempt {
  return {
    phase: "queued",
    task: {
      page: { pageId: "page-" + taskId, cardId: "task-" + taskId },
      plan: { taskId, files: [file] },
      dependsOn,
    },
  };
}

const search = fixture("search", "src/search.ts");
const guide = fixture("guide", "docs/guide.md");
const release = fixture("release", "docs/changes.md", ["search", "guide"]);
const project = { attempts: [search, guide, release] };
const ready = () => project.attempts.filter(a => eligible(project, a));
assert.deepEqual(ready(), [search, guide]);
assert.equal(conflict(search.task, guide.task), false);
assert.equal(conflict(search.task, fixture("other", "SRC/").task), true);
assert.equal(eligible(project, { ...guide, cancel: true }), false);

const batch = ready();
assert.equal(batch.length, 2);
for (const attempt of batch) attempt.phase = "reserved";
assert.deepEqual(project.attempts.filter(occupied), [search, guide]);
assert.deepEqual(ready(), []); // A second read cannot select either task again.
console.log("1  reserved search + guide | replay 0 | release held");

// Schedule two synthetic checks in one local process.
const [searchResult, guideResult] = await Promise.all([
  Promise.resolve().then(() => ["pear", "apple"].filter(x => x.includes("PE"))),
  Promise.resolve().then(() => "# Search".startsWith("# ")),
]);
assert.ok(guideResult);
guide.phase = "passed";
assert.deepEqual(searchResult, []); // The query misses 'pear' with uppercase input.
assert.equal(eligible(project, release), false);

const [base, original, fixed] = ["1", "2", "3"].map(digit => digit.repeat(40));
const binding = {
  cardId: search.task.page.cardId, runId: "example", planHash: "a".repeat(64),
  repository: "sample/fruit", pr: 1, branch: "search",
  implementationWorkerId: "author", qaWorkerId: "reviewer",
  initialSha: original, approvedBaseSha: base,
};
const live = {
  repository: binding.repository, pr: binding.pr, branch: binding.branch,
  prState: "open", baseSha: base, headSha: original,
  qa: { sha: original, workerId: "reviewer", status: "FAIL",
        fingerprint: "uppercase-query", inApprovedScope: true },
  ci: { sha: original, status: "PASS" },
};
const input = { binding, live, authorization: "current_and_in_scope", repairs: [] };
assert.equal(planPrQaLoop({ ...input, authorization: null }).reason, "authorization_required");
assert.equal(planPrQaLoop({ ...input, live: { ...live,
  qa: { ...live.qa, workerId: "author" } } }).reason, "qa_worker_mismatch");
const action = planPrQaLoop(input);
assert.equal(action.state, "repair_requested");
assert.equal(action.workerId, "author");
const claim = { state: "claimed", actionKey: action.actionKey,
  workerId: action.workerId, fingerprint: action.fingerprint, fromSha: original };
assert.equal(planPrQaLoop({ ...input, repairs: [claim] }).state, "repair_in_progress");
console.log("2  reviewer FAIL | uppercase query | one repair requested from author");

const repaired = { ...input, live: { ...live, headSha: fixed },
  repairs: [{ ...claim, state: "verified", resultSha: fixed }] };
const recheck = planPrQaLoop(repaired);
assert.equal(recheck.state, "qa_requested");
assert.equal(recheck.workerId, "reviewer");
assert.equal(eligible(project, release), false);
assert.deepEqual(["pear", "apple"].filter(x => x.includes("PE".toLowerCase())), ["pear"]);
const reviewed = { ...repaired, live: { ...repaired.live,
  qa: { sha: fixed, workerId: "reviewer", status: "PASS" } } };
assert.equal(planPrQaLoop(reviewed).state, "waiting_for_ci");
console.log("3  new revision | reviewer PASS | previous CI ignored");

const result = planPrQaLoop({ ...reviewed, live: { ...reviewed.live,
  ci: { sha: fixed, status: "PASS" } } });
assert.equal(result.state, "merge_approval_pending");
search.phase = "passed";
assert.deepEqual(ready(), [release]);
console.log("4  same-revision QA + CI PASS | release eligible | merge approval pending");
