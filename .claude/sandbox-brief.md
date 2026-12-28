# sc-pane sandbox: preparation brief

Written for version 0.12.0 of the specification.

You are preparing a disposable git repository so that a person can check every feature of **sc-pane**. sc-pane is a Claude Code plugin that adds a Source Control pane with six tabs: Source Control, Checkpoints, Graph, Git hooks, Harness and Pull requests. You build the repository state, a set of helper commands and a checklist. The person does the checking in the pane itself, because you cannot see it. Work in the repository this session is in; this brief calls it `<SANDBOX>`, and `<name>` is its folder name.

The plugin's specification is `/Users/fenix/Documents/webdev/private/sc-pane/.claude/REQUIREMENTS.md`. Read sections 4, 6 and 8 before you start. Every feature has an ID (FR-BR-3, FR-HOOK-6, …), and this brief and its checklist cite them. Where this brief and the specification disagree, the specification wins; tell the person. If the specification's version is later than the one above, tell the person that too, and list the requirements this brief does not cover. Do not edit anything in the plugin's repository, and do not run this brief from there.

## Ground rules

- **Disposable only.** Before you change anything, run `git status`, `git log --oneline -5`, `git remote -v` and `git stash list` in `<SANDBOX>`. If it holds commits, files or stashes you did not make, or has a remote that is not a local bare repository, stop and ask the person. Once they confirm, you may reset it freely.
- **An older sandbox is rebuilt, not patched.** A folder with `sandbox/state.json` and `origin` at `../<name>-remote.git` was built from an earlier version of this brief. Every branch in it carries the old `sandbox/` folder, so a change on main alone would come and go as the person switches branches. Ask the person once. Then copy its `sandbox/` out (the scripts are a good start), keep `node_modules`, and build Part 1 from an empty repository.
- **Stay inside five folders:** `<SANDBOX>`, plus four siblings you create next to it: `<name>-remote.git` (the bare remote), `<name>-teammate` (a second clone that plays a colleague), `<name>-empty` (a repository with no hooks) and `<name>-plain` (a folder that is not a repository). A sixth, `<name>-worktree`, exists only while the person has run `worktree add`.
- **Push only to the local bare remote.** Never change global git config, `~/.ssh/config`, `~/.claude/settings.json` or `~/.claude/sc-pane.json`.
- **No real host.** The Pull requests tab is checked with stand-in tools from `sandbox/bin` (step 9). Never call the real `gh`, `az`, `glab` or `twg`, and never put a stand-in in a folder outside the sandbox.
- **Downloads.** Step 3 installs `husky@9`, `lint-staged`, `@commitlint/cli` and `@commitlint/config-conventional` from the npm registry. If your rules need a yes before downloading, ask once and name them.
- **Scripts in Node, not bash.** The person may run the sandbox on Windows, so write every script as `.mjs` and call git with `execFileSync('git', [...args])`. Set executable bits with `git update-index --chmod=+x` as well as `chmod`, so they hold on Windows. The files in `sandbox/bin` are the exception: they have no extension, so Node reads them as CommonJS.
- **Helpers run beside an open pane.** The pane reads the repository every 5 seconds, so a helper that finds `.git/index.lock` waits and tries again. Helpers never run the repository's hooks: set `HUSKY=0`, and push with `--no-verify`.
- **Resettable.** The person's tests will commit, push, pull, pop stashes, abort operations and restore checkpoints. Record what you build so that `node sandbox/sc.mjs reset` restores it exactly. Keep a ref under `refs/sandbox/keep/` for every commit `reset` needs, so git never clears one away.

## Part 1: build the sandbox

### 1. Repository settings (local config only)

- `user.name` "Sandbox Me" and `user.email` "me@sandbox.test". The pane shows commits with this email as "you" (FR-READ-5).
- `pull.rebase false`. Without it, Sync and Pull on a diverged branch fail on a git that asks how to reconcile (FR-REM-4, FR-REM-5).
- The default branch is `main`.

### 2. Remote and teammate

- `git init --bare ../<name>-remote.git` and add it as `origin`.
- Clone it to `../<name>-teammate`, with local `user.name` "Sam Teammate" and `user.email` "sam@sandbox.test". The teammate makes commits the sandbox has not pulled yet: the behind and diverged states and the INCOMING list.
- After main is first pushed, run `git remote set-head origin main` so `origin/HEAD` names the default branch (FR-READ-7).

### 3. Tooling, committed on main early in its history

- `package.json` (private, with no `type` field) with the four packages above as dev dependencies. Run `npm install`, then `npx husky init`, which adds a `prepare` script, writes `.husky/pre-commit` (replace its content as below) and sets `core.hooksPath` to `.husky/_`.
- `.gitignore`: `node_modules/`, `.env`, `.claude/sc-pane.json` (so the person can create and swap it without it showing as a change), `.claude/settings.local.json`, `.block-push`, `.slow-push`, `sandbox/state.json`. Write the same lines to `.git/info/exclude`: the early tags and some `bulk/` branches predate `.gitignore`.
- `.env`, not tracked, holding `SANDBOX_SECRET=original`. Checkpoints neither save nor restore it (FR-CKP-3).
- `commitlint.config.cjs`: extends `@commitlint/config-conventional`, with `scope-enum` set to `auth`, `ui`, `payments`, `docs`, `deps`.
- Hooks in `.husky/`, written the Husky 9 way: plain commands, no `#!` line, no `husky.sh` line.

| File | Content | What it checks |
|---|---|---|
| `.husky/pre-commit` | `npx lint-staged` | Runs before every commit from the pane; the tab shows lint-staged's rules under it (FR-HOOK-2, FR-HOOK-3) |
| `.husky/commit-msg` | `npx --no -- commitlint --edit "$1"` | Runs with the message file and replaces the built-in commitlint check (FR-COM-6) |
| `.husky/pre-push` | `node sandbox/hooks/pre-push.mjs "$@"` | Logs the arguments and input the pane gives it (FR-HOOK-3) |
| `.husky/post-merge` | `echo "post-merge ran"` | Listed as "Runs from the terminal only"; the pane never runs it |

- lint-staged config in `package.json`: `"*.{js,jsx}": "node sandbox/hooks/no-console.mjs"` and `"*.md": "node sandbox/hooks/check-md.mjs"`.
- `sandbox/hooks/no-console.mjs`: for each file it is given that contains `console.log`, prints `<file>:<line>: console.log is not allowed`, then exits 1 if any did; otherwise prints nothing and exits 0.
- `sandbox/hooks/check-md.mjs`: prints `checked <n> markdown files` and exits 0.
- `sandbox/hooks/pre-push.mjs`: appends a block to `<git dir>/sandbox-pre-push.log` with the time, its two arguments (remote name and URL) and every line of its input. Then it waits 5 seconds if `.slow-push` exists (so the busy label "Running pre-push…" can be seen), and exits 1 with `push blocked by .block-push` if `.block-push` exists.
- `tools/git-hooks/`, committed, each file executable with `#!/bin/sh` as its first line. This is the folder `hooks.paths` names, for the once-per-repository question:
  - `pre-commit` prints `tools pre-commit ran`;
  - `commit-msg` appends a blank line and `Refs: SBX-1` to the file named in `$1`, which checks that the pane commits the message the hook left (FR-HOOK-3).
- `tools/win-hooks/`, committed, for Windows only:
  - `pre-push`, starting with `#!/usr/bin/env node`, logs like the Husky one;
  - `pre-commit` has no `#!` line and contains `echo no shebang`, so the pane should refuse to start it (FR-HOOK-4).
- `.git/hooks/pre-commit`, not tracked, executable, `#!/bin/sh` then `echo legacy`. It is a leftover in a folder git no longer uses, so the tab lists it as INACTIVE (FR-HOOK-2).

**What Claude Code loads.** The Harness tab lists the files below (section 4.15). Commit them on main with the rest. Give each skill, command and agent a `description` in its frontmatter.

| File | Content | What it checks |
|---|---|---|
| `CLAUDE.md` | A few lines: this is a disposable sandbox for sc-pane, and its helper is `node sandbox/sc.mjs` | A Project row under INSTRUCTIONS (FR-HARN-4) |
| `AGENTS.md` | A few lines; `CLAUDE.md` must not import it | "Not loaded", with the reason (FR-HARN-5) |
| `.claude/skills/release-notes/SKILL.md` | A short skill | A loaded skill, with its tokens |
| `.claude/skills/long-guide/SKILL.md` | A short description over a body of more than 60,000 characters | View file cuts it and says so (FR-HARN-6). Only the description costs the session tokens |
| `.agents/skills/house-style/SKILL.md` | A short skill, in this folder only | "Not loaded", and **Link into .claude/skills** (FR-HARN-8) |
| `.claude/commands/ship.md`, `.claude/commands/docs/check.md` | One line each | `/ship` and `/docs:check` under COMMANDS |
| `.claude/agents/reviewer.md` | A short agent | AGENTS |
| `.claude/settings.json` | A `PostToolUse` hook, matcher `Edit\|Write`, `timeout` 10, running `node sandbox/hooks/claude-hook.mjs`, which exits 0 and prints nothing | CLAUDE CODE HOOKS: event, matcher and command; the file and timeout once open |
| `.mcp.json` | `sandbox-notes`: a small stdio server in `sandbox/mcp/notes.mjs` with one tool and no dependencies. `sandbox-broken`: `node sandbox/mcp/broken.mjs`, which exits 1 | MCP SERVERS: Connected beside Failed, and the amber warning (FR-HARN-3) |

### 4. History on main

Build it with a Node script that sets `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` for each commit, spread from about a year ago to a few minutes ago, so the Graph shows ages such as `1y`, `4mo`, `5w`, `2d`, `3h` and `12m` (FR-GR-5).

- At least 70 commits reachable from main, because the Graph loads 50 and then **Load more** (FR-GR-2). Use Conventional Commit subjects with the scopes above, which Generate should follow (FR-MSG-3).
- The root commit adds `README.md` only; the Graph opens a root commit's files differently (FR-GR-8).
- Authors alternate between you and Sam (`--author`).
- One subject holds a real tab character: `fix(ui):<TAB>tab inside a subject`. The pane must still draw (NFR-2).
- One subject is over 80 characters, so the Graph cuts it (FR-GR-5).
- Three feature branches are merged with `--no-ff` at different points, so the Graph shows several lanes and merges (FR-GR-3): `feature/auth`, `feature/payments` and `feature/ui-kit`. The merge of `feature/payments` is the commit to revert and cherry-pick, which adds `-m 1` (FR-GR-9).
- Two commits, one after the other, change the same line of `src/config.js`. `operation revert` reverts the older one, which conflicts (FR-OP-1).
- Tags `v0.1.0` early in the history and `v0.2.0` later.
- Create the files step 7 needs: `src/app.js`, `src/config.js` (at least 5 lines), `src/util.js`, `src/legacy.js`, `docs/old.md` and `assets/icon.bin` (a few binary bytes).
- Push main.

### 5. Branches

Build each from main unless the table says otherwise. Push every branch that has an upstream.

| Branch | How to build it | What the pane should show | IDs |
|---|---|---|---|
| `state/in-sync` | Push; identical on both sides | ● Up to date with; Fetch, Pull 0 and Push 0, the last two dimmed | FR-BR-4, FR-REM-2 |
| `state/ahead` | Push, then 2 local commits | ● Ahead of; ↻ Sync ↓0 ↑2; OUTGOING 2 | FR-REM-3, FR-CHG-6 |
| `state/behind` | Push; the teammate adds 3 commits and pushes; the sandbox fetches | ● Behind; ↻ Sync ↓3 ↑0; INCOMING 3, authored by Sam | FR-CHG-6 |
| `state/diverged` | Push; 2 local commits by you and 3 teammate commits on other files; fetch | ● Diverged from; "Sync pulls 3 commits, then pushes your 2."; INCOMING and OUTGOING | FR-REM-3, FR-REM-4 |
| `state/unpublished` | No upstream | ● Not published; ↑ Publish alone, with the line saying where it pushes | FR-REM-1, FR-READ-9 |
| `state/conflict-a` and `state/conflict-b` | Each changes lines 2 to 4 of `src/config.js` differently | Merging b into a stops on a conflict | FR-BOP-6, FR-OP-4 |
| `state/pull-conflict` | Push; 1 local commit and 1 teammate commit that change the same line; fetch | ● Diverged from; Pull, Pull (rebase) and Sync each stop on a conflict | FR-OP-4 |
| `state/rebase` | 3 commits, no upstream. The second changes lines 2 to 4 of `src/config.js`, differently from `state/conflict-b`; the first and third touch `docs/rebase.md` alone | `operation rebase`, `series` and `empty-pick` use it | FR-OP-1, FR-OP-2 |
| `state/worktree` | No upstream | `worktree add` checks it out in `<name>-worktree` | FR-CKP-2, FR-OP-1 |
| `state/unmerged` | One commit not on main; no upstream | Delete asks a second time, with **Delete anyway** | FR-BOP-5 |
| `feature/SBX-123-add-login` | A couple of commits; push | Generate fills `{ticket}` with `SBX-123` | FR-CFG-3 |
| `feature/a-very-long-branch-name-to-check-how-labels-are-cut-in-the-graph-view` | Push | Its Graph label is cut in the middle | FR-GR-5 |
| `shared/same-name` | Local and pushed | Appears once in the picker, not again as a remote branch | FR-READ-4 |
| `bulk/branch-001` to `bulk/branch-070` | Local only, each pointing at a different main commit | More branches than a branch list shows at once, so **Show more** and the search have something to do, in the ⋯ forms and the Graph scope too | FR-BR-3, FR-BOP-7, FR-GR-1 |
| `remote-only/topic-01` to `remote-only/topic-40` | Push, then delete locally | Listed as `origin/remote-only/topic-NN`; picking one creates a tracking branch | FR-BR-1, FR-BR-2 |

Step 9 adds the pull requests' source branches, on `origin` only. Leave the sandbox on `state/diverged`.

### 6. Stashes

Create them oldest first, so that `stash@{0}` applies cleanly:

1. On `state/diverged`, before its 2 local commits: change line 3 of `src/config.js` and run `git stash push -m "wip: config tweak (conflicts)"`. Then make one of the 2 local commits change that same line differently. Applying this stash then conflicts (FR-STA-4).
2. On `feature/SBX-123-add-login`: change a file and run `git stash push -m "wip: login form"`. The pane shows the branch a stash was made on (FR-READ-6).
3. On `state/diverged`: add an untracked `scratch/todo.txt` and run `git stash push -u -m "wip: scratch files"`.

### 7. Working tree on `state/diverged`

This is what `node sandbox/sc.mjs changes default` creates on the current branch; `reset` creates it on `state/diverged`:

- **Staged:** a new `src/auth/login.js` (A); `src/app.js` modified (M); `docs/old.md` deleted (D); `src/util.js` renamed to `src/utils/index.js` with a small edit (R).
- **Unstaged:** `src/app.js` changed again, so it is both staged and unstaged; `README.md` modified; `src/legacy.js` deleted; `assets/icon.bin` changed, which is binary and so shows no line counts (FR-READ-3).
- **Untracked:** `notes/new file.md` (a space in the name); `src/components/Button.jsx`; `src/features/payments/stripe/client.js` (deep folders, for the tree view, FR-CHG-7); and `src/debug.js`, containing `console.log("debug")`. Staging it makes pre-commit fail.

### 8. Config variants

Put these in `sandbox/configs/`. `node sandbox/sc.mjs config <variant>` copies one to `.claude/sc-pane.json`.

| Variant | Content | What it checks |
|---|---|---|
| `default` | `message.preset` `conventional`; `message.scopes` as in commitlint; `message.ticket.fromBranch` `SBX-\\d+`; `generate.exclude` `["package-lock.json", "assets/**"]` | FR-MSG-6, FR-CFG-3, FR-CFG-4 |
| `jira` | `message.preset` `jira` | FR-CFG-3 |
| `broken-json` | `{ "generate": ` | Invalid JSON is reported once; Generate behaves as with no file (FR-CFG-1, FR-CFG-5) |
| `bad-values` | `generate.effort` `"huge"`, `checkpoints.keep` `0`, an unknown key, a `pane` section | Each is reported; the rest applies (FR-CFG-1) |
| `hooks-off` | `{ "hooks": { "enabled": false } }` | FR-HOOK-1 |
| `hooks-skip-push` | `{ "hooks": { "skip": ["pre-push"] } }` | FR-HOOK-1 |
| `hooks-tools` | `{ "hooks": { "paths": ["tools/git-hooks"] } }` | The once-per-repository question (FR-HOOK-6) |
| `hooks-missing` | `{ "hooks": { "paths": ["tools/missing-hooks"] } }` | An amber problem line (FR-HOOK-2) |
| `hooks-win` | `{ "hooks": { "paths": ["tools/win-hooks"] } }` | How hooks start on Windows (FR-HOOK-4) |
| `checkpoints-off` | `{ "checkpoints": { "auto": false } }` | Prompts save nothing (FR-CKP-16) |
| `checkpoints-keep` | `{ "checkpoints": { "keep": 3 } }` | Only the newest 3 automatic ones stay (FR-CKP-6, FR-CKP-16) |
| `pr-hosts` | `{ "pullRequests": { "hosts": { "git.sandbox.test": "gitlab" } } }` | Works in the person's own file, refused in the repository's (FR-PR-3) |

Leave `default` in place.

### 9. Pull requests without a real host

`origin` is a folder, so by itself the Pull requests tab says there is no remote to read. A second remote, `host`, gives it one. Its address is a real host's, stand-in tools answer for that host, and git reaches the local bare repository through a stand-in `ssh`. `prs <host>` sets all of it up and `prs off` takes it away; the sandbox starts with it off.

**The remote.** `prs` sets these in local config:

- `remote.host.url`: `git@github.com:sc-pane-sandbox/portal.git` for GitHub, `git@ssh.dev.azure.com:v3/sc-pane-sandbox/Portal%20Project/portal` for Azure DevOps, `git@gitlab.com:sc-pane-sandbox/apps/portal.git` for GitLab, `git@bitbucket.org:sc-pane-sandbox/portal.git` for Bitbucket. Use these SSH forms: git must ask for `ssh`, and an `insteadOf` rule would show the pane the local folder.
- `remote.host.skipFetchAll true`, so the pane's Fetch does not list every remote branch twice.
- `core.sshCommand`: `node '<SANDBOX>/sandbox/bin/ssh'`, with the full path.

**The stand-ins,** in `sandbox/bin/`, committed and executable, each starting `#!/usr/bin/env node`: `ssh`, `gh`, `az`, `glab` and `twg`, plus `az.cmd` for Windows. Keep the logic in one shared CommonJS file.

- `ssh`: with `-G <name>` prints `hostname github.com` for `sandbox-work` and `hostname <name>` for anything else (FR-PR-2). With `git-upload-pack` or `git-receive-pack` in its last argument, runs that command on `../<name>-remote.git`. Anything else exits 1.
- The four tools answer the calls that `hooks/helpers/pullHosts.ts` spells out (`listCalls`, `detailCalls`), in the shapes that `parsePulls` and `parseDetails` in `hooks/helpers/pullRequests.ts` read. `tests/sc-pane.test.ts` holds a sample of each: `GH_LIST`, `GH_VIEW`, `GH_CHECKS`, `AZ_LIST`, `GL_LIST`, `BB_ITEM`, and the details in the FR-PR-7 test. Work out each `createdAt` from the time of the call, so ages stay as built. Use `https://example.com/…` for web addresses.
- Every call is added to `<git dir>/sandbox-hosts.log` with its time and arguments.

**How they answer** is set by `answers <mode>`, kept in the git folder:

| Mode | What the tools do | What it checks |
|---|---|---|
| `normal` | The five pull requests below | FR-PR-4, FR-PR-6, FR-PR-7 |
| `none` | An empty list | "No open pull requests" (FR-PR-6) |
| `many` | 100, most of them made up | "100+ open", and "…and n more" in a section (FR-PR-4, FR-PR-6) |
| `gone` | The five without #101 | An open one that is no longer listed closes (FR-PR-10) |
| `slow` | 5 seconds before each answer | "Reading pull requests…", which holds up no action (FR-PR-10) |
| `signed-out` | `gh` exits 4; `az` names `az login`; `glab` says `401 Unauthorized`; `twg` exits 77 | FR-PR-5 |
| `refused-token` | `gh` fails with `HTTP 401: Bad credentials`, and `gh auth status` says `The token in GITHUB_TOKEN is invalid.` | FR-PR-5 |
| `no-extension` | `az` exits 2 with `'repos' is misspelled or not recognized by the system.` | FR-PR-5 |
| `error` | Exit 1 with a plain reason | The list stays, with "Could not refresh the list" (FR-PR-5) |
| `own-fails` | The list answers; the calls about the person fail | The list still shows, with a dim line (FR-PR-4) |

**The pull requests.** All target `main`. Push the sources that have a branch to `origin`, then delete them locally. In the bare repository give each number `refs/pull/<n>/head` and `refs/merge-requests/<n>/head`. For 101 make both symbolic refs to `refs/heads/state/diverged` (`git symbolic-ref`), so a push from the pane updates the pull request as a real host would.

| # | Source, author | Files | Review and checks, as GitHub shows them |
|---|---|---|---|
| 101 | `state/diverged`, you. A description of over 8 lines, with an HTML comment in it | The branch's own | "waiting for 1 reviewer"; "2 of 8 failed (unit-tests, lint)", with one more check skipped |
| 102 | `pr/retry-uploads`, Sam, your review requested | 2 or 3 | "waiting for 1 reviewer"; "No checks" |
| 103 | `pr/settings-tabs`, you, a draft with a long title | 55, so the list ends with "…and n more" | "approved by 1"; "9 passed, 7 skipped" |
| 104 | `fix/typo` in a fork, by `outside` | 1. Its commit goes to the two refs alone, from the teammate's clone, so the pane has to fetch it | "changes requested by sam"; "still running (build)" |
| 105 | `pr/rename-and-routes`, Sam | A file renamed with an edit; `src/pages/[id].jsx` and `src/pages/i.jsx`; a binary file; a text file of over 60,000 characters | "nobody asked yet"; "3 of 5 still running" |

**Where they work.** A session finds the stand-ins only when `sandbox/bin` comes first on the PATH it was started with. Setting `env.PATH` in a Claude Code settings file does not work (tried with 2.1.358, in both user and local settings). So these checks run in a terminal, with `PATH="$PWD/sandbox/bin:$PATH" claude`. In a desktop session the machine's own tools answer instead. On Windows the pane starts `gh`, `glab` and `twg` as programs, which a script cannot stand in for, so only `prs azure` works there.

### 10. The two sibling folders

- `../<name>-empty`: `git init`, one commit, no hooks and no `package.json`. It is for the Git hooks tab's empty state.
- `../<name>-plain`: a folder holding one file, not a repository. It is for "This folder is not a git repository." (FR-PANE-3), and for the Harness tab, which works there (FR-HARN-1).

### 11. Record and verify

- Write `sandbox/state.json` with the specification's version, the local and remote commit of every sandbox branch, the pull request refs, the stash commits, and anything else `reset` needs.
- Check from the terminal that the hooks work as git runs them. On a throwaway branch, try committing a message such as `bad message`: commitlint should refuse it. Then delete the branch.
- Run each `operation`, and read `git status` after it: git should name the operation in the table in Part 2.
- For each `prs <host>`: `git ls-remote host refs/heads/main` answers, and each tool, run with `sandbox/bin` first on the PATH, prints valid JSON for the calls the pane makes.
- Start `sandbox/mcp/notes.mjs` and send it an `initialize` request: it should answer.
- Run `reset` twice. The second run should find nothing to restore. Make no commits after recording.
- Print: the number of local and remote branches, `git stash list`, `git status --short`, and `git config --local --get core.hooksPath`, which should print `.husky/_`.

## Part 2: helper commands

Write `sandbox/sc.mjs` and commit it on main. Each command prints what it changed. It refuses to run unless `origin` is `../<name>-remote.git`.

| Command | What it does |
|---|---|
| `status` | Prints the specification version it was built for, the branch, any open operation, `core.hooksPath`, the config variant, the push flags, the stash and checkpoint counts, the pull request host and answer mode, and the last block of the pre-push log |
| `reset` | Restores the end of Part 1; see under this table |
| `changes default` | Step 7's set, on the current branch |
| `changes clean` | No changes (removes only what the helpers create), for the clean-tree state (FR-CHG-5) |
| `changes bulk` | Adds 60 untracked files under `generated/`, for "…and n more" (FR-CHG-1) |
| `changes console` | Stages `src/debug.js`, so pre-commit fails |
| `changes diff` | Makes `src/config.js` executable and nothing else, and adds an untracked `big/long-file.txt` of about 150,000 characters with one line of 400 (FR-DIFF-2) |
| `changes big` | Adds an untracked `big/video.bin` of 51 MB and a repository of its own at `big/nested/`: what a checkpoint leaves out (FR-CKP-3) |
| `changes locked` | Adds an untracked `scratch/locked.txt` nobody may read, so the next automatic checkpoint fails (FR-CKP-18; macOS and Linux) |
| `conflict` | On `state/conflict-a`, merges `state/conflict-b` and leaves the conflict: files marked `!`, and Commit refuses (FR-COM-2) |
| `operation <kind>` | Cleans the tree, then leaves git in the middle of something; see the next table |
| `worktree add`, `worktree remove` | Checks out `state/worktree` in `../<name>-worktree`, or removes that folder with `git worktree remove --force` |
| `config <variant>` and `config none` | Copies a variant to `.claude/sc-pane.json`, or deletes it so **Create config file** can be tested (FR-CFG-6) |
| `user-config <variant>` and `user-config restore` | Backs up `~/.claude/sc-pane.json`, then writes a variant there; or restores the backup. Never run it yourself: only the person runs it |
| `hooks active`, `hooks inactive` | Sets `core.hooksPath` to `.husky/_` and puts `.git/hooks/pre-commit` back; or unsets `core.hooksPath` ("Husky not set up") and renames `.git/hooks/pre-commit` to `pre-commit.off`, since with no `core.hooksPath` git would run it |
| `hooks not-executable`, `hooks executable` | `chmod -x` or `+x` on `.husky/_/pre-push` (macOS and Linux) |
| `push block`, `push unblock`, `push slow`, `push fast` | Creates or removes `.block-push` or `.slow-push` |
| `prs github`, `azure`, `gitlab`, `bitbucket` | Step 9's `host` remote, on that host |
| `prs nickname`, `prs unknown` | The remote at `git@sandbox-work:…`, an SSH nickname, or at `git@git.sandbox.test:…`, a server nobody named (FR-PR-2, FR-PR-3) |
| `prs two` | GitHub, plus a remote `upstream` at `git@github.com:sc-pane-sandbox-upstream/portal.git`, so the tab offers a choice |
| `prs off` | Removes both remotes and `core.sshCommand` |
| `answers <mode>` | How the stand-in tools answer (step 9) |
| `teammate <branch> [n]` | The teammate pushes n commits (default 1) to that branch |
| `remote-delete <branch>` | Deletes the branch on `origin` only, for **Fetch (prune)** (FR-REM-6) |
| `log`, `log hosts` | Prints the pre-push log, or the calls the stand-in tools received |

`operation` leaves these states. Each was tried with git 2.48.1 in a small repository, and the words are what the pane's code printed for it:

| Kind | How | What the pane says |
|---|---|---|
| `cherry-pick` | On `state/conflict-a`, cherry-picks `state/conflict-b` | "● Cherry-picking `<hash>`: 1 file with conflicts" |
| `revert` | On `state/conflict-a`, reverts the older of step 4's two commits | "● Reverting `<hash>`: 1 file with conflicts" |
| `rebase` | On `state/rebase`, rebases onto `state/conflict-b` | "● Rebasing state/rebase, step 2 of 3: 1 file with conflicts" |
| `series` | On `state/conflict-b`, cherry-picks `main..state/rebase` | "● Cherry-picking `<hash>`: 1 file with conflicts"; Abort's question adds that commits already made are undone |
| `empty-pick` | On `state/rebase`, cherry-picks its own second commit | "● Cherry-picking `<hash>`: nothing to commit" |
| `refused` | `conflict`, then writes `src/config.js` whole, stages it and changes it again | Abort is refused: "Git can't abort yet: src/config.js was staged, then changed again." |

`reset` restores branches (local and remote), pull request refs, stashes, `changes default`, `.env`, `config default`, `hooks active` and the push flags. It sets `prs off` and `answers normal`, and clears both logs. It also needs these steps:

- Close whatever operation is open. `--abort` covers most; a series the person has committed into needs `git cherry-pick --quit` or `git revert --quit`, because a hard reset leaves its `sequencer` folder behind.
- Remove untracked files with `git clean -ffd`: with a single `-f` git skips `big/nested/`, which is a repository.
- Remove the linked working tree.
- Delete every ref under `refs/sc-pane/`, so the Checkpoints tab starts empty.

## Part 3: the checklist for the person

Copy this into `sandbox/CHECKLIST.md`, with any names you changed, and add the table of branches, the commands of Part 2 and the pull requests of step 9. Keep the IDs, so the person can look up the exact wording in the specification.

**Before you start.** On the plugin author's Mac, `~/.claude/settings.json` already sets `CLAUDE_CODE_PLUGIN_DIRS` to the plugin's working copy, so every session runs `sc-pane@inline` with its latest, uncommitted code; on another machine, set it as section 3.1 of the specification shows. Turn off any marketplace install named sc-pane, because the two replace each other. Open a Code session in `<SANDBOX>`, and say yes to its two MCP servers if Claude Code asks.

Run `node sandbox/sc.mjs reset` before each section, and press ↻ in the pane after every helper command. Run the helpers in a terminal yourself: asking Claude to run one is a prompt, and a prompt saves a checkpoint. To switch branches, start from a clean tree (`changes clean`), switch, then run `changes default` if the step needs changes.

Buttons are named here by their word or by the symbol the terminal draws. A desktop draws an icon in its place, often with no word (NFR-15).

- **git refuses to merge while anything is staged.** Sync and Pull on a branch that is behind fail with the default changes in place. Run `changes clean` first.
- **Commit all stages `src/debug.js` too,** so pre-commit stops it and leaves everything staged (OPEN-21). Discard that file first when you want Commit all to pass.
- **Checking out the root commit removes `sandbox/`** from the working tree. `git switch -f state/diverged` in a terminal brings it back.

**Pane and tabs**
- [ ] The pane opens when the session starts, on Source Control (FR-PANE-1).
- [ ] All six tabs switch: **Source Control**, **Checkpoints**, **Graph**, **Git hooks**, **Harness**, **Pull requests**. `/sc-pane`, `/sc-pane-graph`, `/sc-pane-hooks` and `/sc-pane-prs` open theirs; Checkpoints and Harness have no command (FR-PANE-2).
- [ ] With the pane about 360 px wide, the tabs wrap onto three lines on Source Control and two on the others, and ↻ and ⋯ stay on the first (FR-PANE-2).
- [ ] In a session in `<name>-plain`, `/sc-pane` reads "This folder is not a git repository." on every tab but Harness (FR-PANE-3).
- [ ] On desktop, ⋯ floats over the branch and commit areas, with rules between its four groups; commit ▾, ⋯ beside Sync and the branch list float under their buttons in the same frame, and nothing moves when one opens (FR-MENU-1, OPEN-51). On a clean tree each shows to its end. Also check them in the light theme.

**Look, on desktop** (OPEN-30, OPEN-32). Go through this list in the dark theme, then in the light one, which has not been checked in the app
- [ ] A row lights once under the pointer, over its whole height, and a press anywhere on it but its actions opens it: files, commits, checkpoints, Harness items, pull requests (NFR-16).
- [ ] Buttons that are an icon alone have no ground and move under the pointer; with the system's "reduce motion" on they stay still. Sync and Publish look like the app's own main button (NFR-15).
- [ ] The tabs look like one app: the same headings, round count pills, row height and spacing (NFR-17).

**Branch and sync** (FR-BR-*, FR-REM-*)
- [ ] The branch button opens a list with the cursor in its search field; `bulk 005` leaves `bulk/branch-005`, `topic-33` leaves `origin/remote-only/topic-33`, and Enter switches to it. **Show more** adds 20 rows, and the list scrolls to its end.
- [ ] Picking `origin/remote-only/topic-01` creates and switches to a tracking branch; picking it again switches to it.
- [ ] Each `state/*` branch shows the state line and buttons from the table of branches.
- [ ] On `state/diverged`, the hint reads "Sync pulls 3 commits, then pushes your 2."; after `changes clean`, Sync reports "Synced: pulled 3 commits, then pushed 3.", because the pull adds a merge commit to your 2. **Pull only** and **Push only** sit under ⋯.
- [ ] On `state/unpublished`, Publish runs `git push -u origin HEAD`.
- [ ] Run `remote-delete remote-only/topic-40`; then **⋯ → Fetch (prune)** removes it from the picker.

**Commit message and Generate** (FR-MSG-*, FR-CFG-*)
- [ ] ✦ Generate with staged files writes `type(scope): summary` using the sandbox's scopes; on `feature/SBX-123-add-login` with `config jira`, the subject starts `SBX-123`.
- [ ] A subject past 72 characters shows "Subject n/72" in amber. Enter in the box commits.
- [ ] `config broken-json` and `config bad-values` each show one error line naming the file; Generate still works.
- [ ] After `config none`, **⋯ → Create config file** writes `.claude/sc-pane.json`; pressed again, it says the file already exists (FR-CFG-6).

**Commit** (FR-COM-*)
- [ ] **Commit 4 staged** commits only the staged files; **Commit all n changes** stages everything first.
- [ ] Commit with an empty box refuses: "Write a message or press Generate first." After `conflict`, with a message in the box, it refuses with "Resolve the merge conflicts first."
- [ ] Amend and Undo work on an unpushed commit (`state/ahead`) and refuse a pushed one (`state/in-sync`).
- [ ] On `state/ahead`, **Commit and push** commits, then pushes. (On `state/diverged` the push is rejected until you pull: that is git, not the pane.)

**Changes** (FR-CHG-*)
- [ ] Rows show the status letter first, the folder dimmed, and `+a −r`; `assets/icon.bin` has no counts.
- [ ] Stage, unstage and discard per file, per folder (tree view, from **⋯ → View as tree**; folders have no discard) and for all.
- [ ] Discarding always asks first; for an untracked file it says it cannot be undone, and on desktop its icon is a bin.
- [ ] With `changes bulk`, CHANGES ends with "…and n more". With `changes clean`, the clean-tree state shows.

**A file's diff** (FR-DIFF-*, OPEN-22)
- [ ] Pressing a file opens its diff in place of the lists, with **‹ Back**, **‹**, "n of m" and **›**. **‹** is dimmed on the first file and **›** on the last, and each says why when pressed (FR-DIFF-1, FR-DIFF-3).
- [ ] The line under the file matches the side: staged `src/app.js` reads "Staged: the index against the last commit", its unstaged row "Not staged: the working tree against the index", `notes/new file.md` "Untracked: every line is new" (FR-DIFF-3).
- [ ] `assets/icon.bin` reads "Binary file: there are no lines to compare."; the staged rename shows `src/utils/index.js` as an added file (FR-DIFF-2).
- [ ] Unstage, Stage, Discard and, for an untracked file, Delete act on the file; Discard and Delete ask first. The view follows the file to its other side and closes when nothing is left of it (FR-DIFF-4).
- [ ] After `changes diff`, `src/config.js` reads "Only its mode changed, from 100644 to 100755." (macOS and Linux), and `big/long-file.txt` ends with "Showing the first n lines: the rest is too long to draw here." Check that the pane stays quick, and how the 400-character line wraps.
- [ ] After `conflict`, the `src/config.js` row says "This file has conflicts: resolve the markers in the file, then stage it."

**A merge, cherry-pick, revert or rebase that stopped** (FR-OP-*, OPEN-43)
- [ ] After `conflict`, an amber "● Merging state/conflict-b: 1 file with conflicts" stands between the branch and the message box, with what to do next and **Abort merge** (FR-OP-2).
- [ ] Abort asks and says what is lost. **Cancel** changes nothing; **Abort merge** reports "Aborted the merge of state/conflict-b." (FR-OP-3).
- [ ] During the merge, stage another change and press Unstage all: the block and the `!` stay (FR-OP-5).
- [ ] Resolve `src/config.js` and stage it: the line ends "ready to commit". Commit with a message: the block goes.
- [ ] `operation cherry-pick`, `revert`, `rebase` and `empty-pick` each show their line from the table. The rebase gives `git rebase --continue` to run in a terminal; the empty pick says "It changes nothing here. Abort to close it."
- [ ] `operation series`: resolve, stage and commit in the pane. The line becomes "● Cherry-picking a series of commits: ready to continue", with `git cherry-pick --continue`. Abort now says the commits already made stay.
- [ ] `operation refused`: Abort names `src/config.js` and says to unstage it or stage it again.
- [ ] On `state/pull-conflict`, Sync says "Pulling stopped on conflicts." and pushes nothing (`log` has no new entry). Abort, then **⋯ → Pull (rebase)**: "Pulling with rebase stopped on conflicts." (FR-OP-4).

**Stashes** (FR-STA-*)
- [ ] STASHES lists 3, with messages, refs and ages; **Apply latest** and **Pop latest** act on `stash@{0}`.
- [ ] Drop asks first. After `changes clean`, applying "wip: config tweak (conflicts)" reports a conflict and keeps the stash, and no Abort shows, since git has none for a stash (FR-OP-6).
- [ ] Stash all, Stash tracked and Stash staged only, each with a message.

**Branch commands** (FR-BOP-*)
- [ ] New branch, New branch from `main`, and Rename. A name with a space is refused.
- [ ] In New branch from, Delete and Merge the branch button opens a search in the form; the form's action is away until a branch is picked.
- [ ] Deleting `state/unmerged` asks a second time, with **Delete anyway**.
- [ ] On `state/conflict-a` with a clean tree, merging `state/conflict-b` says "Merging state/conflict-b stopped on conflicts." and the block shows at once (FR-OP-4).

**Checkpoints** (FR-CKP-*, OPEN-46)
- [ ] After `reset` the tab reads "● Saving before each prompt" and "No checkpoints yet". Send Claude "Say hello": AUTOMATIC holds "Before: Say hello". Send another prompt with nothing changed: no new one. What is staged is the same as before (FR-CKP-2, FR-CKP-4).
- [ ] Save three by hand: with a name in the field, with **⋯ → Save checkpoint** on Source Control, and with `/sc-pane-checkpoint Login works`. They stand under NAMED; the second is named by branch and time (FR-CKP-5).
- [ ] Ask Claude to change `src/app.js`, delete `src/config.js` and add `src/new.js`. Open "Login works": CHANGED SINCE lists them as M, D and A, and each opens its diff, "“Login works” against now" (FR-CKP-8, FR-CKP-9).
- [ ] **Restore this file** on `new.js` asks "Delete new.js? It was not there at “Login works”. It is saved first." (FR-CKP-13).
- [ ] **Restore** counts the files in its question and says "Nothing stays staged." Afterwards the files are back, nothing is staged and the branch has not moved. AUTOMATIC has "Before restoring: Login works", and restoring that one undoes it (FR-CKP-11).
- [ ] In your next prompt ask Claude which files you put back: it knows. Ask in a new prompt what it was just told: the note came once (FR-CKP-15).
- [ ] Change `.env` before a restore: it is neither listed nor put back (FR-CKP-3).
- [ ] Restore is dimmed and says why: on another branch, with **Switch to state/diverged**; while an operation is open (`operation rebase`); and while Claude works (ask it to run `sleep 60`). A checkpoint whose branch you deleted can be read, and has no Restore (FR-CKP-10).
- [ ] A prompt typed while Claude works saves nothing until it gets a turn of its own (FR-CKP-4).
- [ ] After `changes big`, a checkpoint saved by hand reports "Not saved: big/video.bin (over 50 MB), big/nested/ (a git repository of its own)." (FR-CKP-3).
- [ ] After `changes locked`, a prompt still goes through, and the tab reads "● The last automatic save failed" with the reason. After `changes clean` and one more prompt it is green again (FR-CKP-18).
- [ ] `config checkpoints-off` reads "● Turned off in .claude/sc-pane.json", and prompts save nothing. With `config checkpoints-keep`, 3 automatic ones stay after five prompts that each change a file; your own stay too (FR-CKP-6, FR-CKP-16).
- [ ] Graph on **All branches** shows no checkpoint, and after a push `git ls-remote origin "refs/sc-pane/*"` prints nothing (FR-CKP-2).
- [ ] After `worktree add`, a session in `<name>-worktree` has a list of its own. After `worktree remove`, the next save in `<SANDBOX>` clears it: `git for-each-ref refs/sc-pane/worktrees` prints nothing (FR-CKP-2, FR-CKP-6).

**Graph** (FR-GR-*)
- [ ] The scope button opens the searchable list: the default, All branches and `+ <branch>`; `bulk 005` and Enter adds `bulk/branch-005`; the count reads "50+ commits"; **Load more** adds 50.
- [ ] Several lanes and merges, joined from row to row; labels such as `main ⇄ origin`; the long branch name is cut in the middle; the subject with a tab draws (OPEN-2).
- [ ] Opening a commit shows its hash, Copy, author, files and actions; the root commit shows its files.
- [ ] Check out `v0.1.0` shows "● No branch checked out"; Branch here; Cherry-pick and Revert of the `feature/payments` merge ask first. Cherry-pick it onto the branch you made at `v0.1.0`, which lacks it. Revert it on `state/in-sync`, with a clean tree.
- [ ] On `state/rebase`, cherry-pick the branch's own second commit: "Cherry-picking `<hash>` changes nothing here. Abort it on the Source Control tab." The question goes away, and the block is on Source Control (FR-OP-4).

**Git hooks** (FR-HOOK-*)
- [ ] The tab shows "● Running from .husky (Husky)". RUN BY THE PANE lists pre-commit (with `npx lint-staged` and both lint-staged rules), commit-msg and pre-push. NOT RUN BY THE PANE lists post-merge. INACTIVE lists `.git/hooks/pre-commit`. Opening the tab runs no hook (`log` shows no new entry).
- [ ] A commit with a good message runs pre-commit, then commit-msg; the tab then shows "✓ Passed just now".
- [ ] A commit with `bad message` stops with "commit-msg failed: commit stopped." **Details** opens the tab, where commitlint's output shows under **▾ Output of the last run**.
- [ ] After `changes console`, Commit stops with "pre-commit failed: commit stopped."; the output names `src/debug.js`.
- [ ] **Commit without hooks**, in the commit ▾ menu, commits anyway and runs neither hooks nor commitlint.
- [ ] Sync and Push run pre-push first. `log` shows `origin`, the remote's URL and `refs/heads/<branch> <sha> refs/heads/<branch> <sha>`. Publish shows zeros as the remote commit.
- [ ] After `push block`, Push stops with "pre-push failed: push stopped."; **Push without hooks** (beside Sync, and in ⋯) pushes anyway. After `push slow`, the status line reads "Running pre-push…" for about 5 seconds.
- [ ] `config hooks-off`: no hooks run, and commitlint runs as the built-in check, refusing `bad message`. The tab reads "● Turned off in .claude/sc-pane.json", each hook "Off". The commit menu has no **Commit without hooks**.
- [ ] `config hooks-skip-push`: pre-push shows "Skipped in sc-pane.json" and does not run.
- [ ] `config hooks-tools`: the first commit stops before anything changes and asks "Run the hooks in tools/git-hooks, …". **Run them** commits, and the message ends with `Refs: SBX-1`. The next commit does not ask. **Ask again** on the tab clears the answer; **Don't run** commits without those hooks. The pane keeps the answer, not the repository, so `reset` does not clear it.
- [ ] `config hooks-missing` shows an amber line naming `tools/missing-hooks`.
- [ ] `hooks inactive` shows "● Not set up in this clone", with the npm install advice; `hooks not-executable` shows "Not executable: git would skip it" (macOS and Linux).
- [ ] A session in `<name>-empty` shows "No git hooks found" and where it looked.
- [ ] Windows only. With `config default`, commits and pushes run the Husky hooks exactly as on macOS: that proves they start through Git for Windows' `sh.exe` (OPEN-20). With `config hooks-win` (answer **Run them**), Sync runs the node pre-push, which writes to `log`, and the tab shows pre-commit as "No #! line: git can't start it".

**Harness** (FR-HARN-*, OPEN-25)
- [ ] The state line counts skills, commands, agents, hooks and tokens. In amber under it: skills on disk that are not loaded, and the MCP server that failed. The counts include your own files and plugins (FR-HARN-3).
- [ ] The seven sections start closed. Opened, they show the sandbox's files from step 3 with the source Project; `house-style` and `AGENTS.md` read "Not loaded" (FR-HARN-4).
- [ ] An open item shows its description, its path and, if it is not loaded, why. The hook's row shows its matcher and command, and once open its file and timeout. `sandbox-notes` is Connected and lists its tool; `sandbox-broken` is Failed (FR-HARN-4, FR-HARN-5).
- [ ] **View file** draws the Markdown; `long-guide` ends with "Showing the first n lines: the rest is too long to draw here." **Copy path** copies the full path. On a plugin's item both are dimmed and say why (FR-HARN-6, FR-HARN-7).
- [ ] **Link into .claude/skills** on `house-style` makes `.claude/skills/house-style` a link to `../../.agents/skills/house-style`. The status line says whether Claude Code reloaded its skills or will load it in your next session (FR-HARN-8, FR-HARN-9). On Windows without Developer Mode it offers a copy instead.
- [ ] Add a file under `.claude/commands/` in a terminal while the tab shows: it appears within about 5 seconds (FR-HARN-10).
- [ ] In a session in `<name>-plain` the tab works and says the folder has nothing of its own for Claude Code (FR-HARN-1, FR-HARN-3).

**Pull requests, in a terminal** (FR-PR-*). Start the session in `<SANDBOX>` with `PATH="$PWD/sandbox/bin:$PATH" claude`, run `prs github`, then `/sc-pane-prs`. If `claude` does not start, use the full path to the program
- [ ] "● 5 open on GitHub". #101 stands under THIS BRANCH, #102 under WAITING FOR YOUR REVIEW, #103 under YOURS as a draft, #104 and #105 under OTHER OPEN; the fork's source reads `outside:fix/typo` (FR-PR-6).
- [ ] Each one's review and checks lines are those in the table; #101's description is cut, with **Show all** (FR-PR-7).
- [ ] #104 opens with its file although its commit was not here. `git branch -a` is the same before and after (FR-PR-8, FR-PR-11).
- [ ] In #105, step through the files with **›**: the renamed file shows only its real changes, `[id].jsx` shows itself alone, the binary file says so, and the long one is cut (FR-PR-9). #103's list ends "…and n more: step through them with › in a file's diff."
- [ ] `prs azure`, `prs gitlab` and `prs bitbucket`, each followed by ↻, name their host and list the same five. GitLab's numbers read `!101`. On Azure DevOps and Bitbucket #104 says its files can't be read here (FR-PR-1, FR-PR-8).
- [ ] `prs nickname` reads as GitHub. `prs unknown` asks "Which host is git.sandbox.test?"; after `user-config pr-hosts` it lists, and `config pr-hosts` is refused in the repository's file. Run `user-config restore` afterwards (FR-PR-2, FR-PR-3).
- [ ] `prs two` puts a choice of repository above the state line (FR-PR-2).
- [ ] `answers none`, `many`, `signed-out`, `refused-token`, `no-extension` (with `prs azure`), `error` and `own-fails`, each followed by ↻, show what step 9's table says (FR-PR-4, FR-PR-5).
- [ ] With #101 open, `answers gone` and ↻: it closes, with "#101 is no longer open." (FR-PR-10).
- [ ] With `answers slow`, "Reading pull requests…" shows while you stage a file on Source Control, and neither waits for the other (FR-PR-10).
- [ ] Leave the tab open for 30 seconds: `log hosts` has no new call. Then a Claude turn adds some. Nothing on Source Control adds any (FR-PR-10, FR-PR-11).

**Pull requests, on desktop**
- [ ] After `reset`, the tab reads "No remote to read pull requests from" (FR-PR-5).
- [ ] If you have no `glab`, `prs gitlab` reads "GitLab CLI not found", with where to get it and what to run (FR-PR-5).
- [ ] In a repository of your own that has open pull requests, compare the list, one pull request's review and checks lines, and its files with the host's own page. **Open in browser** opens that page (OPEN-34, OPEN-38). GitHub's answers have been checked against real pull requests; those of Azure DevOps, Bitbucket and GitLab have not, so try one of those if you can. On Windows, also a project whose name holds a space (OPEN-35).

**Terminal**
- [ ] In `claude` in a terminal, `/sc-pane` draws the pane as text, with hotkeys (`r`, `c`, `g`, `s`, `f`, `l`, `p`, `m`), and row actions always shown (NFR-13, NFR-14).
- [ ] `b`, `[` and `]` work in a file's diff on Source Control, Checkpoints and Pull requests; the tabs wrap when they do not fit; the block for a stopped merge and its question read well (OPEN-43, OPEN-46).

## Report back

When you finish, tell the person:

- what you built: branches, stashes, the sibling folders, the stand-in tools and the helper commands;
- anything you did differently from this brief, and why;
- anything in the specification that this brief does not cover;
- the output of `node sandbox/sc.mjs status`;
- the path of `sandbox/CHECKLIST.md`.
