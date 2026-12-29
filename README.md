# BeyondCLI

A Boris Cherny–inspired Claude Projects workflow adapted to GPT, Dots and Codex Cloud. Plan work in chat, run up to two assignments at once and review the exact result before accepting it.

A search fix and a documentation change can start together. Release notes wait for both. BeyondCLI keeps the dependency order, file boundaries and independent review visible, even when the requests arrived through different channels.

**BeyondCLI.** The [release page](https://github.com/sjhsjh0/beyondcli/releases) lists published source and account packages, including the historical releases. The 0.3 identity uses BeyondCLI throughout the installation and documentation. Existing release assets remain unchanged. If you installed the earlier version, disable its plugin before enabling the new one; save a backup of the existing queue or journal and verify its revision using the new plugin. Do not run both versions against the same project or initialize a replacement record. The new plugin reuses an existing legacy storage location without moving it and refuses to operate when both storage locations exist.

| Where you start | What you can do |
| --- | --- |
| Dot with the account plugin enabled | Ask for setup. On a capable host, the Dot can use native tasks in a saved Cloud environment and follow their results. One controlled task and an independent Cloud review were verified on a configured account. |
| Local Codex marketplace | Run the offline demo, manage a Git queue and prepare manual handoffs. This installation stays in the local profile. |
| Node.js 24 and Git | Run the tests or simulate native scheduling without signing in. No service, API key or npm dependencies are needed. |

## Try BeyondCLI

Download a source or account ZIP from the [releases](https://github.com/sjhsjh0/beyondcli/releases), or clone the current repository. Check the full commit and release asset digest before executing or importing a package. A clone alone does not install a plugin.

```sh
git clone https://github.com/sjhsjh0/beyondcli.git
cd beyondcli
git rev-parse HEAD
```

For a credential-free preview, skip to [the offline demo](#see-the-workflow-offline). To use a Dot, build the account package from this source on Linux with Python 3. Use a new path outside the source folder. The builder refuses to overwrite an existing file. Inspect the seven entries before importing.

```sh
python3 tools/account.py ../beyondcli-account.zip
python3 -m zipfile -l ../beyondcli-account.zip
sha256sum ../beyondcli-account.zip
```

## Set up a Dot

1. Review the **account** ZIP. It contains one portable plugin with two skills, their guides and notices. Where supported, ask [Plugin Creator](https://developers.openai.com/plugins/build/plugins) to import that ZIP as a private plugin in your intended account or workspace. Check the destination and approve creation only if you want a new copy. Check that both `setup` and `beyondcli` were accepted. An imported copy can have its own version and permissions. Older account imports do not automatically become the new plugin identity. Pause the earlier copy and any active work before enabling the new copy. Verify the exact existing private record read-only before starting any new work; do not delete that record or assume access transfers.
2. Open [Plugins](https://learn.chatgpt.com/docs/plugins). Install or enable BeyondCLI for that account if needed. Check your [Dot's plugin access](https://learn.chatgpt.com/docs/dots/computers-and-apps). If the plugin is unavailable, stop and check account support or workspace policy. Import, installation from a Git repository and public directory submission are separate operations.
3. Choose setup if offered or start a fresh Dot conversation and ask **Set up BeyondCLI**. Setup starts on request. It checks the owner, saved [Codex Cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environments), repository access, dependencies, native task tools and private state. Review each proposed read, new record, usage and permission request. A fresh Cloud chat can check plugin visibility. Only an observed task and its result prove delegation.
4. Choose your own saved environment with the repository and dependencies configured. Allow a read of the [GitHub repository](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt) and confirm the branch and head. Check local edit access separately. Grant only the private project record access you intend. No remote write or PR permission is needed for the local trial.
5. Ask **Start my project. Plan a search fix and a separate guide update. Wait for both before planning release notes.** Review the exact scope and task usage. When authorized and supported, the Dot sends the assignments itself, checks progress in the original tasks and routes results to independent review. Ask for status to resume if automatic continuation is unavailable.

The [first-run guide](plugins/beyondcli/skills/setup/SKILL.md) explains missing connections. You need private persistent state with atomic revision checks. A private Page qualifies only with verified access and conditional updates. A dedicated persistent controller file is an alternative where supported. Separate Cloud checkouts do not share a local file by default. Keep project records outside source repositories. If the host lacks any required capability, the Dot should explain the missing step and hold work.

## What the live trial verified

A private installation exposed both skills. A Dot sent one approved documentation task directly to a saved Cloud environment. A separate Cloud task independently reconstructed and checked the same local commit, tree and raw diff. The edit added one line and preserved the file mode. Repeating the request created zero additional implementation tasks. A private project record accepted a conditional update and rejected a stale write.

That trial used host tools and a disposable example. The example commit stayed local, so its GitHub CI remained on hold. Public package checks cover this repository only. Each project needs its own setup and consent. The trial did not establish unattended operation or authorize a merge, release or deployment.

## See the workflow offline

In the source folder on Linux with Node.js 24 and Git, run the following commands.

```sh
npm start -- demo
npm start -- dots-demo
npm test
```

The first demo uses a disposable Git repository. The second simulates two implementations, a repeated request, two reviews and a hold at `awaiting_owner`. No real Cloud tasks run. The commands `npm start -- setup` and `npm start -- dots` deliberately exit with status 2 and explain where to start. The tested CLI 0.159.0-alpha.3 rejected `codex exec --cloud`. Native [Dot tasks](https://learn.chatgpt.com/docs/dots/tasks-and-memory) depend on the account and host.

### Install the source folder in a local Codex profile

Keep the extracted folder including hidden directories. These commands change your current local profile.

```sh
codex plugin marketplace add "$PWD"
codex plugin add beyondcli@beyondcli-local
codex plugin list --marketplace beyondcli-local --json
```

Check for installed and enabled status. Start a new Codex session and ask **Run the offline BeyondCLI demo**. See the [local queue commands](plugins/beyondcli/skills/beyondcli/workflow.md). Local operators normalize chat and other channel requests manually. The plugin has no Slack or Teams listener, local MCP dependency, permanent scheduler or automatic background server.

## Review boundaries

Follow the [native procedure](plugins/beyondcli/skills/beyondcli/native.md) and [host contract](HOST.md). Only the host can create tasks or authenticate actors. The skills supply instructions. The source includes a tested reference controller with injected capabilities. Neither mode pushes changes, opens a PR, merges or deploys. Each later action requires its own owner decision and permissions. Cloud tasks can consume plan usage.

The public checks run Node.js 24 on the exact source commit, rebuild the account ZIP twice and compare the bytes. A passing check does not grant permission to merge or release. Both require explicit owner approval.

## Inspiration

A [preserved post attributed to Boris Cherny](https://www.teapaw.org/bcherny/status/2135821781680509089) describes moving to a cloud workflow with 95% of requests in Projects, 5% through a Slack tag and little CLI use. The original X post was not independently verified. See [Claude Code Projects](https://code.claude.com/docs/en/claude-projects). BeyondCLI explores how one queue can keep work from several channels in order and independently checked.

An independent project with no official affiliation with OpenAI, Anthropic or GitHub. If the workflow helps, consider starring the [repository](https://github.com/sjhsjh0/beyondcli).

[MIT License](LICENSE) · [Notices](NOTICE.md)
