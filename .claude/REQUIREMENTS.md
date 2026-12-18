# Source Control mod: requirements and current state

Version 0.7.0, as of 2026-12-18. This document describes what the mod is for, how it is built, and every behaviour implemented so far, written as requirements another agent can extend or test against. Where this document and the code disagree, the code under `hooks/` is authoritative; update this file when behaviour changes.

## 1. Purpose

The mod adds a Source Control experience to Claude Code (desktop app Code tab and terminal), modelled on VS Code's Source Control view and Git Graph. The user works with git without leaving the Claude session: review changes and read a file's diff, stage, write or generate a commit message, commit, sync with the remote, switch and manage branches, stash, and read the commit history as a graph.

Primary user: a developer working in a git repository inside a Claude Code session, typically on Windows with Git for Windows, often in repositories with many remote branches (100+) and merge-heavy history.

Business rules that apply everywhere:

- **BR-1 Nothing destructive without a confirmation.** Discard, delete, drop, undo, cherry-pick, revert and detached checkout all ask in the pane first.
- **BR-2 Never rewrite shared history.** Amend and undo refuse a commit that any remote branch already contains.
- **BR-3 Never hang on input.** Git must never wait for a terminal prompt or an editor.
- **BR-4 Respect the repository's conventions.** Generated messages follow the repo's recent subjects and commitlint config; commits are checked with the repo's commitlint before they are made, and the repository's pre-commit, commit-msg and pre-push hooks run around the pane's commits and pushes (section 4.13).
- **BR-5 The pane must always draw.** A tree the engine refuses blanks the whole pane, so every engine limit is respected in code (see section 6).

## 2. Scope

In scope and built: the pane with its Source Control, Graph and Git hooks tabs, a file's diff in place of Source Control's lists, the `⋯` menu, stash, branch operations, commit extras, remote operations, AI commit message generation, and running the repository's git hooks around the pane's commits and pushes.

The `sc-pane.json` configuration file (section 4.12) is built for its `generate`, `message` and `hooks` sections. Its `commit`, `branches`, `pane` and `graph` sections are designed in `docs/configuration.md` and not built (OPEN-17).

Visual design: the **Source Control Panel Redesign** canvas (https://claude.ai/artifact/GH9Fptjpu6J51ewirXickC; dark 360 px boards for a clean tree, changes to commit, and ahead/behind) is the reference for the Source Control tab's layout, order, copy and behaviour. The Source Control tab follows it since 0.3.0. The same canvas's second row, "Git hooks tab (planned)" (added 16 December 2026), holds the six Git hooks boards: active, Husky not set up, the repository asking to run hooks, none found, turned off, and Source Control with a commit stopped by a hook; the Git hooks tab and the commit menu's hooks items follow them since 0.6.0. Neither canvas has a board for the diff view (section 4.14, OPEN-24); it follows the Graph tab's open commit and the Source Control rows. The older `sc-pane redesign` canvas (https://claude.ai/artifact/NGyYR37bSy2xFhF7e7NBvY, a dark 420 px frame) stays the reference for the Graph tab, which the new canvas does not draw. The engine draws Box, Text and native Buttons rather than HTML, so pixel detail (fills, full-width buttons, single-side borders, icons inside buttons, overlays) is approximated; section 8 lists what differs (OPEN-9 to OPEN-14).

Out of scope (needs an editor rather than a pane): a side-by-side or editable diff (the pane draws a file's unified diff, read-only, FR-DIFF-*), line-level staging, 3-way merge editor, blame, worktrees, clone, tags, remote management (add/remove remote), merge/rebase abort.

## 3. Architecture

### 3.1 Files

| Path | Role |
|---|---|
| `.claude-plugin/plugin.json` | Manifest: name `sc-pane`, `userConfig` options, `types` contract |
| `hooks/hooks.json` | Names the hooks module: `./register.tsx` |
| `hooks/register.tsx` | Entry point: reads `userConfig` and wires every hook (`on(...)` calls only) |
| `hooks/constants.ts` | Pane ids, limits, git formats, colours, glyphs, labels, state defaults |
| `hooks/types.ts` | Module-only types (`Settings`, `Kit`, `LaneRow`, `BranchOption`, …); state types stay in `types/index.d.ts` |
| `hooks/store.ts` | Declares every `$.state` atom and the only functions that read or write them (`readPaneView`, `readGraphView`, `refresh`, `run`, `setUi`, …) |
| `hooks/git.ts` | `git()`, `gitOrThrow()`, `failure()`: every git call goes through here |
| `hooks/repo.ts` | `readRepo()` and `isCurrentRepo()` |
| `hooks/gitHooks.ts` | `readGitHooks()`: finds the folder git takes hooks from, the folders sc-pane.json names and folders git does not use, and reads each hook file and what it runs (FR-HOOK-2). Reads only |
| `hooks/config.ts` | `loadSettings()`: finds and reads the sc-pane.json files, re-reading one only when its size or time changes, and keeps the result in the `config` atom (FR-CFG-1) |
| `hooks/helpers/` | Pure functions, no `$`: `parse.ts` (git output), `lanes.ts` (graph layout, lanes carried under an open commit), `branches.ts` (picker options, graph refs, ref labels), `tree.ts` (folder tree of changes), `diff.ts` (the diff view's git call, hunks cut to fit, the order Previous and Next follow), `text.ts` (cutting, wrapping, ages, message text), `view.ts` (colours, icons, `toKit`, `shortcut`, `menuWidth`), `config.ts` (checking a sc-pane.json text, presets, `resolveSettings`), `template.ts` (filling templates, the parts schema, exclude patterns), `gitHooks.ts` (hook events, reading hook files, how git starts a hook, pre-push input, run output, `hooksWouldRun`) |
| `hooks/actions/` | Git operations by area, each `($, …)`: `files`, `diff` (opening and re-reading a file's diff), `commit`, `message` (Generate), `remote`, `branch`, `stash`, `graph`, `panes`, `config` (Create config file), `gitHooks` (reading, planning and running hooks, the answer about the repository file's folders) |
| `hooks/ui/pane.ts` | `drawPane`: draws the tab the store says is shown |
| `hooks/ui/common.tsx` | Components the tabs share: `TopBar` (tabs), `Toast` (status line, with Details after a hook's failure), `ConfirmCard`, `MenuCard` (dropdowns, from groups of `MenuEntry`), `Icon`, `HoverActions`, `CountPill` |
| `hooks/ui/sourceControl/` | `SourceControlPane.tsx` (container) and its sections: `BranchSection` (picker, sync state, remote buttons, Sync hint), `CommitSection` (message box, commit button and menu), `Changes` (list, tree and the clean-tree state), `SectionHeader`, `Stashes`, `CommitList`, `MoreMenu`, `DiffView` (a file's diff in place of the lists) |
| `hooks/ui/graph/` | `GraphPane.tsx` (container), `GraphRow` (and `Lanes`), `CommitPanel` |
| `hooks/ui/gitHooks/` | `GitHooksPane.tsx`: the Git hooks tab's container and its parts (state line, hook item, empty state) |
| `types/index.d.ts` | State contract: every `$.state` value the module reads or writes |
| `tests/sc-pane.test.ts` | Engine tests with a fake git (42 tests) |
| `schema/sc-pane.schema.json` | JSON Schema for sc-pane.json (`generate`, `message` and `hooks`), served from the repository's `main` branch for editors' autocomplete |
| `.claude-plugin/types/` | Engine-generated API types; regenerated, never edited |
| `.claude-plugin/marketplace.json` | Makes the repository its own marketplace (plugin source `./`) |
| `.claude/CLAUDE.md` | Project instructions for Claude; imports this file (kept out of the root, where `plugin validate` flags it) |
| `.claude/REQUIREMENTS.md` | This document |
| `README.md`, `LICENSE`, `CHANGELOG.md` | Public documentation, MIT licence, release notes |
| `docs/configuration.md` | User reference for `sc-pane.json`; its `commit`, `branches`, `pane` and `graph` sections are marked planned (OPEN-17) |
| `TODO.md` | Planned work not built yet, by requirement (hooks for merge, cherry-pick, revert, Graph actions and pulls; OPEN-19) |
| `package.json` | Dev tooling: TypeScript and the check scripts |
| `.github/workflows/ci.yml` | Runs `plugin validate --strict` and `plugin test` on pushes and pull requests, with Claude Code pinned to 2.1.352 (the version that wrote `.claude-plugin/types/`; 2.1.309 refused the tests' `session.machine` hook) |

Local development: clone the repository and register the clone in `~/.claude/settings.json` (paths are absolute, separated by `;` on Windows and `:` elsewhere):

```json
"env": {
  "CLAUDE_CODE_PLUGIN_DIRS": "/absolute/path/to/sc-pane",
  "CLAUDE_CODE_PLUGIN_DIR_WATCH": "1"
}
```

`CLAUDE_CODE_PLUGIN_DIR_WATCH=1` makes open sessions reload the mod when its files are saved. A plugin loaded this way is `sc-pane@inline` and silently replaces a marketplace install of the same name, so disable one of the two when testing the other.

### 3.2 Runtime model

- The module is a Claude Code function-hooks plugin. It runs in an isolated environment with no DOM and no Node; everything outside goes through `$` (`$.process.run` for git, `$.model.complete` for generation, `$.fs`, `$.ui`, `$.state`, `$.clock`).
- UI is a tree of engine elements (`Box`, `Text`, `Button`, `Input`, `Select`, `Svg`), resolved per surface with `$.ui.resolve(e)` and handed to components as a `Kit` (`toKit(elements, surface)`). Surfaces: `desktop`, `terminal` (also `vscode`, `mobile` with fewer elements). The engine completes every table with stand-ins that draw nothing, so `toKit` drops `Svg` on the terminal and `Input`/`Select` on mobile by surface (NFR-12), and components draw their text fallbacks. `kit.isDesktop` turns on hover reveals and translucent grounds. `kit.Code` (every surface has it) draws the diff view's hunks.
- One pane (`sc-pane`) with three tabs. `drawPane` reads `ui.tab` and calls the tab's container (`drawSourceControl`, `drawGraph`, `drawGitHooks`), which reads the store, binds every handler to `$` and composes function components. Components receive data, the `Kit` and ready-made handlers, never `$` (NFR-9).
- All git runs through one helper, `git($, args, init)`, with env `GIT_TERMINAL_PROMPT=0` and `GIT_MERGE_AUTOEDIT=no` (BR-3). Network calls get a 120 s timeout.
- The engine runs git with repository hooks off. The pane runs pre-commit, commit-msg and pre-push itself around its commits and pushes (section 4.13), and runs commitlint where no commit-msg hook does (FR-COM-6).

### 3.3 State (`$.state`, plugin `sc-pane`)

| Key | Type | Holds |
|---|---|---|
| `repo` | `Repo \| null` | Last read of the repository (section 4.2) |
| `draft` | `Draft` | Commit message: `subject` is the box's first line, `body` everything from the first line break on, so the box reads back as typed; a body without a leading break (generated, or saved by 0.1) is drawn under a blank line |
| `busy` | `string \| null` | Label of the running action; blocks new actions |
| `notice` | `Notice \| null` | Last result line, `ok` or `error`; `link: 'hooks'` marks a hook's failure (FR-PANE-5) |
| `ui` | `PaneUi` | Shown tab (`changes`, `graph` or `hooks`), list or tree view, collapsed sections and folders, the open dropdown (`menu`: `commit`, or `remote` for Pull only / Push only), pending confirmation, branch search text, `⋯` menu (`main` or `branch`), inline form |
| `diff` | `FileDiff \| null` | The file the Source Control tab shows as a diff in place of its lists (path and side), and what was read: the hunks, a note when there are none to draw, whether they were cut (FR-DIFF-*); null shows the lists |
| `graph` | `GraphState` | Graph scope, page size, rows, selected commit and its files, naming/confirm state, the hash Copy last put on the clipboard |
| `gitHooks` | `GitHooksState` | The last read of the repository's hooks: the folder git uses, the tool that set it up, each hook (file, source, folder, commands, lint-staged rules, state, how it starts), other tools, the folders looked in, problems, the folders the repository's file names and the answer about them, and each event's last run (FR-HOOK-2, FR-HOOK-6, FR-HOOK-7) |
| `config` | `ConfigState` | The last resolve of the sc-pane.json files: the `Settings` in force (the `hooks` settings among them), the problems found, the stamps (root, `/config` options, each file's path, time and size) they were read at, and whether the repository holds its own file (FR-CFG-1) |

Rules:

- State outlives a module reload. Every reader tolerates values saved by older versions: `isCurrentRepo()` treats an old-shape `repo` as missing, `readDiff()` a `diff` without a path or side as none, and `ui`/`graph`/`config` are merged over defaults before use.
- `refresh()` writes `repo` only when it changed (it compares the JSON of the old and new read), so the 5 s timer does not redraw the pane while the user types.
- Render hooks never write state; handlers and other events do.
- The answer about running the folders a repository's sc-pane.json names lives in `$.store` (`hooks-trust:<root>`, with the folder list), so it outlives the session (FR-HOOK-6). `gitHooks.trust` copies it for drawing.

### 3.4 Refresh triggers

The repository is re-read:

1. At session start (and the pane opens on Source Control if the folder is a git repo).
2. Every 5 s while the pane is open and no action is running; the graph is re-read too while the Graph tab shows.
3. After every Claude turn (`turn.complete`), the graph too while the Graph tab shows.
4. After every action, and on the ↻ buttons.

The shown diff (FR-DIFF-4) is read again after every stage, unstage or discard, on Source Control's ↻, on each 5 s tick while Source Control shows, and after every Claude turn; it is written only when it changed.

The hooks are read at session start, after every Claude turn, on ↻ (Source Control and Git hooks), when the Git hooks tab is shown and on each 5 s tick while it shows, and fresh before every commit or push that may run them. Reading never runs a hook (NFR-7).

The sc-pane.json files are checked at session start, on each 5 s tick while the pane is open, after every Claude turn, on Source Control's ↻ and when Generate or Create config file runs: two `stat`s, and a read only of a file whose time or size changed (FR-CFG-1).

## 4. Functional requirements

IDs are stable; reference them in commits and tests.

### 4.1 Pane lifecycle

| ID | Requirement |
|---|---|
| FR-PANE-1 | `/sc-pane` opens the pane (`$.ui.open({ id: 'sc-pane' })`) on its Source Control tab. It also opens automatically at session start in a git repository. |
| FR-PANE-2 | The pane has three tabs in its top bar, **Source Control**, **Graph** and **Git hooks**; the shown one is semibold (on a translucent ground on desktop), the others dim buttons (`tab-changes`, `tab-graph`, `tab-hooks`). `/sc-pane-graph`, or the Graph tab, shows the Graph tab and reads the history. `/sc-pane-hooks`, or the Git hooks tab, shows the Git hooks tab and reads the hooks without clearing the status line. There is no separate Graph pane. |
| FR-PANE-3 | Outside a git repository the pane shows "This folder is not a git repository." with a refresh button; while an old-shape state is being replaced it shows "Reading the repository…". |
| FR-PANE-4 | Top bar, right side. Source Control: ↻ refresh (`refresh`, hotkey `r`) and `⋯` (`more`, hotkey `m`), both grey buttons at full strength (NFR-14); the list/tree choice moved into the `⋯` menu in 0.3.0 (FR-CHG-7). While a file's diff shows, ↻ alone (FR-DIFF-1). Graph: ↻ refresh (`graph-refresh`, hotkey `r`). Git hooks: ↻ refresh (`hooks-refresh`, hotkey `r`). Source Control's and Git hooks' ↻ also re-read the sc-pane.json files (FR-CFG-1) and the hooks (FR-HOOK-2). Hotkeys follow NFR-13. |
| FR-PANE-5 | One status line: the `busy` label (accent colour) while an action runs, otherwise the last `notice`: a result is a green ✓ and the message dimmed, a refusal or failure the message in amber, with a grey **✕** (`dismiss`) to clear it. A hook's failure ("pre-commit failed: commit stopped.", `link: 'hooks'`) also has a grey **Details** (`notice-details`) before ✕ on Source Control and Graph, which shows the Git hooks tab and keeps the line (FR-HOOK-7). It sits under the commit button on Source Control, under the file's row in the diff view (FR-DIFF-3), under the scope picker on Graph and under the state line on Git hooks (OPEN-10). Generate's busy label shows under the message box instead. Starting an action clears the notice and closes menus, forms and confirmations. |
| FR-PANE-6 | Only one action runs at a time (`run()` refuses while `busy` is set). |

### 4.2 Repository reading (`readRepo`)

| ID | Requirement |
|---|---|
| FR-READ-1 | Root from `git rev-parse --show-toplevel`; all other git calls run in the root. |
| FR-READ-2 | Status from `git status --porcelain=v2 --branch -z --untracked-files=all` (`parseStatus`): branch (or `detached HEAD`), upstream, ahead/behind, staged and unstaged files with status letters, conflicts (`!`), untracked files as `U`. Renames use the new path. |
| FR-READ-3 | Line counts for the file rows (FR-CHG-1): `git diff --numstat -z` for the working tree, only when an unstaged tracked file exists, and `git diff --cached --numstat -z`, only when something is staged (`parseNumstat`, `withCounts`). A clean tree makes neither call. Untracked and binary files get no counts. (Dropped in 0.2.0, back in 0.3.0 because the design shows them.) |
| FR-READ-4 | Branches from `git for-each-ref --sort=-committerdate refs/heads refs/remotes` (`parseBranches`): current branch first, then local by recency, then remote branches that have no local branch of the same name. `origin/HEAD` excluded. Each list capped at 200. |
| FR-READ-5 | Incoming and outgoing commits (up to 20 each) from `git log HEAD..@{u}` and `@{u}..HEAD`, only when an upstream exists and ahead or behind is non-zero. The author shows as "you" when the email matches `git config user.email`. |
| FR-READ-6 | Stashes from `git stash list --format=%gd%x1f%gs%x1f%cr` (`parseStashes`): ref, index, branch it was made on, message, age. |
| FR-READ-7 | Default branch from `git symbolic-ref --short refs/remotes/origin/HEAD` (`origin/` stripped), or none. |
| FR-READ-8 | Last commit from `git log -1`; `isPushed` is true when `git branch -r --contains HEAD` lists anything or the call fails (unknown counts as pushed, BR-2). |
| FR-READ-9 | The remote Publish pushes to (`remote`): `git remote`, origin if listed, else the first; read only while the branch has no upstream and is not detached. |

### 4.3 Branch section

| ID | Requirement |
|---|---|
| FR-BR-1 | The branch row, on its own line at the top of the branch area: the branch icon (`⎇` on the terminal) and a dropdown (`Select key="branch"`) with the current branch selected. Under it, in order: the branch search when open (FR-BR-3), the sync state (FR-BR-4), the remote buttons (FR-REM-1 to 3) and the Sync hint. Option values: `local:<name>`, `remote:<remote>/<name>`, `detached`. Remote options are labelled `<ref> (remote)`. |
| FR-BR-2 | Picking a local branch runs `git switch <name>`. Picking a remote branch runs `git switch --track <ref>`, creating a local tracking branch, or `git switch <name>` if that local branch exists. Uncommitted changes move with the switch; git's refusal is shown as the error. |
| FR-BR-3 | When there are more than 64 branches, the dropdown shows the 63 most recent plus **More branches… (n more)**. That opens a search: an Input filters all branches by substring and a second Select (`branch-search`) lists up to 63 matches under a "pick one" prompt row. |
| FR-BR-4 | Sync state, a line under the dropdown (`syncState`): "●" and the words in the state's colour, then the upstream dimmed in mono. In sync: green "● Up to date with <upstream>". Ahead and behind: amber "● Diverged from". Behind only: amber "● Behind". Ahead only: blue "● Ahead of". No upstream: dim "● Not published". Detached HEAD: dim "● No branch checked out". |

### 4.4 Remote actions

| ID | Requirement |
|---|---|
| FR-REM-1 | No upstream: **↑ Publish** alone (`publish`, primary, hotkey `p`; Fetch stays in the `⋯` menu) runs `git push -u <origin or first remote> HEAD`. Under it (`syncHint`): "Publish pushes <branch> to <remote> and tracks it from now on.", or "This repository has no remote to publish to." (FR-READ-9). Detached HEAD: **⤓ Fetch** alone. |
| FR-REM-2 | In sync: **⤓ Fetch** (`fetch`, hotkey `f`), **↓ Pull n** (`pull`, hotkey `l`, `git pull`) and **↑ Push n** (`push`, hotkey `p`), n being behind and ahead (0 in sync). Pull and Push draw dimmed at 0 and still run when pressed. |
| FR-REM-3 | Ahead or behind: **↻ Sync ↓n ↑m** (`sync`, primary, hotkey `s`), **⤓** (`fetch`, `f`) and **⋯** (`remote-menu`), which opens a card under the row with **Pull only** (`remote-pull`), **Push only** (`remote-push`) and, while a pre-push hook would run, **Push without hooks** (`remote-push-no-hooks`, FR-HOOK-5). Under them, what Sync will do (`syncHint`): "Sync pulls 1 commit, then pushes your 2.", "Sync pulls n commits." or "Sync pushes your n commits." Pull, Push and Fetch are also in the `⋯` menu (FR-REM-6). |
| FR-REM-4 | Sync (`syncOnce`) pulls first when behind, re-reads, then pushes when still ahead; it publishes when there is no upstream. A push runs pre-push first (FR-HOOK-3); when ahead, the question about the repository file's hook folders comes before the pull (FR-HOOK-6). Notice: "Synced: pulled n commits, then pushed m." or "Already in sync." |
| FR-REM-5 | Fetch runs `git fetch --all --prune`. Pull runs `git pull` with the user's own git config deciding merge or rebase. |
| FR-REM-6 | `⋯` menu, first group: **Pull** (`menu-pull`, `l`, needs an upstream), **Push** (`menu-push`, `p`; publishes when there is no upstream), **Push without hooks** (`menu-push-no-hooks`, while a pre-push hook would run, FR-HOOK-5), **Fetch** (`menu-fetch`, `f`), **Pull (rebase)** (`git pull --rebase`, needs an upstream) and **Fetch (prune)** (`git fetch --prune`). Hotkeys follow NFR-13. |

### 4.5 Commit message and generation

| ID | Requirement |
|---|---|
| FR-MSG-1 | A row with **COMMIT MESSAGE** and **✦ Generate** right beside it (FR-MSG-2), then a six-row Input (`key="message"`, twice the height it had until 0.4.2, placeholder "Describe your changes") holding the whole message, subject on the first line. Every change is saved to the draft losslessly (`draftOf`, `messageText`). Enter commits; the field's own button beside it reads **↵** (`submitLabel`, OPEN-12); a newline is typed as in the prompt box. Under the box, only when there is something to say: Generate's progress, or "Subject n/limit" in amber once the subject passes the limit (`message.subjectMaxLength`, 72 by default; FR-CFG-2). |
| FR-MSG-2 | **✦ Generate** (`generate`, hotkey `g`, right beside the COMMIT MESSAGE label; dimmed on a clean tree, where it says why) writes the message with `$.model.complete`; while it runs, "Writing a message from your diff…" shows under the box in the accent colour. It describes the staged diff when anything is staged, otherwise the working tree including the content of untracked files. The diff is capped at 40,000 characters and each untracked file at 4,000. Files matching `generate.exclude` keep their names in the `--stat` summary and are listed as left out, but their content stays out of the diff and the untracked reads (FR-CFG-4). |
| FR-MSG-3 | The prompt includes the last 15 commit subjects and the first commitlint config found in the root (`commitlint.config.*`, `.commitlintrc*`), so the result follows the repo's type and scope conventions (BR-4). `generate.instructions` is added to the end of the system prompt, in both modes (FR-MSG-6). |
| FR-MSG-4 | Model, effort and body are configurable: `userConfig.model` (`haiku` default, `sonnet`, `opus`) and `userConfig.includeBody` (default true) in `/config`, then `generate.model` (any alias or model id), `generate.effort` (`low` default) and `message.body` in the sc-pane.json files (FR-CFG-2). Settings key for `/config`: `pluginConfigs["sc-pane@<marketplace>"]`, or `sc-pane@inline` for a local copy. |
| FR-MSG-5 | Without a template, the reply is cleaned (code fences and quotes stripped) and split into subject and body (`parseMessage`). API errors and empty replies become error notices. |
| FR-MSG-6 | Template mode, when `message.preset` or `message.subject` is set (FR-CFG-3): the model is asked for the template's parts only (`type`, `scope`, `summary`, `details`, as the template uses them) with a JSON `schema` (`partsSchema`: every part required, `type` and `scope` as enums when listed), and told the room left for `summary` (`subjectMaxLength` minus the template's fixed text with the longest type and scope). The answer is read as JSON (`parseParts`, the first `{…}` when the provider did not apply the schema); `{ticket}` (`ticketFrom`) and `{branch}` come from git; `fillMessage` puts the draft together. |
| FR-MSG-7 | Template mode refuses, with an error notice and the box unchanged: an answer that is not an object of strings holding every part ("did not answer in the expected shape"), a `type` outside `message.types`, a `scope` outside `message.scopes`. |

### 4.6 Commit actions

| ID | Requirement |
|---|---|
| FR-COM-1 | The main button (`commitLabel`, always `primary`): **Commit n staged** when something is staged, otherwise **Commit all n changes** (hotkey `c`, the only hotkey a desktop shows, NFR-13). Commit all stages everything with `git add -A` first. Commit runs `git commit -F -` with the message on stdin, after the repository's pre-commit and commit-msg hooks (FR-HOOK-3). |
| FR-COM-2 | Commit refuses with no message, with unresolved conflicts, or with nothing to commit. On a clean tree the button reads **Commit all**, still the main button but dimmed; it and ✦ Generate explain why when pressed. |
| FR-COM-3 | After a commit the draft is cleared and the notice shows "Committed <sha>: <subject>". |
| FR-COM-4 | The split button's **▾** (`commit-menu`), a grey button right beside the commit button, opens the commit menu under it, one list: **Commit all n changes** (`commit-all`; stages the unstaged files too, even when something is staged), **Commit and push** (`commit-push`), **Commit without hooks** (`commit-no-hooks`, only while a pre-commit or commit-msg hook would run, FR-HOOK-5), **Amend last commit** and **Undo last commit** (FR-COM-5). It opens on a clean tree too, for amend and undo. Commit staged and Commit & sync were dropped in 0.4.0: the main button commits what is staged, and Sync sits above. |
| FR-COM-5 | Commit menu: **Amend last commit** (`git commit --amend -F -` with the box's message, or `--no-edit` when the box is empty; pre-commit and commit-msg run first, commit-msg on the last message when the box is empty, and what it leaves is the message, FR-HOOK-3) and **Undo last commit** (`git reset --soft HEAD~1`, confirmed in the question card; changes stay staged and the old subject goes back into the box). Both refuse when the last commit is pushed (BR-2) or there is none. |
| FR-COM-6 | Before any commit or amend with a message, when no commit-msg hook runs (hooks off, commit-msg skipped or none found, FR-HOOK-3) and `<root>/node_modules/@commitlint/cli/cli.js` exists, the pane runs it with `node`, passing the message on stdin, and refuses on failure, listing the problems. It runs before Commit all stages anything. It stands in for a commit-msg hook the pane does not run; Commit without hooks skips it too (FR-HOOK-5). If node or commitlint fails to start, the commit proceeds. |

### 4.7 Changes lists

| ID | Requirement |
|---|---|
| FR-CHG-1 | Sections **STAGED** and **CHANGES**, with the count in a pill. The title is a plain heading while the section is open; pressing it collapses the section, and it then reads **▸ STAGED**. Each row (list view): the coloured status letter first (mono, bold), the file name, its folder dimmed as its last two names (`…/a/b`), the row actions, then the line counts (FR-READ-3) as `+a` in green and `−r` in red, each only when non-zero. No file icon. The letter, name and folder are one plain Button holding a card (`diff:<section>:<path>`), which opens the file's diff (FR-DIFF-1); the row actions and counts sit beside it, since a card holds no Buttons. On desktop the row lights under the pointer (`TINT.hover`). Up to 50 rows per section, then "…and n more". |
| FR-CHG-2 | Row actions, bare icons (`plain` on every surface, no grey button; since 0.6.1): staged row **−** unstages (`git restore --staged`); unstaged row **↺** discards and **+** stages (`git add --`). A folder row's **+** and **−** (FR-CHG-7) are bare icons too. On desktop they appear on hover, beside the line counts (OPEN-13); on the terminal they always show. |
| FR-CHG-3 | Section actions, grey buttons always shown on the section's title row: Staged **−** unstages all (`git reset -q`); Changes **↺** discards all and **+** stages all (`git add -A`). |
| FR-CHG-4 | Discard always confirms (BR-1) in the question card above the list (amber border, the question in the text colour, **Cancel** then the action, right-aligned), which holds one question at a time for the whole tab: a file or all discards, a stash drop, undo. A tracked file ("Discard changes to <name>? This cannot be undone.") is restored with `git restore --worktree --` (the staged version is kept). An untracked file is deleted with `git clean -f --`, and the confirmation says it cannot be undone. Discard all runs `git restore --worktree -- .` and `git clean -fd`, and states how many untracked files will be deleted. |
| FR-CHG-5 | Clean tree (`CleanTree`): a **CHANGES** heading with a 0 pill, then centred a green tick (an `Svg` on desktop, ✓ on the terminal) and "Working tree clean" in semibold on one row, and "Nothing to commit. Edits you make will show up here." dimmed under them. When the branch is also ahead or behind, the heading and the tick row alone, at the left. |
| FR-CHG-6 | When ahead or behind: **INCOMING** and **OUTGOING** sections after the changes (or the clean row) and before STASHES. Each commit takes two lines beside its ↓ (blue) or ↑ (dimmed): the subject, then the hash in mono · author · a short age ("12m ago", `ageAgo`), dimmed. |
| FR-CHG-7 | Tree view, chosen in the `⋯` menu (**View as tree** / **View as list**, `view`): each section lists its files under folder rows. Only folders that hold a changed file directly get a row, nested under the nearest such folder (`fileTree`); root files come last. A folder row: ▸/▾ (`toggle:<section>:dir:<dir>`, collapsed state in `ui.collapsed`), folder icon (desktop), name and file count, and **+** (`stage-dir:<dir>`, `git add -- <dir>`) or **−** (`unstage-dir:<dir>`, `git restore --staged -- <dir>`) on hover. The view is kept in `ui.view`. |

### 4.8 `⋯` menu

| ID | Requirement |
|---|---|
| FR-MENU-1 | `⋯` toggles a dropdown card under the top bar, right-aligned, in four groups: remote (FR-REM-6), stash (FR-STA-1, FR-STA-2), **Branches…** (`more-branch`), which swaps the list for the branch commands (FR-BOP-*) plus **‹ Back**, and **View as tree** / **View as list** (`view`, FR-CHG-7) with **Create config file** (`more-config`, FR-CFG-6). On desktop the card floats over the content instead of pushing it down: a `position="absolute"` Box (`floating-menu`) at the top right of the Box that holds everything under the top bar, drawn as that Box's last child, on a solid ground (`MENU_GROUND`, the design's dark dropdown fill). On the terminal, and for a form (FR-MENU-2), the card sits in the flow under the top bar (OPEN-9). On desktop a dim `─` rule, cut at the card's edge, parts the groups, so the floating card has a set width (`menuWidth`, from its longest label); the commit ▾ and Sync ⋯ cards span their area, as before. Each command is the app's plain button, its hover as wide as its label (OPEN-16). On the terminal a blank row parts the groups. |
| FR-MENU-2 | Commands that need input replace the menu with a form card (`ui.prompt`): a title, a Select and/or Input as needed, then **Cancel** and the primary action. Enter in the Input submits. |
| FR-MENU-3 | Commands that cannot run draw dimmed and explain why when pressed (for example "Nothing is staged.", "There are no stashes yet."). |

### 4.9 Stash

| ID | Requirement |
|---|---|
| FR-STA-1 | `⋯` menu, stash group: **Stash all changes** (`stash-untracked`, `--include-untracked`), **Stash tracked changes** (`stash-push`, `git stash push`), **Stash staged only** (`stash-staged`, `--staged`, git 2.35+). Each opens a form with an optional message (`-m`). They refuse when there is nothing of that kind to stash. |
| FR-STA-2 | **Apply latest stash** and **Pop latest stash** act on `stash@{0}`. |
| FR-STA-3 | A **STASHES (n)** section appears when stashes exist, two lines per stash: its message, then its ref in mono · age, dimmed; **Apply**, **Pop** and **Drop** per row (grey buttons, hover-revealed on desktop). Drop confirms in the question card (FR-CHG-4). |
| FR-STA-4 | A restore that hits conflicts reports "restored with conflicts: resolve the files marked !. The stash was kept." |

### 4.10 Branch operations (`⋯` → Branches…)

| ID | Requirement |
|---|---|
| FR-BOP-1 | **New branch…**: name Input; `git switch -c <name>` from HEAD. |
| FR-BOP-2 | **New branch from…**: base Select (default: the default branch, local if it exists, else `origin/<default>`, else the current branch) plus name Input; `git switch -c <name> <base>`. |
| FR-BOP-3 | Names are validated with `git check-ref-format --branch` and refused if a local branch of that name exists. |
| FR-BOP-4 | **Rename branch…**: Input pre-filled with the current name; `git branch -m`. Refused on detached HEAD. The notice says the upstream is unchanged. |
| FR-BOP-5 | **Delete branch…**: Select of local branches except the current one; `git branch -d`. If git reports "not fully merged", the form changes to a warning with **Delete anyway** (`git branch -D`), a second confirmation. Only the local branch is deleted. |
| FR-BOP-6 | **Merge into this branch…**: Select of all other branches, local and remote (default: the default branch); `git merge --no-edit`. A conflict stops with "resolve the files marked !, stage them, then commit." |
| FR-BOP-7 | All branch Selects respect the 64-option limit (63 recent plus a "more" entry that explains how to reach older branches). |

### 4.11 Graph tab

| ID | Requirement |
|---|---|
| FR-GR-1 | Scope Select (`graph-scope`), with the loaded commit count on the right ("50+ commits" while more can load): **Current, upstream & default** (default; refs `HEAD`, upstream, default branch), **All branches** (`--branches --remotes`, excluding stash refs), or `+ <branch>` to add one branch to the default set. At most 64 options. |
| FR-GR-2 | History from `git log --graph --date-order --color=never --format=%x1f%h%x1f%p%x1f%D%x1f%s%x1f%an%x1f%ae%x1f%cr -n <pageSize> <refs> --` (`parseGraph`). 50 commits per page; **Load more** adds 50. |
| FR-GR-3 | Lanes are computed from each commit's parents (`layoutLanes`), not taken from git's ASCII: each commit gets a column, merges open a lane for the second parent, and lanes that wait for the same parent converge into it. |
| FR-GR-4 | Lanes are drawn as coloured box-drawing text (`laneCells`): `●` commit, `○` the checked-out commit (hollow, as the design marks HEAD), `│ ─ ╭ ╮ ╰ ╯ ├ ┤ ┬ ┴ ┼` for lines and curves. Each lane is a fixed two-cell box that never shrinks; the lane block is as wide as the widest row (max 24 lanes), so messages start in one column. Lane colours are fixed hex values that read on light and dark themes; the first two are the design's blue `#5AA2FF` and orange `#F0A04B`. |
| FR-GR-5 | Row: lanes, ref labels, the subject (a plain Button, `commit:<hash>`, the click target), and the age in short (`12m`, `3h`, `2d`, `5w`, `4mo`, `1y`; `shortAge`) on the right. Ref labels (`refPills`): a local branch and the remotes holding the same name share one (`main ⇄ origin`); the checked-out branch first, filled in its lane colour, others in lane-coloured text; then remote branches alone and tags; `origin/HEAD` hidden. One label in a pane under 80 columns, two from 80, each cut in the middle to a third of the row (`middleCut`), `+n` for more. The subject is cut with "…" to keep the row one line (60 characters at most). No hash, author or ↓/↑ on the row. Selected row: translucent blue ground on desktop. |
| FR-GR-6 | Removed in 0.2.0 (no hover card): the full subject shows in the open commit (FR-GR-7). |
| FR-GR-7 | Clicking a subject opens the commit under its row; clicking it again closes it. Every line of the panel starts with the lanes that carry on below the commit (`lanesBelow`, `continuingCells`), so the graph stays unbroken: hash (a chip on desktop), **Copy** (`graph-copy`, reads **Copied** after a copy), author · age; the full subject wrapped to the pane's width (`wrapText`); the changed files; the actions; then the branch-name form or the question when one is open. Translucent blue ground on desktop. |
| FR-GR-8 | Changed files (status letter, path cut from the start, `+a −r`): `git diff --name-status -z` and `--numstat -z` against the first parent (`parseNameStatus`), or `git diff-tree --root` for the root commit. Up to 50 files with status letter and +/− counts. |
| FR-GR-9 | Commit actions, in the design's order: **Check out** (`graph-checkout`, `git switch --detach <hash>`, warns that commits there belong to no branch); **Branch here…** (`graph-branch`, name Input; `git switch -c <name> <hash>`); **Cherry-pick** (`git cherry-pick [-m 1] <hash>`); **Revert** (`git revert --no-edit [-m 1] <hash>`). Check out, cherry-pick and revert confirm first, in amber text with **Cancel** and the action. `-m 1` is added for merge commits. **Copy** copies the full hash (`git rev-parse`) with `$.ui.copy`; only a failure shows in the status line. |
| FR-GR-10 | After a graph action the repository and the graph re-read. |

### 4.12 Configuration file (`sc-pane.json`)

The user reference, with every setting, is `docs/configuration.md`. This release builds the `generate`, `message` and `hooks` sections (`hooks`: FR-HOOK-1); `commit`, `branches`, `pane` and `graph` are planned (OPEN-17).

| ID | Requirement |
|---|---|
| FR-CFG-1 | Two files: the repository's `<root>/.claude/sc-pane.json` and the user's `sc-pane.json` in `CLAUDE_CONFIG_DIR`, else in `.claude` under `HOME`, else under `USERPROFILE` (`loadSettings`). Each is found with `fs.exists` and `fs.stat` and read only when its time or size changed since the last read (stamps in the `config` atom). A file is checked key by key (`parseConfig`): invalid JSON keeps nothing; a value of the wrong type or outside its allowed set, an unknown placeholder, an invalid regular expression or an unknown key is reported and left out, the rest applies; `commit`, `branches`, `pane` and `graph` are reported as "not supported in this version yet"; `$schema` is ignored. Problems are reported once, as an error notice naming the file ("This repository's sc-pane.json: …", "Your sc-pane.json: …", then "(and n more)"), when they first appear: at session start, on the timer, after a turn, on ↻, or as Generate's notice instead of its result line. A file that cannot be read counts as absent; loading never throws. |
| FR-CFG-2 | Order (`resolveSettings`): built-in defaults (`DEFAULT_SETTINGS`), then `/config` (`model`, `includeBody`), then the user file, then the repository file. The loader marks each file's layer with its `source` (`user`, `repo`). `generate`, `message`, `message.ticket` and `hooks` merge key by key; any other value, lists included, replaces the earlier one whole. A preset fills what no file sets. `message.subjectMaxLength` is a whole number from 20 to 200. The stamps start with a shape number (`SETTINGS_SHAPE`), so settings saved before `hooks` existed are resolved again; a reader merges saved settings over the defaults too. |
| FR-CFG-3 | Templates: `message.subject` must hold `{summary}` and may use `{type}`, `{scope}`, `{ticket}`, `{branch}`; `message.body` is a list of lines (any placeholder) or `false` for a subject alone. In the subject an empty placeholder takes `( )` or `[ ]` directly around it and doubled spaces close up (`fillSubject`); in the body a line whose placeholders are all empty is dropped and blank lines never repeat, lead or trail (`fillBody`). Presets (`PRESETS`): `conventional` (`{type}({scope}): {summary}`, commitlint config-conventional's eleven types), `jira` (`{ticket} {summary}`, ticket `[A-Z][A-Z0-9]+-\d+`), `plain` (`{summary}`); each with body `["{details}"]`. `message.ticket.fromBranch` takes the first group of its match, else the whole match. |
| FR-CFG-4 | `generate.exclude` takes `.gitignore`-style patterns: no slash matches the name in any folder, a slash anchors to the root, a trailing slash means a folder only. `excludePathspecs` turns each into `:(exclude,glob)` pathspecs, adding a `/**` form because a glob pathspec does not reach inside a folder it names; `isExcluded` applies the same rule to a path and each folder above it, for untracked files read from disk. |
| FR-CFG-5 | With no file, an empty one or one that is invalid JSON, Generate behaves as before the file existed: no template, no schema, the `/config` model and body choice. |
| FR-CFG-6 | **Create config file** (`more-config`, last group of the `⋯` menu) writes `<root>/.claude/sc-pane.json` with `fs.write(…, { ifVersion: 0 })`, so an existing file is never replaced; the file holds `$schema` (`SCHEMA_URL`) and empty `generate` and `message`, and no values, so the repository's file overrides nobody's own choices. Dimmed, explaining why, once the repository has the file. |

### 4.13 Git hooks

The engine runs git with repository hooks off, so the pane runs the hooks itself, the way git would, only inside a commit or push the person pressed (NFR-7). Merge, cherry-pick, revert, the Graph tab's actions and pulls run none yet (OPEN-19, `TODO.md`).

| ID | Requirement |
|---|---|
| FR-HOOK-1 | `sc-pane.json`'s `hooks` section: `enabled` (true or false, default true), `skip` (a list of `pre-commit`, `commit-msg`, `pre-push`), `paths` (folders, at least one, relative to the root or absolute). `enabled` and `paths` keep the file that set them last (`enabledFrom`, `pathsFrom`), for the tab's words and FR-HOOK-6. Off: commits and pushes run no hook, and the built-in commitlint check runs as before (FR-COM-6). |
| FR-HOOK-2 | Reading (`readGitHooks`; reads only, never throws): `git rev-parse --git-common-dir`; `git config --local --get core.hooksPath` (`--local`, so an override on git's command line or in its environment cannot hide the repository's value); the folder git uses is `core.hooksPath` against the root, else `<common dir>/hooks`. `hooks.paths` replaces it. Each folder is listed with `fs.list`: a file named after a git hook (`HOOK_EVENTS`; on Windows also with `.exe`) is a hook, `.sample` and other files are not. Husky 9 (`.husky/_`): the wrapper is what runs, `.husky/<event>` is what shows, and only events with that file are listed. Folders holding hooks git does not use (`.husky` when not in use, `<common dir>/hooks` beside another folder) are read too, their hooks `inactive`. A folder in `hooks.paths` that does not exist is a problem, reported once in the status line. What a hook runs (`hookCommands`): its lines without the `#!` line, comments, blank lines and Husky's loading lines, 20 at most; Husky 4's runner shows its command from `package.json` `husky.hooks`. A hook that runs lint-staged shows its rules (`glob → commands`, `lintStagedRules`) from `package.json` `lint-staged`, `.lintstagedrc.json` or a JSON `.lintstagedrc`, else "rules in <file>". lefthook, the pre-commit framework and simple-git-hooks are named from their config files, not parsed. |
| FR-HOOK-3 | What runs when. pre-commit before Commit, Commit all, Commit and push and Amend. commit-msg next, with the message written to `<git dir>/COMMIT_EDITMSG` and passed as its argument (`.git/COMMIT_EDITMSG`); the file is read back afterwards as the message committed. pre-push before Push, Publish, Sync's push and Commit and push, with the remote's name and URL as arguments and on its input `refs/heads/<branch> <HEAD> refs/heads/<remote branch> <the upstream's commit, or zeros when publishing>` (remote and branch from `branch.<b>.remote` and `.merge`, else the upstream's name). A commit's order: checks; the hooks to run, read fresh (`planHooks`); the built-in commitlint check when no commit-msg hook runs; `git add -A` for Commit all; pre-commit; commit-msg; `git commit -F -`. An event's hooks run in folder order with the root as working folder, git's no-prompt environment (NFR-6) and up to 10 minutes (`HOOK_TIMEOUT`); the busy label reads "Running <event>…". The first that fails (non-zero exit, or cannot start) stops the action with "<event> failed: commit stopped." or "pre-push failed: push stopped." and nothing after it runs. Other events never run. |
| FR-HOOK-4 | Starting a hook (`hookLaunch`), as git starts it. macOS and Linux: only executable files run, checked for all in one `sh -c` call, each started directly so the system follows its `#!` line; one that is not executable is `blocked` with "Not executable: git would skip it". Windows (`session.machine` reads `Windows_NT`): a `.exe` starts directly; any other file starts with the program its `#!` line names, `sh` and `bash` from Git for Windows' `bin` (found from `git --exec-path`, `gitBinFrom`), others from the PATH (`#!/usr/bin/env node` → `node`); a file with no `#!` line is `blocked` with "No #! line: git can't start it". |
| FR-HOOK-5 | One-off skips: **Commit without hooks** (`commit-no-hooks`, commit ▾ menu, after Commit and push) and **Push without hooks** (`remote-push-no-hooks` beside Sync, `menu-push-no-hooks` in the `⋯` menu), each shown only while one of its hooks would run (`hooksWouldRun`; folders waiting for an answer count). They skip the hooks and the built-in commitlint check, as `--no-verify` does. |
| FR-HOOK-6 | Folders named by the repository's own sc-pane.json (`pathsFrom: 'repo'`) run only after a yes. The first commit or push that would run one stops before it changes anything (Sync before its pull, Commit and push before its commit) and the question card asks "Run the hooks in <folders>, which this repository's sc-pane.json names, when you commit and push from the pane?" with **Don't run** (`hooks-deny`) and **Run them** (`hooks-allow`); either answer runs the action again, with or without those folders. The answer is kept in `$.store` under `hooks-trust:<root>` with the folder list, so a changed list asks again. The Git hooks tab shows the same card while unanswered and **Ask again** (`hooks-trust-reset`) once answered. Folders named in the user's own file never ask. |
| FR-HOOK-7 | The Git hooks tab, as the Git hooks boards draw it: the top bar with ↻ (`hooks-refresh`); the state line (green "● Running from <folder> (<tool>)", `.husky` named for Husky 9; amber "● Asks to run hooks from <folders>"; dim "● Turned off in <file>"; amber "● Not set up in this clone") with a dim line under it saying what happens or what to do, and "Also set up: …" for other tools; the status line; the trust card; then the **RUN BY THE PANE**, **NOT RUN BY THE PANE** and **INACTIVE** sections, collapsible, with counts. A hook: its event and, on the right, its state ("✓ Passed 2m ago" green, "Failed 2m ago" amber, "Not run yet", "Off", "Skipped in sc-pane.json", "Waiting for your answer", "Not run: you said no", "Runs from the terminal only", "Inactive", or why it cannot start, amber); its file in mono; its commands; lint-staged's rules indented; and **▾ Output of the last run** (`hooks-output:<section>-<n>`), open after a failure and closed after a pass until toggled, holding the last 40 lines (colours stripped, lines redrawn with `\r` kept as they ended, NFR-2). No hooks found: "No git hooks found", where it looked, and a `hooks.paths` example. |

### 4.14 File diff

A mod cannot open Claude Code's own Changes view or point it at a file (OPEN-23), so the pane draws the diff itself, with the engine's `Code` element, which colours unified-diff hunks as Claude Code's own diffs are coloured.

| ID | Requirement |
|---|---|
| FR-DIFF-1 | Pressing a file row (`diff:staged:<path>` or `diff:changes:<path>`, list or tree view) shows that file's diff in place of everything under Source Control's top bar (`openDiff`): "Reading the diff…" at once, then the hunks. Opening puts away an open question, menu, form or branch search. The top bar keeps the tabs and ↻; the diff stays open while another tab shows, until **‹ Back**. |
| FR-DIFF-2 | What is read (`diffArgs`, all with `--no-color --no-ext-diff`, whatever the git config says): a staged row, `git diff --cached -- <path>` (the index against HEAD); an unstaged tracked row, `git diff -- <path>` (the working tree against the index); an untracked row, `git diff --no-index -- /dev/null <path>`, whose exit code 1 is the answer, not a failure. Drawn (`diffBody`): the hunks alone, from the first `@@` line, with `\r` dropped and other control characters made spaces (`codeSource`, NFR-2), in `Code format="diff"` with the path for the language. Cut at a line to 60,000 characters (`DIFF_VIEW_BUDGET`; the engine draws 100,000 a drawing) with every kept hunk's counts taken again from its lines, so a cut hunk, or output the engine cut short, still parses; then "Showing the first n lines: the rest is too long to draw here." No hunks: a note instead ("Binary file: there are no lines to compare.", "Only its mode changed, from 100644 to 100755.", "Renamed, with no change to its lines.", "No line changes to show."). A row with conflicts (`!`) reads nothing and says "This file has conflicts: resolve the markers in the file, then stage it." A failed read shows "Could not read the diff: <git's words>". A staged rename shows as an added file, since the view diffs the new path alone. |
| FR-DIFF-3 | The view (`DiffView`): **‹ Back** (`diff-back`, hotkey `b`) left; **‹** (`diff-prev`, `[`), "n of m" and **›** (`diff-next`, `]`) right, stepping through the changed files in the order the lists show them, staged first, the tree view's order in tree view (`diffOrder`); at either end the button is dimmed and says "This is the first changed file." or "This is the last changed file.". Then the file's row (`diff-file`: status letter, name, folder, `+a −r`), and under it what the diff compares ("Staged: the index against the last commit", "Not staged: the working tree against the index", "Untracked: every line is new", "Conflicts") with the side's actions: **− Unstage** (`diff-unstage`) for staged, **↺ Discard** or, untracked, **↺ Delete** (`diff-discard`) and **+ Stage** (`diff-stage`) otherwise. Then the status line and the question card, then the diff. Buttons are grey on desktop and bare on the terminal (NFR-14); hotkeys follow NFR-13. |
| FR-DIFF-4 | The actions are the rows' own (FR-CHG-2, FR-CHG-4); Discard and Delete ask in the question card first (BR-1). After each, and on every re-read (section 3.4), the view follows the file (`refreshDiff`, `diffSideNow`): still on its side, read again; staged or unstaged meanwhile, shown on its other side; no changes left (discarded, committed), the view closes and the lists show. A read that lands after the person stepped to another file is dropped (`editDiff`). |
| FR-DIFF-5 | The diff view never changes the repository by itself: reading runs `git diff` only, and the actions run only when pressed. |

## 5. User-visible text conventions

- UK English, sentence case, no emoji on buttons (✦ ↻ ↓ ↑ ▾ ▸ ⋯ − + ↺ ✕ ✓ ⤓ ├ ≡ ⇄ are text glyphs).
- Errors say what to do next ("resolve the files marked !, stage them, then commit").
- Confirmations name the object and the consequence ("Drop stash@{0} “wip login”? This cannot be undone.").

## 6. Non-functional requirements and engine constraints

| ID | Requirement | Reason |
|---|---|---|
| NFR-1 | Every `Select` has 1 to 64 options with unique values. Use `pickerOptions(all, limit)`. | More than 64 refuses the whole tree; this blanked the pane in a repo with 104 branches. |
| NFR-2 | Text from commits and stashes passes through `printable()`, which replaces control characters with spaces. A diff passes through `codeSource()`, which keeps tab and newline (the `Code` element's only control characters), drops a `\r` before a newline and makes the rest spaces. | A control character in a Button label refuses the whole tree. |
| NFR-3 | Buttons hold strings and `Text` children, or one card: a Box of Text (a file row's letter, name and folder, FR-DIFF-1) holding no other Button, no hover `display`, no absolute position. On desktop a Button is a native button that ignores child text styling and `mono`, so styled content goes outside Buttons or in a card. | Desktop rendering; the engine refuses a card holding anything else. |
| NFR-4 | Element keys are unique within a tree. Hover reveal uses a keyed `Box` with a child `display: 'none'`, `hover: { display: 'flex' }`, desktop only. | Engine hover model; the terminal reports no hover. |
| NFR-5 | Colours use theme keys (`success`, `warning`, `error`, `suggestion`) and `dimColor` so both themes work; the design's dark-only hex values map onto them. Fixed hex values only where no theme key fits: lane colours, the dark text on a filled ref label, SVG icons, translucent grounds (`TINT`, eight-digit hex) that only the desktop draws, and the floating menu's solid ground (`MENU_GROUND`), which has no theme key. | Light and dark themes. |
| NFR-6 | Git never prompts: `GIT_TERMINAL_PROMPT=0`, `GIT_MERGE_AUTOEDIT=no`, messages via `-F -` on stdin. | BR-3. |
| NFR-7 | Repository hook scripts run only through the Git hooks runner (`runPlanned`, FR-HOOK-3): inside a commit or push the person pressed, from the folder git uses, a folder the user's own sc-pane.json names, or one the person allowed (FR-HOOK-6). Never on a timer, a read, a draw or a tab switch; reading hooks runs none (its one `sh -c` call only tests which files are executable). | The engine runs git with hooks off and its docs forbid nothing more; hooks are scripts from the repository, so they run only where the person expects git to run them. Until 0.6.0 this rule forbade running hooks at all, calling it an engine rule; the engine's docs say only that git runs with hooks off. |
| NFR-8 | Readers tolerate state saved by older versions (section 3.3). | State outlives reloads. |
| NFR-9 | Functions the validator follows must be top-level declarations; `$` is passed only to top-level functions, never put in an object, a JSX prop or a spread. | `claude plugin validate` refuses otherwise. |
| NFR-10 | A state atom is read and written only in the file that declares it: all atoms live in `hooks/store.ts`, and other files call its functions. | The validator cannot follow an atom imported from another file and refuses the `read`/`update`. |
| NFR-11 | No variable or parameter other than the register argument is named `on`; handler bundles are named `actions`. | Precaution, not tested: the validator expects `on` only as `on("<event>", hook)`. |
| NFR-12 | Optional elements are chosen by surface, not by their presence in the table: no `Svg` on the terminal, no `Input` or `Select` on mobile (`toKit`). | The engine completes every table with stand-ins that draw nothing, so a presence check drew no ⎇ or ✓ on the terminal. |
| NFR-13 | Hotkeys go through `shortcut(kit, key)`: set everywhere but the desktop. Only Commit's `c` is set on every surface. | A desktop draws every hotkey as a key cap beside its button; the design shows one for Commit alone, and the caps beside ↻, ⋯, ✦ and Publish cluttered the pane. |
| NFR-14 | Secondary buttons (↻, ⋯, ▾, ✕, section actions, stash actions) take `plain={plainOnTerminal(kit)}`: the desktop's grey button, the bare label on the terminal. Tabs, menu items and a file's or folder's row actions (FR-CHG-2) stay `plain` everywhere. | A desktop draws `plain` as text with no fill; the design draws these as grey buttons, and on the terminal `[ ↻ ]` crowds a dense list. |

## 7. Testing and verification

Commands, from the repository root (needs Node 20+ and the `claude` CLI on the PATH; `npm install` once for TypeScript):

```bash
npm run typecheck   # tsc against the engine types in .claude-plugin/types/
npm run validate    # claude plugin validate . --strict: engine refusals and manifest checks
npm test            # claude plugin test .
```

`.claude-plugin/types/` is generated by Claude Code and git-ignored, so `typecheck` only works on a machine where Claude Code has generated it; CI runs `validate` and `test` only. If `claude` is not on the PATH (the desktop app keeps its own copy), run the commands with the full path to its `claude` executable.

Current tests (all pass, each loops over the desktop and terminal surfaces where it mounts a pane):

1. FR-GR-2 NFR-2 parseGraph keeps git lanes and reads each commit record (includes the control-character case)
2. FR-GR-3 layoutLanes gives a side branch its own lane and joins it back at the merge (lane glyphs, hollow HEAD, lanes carried under an open commit, subject cut)
3. FR-GR-5 graph rows label refs and ages the way the design reads them
4. FR-MSG-1 the message box reads back exactly what was typed
5. FR-CHG-7 the tree view nests folders that hold changes and lists root files last
6. FR-GR-1 to 9 the Graph tab walks the chosen refs and acts on a commit opened under its row after asking
7. FR-STA-1 FR-MENU-1 the ⋯ menu floats over the content on desktop and stashes, with or without new files, and a message (in the flow on the terminal and for a form; on desktop a set width and three rules between its four groups; on the terminal neither)
8. FR-STA-3 the Stashes section applies, pops, and drops only after confirming (two-line rows)
9. FR-BOP-1 to 6 branch commands: create from a base, rename, merge, and delete with a second ask when unmerged
10. FR-COM-5 amend and undo refuse a pushed commit and work on an unpushed one
11. FR-CHG-1 FR-CHG-2 FR-MSG-2 shows changes and commits a generated message (diverged state line and Sync hint, Generate on the COMMIT MESSAGE row, section collapse, status letter first, line counts, row actions bare and section actions grey, short ages, subject length past 72)
12. FR-PANE-1 FR-PANE-2 /sc-pane opens the pane on Source Control, /sc-pane-graph on Graph and /sc-pane-hooks on Git hooks
13. FR-COM-2 refuses to commit without a message
14. FR-CHG-4 discards only after the question card is confirmed
15. FR-REM-4 sync pulls first, then pushes what is still ahead (also the clean heading and row beside commits, Pull only / Push only beside Sync, Push from the ⋯ menu, and the status line's ✓ and grey ✕)
16. FR-CHG-5 FR-BR-4 a clean, synced tree shows the empty state, Fetch, Pull and Push, and dims commit (also Pull and Push dimmed at 0, the dimmed main button and grey ▾, NFR-13 hotkeys and NFR-14 button style per surface, and no `--numstat` read on a clean tree)
17. FR-BR-4 FR-REM-1 FR-READ-9 a branch with no upstream reads Not published, says where Publish pushes, and publishes
18. FR-COM-1 FR-COM-4 Enter in the message box commits, and the commit menu lists its four items and commits all
19. FR-CHG-7 the tree view groups changes by folder and stages a folder at once (view chosen in the ⋯ menu, folder actions bare)
20. FR-BR-3 NFR-1 with more branches than a picker holds, lists the recent ones and searches the rest
21. FR-BR-1 FR-BR-2 lists local and remote branches and switches between them
22. FR-CFG-1 parseConfig keeps the settings that pass and reports the rest
23. FR-CFG-2 settings apply in order: defaults, /config, your file, then the repository file
24. FR-CFG-3 templates drop empty placeholders with their brackets and lines (also the ticket, the parts asked for, and reading the answer)
25. FR-CFG-4 exclude patterns follow .gitignore rules for git and for untracked files
26. FR-MSG-6 FR-CFG-2 Generate fills the repository's template from the model's parts (user file's model and effort, repository's instructions, schema enums, the room for the summary, excluded content, the subject warning at `subjectMaxLength`)
27. FR-MSG-7 Generate refuses an answer outside the allowed types or not in the expected shape
28. FR-CFG-5 a broken file is reported once and Generate works as it does without one
29. FR-CFG-6 FR-MENU-1 Create config file writes the starter once
30. FR-CFG-6 Create config file is dimmed once the repository has the file
31. FR-HOOK-2 FR-HOOK-4 hook files are read and started the way git reads and starts them (commands, lint-staged rules, run output, macOS and Windows starts, the pre-push line)
32. FR-HOOK-1 the hooks section turns hooks off, skips events and names folders, keeping the file that set each
33. FR-HOOK-2 FR-PANE-2 the Git hooks tab lists what runs, what does not, and lint-staged rules (Husky 9; reading runs no hook)
34. FR-HOOK-3 FR-HOOK-7 Commit runs pre-commit, then commit-msg on the message file, and commits what it left; a failure stops it (Details, the output toggle)
35. FR-HOOK-1 FR-HOOK-5 hooks off keep the built-in commitlint check, skip leaves an event out, and Commit without hooks runs neither
36. FR-HOOK-3 FR-HOOK-5 Sync, Push and Publish run pre-push with the remote, its URL and the ref line; Push without hooks skips it
37. FR-HOOK-6 folders the repository's sc-pane.json names run only after a yes, asked once; your own file's never ask
38. FR-HOOK-2 FR-HOOK-4 the tab shows Husky not set up, a hook git would skip, and nothing found
39. FR-HOOK-4 on Windows hooks start through the program on their #! line, sh from Git for Windows
40. FR-DIFF-2 NFR-2 diffBody keeps the hunks alone, cuts them at a line and renumbers them, and says why there are none (also `diffArgs` per side)
41. FR-DIFF-3 Previous and Next follow the lists, and the view follows a file to its other side (`diffOrder`, `diffSideNow`)
42. FR-DIFF-1 FR-DIFF-4 a file opens its diff in place of the lists, steps through the files and follows a stage (the row as a card, the `Code` element's source, the untracked read, Delete after the question, ‹ Back)

Pure helpers are imported in tests from their modules (`hooks/helpers/lanes`, `parse`, `text`, `branches`, `tree`, `config`, `template`, `gitHooks`, `diff`), not from `register.tsx`.

Test pattern: `fakeGit(calls, statusText, { stashes, isPushed })` answers each git subcommand and records calls; `ran(calls, command)` returns the arguments of the commands the pane ran, minus the reads made on every refresh. Pane state persists between mounts within one test, so reset anything a test changes (for example the graph scope) before the next surface. Every engine test starts with `configFiles(on, files)`, which answers `env.get` (`HOME`), `fs.exists`, `fs.stat` and `fs.read` for the sc-pane.json files it is given and says no other file exists, so a developer's own `~/.claude/sc-pane.json` cannot change a result. The harness refuses a second hook on the same event, so a test does not hook `fs.exists` itself. `configFiles(on, files, { isWindows })` also answers `fs.list` and `session.machine`; its `files` stay live, so a test's own `fs.write` hook (`keepWrites`) adds to them. For hooks, `fakeGit`'s `Fake` takes `hooksPath`, `failing` (an event's hook fails with that output), `notExecutable` and `onHook` (a commit-msg hook changing the message file); any command that is not git counts as a hook run. The fake root `C:/repo` is relative off Windows and reaches hooks under the working directory; match paths by their end (`isPath`). The diff view's reads carry `--no-color`: `fakeGit` answers them with a hunk per file (`fileDiff`), and `--no-index` with exit code 1 and a `\r` in its output (`UNTRACKED_DIFF`).

Real-data replay: capture real `git` output from a large repository (100+ remote branches, merge-heavy history) into a scratch test that answers `process.run` with it (the test runner does not run real git), then call `ui.drawn()` on both surfaces, in both views and both tabs, with a menu and a commit open. This found the 64-option and control-character refusals, which the fake data missed. Read captured files as UTF-8; Latin-1 turns non-ASCII names into control characters.

## 8. Known limitations and open questions

| ID | Item | Status |
|---|---|---|
| OPEN-1 | `Svg` elements did not draw in the desktop Graph pane (rows showed no space reserved). Cause unknown; one suspect is the empty `alt`. Lanes moved to text (FR-GR-4). Since 0.2.0 the design's icons (branch, check, file, folder) are `Svg` with a non-empty `alt` on desktop: check they show; if they do, SVG lanes with the design's rounded elbows may be recoverable. | Needs live check |
| OPEN-2 | Lane alignment relies on `Box width={2}` being honoured on desktop, and lane lines join only where a row is one text line tall: a native Button (the subject, the open commit's actions) may make a desktop row taller and leave gaps. Not yet confirmed live. | Needs live check |
| OPEN-3 | The message box was single-line and a generated body read-only. | Resolved in 0.2.0: `Input rows={3}` (FR-MSG-1) |
| OPEN-4 | Branch Selects in forms and the graph list only the 63 most recent branches; only the main branch picker has search. | Known |
| OPEN-5 | Esc does not close the `⋯` menu (Esc belongs to the pane frame); use `⋯` or Close. | Known |
| OPEN-6 | No abort for a merge, cherry-pick or revert that stopped on conflicts. | Not built |
| OPEN-7 | Repository hooks other than commit-msg (pre-commit, pre-push) never ran from the pane. | Resolved in 0.6.0: the pane runs pre-commit, commit-msg and pre-push itself (section 4.13) |
| OPEN-8 | The 5 s refresh runs several git commands, plus up to two `--numstat` reads while there are tracked changes (FR-READ-3); on very large repositories this may need throttling. | Not measured |
| OPEN-9 | The design's dropdowns (`⋯`, commit ▾, ⋯ beside Sync) overlay the content. Since 0.4.4 the `⋯` menu does on desktop (FR-MENU-1); seen live on 8 December 2026 in the dark theme, where it covers the sections under it and lands under `⋯`. The engine's types only promise that a floating Box is painted over what comes before it, which is why the card is the last child. Its ground is fixed: no theme key names the pane's background, so in the light theme the menu's native text may not read on it (not yet checked). The commit ▾ and Sync ⋯ cards stay in the flow: the change list comes after them, and the card would have to be placed against a Box whose height on desktop is unknown. | Light theme unchecked |
| OPEN-10 | The design pins the status line to the pane's bottom; the engine scrolls the whole pane, so it sits under the commit button where it stays in view (FR-PANE-5). | Engine limit |
| OPEN-11 | Desktop Buttons are native: the design's accent-filled commit and Sync buttons, outlined Fetch, Pull and Push, icons inside buttons and amber confirm button are drawn as the desktop's own primary and plain buttons with text glyphs. The design's dividers between areas are single-side borders, which a Box cannot draw; the areas are set apart by spacing (`gap="lg"`). Translucent grounds (`TINT`) and `borderStyle="round"` cards need a live check on desktop. | Needs live check |
| OPEN-12 | The engine's Input draws a submit button beside the field (`submitLabel`, "submit" when left out), so a button sits beside the message box that the design does not have; it can only be renamed. It read "commit" until 0.4.3 and looked like a second Commit button; it now reads **↵**. The boards of 7 December 2026 draw that button under the field; the engine draws it beside the field, so the pane cannot follow them there. The engine's types say it is "drawn beside the field while it has focus", but on desktop it shows with the field unfocused too (seen 7 December 2026), so a button of the plugin's own under the field would always sit beside a second one. Generate sits on the COMMIT MESSAGE row, as the boards draw it. Enter commits, where the older canvas used Ctrl+Enter: the Input reports no modifiers. | Engine limit |
| OPEN-13 | The design swaps a row's line counts for its actions on hover. A hover can reveal a Box but not hide one, and covering the counts would need the pane's background colour, which has no theme key; so the actions appear beside the counts. | Engine limit |
| OPEN-14 | The design stretches the branch picker and the commit button to the pane's width and sets Fetch, Pull and Push in three equal columns. Native buttons and Selects keep their own width, so they sit at the left. Whether a stretched Box can widen them is unverified. | Needs live check |
| OPEN-15 | The commit menu board also shows **Save message as draft**. It is not built: the box saves the message as it is typed and keeps it across reloads (FR-MSG-1, section 3.3), so the item would do nothing. The board should drop it. | Design to change |
| OPEN-16 | A menu command's hover is the app's own, as wide as its label; the design lights the whole row. Tried in 0.4.5: padding each label with no-break spaces past its row, cut at the row's edge. The app cut every padded label with an ellipsis, so an … showed after each command (seen 8 December 2026); dropped in 0.4.6. A Box hover tint on the row would light the row while only the label presses. | Engine limit |
| OPEN-17 | `sc-pane.json` configuration file: a repository file (`<root>/.claude/sc-pane.json`) and a user file (`~/.claude/sc-pane.json`, or under `CLAUDE_CONFIG_DIR`), applied in order over the built-in defaults and the `userConfig` options, the repository file last. Covers the model and its effort, extra instructions, diff exclusions, commit message templates and presets that the plugin fills from the model's parts (structured output), allowed types and scopes, the ticket taken from the branch name, sign-off, protected branches, branch prefixes and pattern, and pane and graph preferences. A broken file or value is reported and ignored, never blanking the pane (BR-5). Built in 0.5.0 for `generate` and `message` (section 4.12), and in 0.6.0 for `hooks` (section 4.13). Still planned: `commit` (sign-off), `branches` (protected, prefixes, pattern), `pane` (open on start, view, refresh interval, auto-fetch) and `graph` (page size, scope), designed in `docs/configuration.md`. When one is built: add its keys to `parseConfig` and the schema, FR rows and tests, and drop its "planned" mark in the doc. The schema's URL serves from the repository's `main` branch, so editors only find it once this change is pushed there. | Partly built |
| OPEN-19 | Hooks run only around the pane's commits and pushes. Merge (git runs `pre-merge-commit` and `commit-msg`), cherry-pick, revert and the Graph tab's actions create commits without them; `post-checkout`, `post-merge` and `pre-rebase` do not run around branch switches and pulls; there is no Run button per hook; lefthook and the pre-commit framework are named, not parsed. Planned in `TODO.md`. | Not built |
| OPEN-20 | The Git hooks runner is checked only by tests with a fake git. To check live: Husky 9 with lint-staged in a real repository on macOS and on Windows; Git for Windows' `sh.exe` path from `git --exec-path` and the `#!` rule (written from memory of git's and Git for Windows' source, not verified); the engine allowing `fs.write` to `.git/COMMIT_EDITMSG`; `git config --local` returning the repository's `core.hooksPath` while the engine keeps hooks off; a long pre-push within `$.process.run`'s 10 minutes and 4 MiB of output. | Needs live check |
| OPEN-21 | A hook that fails after Commit all has staged everything leaves the files staged; `git commit -a` would not, as it stages into a temporary index. | Known |
| OPEN-22 | The diff view is checked only by tests. To check live: how the desktop draws `Code format="diff"` in a 360 px pane (gutter, colours, wrapping of long lines) and on the terminal; whether 60,000 characters keep the pane responsive; the file row as a plain card Button on desktop (no chrome, the name still cut with "…", the row's hover tint and actions intact) and its one-column bar on the terminal. | Needs live check |
| OPEN-23 | A mod cannot open Claude Code's own diff (the desktop app's Changes view, "Uncommitted changes") or its file view, let alone at one file: `$.ui.open` opens only the mod's own panes, no render site or Button `action` names those views, and a desktop `Link` opens only `https:` and `http://localhost` addresses. The pane draws the diff itself (section 4.14). | Engine limit |
| OPEN-24 | Neither canvas has a board for the diff view; its layout follows the Graph tab's open commit and the Source Control rows. | Design to add |
| OPEN-18 | Publish passes its remote to `git push -u` explicitly (origin, else the first remote; FR-REM-1, FR-READ-9), which overrides `branch.<name>.pushRemote` and `remote.pushDefault` in the user's git config. It should use those first, and offer a remote picker when there are two or more remotes and neither is set. | Not built |
