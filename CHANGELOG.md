# Changelog

Versions follow [semantic versioning](https://semver.org). Bump `version` in `.claude-plugin/plugin.json` for every release: users only receive an update when it changes.

## Unreleased

- The pane's icons come from [Lucide](https://lucide.dev/icons/) on desktop: refresh, sync, publish, fetch, pull, push, generate, stage, unstage, discard, back, previous and next, the menus and the closed sections. Discarding an untracked file shows a bin, because it deletes the file. The terminal and VS Code's buttons keep their text symbols. Buttons with an icon and no word show the icon alone, white on the dark theme and dark on the light one, with a small motion under the pointer (none if your system asks for less motion), and have names a screen reader reads ("Refresh", "Stage all").
- On desktop a file's row, a commit's row in the Graph and a Harness row light as one under the pointer, and a press anywhere on a row, but on its actions, opens it. An open commit has rounded corners, as an open Harness row does. The current tab has the same rounded shape as a tab under the pointer.
- New **Harness** tab: what Claude Code loads for the session, in closed sections you open: instructions (CLAUDE.md, rules, auto memory), skills, commands, agents, Claude Code hooks, plugins and MCP servers. Each row says where it comes from (project, user, your claude.ai account, a plugin) and what it costs in tokens. A line at the top sums it up and warns about skills on disk that aren't loaded, skills past the listing budget and MCP servers that failed. Files Claude Code doesn't read, such as a skill only in `.agents/skills` or an `AGENTS.md` nothing imports, show as **Not loaded** with the reason. Press a row to see its description and path, with **View file** to read it in the pane and **Copy path** beside the path (icons on desktop), and for a skill in `.agents/skills`, **Link into .claude/skills**. The tab works outside a git repository. Hooks that plugins add, and where a plugin's files are, aren't available to a plugin, and the tab says so.
- The pane's tabs wrap onto a second line when they don't fit its width.
- Press a file in Source Control to see its diff in the pane, drawn by Claude Code's own diff highlighter: what is staged for a staged file, what is not for an unstaged one, and every line of an untracked one. **‹ Back** returns to the lists, **‹** and **›** step through the changed files, and **Stage**, **Unstage**, **Discard** or **Delete** act on the file; a staged or unstaged file stays open on its other side. Very long diffs show their first lines. A plugin cannot open Claude Code's own Changes view, so the diff draws in the pane.
- Git hooks run from the pane. Claude Code runs git with repository hooks off, so until now Husky, lint-staged and other hooks were skipped when you committed or pushed from the pane. Now pre-commit and commit-msg run before **Commit**, **Commit all**, **Commit and push** and **Amend**, and pre-push before **Push**, **Publish** and **Sync**, from the folder git itself uses. A hook that fails stops the action; the status line says which, and **Details** shows its output. A commit-msg hook replaces the built-in commitlint check, so commitlint does not run twice.
- New **Git hooks** tab, and `/sc-pane-hooks` to open it: each hook with its file, what it runs (lint-staged's rules too) and how its last run went; hooks git does not use yet, such as `.husky` before `npm install`, marked inactive; hooks the pane does not run, listed as such.
- `sc-pane.json` takes a `hooks` section: `enabled: false` turns hooks off, `skip` leaves out single hooks, `paths` names the folders to take hooks from. Folders that a repository's own file names run only after you say yes once.
- **Commit without hooks** (commit ▾ menu) and **Push without hooks** (beside Sync and in the ⋯ menu) skip the hooks and the commitlint check for one action.
- New `sc-pane.json` configuration file, in the repository (`.claude/sc-pane.json`) and in your Claude Code folder (`~/.claude/sc-pane.json`). It sets the model and effort ✦ Generate uses, extra instructions, files whose content stays out of the prompt, and the message format: a template or a preset (`conventional`, `jira`, `plain`), allowed types and scopes, the subject length, and a ticket key taken from the branch name. With a template, the plugin fills it from the parts the model returns, so the format always holds. Mistakes in the file show in the status line and never stop the pane. **⋯ → Create config file** writes a starter file; a JSON Schema gives editors autocomplete. See [docs/configuration.md](docs/configuration.md).
- ↻ on Source Control also re-reads the sc-pane.json files.
- On desktop the ⋯ menu draws a rule between its groups.
- On desktop the ⋯ menu floats over the pane instead of pushing the branch and commit areas down. Its forms, the commit ▾ menu, the ⋯ beside Sync and every menu on the terminal still open in place.
- The message box's own button (drawn by Claude Code beside every text field) reads ↵ instead of "commit", so it no longer looks like a second Commit button.
- The message box is six rows tall, twice its earlier height.
- ✦ Generate moved up beside the COMMIT MESSAGE label; the line under the message box shows only while Generate runs or the subject is too long.
- Source Control matches the updated canvas (six boards). Secondary buttons (↻, ⋯, ▾, ✕, section actions) are grey buttons on desktop; a file's or folder's own ↺, + and − are bare icons. The state line under the branch is coloured as a whole ("● Up to date with", "● Diverged from") with the upstream dimmed; Pull 0 and Push 0 draw dimmed.
- A branch with no upstream shows **↑ Publish** alone, with a line saying where it pushes ("Publish pushes feature/x to origin and tracks it from now on.").
- The commit button stays the main button on a clean tree, dimmed; ▾ is grey. The commit menu is one list: Commit all n changes, Commit and push, Amend last commit, Undo last commit. Commit staged and Commit & sync are gone.
- Section titles read as plain headings while open and **▸ STAGED** once collapsed. The clean tree puts the tick beside "Working tree clean". Outgoing arrows are dimmed and commit ages short ("12m ago"); stashes take two lines. Results show a green ✓ with the message dimmed; the discard question is in the text colour and says it cannot be undone.
- Source Control follows the **Source Control Panel Redesign** canvas. The branch picker has its own row, with the sync state under it ("Up to date with origin/…", "Diverged from", "Not published"), then **Fetch / Pull / Push**, or **Sync ↓n ↑m** with fetch and ⋯ (Pull only, Push only) and a line saying what Sync will do.
- The message box has a **COMMIT MESSAGE** label, the placeholder "Describe your changes" and a **✦ Generate** button under it; the subject length shows only once it passes 72. The commit button reads **Commit n staged** or **Commit all n changes**, with ▾ beside it, and turns into a plain dimmed **Commit all** on a clean tree.
- File rows lead with the status letter and end with **+a −r** line counts again (read only while there are tracked changes). A clean tree shows a tick, "Working tree clean" and a short note; beside incoming or outgoing commits, a single row. Incoming and outgoing commits take two lines.
- List or tree view moved into the ⋯ menu. On desktop only Commit keeps its hotkey cap; the terminal keeps every hotkey.
- Redesign to the `sc-pane redesign` canvas. One pane with **Source Control** and **Graph** tabs replaces the two panes; `/sc-pane-graph` opens the Graph tab.
- Source Control: branch row with the sync state beside the picker (Up to date and fetch, Sync ↓n ↑m, or Publish); a three-line message box where Enter commits, with a subject counter and ✦ under it; **✓ Commit staged (n)** / **✓ Commit all (n)** with a ▾ commit menu (Commit staged, Commit all, Commit & push, Commit & sync, Amend, Undo); one question card above the list for every confirmation; a ✕ on the status line.
- Changes can be shown as a folder tree, with whole folders staged or unstaged at once. File rows show the folder and the status letter; line counts are gone, and the two `--numstat` reads per refresh with them.
- The `⋯` menu is one dropdown: Pull, Push, Fetch, Pull (rebase), Fetch (prune); the stash commands; and Branches… for the branch commands.
- Graph: rows show ref labels (`main ⇄ origin`, the checked-out branch filled), the subject and a short age; the checked-out commit is hollow; a commit opens under its row with the lanes carried on beside it, its full message, files, Copy, and Check out, Branch here…, Cherry-pick and Revert.
- Fix: on the terminal the branch ⎇ and the in-sync ✓ now draw (the engine's empty stand-ins for missing elements hid the text fallbacks).
- Internal: `hooks/register.tsx` split into modules (constants, types, store, git, helpers, actions, and one container plus components per pane). No change in behaviour.

## 0.1.0

First public version.

- Commands: `/sc-pane` for the Source Control pane and `/sc-pane-graph` for the Graph pane.
- Source Control pane: changes with line counts, stage, unstage and discard, commit, commit and push, commit and sync, amend and undo.
- Commit messages generated by Claude from the diff, following the repository's recent subjects and commitlint config.
- Fetch, pull, push, publish and sync, with incoming and outgoing commits.
- Branch switching with search, and create, create from, rename, delete and merge.
- Stash, stash with untracked files, stash staged, and apply, pop and drop.
- Graph pane with branch lanes and commit actions: create branch, cherry-pick, revert, checkout and copy hash.
- Commitlint check before committing when the repository has `@commitlint/cli`.
