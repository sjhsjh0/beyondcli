# Local workflow · 로컬 작업 절차

Use Node 24 and Git on a trusted Linux or macOS local filesystem. Set the working directory to the target worktree root. The installed skill's sibling `scripts/k.mjs` takes `demo`, `tools`, `status` or `apply`. There is no server. Only `apply` changes the target queue.

Run `status` first. Each write takes exactly one JSON object on stdin, up to 16 KiB. Every action requires `op`, `id` (task), `request` (unique message ID) and `rev` (current integer queue revision). IDs are lowercase ASCII letters or digits followed by letters, digits, dots, dashes or underscores, up to 64 characters. Use a fresh opaque evidence ID per operator decision and retain the actual evidence separately. Never store credentials, raw conversations or personal data in the queue.

| op | Additional fields | Check before writing |
| --- | --- | --- |
| intake | channel, external, title, files, needs | Manual channel label and stable source ID. Title up to 160 characters. List 1–32 exact relative files, no globs, hidden segments or traversal. List up to 32 earlier task IDs in needs. |
| authorize | base, worker, reviewer, evidence | Confirm scope and head with owner. Use full lowercase HEAD, two distinct IDs and the real approval reference. Dependencies must be accepted and their commits included in HEAD. |
| claim | none | Reserve the named task once. Keep its handoff. Two active tasks maximum, no overlapping paths or shared active identities. |
| result | worker, sha | Use a separate implementation worktree. Return exactly one local child commit of handoff.parent, limited to declared regular files. Keep the control worktree on base. |
| qa | reviewer, sha, verdict, evidence | Separate reviewer and clean worktree at the exact result. Record pass or fail using actual evidence. |
| ci | sha, verdict, evidence | Only after QA passes. Use pass or fail from independent checks for this exact SHA. |
| accept | sha, evidence | Explicit owner decision on the reviewed SHA. This records local acceptance only. |
| revoke | evidence | Stop this task and all transitive dependents. Notify active workers separately. No undo of Git effects. |

An intake example for an empty queue follows.

```json
{"op":"intake","id":"guide","request":"msg-1","rev":0,"channel":"chat","external":"ticket-1","title":"Clarify setup","files":["README.md"],"needs":[]}
```

For a manual Codex handoff, show the owner the returned task, base, parent, plan digest, allowed files and roles. In an authorized separate worktree at parent, ask the approved worker to make one local commit. Never treat prompt delivery as execution. For a separate Cloud workspace the operator must first ensure the matching parent and transfer the result and its Git objects through an authorized channel. Without the exact local object, stop. Do not paste unreviewed content or secrets into another environment. Never claim Cloud execution from local queue state.

A failed review or CI requires a fresh owner authorization, then a fresh claim. Keep the original base and identities. The repair parent is the failed commit. Two repairs maximum. A replay with the same message ID and exact original payload returns current state without a new handoff. Use status and operator receipts to resolve uncertain work. Never assume a missing response means nothing ran. A changed base blocks progress until the operator reconciles or revokes and replans. Keep base stable for outstanding tasks and integrate approved dependencies separately before authorizing their dependents.

The operator controls this local database. IDs and verdicts are attestations and do not authenticate the speaker or fetch external CI. Require original records. Duplicate protection is scoped to one shared Git common directory, not independent clones. Back up the queue with appropriate file protections. Do not delete or reset it to clear a hold.

한국어 요약 — 먼저 status로 현재 rev와 HEAD를 읽으세요. 수동 입력 → 소유자 승인 → 작업 배정 → 별도 작업 공간에서 구현 → 같은 커밋 독립 검수와 CI → 소유자 최종 확인 순서입니다. 실패하면 같은 담당자와 기준 커밋으로 새 승인을 받고 수정합니다. 응답 유실 시 원래 요청을 그대로 대조하고, 철회 시 실행 중인 작업자에게 별도로 중지를 알려야 합니다. 승인과 검수 근거는 운영자가 원본으로 확인합니다.
