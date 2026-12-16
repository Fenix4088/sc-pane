# Configuring sc-pane with `sc-pane.json`

> **Status.** The `generate` and `message` sections work now. The `commit`, `branches`, `pane` and `graph` sections are planned: until they are built, the plugin reports them as "not supported in this version yet" and ignores them. Tracked as OPEN-17 in the [specification](../.claude/REQUIREMENTS.md).

`sc-pane.json` sets how sc-pane writes commit messages and how the pane behaves. Every setting is optional. With no file, or an empty one, the plugin works as it does without it.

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

The plugin checks the files when a session starts, every 5 seconds while the pane is open, after each Claude turn, when you press ↻ and when you press ✦ Generate. It reads a file again only when it has changed, so an edit applies within seconds and needs no reload. Once built, `pane.openOnStart`, `pane.refreshSeconds` and `pane.autoFetchMinutes` will apply from the next session.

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

On the branch `feature/SC-142-tree-view`, **✦ Generate** could then write:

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
| `exclude` | list of patterns | none | Files whose content is kept out of the diff sent to the model. They still appear by name in the change summary, so the message can mention them. Patterns follow `.gitignore` rules: `package-lock.json` matches that name in any folder, and `dist/**` matches everything under the top-level `dist` folder. Use it for lock files, build output and anything you do not want sent. |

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

If the repository has a commitlint config, the plugin still sends it to the model, and still checks every commit against it before committing when `@commitlint/cli` is installed. A template that disagrees with commitlint produces messages commitlint refuses, so keep `types`, `scopes` and `subjectMaxLength` in line with its rules.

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
- **Scripts and hooks.** The plugin runs no repository hooks or custom commands from configuration.
- **Replacing the prompt.** `generate.instructions` adds to the plugin's instructions and cannot replace them, because the plugin relies on the shape of the model's answer.
