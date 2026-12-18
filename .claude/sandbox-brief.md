# sc-pane sandbox: preparation brief

You are preparing a disposable git repository so that a person can check every feature of **sc-pane**. sc-pane is a Claude Code plugin that adds a Source Control pane with three tabs: Source Control, Graph and Git hooks. You build the repository state, a set of helper commands and a checklist. The person does the checking in the pane itself, because you cannot see it. Work in the repository this session is in; this brief calls it `<SANDBOX>`, and `<name>` is its folder name.

The plugin's specification is `/Users/fenix/Documents/webdev/private/sc-pane/.claude/REQUIREMENTS.md`. Read sections 4, 6 and 8 before you start. Every feature has an ID (FR-BR-3, FR-HOOK-6, …), and this brief and its checklist cite them. Where this brief and the specification disagree, the specification wins; tell the person. Do not edit anything in the plugin's repository.

## Ground rules

- **Disposable only.** Before you change anything, run `git status`, `git log --oneline -5`, `git remote -v` and `git stash list` in `<SANDBOX>`. If it holds commits, files or stashes you did not make, or has a remote that is not a local bare repository, stop and ask the person. Once they confirm, you may reset it freely.
- **Stay inside five folders:** `<SANDBOX>`, plus four siblings you create next to it: `<name>-remote.git` (the bare remote), `<name>-teammate` (a second clone that plays a colleague), `<name>-empty` (a repository with no hooks) and `<name>-plain` (a folder that is not a repository).
- **Push only to the local bare remote.** Never change global git config, `~/.claude/settings.json` or `~/.claude/sc-pane.json`.
- **Downloads.** Step 3 installs `husky@9`, `lint-staged`, `@commitlint/cli` and `@commitlint/config-conventional` from the npm registry. If your rules need a yes before downloading, ask once and name them.
- **Scripts in Node, not bash.** The person may run the sandbox on Windows, so write every script as `.mjs` and call git with `execFileSync('git', [...args])`. Set executable bits with `git update-index --chmod=+x` as well as `chmod`, so they hold on Windows.
- **Resettable.** The person's tests will commit, push, pull and pop stashes. Record what you build so that `node sandbox/sc.mjs reset` restores it exactly.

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

- `package.json` (private) with the four packages above as dev dependencies. Run `npm install`, then `npx husky init`, which adds a `prepare` script, writes `.husky/pre-commit` (replace its content as below) and sets `core.hooksPath` to `.husky/_`.
- `.gitignore`: `node_modules/`, `.claude/sc-pane.json` (so the person can create and swap it without it showing as a change), `.block-push`, `.slow-push`, `sandbox/state.json`.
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

### 4. History on main

Build it with a Node script that sets `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` for each commit, spread from about a year ago to a few minutes ago, so the Graph shows ages such as `1y`, `4mo`, `5w`, `2d`, `3h` and `12m` (FR-GR-5).

- At least 70 commits reachable from main, because the Graph loads 50 and then **Load more** (FR-GR-2). Use Conventional Commit subjects with the scopes above, which Generate should follow (FR-MSG-3).
- The root commit adds `README.md` only; the Graph opens a root commit's files differently (FR-GR-8).
- Authors alternate between you and Sam (`--author`).
- One subject holds a real tab character: `fix(ui):<TAB>tab inside a subject`. The pane must still draw (NFR-2).
- One subject is over 80 characters, so the Graph cuts it (FR-GR-5).
- Three feature branches are merged with `--no-ff` at different points, so the Graph shows several lanes and merges (FR-GR-3): `feature/auth`, `feature/payments` and `feature/ui-kit`. The merge of `feature/payments` is the commit to revert and cherry-pick, which adds `-m 1` (FR-GR-9).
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
| `state/conflict-a` and `state/conflict-b` | Both change the same lines of `src/config.js` differently | Merging b into a stops on a conflict | FR-BOP-6 |
| `state/unmerged` | One commit not on main; no upstream | Delete asks a second time, with **Delete anyway** | FR-BOP-5 |
| `feature/SBX-123-add-login` | A couple of commits; push | Generate fills `{ticket}` with `SBX-123` | FR-CFG-3 |
| `feature/a-very-long-branch-name-to-check-how-labels-are-cut-in-the-graph-view` | Push | Its Graph label is cut in the middle | FR-GR-5 |
| `shared/same-name` | Local and pushed | Appears once in the picker, not again as a remote branch | FR-READ-4 |
| `bulk/branch-001` to `bulk/branch-070` | Local only, each pointing at a different main commit | Over 64 branches: the picker lists 63 and **More branches… (n more)**, which opens a search | FR-BR-3, NFR-1 |
| `remote-only/topic-01` to `remote-only/topic-40` | Push, then delete locally | Listed as `origin/remote-only/topic-NN (remote)`; picking one creates a tracking branch | FR-BR-1, FR-BR-2 |

Leave the sandbox on `state/diverged`.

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
| `bad-values` | `generate.effort` `"huge"`, an unknown key, a `pane` section | Each is reported; the rest applies (FR-CFG-1) |
| `hooks-off` | `{ "hooks": { "enabled": false } }` | FR-HOOK-1 |
| `hooks-skip-push` | `{ "hooks": { "skip": ["pre-push"] } }` | FR-HOOK-1 |
| `hooks-tools` | `{ "hooks": { "paths": ["tools/git-hooks"] } }` | The once-per-repository question (FR-HOOK-6) |
| `hooks-missing` | `{ "hooks": { "paths": ["tools/missing-hooks"] } }` | An amber problem line (FR-HOOK-2) |
| `hooks-win` | `{ "hooks": { "paths": ["tools/win-hooks"] } }` | How hooks start on Windows (FR-HOOK-4) |

Leave `default` in place.

### 9. The two sibling folders

- `../<name>-empty`: `git init`, one commit, no hooks and no `package.json`. It is for the Git hooks tab's empty state.
- `../<name>-plain`: a folder holding one file, not a repository. It is for "This folder is not a git repository." (FR-PANE-3).

### 10. Record and verify

- Write `sandbox/state.json` with the local and remote commit of every sandbox branch, the stash commits, and anything else `reset` needs.
- Check from the terminal that the hooks work as git runs them. On a throwaway branch, try committing a message such as `bad message`: commitlint should refuse it. Then delete the branch. Make no other commits after recording.
- Print: the number of local and remote branches, `git stash list`, `git status --short`, and `git config --local --get core.hooksPath`, which should print `.husky/_`.

## Part 2: helper commands

Write `sandbox/sc.mjs` and commit it on main. Each command prints what it changed. It refuses to run unless `origin` is `../<name>-remote.git`.

| Command | What it does |
|---|---|
| `status` | Prints the branch, `core.hooksPath`, the config variant, the push flags, the stash count and the last block of the pre-push log |
| `reset` | Restores the end of Part 1: branches (local and remote), stashes, `changes default`, `config default`, `hooks active`, flags off |
| `changes default` | Step 7's set, on the current branch |
| `changes clean` | No changes (removes only the files step 7 creates), for the clean-tree state (FR-CHG-5) |
| `changes bulk` | Adds 60 untracked files under `generated/`, for "…and n more" (FR-CHG-1) |
| `changes console` | Stages `src/debug.js`, so pre-commit fails |
| `conflict` | On `state/conflict-a`, merges `state/conflict-b` and leaves the conflict: files marked `!`, and Commit refuses (FR-COM-2) |
| `config <variant>` and `config none` | Copies a variant to `.claude/sc-pane.json`, or deletes it so **Create config file** can be tested (FR-CFG-6) |
| `user-config <variant>` and `user-config restore` | Backs up `~/.claude/sc-pane.json`, then writes a variant there; or restores the backup. Never run it yourself: only the person runs it |
| `hooks active`, `hooks inactive` | Sets `core.hooksPath` to `.husky/_` and puts `.git/hooks/pre-commit` back; or unsets `core.hooksPath` ("Husky not set up") and renames `.git/hooks/pre-commit` to `pre-commit.off`, since with no `core.hooksPath` git would run it |
| `hooks not-executable`, `hooks executable` | `chmod -x` or `+x` on `.husky/_/pre-push` (macOS and Linux) |
| `push block`, `push unblock`, `push slow`, `push fast` | Creates or removes `.block-push` or `.slow-push` |
| `teammate <branch> [n]` | The teammate pushes n commits (default 1) to that branch |
| `remote-delete <branch>` | Deletes the branch on `origin` only, for **Fetch (prune)** (FR-REM-6) |
| `log` | Prints the pre-push log |

## Part 3: the checklist for the person

Copy this into `sandbox/CHECKLIST.md`, with any names you changed. Keep the IDs, so the person can look up the exact wording in the specification.

**Before you start.** On the plugin author's Mac, `~/.claude/settings.json` already sets `CLAUDE_CODE_PLUGIN_DIRS` to the plugin's working copy, so every session runs `sc-pane@inline` with its latest, uncommitted code; on another machine, set it as section 3.1 of the specification shows. Turn off any marketplace install named sc-pane, because the two replace each other. Open a Code session in `<SANDBOX>`. Run `node sandbox/sc.mjs reset` before each section, and press ↻ in the pane after every helper command: the pane re-reads settings and hooks on ↻, after a Claude turn and every few seconds while the Git hooks tab shows. To switch branches, start from a clean tree (`changes clean`), switch, then run `changes default` if the step needs changes.

**Pane and tabs**
- [ ] The pane opens when the session starts, on Source Control (FR-PANE-1).
- [ ] The **Source Control**, **Graph** and **Git hooks** tabs switch; `/sc-pane`, `/sc-pane-graph` and `/sc-pane-hooks` open each (FR-PANE-2).
- [ ] A session in `<name>-plain` reads "This folder is not a git repository." (FR-PANE-3).
- [ ] On desktop, ⋯ floats over the branch and commit areas, with rules between its four groups (FR-MENU-1, OPEN-9). Also check it in the light theme.

**Branch and sync** (FR-BR-*, FR-REM-*)
- [ ] The picker lists 63 branches and **More branches… (n more)**; the search finds `bulk/branch-005` and `remote-only/topic-33`.
- [ ] Picking `origin/remote-only/topic-01 (remote)` creates and switches to a tracking branch; picking it again switches to it.
- [ ] Each `state/*` branch shows the state line and buttons from the table in Part 1, step 5.
- [ ] On `state/diverged`, the hint reads "Sync pulls 3 commits, then pushes your 2."; Sync then reports "Synced: pulled 3 commits, then pushed 3.", because the pull adds a merge commit to your 2. **Pull only** and **Push only** sit under ⋯.
- [ ] On `state/unpublished`, Publish runs `git push -u origin HEAD`.
- [ ] Run `remote-delete remote-only/topic-40`; then **⋯ → Fetch (prune)** removes it from the picker.

**Commit message and Generate** (FR-MSG-*, FR-CFG-*)
- [ ] ✦ Generate with staged files writes `type(scope): summary` using the sandbox's scopes; on `feature/SBX-123-add-login` with `config jira`, the subject starts `SBX-123`.
- [ ] A subject past 72 characters shows "Subject n/72" in amber. Enter in the box commits.
- [ ] `config broken-json` and `config bad-values` each show one error line naming the file; Generate still works.
- [ ] After `config none`, **⋯ → Create config file** writes `.claude/sc-pane.json`; pressed again, it says the file already exists (FR-CFG-6).

**Commit** (FR-COM-*)
- [ ] **Commit 4 staged** commits only the staged files; **Commit all n changes** stages everything first.
- [ ] Commit with an empty box refuses: "Write a message or press Generate first." After `conflict`, Commit refuses because of the conflicts.
- [ ] Amend and Undo work on an unpushed commit (`state/ahead`) and refuse a pushed one (`state/in-sync`).
- [ ] On `state/ahead`, **Commit and push** commits, then pushes. (On `state/diverged` the push is rejected until you pull: that is git, not the pane.)

**Changes** (FR-CHG-*)
- [ ] Rows show the status letter first, the folder dimmed, and `+a −r`; `assets/icon.bin` has no counts.
- [ ] Stage, unstage and discard per file, per folder (tree view, from **⋯ → View as tree**) and for all.
- [ ] Discarding always asks first; for an untracked file it says it cannot be undone.
- [ ] With `changes bulk`, CHANGES ends with "…and n more". With `changes clean`, the clean-tree state shows.

**Stashes** (FR-STA-*)
- [ ] STASHES lists 3, with messages, refs and ages; **Apply latest** and **Pop latest** act on `stash@{0}`.
- [ ] Drop asks first. After `changes clean`, applying "wip: config tweak (conflicts)" reports a conflict and keeps the stash.
- [ ] Stash all, Stash tracked and Stash staged only, each with a message.

**Branch commands** (FR-BOP-*)
- [ ] New branch, New branch from `main`, and Rename. A name with a space is refused.
- [ ] Deleting `state/unmerged` asks a second time, with **Delete anyway**.
- [ ] On `state/conflict-a` with a clean tree, merging `state/conflict-b` stops with "resolve the files marked !, stage them, then commit."

**Graph** (FR-GR-*)
- [ ] The scope picker offers default, All branches and `+ <branch>`; the count reads "50+ commits"; **Load more** adds 50.
- [ ] Several lanes and merges; labels such as `main ⇄ origin`; the long branch name is cut in the middle; the subject with a tab draws.
- [ ] Opening a commit shows its hash, Copy, author, files and actions; the root commit shows its files.
- [ ] Check out `v0.1.0` shows "● No branch checked out"; Branch here; Cherry-pick and Revert of the `feature/payments` merge ask first.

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
- [ ] `config hooks-tools`: the first commit stops before anything changes and asks "Run the hooks in tools/git-hooks, …". **Run them** commits, and the message ends with `Refs: SBX-1`. The next commit does not ask. **Ask again** on the tab clears the answer; **Don't run** commits without those hooks.
- [ ] `config hooks-missing` shows an amber line naming `tools/missing-hooks`.
- [ ] `hooks inactive` shows "● Not set up in this clone", with the npm install advice; `hooks not-executable` shows "Not executable: git would skip it" (macOS and Linux).
- [ ] A session in `<name>-empty` shows "No git hooks found" and where it looked.
- [ ] Windows only. With `config default`, commits and pushes run the Husky hooks exactly as on macOS: that proves they start through Git for Windows' `sh.exe` (OPEN-20). With `config hooks-win` (answer **Run them**), Sync runs the node pre-push, which writes to `log`, and the tab shows pre-commit as "No #! line: git can't start it".

**Terminal**
- [ ] In `claude` in a terminal, `/sc-pane` draws the pane as text, with hotkeys (`r`, `c`, `s`, `f`, `p`, `m`), and row actions always shown (NFR-13, NFR-14).

## Report back

When you finish, tell the person:

- what you built: branches, stashes, the sibling folders and the helper commands;
- anything you did differently from this brief, and why;
- the output of `node sandbox/sc.mjs status`;
- the path of `sandbox/CHECKLIST.md`.
