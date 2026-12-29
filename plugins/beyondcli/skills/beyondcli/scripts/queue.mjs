import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { legacyStorage, storagePath } from "./storage-paths.mjs";

export function check(ok, code = "invalid_input") {
  if (!ok) throw new Error(code);
}
const id = (v) =>
  typeof v === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(v);
const oid = (v) =>
  typeof v === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v);
const clean = (s, n) =>
  typeof s === "string" &&
  s === s.trim() &&
  s.length > 0 &&
  s.length <= n &&
  !/[\p{Cc}\p{Cf}]/u.test(s);
const list = (xs, f) =>
  Array.isArray(xs) &&
  xs.length <= 32 &&
  xs.every(f) &&
  new Set(xs).size === xs.length;
const file = (v) =>
  clean(v, 200) &&
  v
    .split("/")
    .every((s) => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(s) && !s.endsWith("."));
const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

export const actions = {
  intake: "channel external title files needs",
  authorize: "base worker reviewer evidence",
  claim: "",
  result: "worker sha",
  qa: "reviewer sha verdict evidence",
  ci: "sha verdict evidence",
  accept: "sha evidence",
  revoke: "evidence",
};

function git(cwd, ...args) {
  return gitBytes(cwd, ...args).toString("utf8").replace(/\n$/, "");
}

function gitBytes(cwd, ...args) {
  try {
    return execFileSync(
      "git",
      [
        "--no-replace-objects",
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "--no-lazy-fetch",
        ...args,
      ],
      {
        cwd,
        encoding: "buffer",
        timeout: 8000,
        maxBuffer: 1024 * 1024,
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_TERMINAL_PROMPT: "0",
          GIT_ALLOW_PROTOCOL: "",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch {
    throw new Error("git_check_failed");
  }
}

function repo(cwd) {
  const root = realpathSync(cwd);
  check(git(root, "rev-parse", "--show-toplevel") === root, "use_repo_root");
  const common = realpathSync(
    git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
  );
  check(common.endsWith("/.git"), "unsupported_git_layout");
  return {
    root,
    common,
    head: git(root, "rev-parse", "--verify", "HEAD^{commit}"),
  };
}

function verifyResult(root, task, result) {
  check(oid(result), "invalid_commit");
  const parents = git(root, "rev-list", "--parents", "-n", "1", result);
  check(parents === result + " " + task.parent, "wrong_parent");
  const delta = git(
    root,
    "diff-tree",
    "-r",
    "--no-commit-id",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--name-only",
    "-z",
    task.base,
    result,
  )
    .split("\0")
    .filter(Boolean);
  check(
    delta.length && delta.every((p) => task.files.includes(p)),
    "scope_changed",
  );
  // A repair cannot edit unrelated paths, even transiently in its own commit.
  const step = git(
    root,
    "diff-tree",
    "-r",
    "--no-commit-id",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--name-only",
    "-z",
    task.parent,
    result,
  )
    .split("\0")
    .filter(Boolean);
  check(
    step.length && step.every((p) => task.files.includes(p)),
    "empty_or_out_of_scope",
  );
  for (const path of delta) {
    const row = git(root, "ls-tree", result, "--", path);
    check(
      row.startsWith("100644 blob ") || row.startsWith("100755 blob "),
      "regular_files_only",
    );
  }
  return delta;
}

const overlap = (a, b) =>
  a.toLowerCase() === b.toLowerCase() ||
  a.toLowerCase().startsWith(b.toLowerCase() + "/") ||
  b.toLowerCase().startsWith(a.toLowerCase() + "/");
const active = (t) => ["working", "review", "ci", "decision"].includes(t.phase);
const ready = (tasks, t) =>
  t.needs.every((n) => tasks.some((u) => u.id === n && u.phase === "accepted"));

function transition(tasks, r, ctx) {
  const task = tasks.find((t) => t.id === r.id);
  const { op, evidence, worker, reviewer } = r;
  if (Object.hasOwn(r, "evidence")) {
    check(id(evidence), "use_evidence_id");
    check(!ctx.events.some((e) => e.evidence === evidence), "evidence_reused");
  }
  if (op === "intake") {
    check(!task && id(r.channel) && id(r.external) && clean(r.title, 160));
    check(
      !tasks.some((t) => t.channel === r.channel && t.external === r.external),
      "duplicate_source",
    );
    check(list(r.files, file) && r.files.length > 0 && list(r.needs, id));
    check(
      r.needs.every((n) =>
        tasks.some((t) => t.id === n && t.phase !== "revoked"),
      ),
      "unknown_dependency",
    );
    const { id: key, channel, external, title, files, needs } = r;
    const plan = { id: key, channel, external, title, files, needs };
    tasks.push({ ...plan, digest: sha(plan), phase: "queued", attempts: 0 });
    return {};
  }
  check(task, "unknown_task");
  const t = task;
  if (op === "revoke") {
    check(t.phase !== "revoked", "revoked");
    const blocked = new Set([t.id]);
    // Intake only accepts older dependencies, so insertion order is topological.
    for (const x of tasks) {
      if (x.needs.some((n) => blocked.has(n))) blocked.add(x.id);
      if (blocked.has(x.id)) x.phase = "revoked";
    }
    return { revoked: [...blocked], stopWorkersManually: true };
  }
  check(t.phase !== "revoked", "revoked");
  check(ready(tasks, t), "dependency_pending");
  if (op === "authorize") {
    check(t.phase === "queued" || t.phase === "changes", "not_authorizable");
    check(
      id(worker) && id(reviewer) && worker !== reviewer,
      "independent_reviewer_required",
    );
    check(oid(r.base) && ctx.head === r.base, "base_changed");
    if (t.attempts) {
      check(
        t.attempts < 3 &&
          t.base === r.base &&
          t.worker === worker &&
          t.reviewer === reviewer,
        "repair_scope",
      );
    }
    for (const n of t.needs) {
      const dep = tasks.find((x) => x.id === n);
      check(
        git(ctx.root, "merge-base", dep.result, r.base) === dep.result,
        "dependency_not_in_base",
      );
    }
    Object.assign(t, {
      phase: "authorized",
      base: r.base,
      parent: t.result || r.base,
      worker,
      reviewer,
      authorization: evidence,
    });
    delete t.result;
    delete t.qa;
    delete t.ci;
    return {};
  }
  if (op === "claim") check(t.phase === "authorized", "not_authorized");
  check(t.base === ctx.head, "base_changed");
  if (op === "claim") {
    const held = tasks.filter(active);
    check(held.length < 2, "slots_full");
    check(
      !held.some((x) =>
        [x.worker, x.reviewer].some((w) => [t.worker, t.reviewer].includes(w)),
      ),
      "identity_busy",
    );
    check(
      !tasks.some(
        (x) =>
          x !== t &&
          (active(x) ||
            x.phase === "changes" ||
            (x.phase === "authorized" && x.attempts)) &&
          x.files.some((a) => t.files.some((b) => overlap(a, b))),
      ),
      "files_busy",
    );
    t.attempts++;
    t.phase = "working";
    return {
      handoff: {
        mode: "manual",
        task: t.id,
        title: t.title,
        files: t.files,
        base: t.base,
        parent: t.parent,
        worker: t.worker,
        reviewer: t.reviewer,
        attempt: t.attempts,
        plan: t.digest,
        approval: t.authorization,
        instructions:
          "Use an isolated worktree at parent. Return one child commit and evidence. Do not push.",
      },
    };
  }
  if (op === "result") {
    check(
      t.phase === "working" && worker === t.worker,
      "wrong_worker_or_phase",
    );
    check(
      !ctx.events.some((e) => e.op === "result" && e.sha === r.sha),
      "result_reused",
    );
    const files = verifyResult(ctx.root, t, r.sha);
    t.result = r.sha;
    t.phase = "review";
    return {
      review: { reviewer: t.reviewer, sha: r.sha, base: t.base, files },
    };
  }
  check(oid(r.sha) && t.result === r.sha, "wrong_revision");
  verifyResult(ctx.root, t, r.sha);
  if (op === "accept") {
    check(
      t.phase === "decision" && t.qa === "pass" && t.ci === "pass",
      "missing_checks",
    );
    t.phase = "accepted";
    return { accepted: t.result };
  }
  check(["pass", "fail"].includes(r.verdict));
  if (op === "qa") {
    check(
      t.phase === "review" && reviewer === t.reviewer && reviewer !== t.worker,
      "wrong_reviewer_or_phase",
    );
    t.qa = r.verdict;
    t.phase = t.qa === "pass" ? "ci" : "changes";
  } else {
    check(op === "ci" && t.phase === "ci" && t.qa === "pass", "qa_required");
    t.ci = r.verdict;
    t.phase = t.ci === "pass" ? "decision" : "changes";
  }
  return {};
}

function validate(r) {
  check(
    r &&
      typeof r === "object" &&
      !Array.isArray(r) &&
      Object.hasOwn(actions, r.op) &&
      typeof r.op === "string" &&
      id(r.id) &&
      id(r.request) &&
      Number.isSafeInteger(r.rev) &&
      r.rev >= 0,
  );
  const keys = [
    "op",
    "id",
    "request",
    "rev",
    ...actions[r.op].split(" ").filter(Boolean),
  ];
  check(
    keys.length === Object.keys(r).length &&
      keys.every((k) => Object.hasOwn(r, k)),
    "invalid_fields",
  );
  return sha(Object.fromEntries(keys.map((k) => [k, r[k]])));
}

export function queue(cwd, request = undefined) {
  const key = request === undefined ? null : validate(request);
  const context = repo(cwd);
  const selected = storagePath(context.common, "beyondcli-v1", legacyStorage.queue);
  const dir = selected.path;
  const path = join(dir, "queue.sqlite");
  const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
  const snapshot = (rev, tasks, extra = {}) => ({
    rev,
    head: context.head,
    tasks,
    dispatched: false,
    remoteWrite: false,
    ...extra,
  });
  if (!stat(dir) && !key) return snapshot(0, [], { events: [] });
  if (!stat(dir)) {
    check(
      request.op === "intake" && request.rev === 0,
      "queue_not_initialized",
    );
    transition([], request, context);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  check(
    stat(dir)?.isDirectory() && realpathSync(dir) === dir,
    "unsafe_state_dir",
  );
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const info = stat(path + suffix);
    check(!info || (info.isFile() && info.nlink === 1), "unsafe_state_file");
  }
  check(
    stat(path) || (!selected.prior && request?.op === "intake" && request.rev === 0),
    "state_missing",
  );
  const db = new DatabaseSync(path, { readOnly: !key, timeout: 5000 });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000");
    if (key) {
      db.exec("BEGIN IMMEDIATE");
      if (request.op === "intake" && request.rev === 0) {
        db.exec(
          "CREATE TABLE IF NOT EXISTS events(rev INTEGER PRIMARY KEY, request TEXT UNIQUE, digest TEXT, payload TEXT, state TEXT, checksum TEXT) STRICT",
        );
      }
    } else db.exec("BEGIN");
    const events = db
      .prepare(
        "SELECT rev,request,digest,payload,state,checksum FROM events ORDER BY rev",
      )
      .all();
    const rev = events.length;
    const tasks = rev ? JSON.parse(events.at(-1).state) : [];
    let previousHash = "v1";
    context.events = events.map((entry, i) => {
      const value = JSON.parse(entry.payload);
      check(
        entry.rev === i + 1 &&
          entry.request === value.request &&
          entry.digest === validate(value) &&
          value.rev === i &&
          entry.checksum === sha([previousHash, entry.digest, entry.state]),
        "invalid_history",
      );
      previousHash = entry.checksum;
      return value;
    });
    check(Array.isArray(tasks), "invalid_history");
    if (!key) return snapshot(rev, tasks, { events: context.events });
    const previous = events.find((e) => e.request === request.request);
    if (previous) {
      check(previous.digest === key, "request_conflict");
      return snapshot(rev, tasks, { replay: true, originalRev: previous.rev });
    }
    check(request.rev === rev, "stale_revision");
    check(
      git(context.root, "rev-parse", "HEAD") === context.head,
      "base_changed",
    );
    const result = transition(tasks, request, context);
    const state = JSON.stringify(tasks);
    check(
      git(context.root, "rev-parse", "HEAD") === context.head,
      "base_changed",
    );
    db.prepare("INSERT INTO events VALUES(?,?,?,?,?,?)").run(
      rev + 1,
      request.request,
      key,
      JSON.stringify(request),
      state,
      sha([previousHash, key, state]),
    );
    db.exec("COMMIT");
    return snapshot(rev + 1, tasks, result);
  } finally {
    db.close();
  }
}

// Inspect a trusted, isolated checkout. The controller must separately verify
// the repo identity, original thread, reviewer and any dependency artifacts.
export function inspectCheckout(cwd, base, files) {
  const { root, head } = repo(cwd);
  check(oid(base) && list(files, file), "invalid_scope");
  check(!git(root, "status", "--porcelain=v1", "--untracked-files=all"), "dirty");
  const delta = verifyResult(root, { base, parent: base, files }, head);
  check(delta.length === files.length && new Set(files).size === files.length, "scope_changed");
  for (const path of delta) {
    const mode = git(root, "ls-tree", head, "--", path).slice(0, 6);
    check(git(root, "ls-tree", base, "--", path).startsWith(mode + " blob "), "tracked_files_only");
  }
  const bytes = gitBytes(root, "diff", "--binary", "--full-index", "--no-renames",
    "--no-ext-diff", "--no-textconv", "--no-color", base, head, "--");
  return { base, sha: head, diff: createHash("sha256").update(bytes).digest("hex"), files, clean: true, regular: true, singleParent: true };
}
