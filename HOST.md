# Host integration and acceptance

The account plugin contains instructions and guides. It cannot provision tools. The source reference under `plugins/project-k/skills/project-k/scripts` provides a bounded controller for trusted integrations. Function names below are local JavaScript contracts. They do not describe a remote API. No live client or authentication is bundled.

## Controller

Use one private, authenticated controller per project. Resolve short, distinct opaque IDs to real host records privately. Build each observation from original evidence after consent. Do not take capability booleans, role mappings, state or decisions from a chat payload. Treat unknown as unavailable.

| Local function | Required host behavior |
| --- | --- |
| `inspect()` | Supply the owner-approved inventory in the table below. Do not access private resources before consent. |
| `read(binding)`, `cas(binding, rev, next)` | Read a trusted snapshot with binding, integer revision and runs. Atomically commit one successor only when the old revision matches. Return true only to the winner. Keep history and support readback. Never initialize on a missing read. |
| `approval(scope)` | Retrieve a live owner decision with the exact scope, allowed boolean, original opaque ref and expiry in UTC epoch milliseconds. Verify the original actor, timestamp, freshness and withdrawal. Return no grant on uncertainty. Use unique records. |
| `create(job)` | Validate the approved brief digest, intended identities, original input objects, current permissions and consumption limits. Perform a final authority check and issue a single native task with that assignment ID. Return its ID and actual thread as `{id, thread}`. Never retry a timeout. |
| `observe(job)` | Reconcile the original task by thread or conclusive assignment evidence. Return the exact job, thread and status (running, completed, failed or cancelled). For completion include observed actor, workspace, base, sha, diff, files and evidence. Review also requires verdict pass or fail. Return no match on uncertainty. |
| `verify(job, thread)` | Independently inspect trusted Git objects and checkout status. Return the proof from `inspectCheckout` plus verified inputs. Verify repo, identity and test evidence against original host records. Do not echo claimed proof. |
| `checks(key, task, sha)` | Return original required CI checks summarized as sha, ref and verdict pass or fail, or no result when pending. Never infer CI success from local tests. |

## Setup observations

| Group | Fields required by `setup` |
| --- | --- |
| Account | enabled, readConsent, owner, project |
| Cloud | env, envOwner, envRead, dependencies, envRepo, envHead |
| Git | repo, base, repoRead, localEdit |
| State | kind (page or file), record, recordOwner, private, recordRead, recordWrite, writeConsent, atomic. Pages require space. Files require durable and omit space. |
| Native | create, observe, independent, verify, usageApproved |

Boolean checks require true. Use lowercase ASCII aliases of up to 96 letters, digits, underscores and hyphens beginning with a letter or digit. Keep real identifiers and paths behind the approved private binding. Bind the repository alias to the exact repository and branch. Include an actual read of environment configuration, resolved checkout, repository head and project record. An untested choice is insufficient. Never silently pick a new binding after a failure.

For an explicitly approved initial private record, initialize once with revision zero and empty runs. On a proven persistent, trusted single Linux controller, `openJournal(directory, binding, { initialize: true })` in `journal.mjs` creates an exclusive SQLite database in an existing, owner-only 0700 directory outside Git. Pin the selected absolute path externally. Verify the initial read, close, reopen without initialize and confirm the same binding. Use its read and cas methods. Call close after use. Refuse ephemeral or shared disks, untrusted paths, missing state or rollback. A host must verify continuity and protect original records. This local journal cannot defeat administrative tampering or coordinate separate disks.

## Drive one step

Read `scripts/simulation.mjs` in the skill directory for a complete **synthetic** example of the data shapes. Never wire the example approvals to a live host.

1. Build an ordered plan with request, base and tasks. Each task has id, worker, reviewer, files, needs and brief (SHA-256 of the exact approved UTF-8 brief). Use a full lowercase 40-digit Git commit and disjoint, exact regular tracked paths. Keep key and list order stable. Resolve dependency artifacts separately. The controller never merges them.
2. Obtain the verified binding from `setup`. Use `planKey(binding, plan)` in `native.mjs` for the exact authorization key. This hashes the UTF-8 JSON serialization of the binding and plan pair. A live execute scope contains owner, key and action. A retry also binds task, failure and attempt. Acceptance binds task, sha, diff, review and ci.
3. Call `await advance(host, plan)` on a trusted event. It returns a status and optional reason. After a reservation or verified transition, re-read the journal. Drive another step while there is authorized work. On waiting use a real task update or the next user request. On blocked or uncertain state reconcile the original evidence. Never spin, replay a create, synthesize an ID or auto-confirm a failure. One active plan and two outstanding assignments per binding are supported. No cross-binding locks exist.
4. In a trusted isolated Git checkout use `inspectCheckout(root, base, files)` from `queue.mjs`. It checks one child commit and hashes the full binary diff with fixed flags. It requires unchanged regular file modes, a clean tree and a Git common directory ending in .git. Large diffs beyond the 1 MiB command limit stop verification. The host must also prove that the QA actor actually ran independent checks against that exact commit. Require additional owner approval for access to any missing object.
5. Treat acceptance as a record only. A live controller must check cancellation before every effect, stop workers through authorized controls and verify release authorization again outside this protocol. A revocation cannot reverse an already issued task. A reservation without conclusive terminal evidence remains held for reconciliation.

## Verify each new host

Use a private disposable project with explicit permission and a usage budget. Capture plugin version and both skills in a new Dot. Check visibility separately in a Cloud chat. Withhold one binding and verify zero new tasks. Restore the binding, approve one harmless tracked README edit and a distinct reviewer. Record actual environment, parent, implementation and QA thread IDs, workspaces, commit, diff digest, test output and exact CI if available. Repeat the same request after restart and count exactly one implementation. Revoke a separate pending request and confirm no further dispatch. With no independent CI hold at the CI step. Keep receipts private. Do not push or deploy for this test.
