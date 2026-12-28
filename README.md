# 프로젝트 K · Project K

**채팅·다채널 요청 → 공통 큐 → Codex 작업 인계 → 독립 검수 → 승인 대기**

검색 오류 제보와 사용 안내 요청이 따로 도착했습니다. 두 작업은 함께 시작해도 되지만, 배포 안내는 두 결과가 확인될 때까지 기다려야 합니다. 프로젝트 K는 누가 어떤 파일을 맡는지, 검수한 커밋이 지금 승인할 커밋과 같은지를 로컬 Git 작업 공간에서 추적합니다.

**One queue for requests from different channels. Two work slots. Review the exact commit.**

A search bug and a documentation request can start together. Release notes must wait for both. This Codex plugin keeps a local queue across Git worktrees, prepares handoffs and checks each revision before it reaches the owner.

[한국어 사용법](#한국어-사용법) · [English guide](#english-guide) · [Action reference](plugins/project-k/skills/project-k/workflow.md) · [Notices](NOTICE.md) · [MIT License](LICENSE)

## Quick start · 빠른 시작

Use Node.js 24, Git and a Codex CLI with `plugin` support. Tested on Linux with Node 24.19.0 and Git 2.52.0. Open the extracted folder or repository root, including its hidden .agents directory. No npm dependencies, API key or account are needed for the local demo.

Node.js 24와 Git이 있는 환경에서 압축을 풀고 숨김 폴더 `.agents`가 있는 최상위 폴더로 이동하세요. 먼저 설치 없이 확인할 수 있습니다.

```sh
node plugins/project-k/skills/project-k/scripts/k.mjs demo
```

The disposable demo creates a temporary repository, reserves two tasks, retries a failed review and rejects stale CI. Look for these fields in the output. 임시 저장소에서만 실행됩니다. 출력 중 다음 항목을 확인하세요.

```json
{
  "synthetic": true,
  "reserved": ["search", "guide"],
  "replayAssignments": 0,
  "dependency": "release held",
  "search": "QA failed, repair authorized, fresh QA and CI passed, awaiting owner",
  "rev": 14,
  "dispatched": false,
  "remoteWrite": false
}
```

### Install from GitHub · GitHub에서 설치

Use the [Project K repository](https://github.com/sjhsjh0/project-k) at tag `v0.1.0` or the local folder below. Choose one installation method. GitHub 설치와 로컬 설치 중 하나만 선택하세요.

```sh
codex plugin marketplace add https://github.com/sjhsjh0/project-k.git --ref v0.1.0
codex plugin add project-k@project-k-local
codex plugin list --marketplace project-k-local --json
```

### Install from this folder · 로컬 플러그인 설치

The following commands register a local marketplace and install the plugin in the active Codex profile. Keep the source folder in place. 아래 명령은 현재 Codex 프로필에 설치합니다. 설치 후에도 원본 폴더를 유지하세요.

```sh
codex plugin marketplace add "$PWD"
codex plugin add project-k@project-k-local
codex plugin list --marketplace project-k-local --json
```

Check for `installed: true` and `enabled: true`. Start a fresh session and select the Project K skill. 새 세션에서 Project K 스킬을 선택하고 다음과 같이 요청하세요.

> 프로젝트 K 데모를 실행하고 배포 안내가 왜 보류됐는지 알려줘.
>
> Run the Project K offline demo and explain why the release task is still waiting.

The plugin itself makes no network calls. Using an assistant to run a skill is subject to your account and usage limits. 모델 사용량 없이 시험하려면 터미널에서 위 데모를 직접 실행하세요.

## 한국어 사용법

1. **설치 화면** — CLI에서 `/plugins`를 열거나, 데스크톱에서 마켓플레이스가 있는 저장소를 연 뒤 앱을 다시 시작하세요. Plugins에서 저장소 출처인 Project K를 선택하고 설치·활성화한 뒤 새 세션을 엽니다. 지원 버전과 조직 정책에 따라 출처가 보이지 않을 수 있습니다.
2. **작업 접수** — 작업할 Git 저장소의 루트에서 채팅이나 메일로 받은 요청을 직접 요약해 입력합니다. 같은 채널과 원본 ID는 한 번만 받습니다. Slack·Teams·메일을 직접 읽지 않습니다.
3. **배정과 인계** — 소유자가 범위, 기준 커밋과 담당자를 확인하면 서로 독립인 작업 두 개까지 배정합니다. 실행자는 반환된 인계 내용을 보고 별도 작업 공간에서 지정된 부모 커밋의 자식 커밋 한 개를 만듭니다. 제어용 작업 공간의 HEAD는 유지합니다.
4. **검수와 승인** — 다른 검수자가 정확한 결과 커밋을 확인합니다. 수정하면 새 승인과 검수를 받습니다. 동일 SHA의 QA와 CI가 통과해야 소유자 결정을 기록할 수 있습니다. 의존 작업은 승인된 선행 결과가 기준 이력에 들어간 뒤에만 시작합니다.
5. **지원 경계** — 웹과 모바일의 Dots 대화가 이 컴퓨터의 로컬 스크립트나 로컬 MCP를 실행하지 않습니다. Codex Cloud 연결은 운영자가 인계하는 방식입니다. 자동 실행, 원격 푸시, PR 생성과 병합은 수행하지 않습니다.

## English guide

1. **Find the skill.** Open `/plugins` in the CLI. In a supported desktop app, open the marketplace repository, restart, then use Plugins and select the Project K repository source. Install or enable it and start a fresh session. Availability depends on client and admin policy.
2. **Normalize a request.** Supply a short sanitized summary from chat, email or a ticket. Project K does not poll Slack, Teams or email. The source channel and external ID identify duplicates.
3. **Reserve work.** The owner confirms the plan, base, author and reviewer. Hand the reservation to an authorized worker in a separate worktree at the returned parent. Keep the control worktree on its base. Each result is one child commit.
4. **Review the result.** A different reviewer checks that commit. Repairs require fresh authorization and a new review. Record matching CI evidence before the owner decides. Integrate accepted dependencies separately before authorizing dependent work.
5. **Know the boundary.** Web and mobile Dots cannot run this local script or a local MCP server. The plugin prepares manual handoffs for Codex Cloud. It cannot launch hosted jobs, push changes, create PRs or merge them.

### First local task · 첫 로컬 작업

From the package root, save the absolute CLI path in this shell, then move to a trusted local Git repository with a commit. Replace the example path. The following write is for an empty queue. 첫 명령으로 도구 경로를 잡은 뒤 대상 저장소로 이동하세요. 마지막 명령은 작업 한 건을 로컬에 기록합니다.

```sh
K="$PWD/plugins/project-k/skills/project-k/scripts/k.mjs"
cd /path/to/your/local/repository
node "$K" tools
node "$K" status
printf '%s\n' '{"op":"intake","id":"guide","channel":"chat","external":"ticket-1","title":"Clarify setup","files":["README.md"],"needs":[],"request":"msg-1","rev":0}' | node "$K" apply
```

Use [the action reference](plugins/project-k/skills/project-k/workflow.md) for the remaining steps. Requests use the current queue revision. After an uncertain response, inspect status and reconcile the original request. Replaying it will not dispatch a second handoff.

The SQLite queue lives in `project-k-v1/queue.sqlite` under the Git common directory. It is shared by linked worktrees on one machine. Keep it private and backed up. Separate clones do not coordinate. Revocation blocks further local actions and dependent tasks. Stop external workers separately. Worker identity, owner authority and external check outcomes are operator attestations. The plugin verifies local Git ancestry and changed paths, but does not authenticate people, query CI providers or protect against a malicious local administrator.

작업 기록은 Git 공통 디렉터리 아래 SQLite에 남습니다. 한 컴퓨터의 연결된 worktree만 같은 기록을 사용합니다. 별도 복제본은 서로 동기화되지 않습니다. 인증값이나 개인 자료를 넣지 마세요. 승인 철회 후 외부 작업자는 별도로 중지해야 합니다. 신원, 승인과 CI 결과는 운영자가 원본에 근거해 입력해야 합니다.

### Test and remove · 검사와 제거

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm start -- demo
```

Only run the following removal commands if you want to remove this install. Removing the plugin leaves local project history intact. 아래 제거 명령은 프로젝트별 작업 기록을 지우지 않습니다.

```sh
codex plugin remove project-k@project-k-local
codex plugin marketplace remove project-k-local
```

## Why Project K · 시작한 이유

Boris Cherny는 [Claude Code 활용기 보존본](https://www.teapaw.org/bcherny/status/2135821781680509089)에서 자신의 작업 중 95%를 Projects에서, 5%를 Slack의 Tag에서 처리하고 CLI는 거의 사용하지 않는다고 설명했습니다. 여러 터미널을 오가는 대신 요청부터 검수까지 이어지는 흐름에 집중하는 방식에서 이 프로젝트를 시작했습니다.

Boris Cherny described doing 95% of his work in Projects and 5% in Tag on Slack, with little CLI use. These are his personal figures from an archived copy. Project K explores a cloud-centered workflow where requests from different channels share dependencies and independent review.

[Claude Projects](https://code.claude.com/docs/en/claude-projects) · [Cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments) · [Codex commands](https://learn.chatgpt.com/docs/developer-commands) · [Plugin packaging](https://developers.openai.com/plugins/build/plugins) · [Plugin clients](https://learn.chatgpt.com/docs/plugins)

독립 프로젝트입니다. Project K has no official affiliation with OpenAI or Anthropic.
