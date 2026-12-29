// The historical path names exist only to reopen pre-0.3 records.
// Never silently fork a journal or queue, move data, or merge two stores.
import { lstatSync } from "node:fs";
import { join } from "node:path";

export const legacyStorage = Object.freeze({
  queue: "project-k-v1",
  journal: "project-k.sqlite",
});
export function storagePath(root, currentName, priorName) {
  const current = join(root, currentName);
  const prior = join(root, priorName);
  const stat = path => lstatSync(path, { throwIfNoEntry: false });
  const old = stat(prior);
  const now = stat(current);
  if (old && now) throw new Error("ambiguous_state_paths");
  return { path: old ? prior : current, prior: Boolean(old) };
}
