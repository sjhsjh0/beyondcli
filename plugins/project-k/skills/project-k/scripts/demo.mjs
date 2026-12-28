import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { queue } from "./queue.mjs";

export function demo() {
  const root = mkdtempSync(join(tmpdir(), "project-k-"));
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Sample",
        "-c",
        "user.email=example@example.invalid",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_ALLOW_PROTOCOL: "",
        },
      },
    ).trim();
  try {
    git("init", "-q", "-b", "main", "--template=");
    writeFileSync(join(root, "fruit.txt"), "pear\n");
    git("add", "fruit.txt");
    git("commit", "-qm", "Seed");
    const base = git("rev-parse", "HEAD");
    let rev = 0;
    const request = (op, id, fields = {}) => ({
      op,
      id,
      request: "msg-" + rev,
      rev,
      ...fields,
    });
    const send = (r) => {
      const out = queue(root, r);
      assert.equal(out.rev, ++rev);
      return out;
    };
    for (const [id, channel, path, needs] of [
      ["search", "chat", "fruit.txt", []],
      ["guide", "mail", "guide.md", []],
      ["release", "chat", "news.md", ["search", "guide"]],
    ]) {
      send(
        request("intake", id, {
          channel,
          external: id,
          title: id,
          files: [path],
          needs,
        }),
      );
    }
    const approve = (id, evidence) =>
      request("authorize", id, {
        base,
        worker: "author-" + id,
        reviewer: "qa-" + id,
        evidence,
      });
    assert.throws(
      () => queue(root, approve("release", "early")),
      /dependency_pending/,
    );
    for (const id of ["search", "guide"]) send(approve(id, "go-" + id));
    const claim = request("claim", "search");
    const pair = [
      send(claim).handoff.task,
      send(request("claim", "guide")).handoff.task,
    ];
    const replay = queue(root, claim);
    assert.ok(replay.replay && !replay.handoff);
    let parent = base;
    for (const verdict of ["fail", "pass"]) {
      writeFileSync(
        join(root, "fruit.txt"),
        verdict === "fail" ? "Pear\n" : "PEAR\n",
      );
      git("add", "fruit.txt");
      const sha = git(
        "commit-tree",
        git("write-tree"),
        "-p",
        parent,
        "-m",
        "Synthetic " + verdict,
      );
      send(request("result", "search", { worker: "author-search", sha }));
      send(
        request("qa", "search", {
          sha,
          reviewer: "qa-search",
          evidence: "review-" + verdict,
          verdict,
        }),
      );
      if (verdict === "fail") {
        send(approve("search", "repair-approved"));
        assert.equal(send(request("claim", "search")).handoff.parent, sha);
      } else {
        assert.throws(
          () =>
            queue(
              root,
              request("ci", "search", {
                sha: parent,
                verdict,
                evidence: "stale",
              }),
            ),
          /wrong_revision/,
        );
        send(request("ci", "search", { sha, verdict, evidence: "test-pass" }));
      }
      parent = sha;
    }
    const latest = queue(root);
    assert.deepEqual(
      latest.tasks.map((t) => t.phase),
      ["decision", "working", "queued"],
    );
    return {
      synthetic: true,
      reserved: pair,
      replayAssignments: 0,
      dependency: "release held",
      search:
        "QA failed, repair authorized, fresh QA and CI passed, awaiting owner",
      rev: latest.rev,
      dispatched: false,
      remoteWrite: false,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
