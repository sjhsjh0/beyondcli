// Optional single-machine journal for a trusted controller with a persistent disk.
// A fresh Cloud checkout is never sufficient proof of continuity.
import { DatabaseSync } from "node:sqlite";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { legacyStorage, storagePath } from "./storage-paths.mjs";

function check(ok) {
  if (!ok) throw new Error("private_journal_required");
}

export function openJournal(directory, binding, { initialize = false } = {}) {
  let db;
  try {
    const uid = process.getuid();
    const root = lstatSync(directory);
    check(typeof binding === "string" && /^[a-f0-9]{64}$/.test(binding));
    check(realpathSync(directory) === directory && root.isDirectory() &&
      root.uid === uid && (root.mode & 0o777) === 0o700);
    for (let p = directory; ; p = dirname(p)) {
      // Some sandboxes mount empty, read-only .git placeholders on temp roots.
      const marker = join(p, ".git");
      const stat = lstatSync(marker, { throwIfNoEntry: false });
      if (stat) check(p !== directory && stat.isDirectory() &&
        !(stat.mode & 0o222) && readdirSync(marker).length === 0);
      check(p.split("/").at(-1) !== ".git" &&
        !(existsSync(join(p, "HEAD")) && existsSync(join(p, "objects"))));
      if (dirname(p) === p) break;
    }
    const selected = storagePath(directory, "beyondcli.sqlite", legacyStorage.journal);
    const file = selected.path;
    check(!initialize || !selected.prior);
    if (initialize === true) closeSync(openSync(file, "wx", 0o600));
    const stat = lstatSync(file);
    check(stat.isFile() && stat.uid === uid && stat.nlink === 1 && (stat.mode & 0o777) === 0o600);
    db = new DatabaseSync(file, { timeout: 1500 });
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;");
    if (initialize === true) {
      db.exec("CREATE TABLE journal(binding TEXT NOT NULL, rev INTEGER PRIMARY KEY, data TEXT NOT NULL) STRICT");
      db.prepare("INSERT INTO journal VALUES (?, 0, '[]')").run(binding);
    }
    const latest = db.prepare("SELECT * FROM journal ORDER BY rev DESC LIMIT 1");
    const read = id => {
      const row = latest.get();
      check(binding === id && row?.binding === binding);
      return { binding, rev: row.rev, runs: JSON.parse(row.data) };
    };
    read(binding);
    const write = db.prepare(`INSERT INTO journal
      SELECT binding, rev + 1, ? FROM journal
      WHERE binding = ? AND rev = ? AND rev = (SELECT max(rev) FROM journal)`);
    return {
      read,
      cas(id, rev, next) {
        check(id === binding && next.binding === binding && next.rev === rev + 1 &&
          Array.isArray(next.runs));
        return write.run(JSON.stringify(next.runs), binding, rev).changes === 1;
      },
      close: () => db.close(),
    };
  } catch {
    db?.close();
    throw new Error("private_journal_required");
  }
}
