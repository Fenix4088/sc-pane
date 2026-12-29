# Configuring sc-pane with `sc-pane.json`

> **Status.** The `generate`, `message`, `hooks`, `checkpoints`, `conflicts` and `pullRequests` sections work now. The `commit`, `branches`, `pane` and `graph` sections are planned: until they are built, the plugin reports them as "not supported in this version yet" and ignores them. Tracked as OPEN-17 in the [specification](../.claude/REQUIREMENTS.md).

`sc-pane.json` sets how sc-pane writes commit messages, which of the repository's git hooks it runs, whether it saves a checkpoint before each prompt, how Claude resolves conflicts, which of your own servers the Pull requests tab can read, and how the pane behaves. Every setting is optional. With no file, or an empty one, the plugin works as it does without it.

## Where the files go

| File | Holds | Commit it? |
|---|---|---|
| `<repository>/.claude/sc-pane.json` | The team's conventions for one repository | Yes |
| `~/.claude/sc-pane.json` | Your own defaults for every repository | No |

`<repository>` is the top folder of the git repository, the one `git rev-parse --show-toplevel` prints. The user file sits in your Claude Code configuration folder: `~/.claude` on macOS and Linux, `%USERPROFILE%\.claude` on Windows, or the folder `CLAUDE_CONFIG_DIR` names if you set it.

### Which value wins

Settings are applied in this order, each overriding the one before:

1. the plugin's built-in defaults;
2. the options in `/config` (**Commit message model** and **Generate a message body**);
3. the user file;
4. the repository file.

Objects merge key by key, so a repository file that sets only `message.types` keeps your `generate.model`. Any other value (text, number, list) replaces the earlier one whole: a repository's `types` list replaces yours rather than adding to it.

Leave `generate.model` out of a repository file unless the whole team should use that model. Model cost, and which models an organisation allows, differ from person to person.

### When changes apply

The plugin checks the files when a session starts, every 5 seconds while the pane is open, before it saves a checkpoint for a prompt, after each Claude turn, when you press Refresh and when you press Generate. It reads a file again only when it has changed, so an edit applies within seconds and needs no reload. Once built, `pane.openOnStart`, `pane.refreshSeconds` and `pane.autoFetchMinutes` will apply from the next session.

### Mistakes in the file

A broken file never stops the pane from working.

- If the file is not valid JSON, the plugin ignores the whole file and says so in the status line, naming the file and quoting the parser's error.
- If a value has the wrong type or is not one of the allowed values, that one setting is ignored and reported. The rest of the file still applies.
- A key the plugin does not know is reported too, so a misspelt key does not go unnoticed.

Each problem is reported once after the file changes, not on every action.

## Starting a file

The plugin ships a JSON Schema for the sections that work now. Point `$schema` at it, and VS Code (or any editor that reads JSON Schema) completes keys, lists the allowed values and flags mistakes as you type. The plugin itself ignores `$schema`.

```json
{
  "$schema": "https://raw.githubusercontent.com/Fenix4088/sc-pane/main/schema/sc-pane.schema.json"
}
```

`⋯` → **Create config file** writes `<repository>/.claude/sc-pane.json` with `$schema` and empty `generate` and `message` sections, ready for autocomplete. It does nothing if the file already exists. The starter file holds no values on purpose: a default written into the repository file would override every teammate's own choice.

## Examples

A team repository that uses Conventional Commits with fixed scopes and has Jira keys in its branch names:

```json
{
  "$schema": "https://raw.githubusercontent.com/Fenix4088/sc-pane/main/schema/sc-pane.schema.json",
  "generate": {
    "exclude": ["package-lock.json", "dist/**"]
  },
  "message": {
    "preset": "conventional",
    "scopes": ["ui", "git", "graph"],
    "body": ["{details}", "", "Refs: {ticket}"],
    "ticket": { "fromBranch": "[A-Z][A-Z0-9]+-\\d+" }
  }
}
```

On the branch `feature/SC-142-tree-view`, **Generate** could then write:

```text
feat(ui): show changes as a folder tree

Group changed files under the folders that hold them, and let a whole
folder be staged at once.

Refs: SC-142
```

A personal file that uses a stronger model and asks for UK English:

```json
{
  "generate": {
    "model": "sonnet",
    "effort": "medium",
    "instructions": "Write in UK English."
  }
}
```

## Settings

### `generate`: how the model is asked

| Key | Type | Default | What it does |
|---|---|---|---|
| `model` | text | `haiku`, or the `/config` choice | The model that writes the message: an alias (`haiku`, `sonnet`, `opus`) or a full model id. If your organisation does not allow the model, Generate fails and gives the reason. |
| `effort` | `low`, `medium`, `high`, `xhigh`, `max` | `low` | How much the model thinks before it answers. Higher levels write better messages for large, mixed changes, but take longer and cost more. |
| `instructions` | text | none | Added to the end of the plugin's own instructions to the model, for example "Write in UK English" or "Mention database migrations in the body". It adds to those instructions and cannot replace them. |
| `exclude` | list of patterns | none | Files whose content is kept out of the diff sent to the model. They still appear by name in the change summary, so the message can mention them. Patterns follow `.gitignore` rules: `package-lock.json` matches that name in any folder, and `dist/**` matches everything under the top-level `dist` folder. Use it for lock files, build output and anything you do not want sent. The Conflicts tab leaves these files to you too. |

### `message`: the shape of the message

With no `preset` and no `subject`, the plugin works as it does today: the model writes the whole message, following your last 15 commit subjects and the repository's commitlint config. Setting either key switches to templates. The model then supplies the parts, and the plugin puts them into the template, so the format always holds.

| Key | Type | Default | What it does |
|---|---|---|---|
| `preset` | `conventional`, `jira`, `plain` | none | A ready-made format (see [Presets](#presets)). Any other `message` key you set overrides the preset's value. |
| `subject` | text | from the preset | The template for the first line, for example `{type}({scope}): {summary}`. It must hold `{summary}`, and cannot use `{details}`, which spans lines. |
| `body` | list of lines, or `false` | `["{details}"]` | The template for the body, one entry per line. `false` writes the subject alone, as turning off **Generate a message body** in `/config` does. |
| `types` | list of text | from the preset, else any | The types the model may choose for `{type}`. |
| `scopes` | list of text | any | The scopes the model may choose for `{scope}`. Without a list, the model names the area the change touches or leaves the scope out. |
| `subjectMaxLength` | whole number, 20 to 200 | 72 | The subject length the model is asked to keep within, and the point where the amber "Subject n/72" warning appears under the message box. |
| `ticket.fromBranch` | regular expression | none | Finds the ticket for `{ticket}` in the branch name. The plugin uses the whole match, or the first bracketed group if the expression has one. Backslashes are doubled in JSON: `"[A-Z][A-Z0-9]+-\\d+"`. |

#### Placeholders

| Placeholder | Filled by | Holds |
|---|---|---|
| `{type}` | the model | One of `types`, such as `feat` or `fix` |
| `{scope}` | the model | One of `scopes`, or nothing |
| `{summary}` | the model | What the change does, in the imperative ("add", not "added") |
| `{details}` | the model | What changed and why, wrapped at 72 characters; nothing for a trivial change |
| `{ticket}` | the branch name, through `ticket.fromBranch` | The ticket key, or nothing |
| `{branch}` | git | The current branch name |

The model never writes `{ticket}` or `{branch}`. Both come from git, so they are always exact. If the model answers with a type or scope outside its list, the plugin refuses the answer and says so instead of putting it in the message box. A placeholder the plugin does not know, such as `{author}`, is reported as a mistake, and that template is not used.

An empty placeholder takes its surroundings with it:

- In the subject, brackets `( )` or `[ ]` directly around an empty placeholder go with it, and any doubled space closes up. `{type}({scope}): {summary}` becomes `fix: handle an empty stash list` when there is no scope, and `[{ticket}] {summary}` becomes the summary alone on a branch with no ticket.
- In the body, a line whose placeholders are all empty is dropped, and blank lines never repeat or trail. With `["{details}", "", "Refs: {ticket}"]`, a trivial change on a branch with no ticket gets no body at all.

#### Presets

| Preset | `subject` | `body` | `types` | `ticket.fromBranch` |
|---|---|---|---|---|
| `conventional` | `{type}({scope}): {summary}` | `["{details}"]` | `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test` | none |
| `jira` | `{ticket} {summary}` | `["{details}"]` | not used | `[A-Z][A-Z0-9]+-\d+` |
| `plain` | `{summary}` | `["{details}"]` | not used | none |

The `conventional` types are the ones commitlint's `config-conventional` allows.

#### With commitlint

If the repository has a commitlint config, the plugin still sends it to the model, and still checks every commit against it before committing when `@commitlint/cli` is installed. When the repository has a commit-msg hook that the pane runs (see `hooks`), that hook does the check instead, so commitlint does not run twice. A template that disagrees with commitlint produces messages commitlint refuses, so keep `types`, `scopes` and `subjectMaxLength` in line with its rules.

### `hooks`: the repository's git hooks

Claude Code runs git with the repository's hooks turned off, so the pane runs them itself when you commit and push from it:

- **pre-commit** before **Commit**, **Commit all**, **Commit and push** and **Amend**;
- **commit-msg** after it, with the message, which the hook may change;
- **pre-push** before **Push**, **Publish**, **Sync** and **Commit and push**.

A hook that fails stops the action. The status line says which one failed, and **Details** opens the **Git hooks** tab, which keeps the last lines each hook printed. Other hooks (post-merge, post-checkout and the rest) run only when you use git in a terminal.

The pane runs the hooks git itself would run: those in the folder `core.hooksPath` names (Husky sets it when you run `npm install`), or else in `.git/hooks`. Hooks in a folder git does not use, such as `.husky` in a fresh clone before `npm install`, are listed on the Git hooks tab as inactive and never run. A hook starts the way git starts it: on macOS and Linux the file must be executable; on Windows the pane starts it with the program on its `#!` line, using Git for Windows' own `sh` and `bash`.

| Key | Type | Default | What it does |
|---|---|---|---|
| `enabled` | true or false | `true` | With `false`, commits and pushes from the pane skip the hooks. The built-in commitlint check still runs. |
| `skip` | list of `pre-commit`, `commit-msg`, `pre-push` | none | Hooks the pane leaves out, for example a pre-push that runs a long test suite. |
| `paths` | list of folders | none | Folders to take hooks from instead of the one git uses, relative to the repository's top folder. A hook found in two of them runs from both, in the order listed, and both must pass. |

```json
{
  "hooks": {
    "skip": ["pre-push"]
  }
}
```

For one commit or push, **Commit without hooks** in the commit ▾ menu and **Push without hooks** beside Sync or in the `⋯` menu skip the hooks and the built-in commitlint check, as `git commit --no-verify` does. They show only while a hook would run.

A repository's own file can name hook folders with `paths`. Those are scripts someone else chose, so the pane asks once per repository, at the first commit or push that would run them, and remembers your answer for that list of folders. If the list changes, it asks again. **Ask again** on the Git hooks tab clears the answer. Folders named in your own file run without asking.

### `checkpoints`: snapshots of your files

The pane saves your files before each prompt, so you can go back when Claude breaks something. [Checkpoints](features.md#checkpoints) says what is saved and what Restore does.

| Key | Type | Default | What it does |
|---|---|---|---|
| `auto` | true or false | `true` | With `false`, prompts save no checkpoint. The ones you save yourself still work. |
| `keep` | whole number, 1 to 200 | `20` | How many of the automatic checkpoints stay; older ones go after each save. The ones you save yourself stay until you delete them. |

```json
{
  "checkpoints": {
    "auto": false
  }
}
```

A repository's file wins over yours here too. In a very large repository a save can take a few seconds; if it takes more than 10, the prompt goes on without one and the tab says so.

### `conflicts`: having Claude resolve them

**Resolve all conflicts** on the [Conflicts tab](features.md#conflicts) sends the files with conflicts to Claude.

| Key | Type | Default | What it does |
|---|---|---|---|
| `model` | text | `opus` | The model that resolves them: an alias (`haiku`, `sonnet`, `opus`) or a full model id. The `/config` choice is for commit messages only. |
| `effort` | `low`, `medium`, `high`, `xhigh`, `max` | `high` | How much the model thinks before it answers. Lower levels are faster and cheaper, and more likely to miss what a change was for. |
| `instructions` | text | none | Told to Claude every time, besides what you type in the tab. |

```json
{
  "conflicts": {
    "instructions": "Keep both changelog entries. Never drop a translation."
  }
}
```

Files that `generate.exclude` names are not sent; the tab leaves them to you.

### `pullRequests`: servers of your own

The Pull requests tab recognises github.com, Azure DevOps (`dev.azure.com`, `visualstudio.com`), gitlab.com and bitbucket.org from the remote's address. A GitHub Enterprise or GitLab server that your organisation runs needs naming here. [Pull requests tab](pull-requests.md) explains how to sign in to each host.

A nickname from your SSH settings needs no entry: for `git@github-work:team/app.git` the tab asks `ssh -G github-work` which server it stands for. If that server is your organisation's own, name the server here, not the nickname.

| Key | Type | Default | What it does |
|---|---|---|---|
| `hosts` | object: server name to `github` or `gitlab` | none | What runs on each server. The name is the one in the remote's address: `git.example.ie` for `git@git.example.ie:team/portal.git`, or the server an SSH nickname stands for. |

```json
{
  "pullRequests": {
    "hosts": { "git.example.ie": "gitlab" }
  }
}
```

This section works in your own file only (`~/.claude/sc-pane.json`). In a repository's file it is reported and ignored: `gh` and `glab` can send a token you keep in an environment variable to the server they are pointed at, so a repository you cloned must not be able to choose that server.

Bitbucket Data Center and Azure DevOps Server are not supported.

### `commit` (planned)

| Key | Type | Default | What it does |
|---|---|---|---|
| `signoff` | true or false | `false` | Adds a `Signed-off-by:` line with your git name and email (`git commit -s`) to every commit and amend made from the pane, for projects that require one. |

### `branches` (planned)

| Key | Type | Default | What it does |
|---|---|---|---|
| `protected` | list of patterns | none | Branches that should not take commits or pushes directly. On one of them, Commit, Commit and push, Push and Sync ask first in the question card. `*` matches any characters, `/` included, so `release/*` covers `release/2.0/hotfix`. |
| `prefixes` | list of text | none | Adds a prefix picker to **New branch…** and **New branch from…**, so names start the team's way (`feature/`, `fix/`). The first prefix is preselected, and "no prefix" is offered too. |
| `pattern` | regular expression | none | A rule every new or renamed branch name must match, checked after git's own name check. A refusal shows the pattern. Applies to New branch, New branch from, Rename, and Branch here on the Graph tab. |

### `pane` (planned)

| Key | Type | Default | What it does |
|---|---|---|---|
| `openOnStart` | true or false | `true` | Whether the pane opens by itself when a session starts in a git repository. `/sc-pane` opens it either way. |
| `view` | `list`, `tree` | `list` | The view the change list starts in. **View as tree** and **View as list** in the `⋯` menu still switch it. |
| `refreshSeconds` | number, 2 or more | 5 | How often the open pane re-reads the repository. Raise it on very large repositories where each read is slow. |
| `autoFetchMinutes` | number | 0 (off) | Fetches in the background every so many minutes while the pane is open and no action is running, so the incoming count stays current. It runs what **Fetch** runs. A failed background fetch is reported once, not on every attempt. |

### `graph` (planned)

| Key | Type | Default | What it does |
|---|---|---|---|
| `pageSize` | number, 10 to 500 | 50 | How many commits the Graph tab loads at first and with each **Load more**. |
| `scope` | `default`, `all` | `default` | The history the Graph tab opens on. `default` is the current branch, its upstream and the default branch; `all` is every local and remote branch. The scope picker still changes it. |

## Not in this file

- **Which remote to push to.** Push goes where git sends it: the branch's push remote, then `remote.pushDefault`, then its upstream. To publish new branches to a remote other than `origin`, run `git config remote.pushDefault <remote>`. That setting belongs to each clone, which suits it, because remote names differ between clones. Publish does not honour `remote.pushDefault` yet (OPEN-18).
- **Commit signing.** Signing with GPG can stop to ask for a passphrase, and the pane never lets git wait for input.
- **Custom commands.** The plugin runs no commands of its own from configuration. `hooks.paths` only points it at hook folders, and their hooks run as git would run them.
- **Replacing the prompt.** `generate.instructions` adds to the plugin's instructions and cannot replace them, because the plugin relies on the shape of the model's answer.
