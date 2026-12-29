# sc-pane: Source Control for Claude Code

Review what Claude changed, go back when it breaks something, and commit, all beside your Claude session.

sc-pane adds a Source Control pane to Claude Code, modelled on VS Code's Source Control view and the Git Graph extension. Read each changed file's diff, then stage, commit, push and manage branches. Before every prompt the pane saves a checkpoint of your files, so when Claude breaks working code you can see what changed since and put one file back, or all of them. When a merge stops on conflicts, Claude can resolve them and asks you where it isn't sure. More tabs show the commit history as a graph, your repository's git hooks, what Claude Code loaded for the session, and the repository's open pull requests.

It works in the terminal, the Claude desktop app's Code tab and the VS Code extension.

## Features

[Everything the pane can do](docs/features.md) lists every button and menu, tab by tab. In short:

- **Changes:** staged and unstaged files as a list or a folder tree; stage and unstage per file, per folder or all at once; discard per file or all at once, always after a question. Press a file to see its diff in the pane and step through the changed files.
- **Checkpoints:** a snapshot of your files before each prompt, and whenever you save one. Open one to see what changed since, then restore everything or a single file. Your branch and its commits stay, and Claude is told what went back.
- **Commit:** a multi-line message box (Enter commits); commit staged changes or everything, commit and push, amend, and undo the last commit. Amend and undo refuse a commit that is already on a remote.
- **Generate:** Claude writes the commit message from your diff, following your repository's recent commit subjects and its commitlint config if it has one, or a template you set in `sc-pane.json`.
- **Sync:** fetch, pull, push, publish a new branch, and a one-click sync that pulls before it pushes. Incoming and outgoing commits are listed.
- **Branches:** switch to local or remote branches (type to filter the list), create, create from a base, rename, delete and merge.
- **Abort:** when a merge, cherry-pick, revert or rebase stops, the pane says what is open and what to do next, with a button that takes you back to before it. It works for one started in a terminal or by Claude too, and asks first.
- **Conflicts:** when a merge, pull, rebase or stash stops on conflicts, one button has Claude (Opus) resolve them, with a field for what it should keep in mind. It asks you, with both sides in view, where they contradict each other. The result is staged for you to check, never committed, and **Undo** puts the conflicts back.
- **Stash:** stash with or without untracked files or only what is staged, then apply, pop or drop.
- **Graph:** commit history with branch lanes; open a commit under its row to see its message and files, and to branch there, cherry-pick, revert, check it out or copy its hash.
- **Git hooks:** your repository's pre-commit, commit-msg and pre-push hooks (Husky, lint-staged, a test suite) run when you commit and push from the pane, as they do from a terminal. The **Git hooks** tab lists each hook, what it runs and how its last run went. You can turn them off, or skip them for one action.
- **Harness:** the instructions, skills, commands, agents, hooks, plugins and MCP servers Claude Code loaded for the session, each with where it comes from and its token cost, and the files on disk it did not load, with the reason.
- **Pull requests:** the repository's open pull requests on GitHub, Azure DevOps, GitLab or Bitbucket, grouped by this branch, waiting for your review, yours and the rest. Open one for its description, reviews, checks and each file's diff. Read-only. [What it supports on each host](docs/pull-requests.md#what-it-supports).
- **Commit checks:** if the repository has `@commitlint/cli` installed and no commit-msg hook the pane runs, messages are checked against its rules before committing.

## Requirements

- Claude Code 2.1.352 or later (terminal), or the Claude desktop app's Code tab. Earlier versions lack parts the pane uses (the Git hooks tab's host check, the diff view's `Code` element).
- `git` on the PATH.
- For the **Pull requests** tab only, your host's command-line tool, installed and signed in: see [Connect your account for pull requests](#connect-your-account-for-pull-requests).
- Node.js only if you want the commitlint check. Your git hooks need whatever their scripts use (Node.js and npm for Husky and lint-staged).

## Install

Add this repository as a marketplace, then install the plugin:

```bash
claude plugin marketplace add Fenix4088/sc-pane
claude plugin install sc-pane@ypliasov-mods
```

The marketplace is named `ypliasov-mods` in `.claude-plugin/marketplace.json`, so the plugin installs as `sc-pane@ypliasov-mods` even though the repository lives under `Fenix4088`.

Inside a session you can run the same commands as `/plugin marketplace add Fenix4088/sc-pane` and `/plugin install sc-pane@ypliasov-mods`. Then run `/reload-plugins` or start a new session.

### Updates

Auto-update is off by default for marketplaces added from GitHub. Turn it on in `/plugin` under **Marketplaces**, or update by hand:

```bash
claude plugin update sc-pane@ypliasov-mods
```

## Connect your account for pull requests

The **Pull requests** tab reads your host through its own command-line tool, with the sign-in you give that tool. Install the one for your host and sign in once, in a terminal:

| Host | Install | Sign in |
|---|---|---|
| GitHub | [GitHub CLI](https://cli.github.com) | `gh auth login` |
| GitLab | [GitLab CLI](https://docs.gitlab.com/cli/) | `glab auth login` |
| Bitbucket Cloud | [Teamwork Graph CLI](https://developer.atlassian.com/cloud/twg-cli/getting-started/installation/) | `twg login`, then `twg setup bitbucket` |
| Azure DevOps | [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), then `az extension add --name azure-devops` | `az login` |

Then open the tab with `/sc-pane-prs`. If you work with several hosts, sign in to each one: the tab picks the tool from each repository's remote.

[docs/pull-requests.md](docs/pull-requests.md) has the steps for each host, what the tab supports on it, and what to do when the tab can't read your pull requests.

## Usage

In a git repository the Source Control pane opens when the session starts. You can also open it yourself; the **Checkpoints**, **Conflicts** and **Harness** tabs have no command of their own, so open the pane and press the tab (**Conflicts** is there only while git has files with conflicts):

| Command | Opens |
|---|---|
| `/sc-pane` | The pane on its Source Control tab |
| `/sc-pane-graph` | The pane on its Graph tab (also the **Graph** tab at the top of the pane) |
| `/sc-pane-hooks` | The pane on its Git hooks tab (also the **Git hooks** tab at the top of the pane) |
| `/sc-pane-prs` | The pane on its Pull requests tab (also the **Pull requests** tab at the top of the pane) |

`/sc-pane-checkpoint Login works` saves a checkpoint called "Login works" without opening the pane.

Enter in the message box commits. The terminal and VS Code have [keyboard shortcuts](docs/features.md#keyboard-shortcuts) for most buttons; on desktop there is one, `c` for commit.

## Settings

Change these in `/plugin` → **Installed** → **sc-pane** → **Configure options**, or in `/config`.

| Option | Default | Effect |
|---|---|---|
| Commit message model | `haiku` | Model that writes generated messages: `haiku`, `sonnet` or `opus` |
| Generate a message body | on | Adds a short body under the subject when the change is not trivial |

### Configuration file

A `sc-pane.json` file sets how Generate writes messages: the model and its effort, extra instructions, files kept out of the prompt, a message template or a preset (`conventional`, `jira`, `plain`), the allowed types and scopes, the subject length, and a ticket key taken from the branch name. Its `hooks` section turns the repository's git hooks off, skips one, or names the folders to take them from. Its `checkpoints` section turns off the ones saved before each prompt, or sets how many stay. Its `conflicts` section sets the model, the effort and standing instructions for resolving conflicts. Its `pullRequests` section, in your own file only, names your organisation's GitHub Enterprise or GitLab servers. A repository can commit one at `.claude/sc-pane.json` for the team, and you can keep your own at `~/.claude/sc-pane.json`; the repository's file wins where both set a value. **⋯ → Create config file** starts one. Without a file the plugin works as described above.

[docs/configuration.md](docs/configuration.md) lists every setting. Protected branches, branch prefixes and pane preferences are planned.

## What it runs and what it sends

This plugin runs code on your machine with your permissions. Everything it does is listed here.

**Commands it runs**

- `git`, in the repository of your current session, for every read and every action you press. While a pane is open it re-reads the repository every 5 seconds and after each Claude turn. Git runs with terminal prompts and editors turned off, so it never waits for input. Network operations (fetch, pull, push) talk to your own git remotes with your existing git credentials. Claude Code runs git with your repository's hooks turned off; the plugin runs them itself, as the next item describes.
- `git` again for a checkpoint: before each prompt you send (turn that off with `"checkpoints": { "auto": false }`), and when you save one yourself. It works on a copy of git's index, made with `cp -p` on macOS and Linux and removed afterwards, so your files, what is staged and your branch stay as they were. The snapshot is stored in the repository's `.git` folder under `refs/sc-pane`, with a name that holds the start of your prompt. A normal `git push` doesn't send it; `git push --mirror` does.
- `git` for the **Conflicts** tab: reading what git has for the files with conflicts, and, when Claude resolves one, `git add` for that file. Before it writes, it keeps the file as it was in git's own storage (`git hash-object -w`), which **Undo** reads; nothing points to that copy, so git clears it in time.
- Your repository's git hooks, only when you press a commit or push action: pre-commit and commit-msg for **Commit**, **Commit all**, **Commit and push** and **Amend**, and pre-push for **Push**, **Publish**, **Sync** and **Commit and push**. They come from the folder git uses (`core.hooksPath`, which Husky sets, or `.git/hooks`), or from the folders `hooks.paths` names in sc-pane.json. Each runs as you, in the repository's top folder, for up to 10 minutes, and does whatever its script does: Husky, lint-staged, a linter or a test suite. Folders that a repository's own sc-pane.json names run only after you say yes once. Turn hooks off with `"hooks": { "enabled": false }`. Reading hooks for the **Git hooks** tab runs none of them; on macOS and Linux it runs `sh` once to see which hook files are executable.
- `mkdir -p .claude/skills` and `ln -s ../../.agents/skills/<name> .claude/skills/<name>` (on Windows `mkdir` and `mklink /D` through `cmd`), only when you press **Link into .claude/skills** on the Harness tab. If the system refuses the link, the pane asks before copying the skill's files instead.
- `gh`, `az`, `glab` or `twg`, whichever fits the repository's remote, only for the **Pull requests** tab: when you open it, press refresh or open a pull request, and, while the tab is shown, after a push from the pane and after each Claude turn. It runs list and view commands only and changes nothing on the host. The tool uses its own sign-in; the plugin never sees or stores a token. For a pull request's files `git ls-remote` and, for commits you don't have, `git fetch` talk to the remote; the fetch moves no branch. When a remote's SSH address uses a name the tab doesn't know, such as `git@github-work:team/app.git`, `ssh -G` says which server your SSH settings give it; it connects to nothing.
- `node <repo>/node_modules/@commitlint/cli/cli.js`, only when that file exists in your repository and no commit-msg hook runs, to check a commit message before committing. This runs the commitlint installed in your repository.

**Files it reads**

- The names of the files in the repository's git folder (`.git`), each time it reads the repository, to see whether a merge, cherry-pick, revert or rebase is open. When one is, it reads the few files that say which: `MERGE_HEAD`, `MERGE_MSG`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, and those in `rebase-merge`, `rebase-apply` and `sequencer`.
- The files with conflicts, while the **Conflicts** tab is shown and when Claude resolves them, and git's prepared message (`MERGE_MSG`) once the last conflict is resolved.
- Untracked files in your repository, when you press **Generate** with nothing staged, so their content can be described.
- `commitlint.config.*` or `.commitlintrc*` in the repository root, when generating a message.
- The repository's hook files, `package.json` and lint-staged's config, to show on the **Git hooks** tab what each hook runs, and whether `lefthook.yml` or `.pre-commit-config.yaml` exist. It reads them at session start, after each Claude turn, while the Git hooks tab is shown, and before each commit or push.
- For the **Harness** tab, while it is shown: what Claude Code reports it loaded (its `/context` breakdown, estimated locally, the command list, each settings file's hooks, and the plugins' and MCP servers' state), and the files behind it: `SKILL.md` files under `.claude/skills` and `.agents/skills`, `.claude/commands`, `.claude/agents` and `AGENTS.md` in the project, and `skills`, `commands` and `agents` in your Claude Code configuration folder. It reads them when you open the tab, after each Claude turn, and every 5 seconds only when one of those folders changed. Listing hooks runs none of them. **View file** reads the file you pressed.
- `.claude/sc-pane.json` in the repository and `sc-pane.json` in your Claude Code configuration folder (`~/.claude`, or `CLAUDE_CONFIG_DIR`), when they exist. To notice changes it checks their size and time every 5 seconds while the pane is open; it reads one again only when it has changed. To find your folder it reads the `CLAUDE_CONFIG_DIR`, `HOME` and `USERPROFILE` environment variables.

It writes two files. `.claude/sc-pane.json` in the repository, when you press **⋯ → Create config file**, and only if that file does not exist yet. And `.git/COMMIT_EDITMSG`, the file git itself uses for the message, when a commit-msg hook runs. **Link into .claude/skills** adds a link (or, after you agree, a copy) under `.claude/skills`; the Harness tab deletes and edits nothing. **Restore** on the Checkpoints tab, after you confirm, puts files back as the checkpoint has them and deletes the ones added since; it saves your files as they are first. **Resolve all conflicts** and your answers on the Conflicts tab write the files Claude resolved, and **Undo** there puts them back. Otherwise your repository changes only through the git commands and hooks above. Claude Code's own storage for plugins keeps your answer to running a repository's hook folders. **Copy hash** puts a commit hash on your clipboard, and **Copy path** a file's path.

**Data sent to the model**

When you press **Generate**, the plugin sends a request to the Claude model you chose, through your existing Claude Code connection. The request contains:

- the staged diff, or the working-tree diff when nothing is staged, with its file summary;
- the content of untracked files (up to 4,000 characters each), when nothing is staged;
- your last 15 commit subjects;
- your commitlint config, if the repository has one;
- the `instructions` and the message template settings from your sc-pane.json files, if you have them.

Diff and untracked content together are capped at 40,000 characters. Files that match `generate.exclude` in sc-pane.json are named but their content is not sent. Do not press **Generate** on changes that hold secrets you would not paste into a Claude conversation.

When you press **Resolve all conflicts**, or answer Claude's last question on the Conflicts tab in your own words, the plugin sends a request to Opus, or to the model `conflicts.model` names. The request contains:

- the text of each file with conflicts, both sides included; for a very long file, only the lines around each conflict;
- what each side changed in those files, as a diff;
- the subjects of up to 30 commits that touched them in a merge, or the message of the commit being picked, reverted or moved;
- the names of the branches;
- what you typed in the tab, and `conflicts.instructions` from your sc-pane.json files.

Lock files, files that match `generate.exclude` and files the tab leaves to you for another reason are not sent. Several files go in several requests when they don't fit in one.

After you restore a checkpoint, your next prompt carries a short note for Claude: the checkpoint's name and the names of the files that changed back, up to 50. It holds no file content.

Nothing else is sent to the model. The plugin's only other network traffic is your git remotes and, for the **Pull requests** tab, your host through its own command-line tool. It collects no telemetry, and turns off that of `gh`, `az` and `glab` when it runs them.

## Not included

There is no side-by-side or editable diff, line-level staging, editing a conflict by hand, blame, worktree, clone, tag or remote management. A rebase, or a series of cherry-picks or reverts, can be aborted from the pane but not continued. Use git or your editor for those. Pull requests can be read but not created, reviewed, commented on or merged; **Open in browser** leads to the host. Bitbucket Data Center and Azure DevOps Server are not supported.

## Contributing

Issues and pull requests are welcome. The full specification, with requirement IDs, engine constraints and the test list, is in [`.claude/REQUIREMENTS.md`](.claude/REQUIREMENTS.md). Please reference requirement IDs in issues and commits, and update the specification in the same pull request as the behaviour it describes.

To work on the plugin locally, clone the repository and point `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json` at the clone (section 3.1 of the specification has the details). Before opening a pull request:

```bash
npm install
npm run check
```

## Licence

[MIT](LICENSE)

The icons are from [Lucide](https://lucide.dev), under the licence in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
