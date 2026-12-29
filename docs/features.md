# What sc-pane can do

Every button and menu in the pane, tab by tab, and what each one does to your repository. To install the plugin, or to see what it runs and sends, start with the [README](../README.md).

- [Opening the pane](#opening-the-pane)
- [Source Control](#source-control): [branch and remote](#branch-and-remote), [stopped merges and rebases](#a-merge-cherry-pick-revert-or-rebase-that-stopped), [committing](#committing), [changed files](#changed-files), [a file's diff](#a-files-diff), [stashes](#stashes), [the ⋯ menu](#the--menu)
- [Checkpoints](#checkpoints)
- [Graph](#graph)
- [Conflicts](#conflicts)
- [Git hooks](#git-hooks)
- [Harness](#harness)
- [Pull requests](#pull-requests)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [What asks before it runs](#what-asks-before-it-runs)
- [What it doesn't do](#what-it-doesnt-do)

Buttons are named here by their word. On desktop many are an icon alone, and the terminal draws a symbol such as ↻ or +.

## Opening the pane

The pane opens by itself when a session starts in a git repository.

| Command | Opens |
|---|---|
| `/sc-pane` | Source Control |
| `/sc-pane-graph` | Graph |
| `/sc-pane-hooks` | Git hooks |
| `/sc-pane-prs` | Pull requests |

Checkpoints, Conflicts and Harness have no command of their own: open the pane and press the tab. Conflicts is there only while git has files with conflicts. Harness is the one tab that also works outside a git repository.

`/sc-pane-checkpoint` followed by a name saves a [checkpoint](#checkpoints) without opening the pane.

While the pane is open it reads the repository again every 5 seconds, after each Claude turn and after everything you press, so changes made in a terminal or by Claude show up without a refresh. Pull requests are the exception: they come from your host, so they are [read less often](#pull-requests).

One line of status text shows what is running, then how it went. **Dismiss** clears it.

## Source Control

### Branch and remote

Pick a branch from the list at the top to switch to it. Picking a remote branch makes a local one that tracks it. Uncommitted changes come with you, and if git refuses the switch, its reason shows.

The list opens on a search field, ready to type in. It filters as you type: `sbx login` finds every branch with both words in its name, and Enter switches to the first one listed. Your current branch comes first, then your local ones and the remote ones, most recently updated first. Ten show to begin with, and **Show more** adds twenty. The search covers your 1,000 most recent local branches and as many remote ones.

The line under the branch says how it stands against its remote: up to date, ahead, behind, diverged, not published, or no branch checked out. The buttons follow from that:

| Button | When | What it does |
|---|---|---|
| **Publish** | The branch has no remote branch yet | Pushes it to `origin` (or your first remote) and tracks it |
| **Fetch** | Always, except beside **Publish** | Fetches from every remote and drops remote branches that are gone |
| **Pull** | Up to date | Runs `git pull`; your git config decides between merge and rebase |
| **Push** | Up to date | Runs `git push` |
| **Sync** | Ahead or behind | Pulls if you are behind, then pushes if you are ahead |
| ⋯ beside **Sync** | Ahead or behind | **Pull only**, **Push only**, and **Push without hooks** when a pre-push hook would run |

When you are ahead or behind, **Incoming** and **Outgoing** list up to 20 commits each way, with hash, author and age.

### A merge, cherry-pick, revert or rebase that stopped

When git stops one of these before it is finished, an amber line under the branch says which one it is and what to do next, with an **Abort** button and, while files have conflicts, **Resolve conflicts**, which opens the [Conflicts tab](#conflicts). The line stays until the operation is over. It shows for one started in a terminal or by Claude too.

| State | What to do |
|---|---|
| Files with conflicts | Press **Resolve conflicts** and let Claude do it, or resolve the files marked `!` yourself and stage them. Then commit |
| Ready to commit | Commit |
| Nothing staged | Stage the changes that belong to it, then commit |
| Nothing to commit, in a cherry-pick or revert | Abort: the commit changes nothing here |
| Nothing to commit, in a merge | Run `git commit` in a terminal, since the pane doesn't commit a clean tree |
| A rebase | Resolve and stage the files, then run `git rebase --continue` in a terminal |
| Several commits picked or reverted at once, after you commit one | Run `git cherry-pick --continue` or `git revert --continue` in a terminal |

**Abort merge**, **Abort cherry-pick**, **Abort revert** and **Abort rebase** ask first, then run git's own `--abort`, which takes the branch back to where it was. What happens to your files depends on the operation:

| | Merge, cherry-pick, revert | Rebase |
|---|---|---|
| Conflict fixes | Lost | Lost |
| Staged changes | Lost | Lost |
| New files you staged | Deleted, even if they were there before you started | Deleted, even if they were there before you started |
| Changes to tracked files you didn't stage | Kept | Lost |
| Untracked files | Kept | Kept |

To keep a new file, unstage it before you abort.

Git refuses to abort a merge, cherry-pick or revert while a file is staged and then changed again. The pane names the file: unstage it to keep your version, or stage it again to let it go.

If you picked or reverted several commits at once in a terminal, Abort also undoes the ones already made. After a commit of your own in the middle, git undoes nothing: Abort closes the series and every commit stays. The question tells you which of the two will happen.

A stash that comes back with conflicts, or a squashed merge that stops on them, shows the same line and **Resolve conflicts**, but no Abort, because git has none for it. The stash is kept.

### Committing

The message box holds the whole message, subject on the first line. It is saved as you type and survives a reload. Enter commits. A subject past 72 characters shows its length.

| Button | Where | What it does |
|---|---|---|
| **Generate** | Beside the message label | Claude writes the message from what is staged, or from all your changes when nothing is, in the style of your recent commits, your commitlint config or your [template](configuration.md) |
| **Commit n staged** | Under the box | Commits what is staged |
| **Commit all n changes** | Under the box when nothing is staged, and in ▾ | Stages everything, new files included, and commits |
| **Commit and push** | ▾ | Commits, then pushes or publishes |
| **Commit without hooks** | ▾, when a hook would run | Skips the git hooks and the commitlint check once |
| **Amend last commit** | ▾ | Adds what is staged to the last commit, with the box's message or, if the box is empty, the old one |
| **Undo last commit** | ▾ | Takes the last commit back; its changes stay staged, and its subject returns to the box if the box is empty |

A commit needs a message, a change and no unresolved conflicts. Amend and undo refuse a commit that a remote already has.

Your repository's pre-commit and commit-msg hooks run first (see [Git hooks](#git-hooks)). If it has no commit-msg hook but has `@commitlint/cli` installed, the pane checks the message with that.

### Changed files

Files stand in two sections, **Staged** and **Changes**, each with its status letter, folder and the lines added and removed. Press a section's title to close or open it. Each section lists its first 50 files.

| Letter | Meaning |
|---|---|
| `M` | Modified |
| `A` | Added |
| `D` | Deleted |
| `R` | Renamed |
| `U` | Untracked |
| `!` | Conflicts |

| Button | On | What it does |
|---|---|---|
| **Stage** | A file or a folder | Stages it |
| **Unstage** | A file or a folder | Unstages it |
| **Discard** | A file | Puts a tracked file back to its staged version, or the last commit's; deletes an untracked one |
| **Stage all**, **Unstage all** | A section's title | The same for every file |
| **Discard all changes** | The **Changes** title | Discards every unstaged change and deletes untracked files |

**Unstage all** leaves a stopped merge, cherry-pick or revert open, so you can still abort it. A bare `git reset` in a terminal closes it.

**View as tree** in the ⋯ menu groups the files by folder, with **Stage** and **Unstage** on each folder. **View as list** goes back.

### A file's diff

Press a file to see its diff in place of the lists. A staged file is compared with the last commit, an unstaged one with what is staged, and an untracked one shows whole.

| Button | What it does |
|---|---|
| **Back** | Returns to the lists |
| ‹ and › | The previous and next changed file |
| **Stage**, **Unstage**, **Discard**, **Delete** | Act on this file; after staging, the view stays on it |

The diff follows the file as it changes and can't be edited. A very long one is cut, and says so. A binary file shows a note, and so does a file with conflicts, whose two sides are on the [Conflicts tab](#conflicts).

### Stashes

A **Stashes** section shows when you have any, with each one's message and age.

| Button | Where | What it does |
|---|---|---|
| **Stash all changes** | ⋯ menu | Stashes tracked and untracked files |
| **Stash tracked changes** | ⋯ menu | Leaves untracked files alone |
| **Stash staged only** | ⋯ menu | Needs git 2.35 or later. Git can't do it when a file also has unstaged changes close to the staged ones; the pane names the file |
| **Apply latest stash**, **Pop latest stash** | ⋯ menu | Restore the newest stash; Pop also removes it from the list |
| **Apply**, **Pop**, **Drop** | A stash's row | The same for that stash; Drop deletes it |

The three that stash ask for an optional message.

### The ⋯ menu

| Group | Commands |
|---|---|
| Remote | **Pull**, **Push**, **Push without hooks** (when a pre-push hook would run), **Fetch**, **Pull (rebase)**, **Fetch (prune)** |
| Stash | The five commands above, and **Save checkpoint** (see [Checkpoints](#checkpoints)) |
| **Branches…** | **New branch…**, **New branch from…**, **Rename branch…**, **Delete branch…**, **Merge into this branch…** |
| Pane | **View as tree** or **View as list**, **Create config file** |

- **New branch…** starts from where you are, **New branch from…** from a branch you pick.
- **Delete branch…** deletes the local branch only. If it holds commits no other branch has, the pane says so and asks again.
- **Merge into this branch…** merges a local or remote branch into the current one.
- **Create config file** writes a starter `.claude/sc-pane.json`, unless the repository has one.

Where a form takes a branch, press the one it shows to open the same [searchable list](#branch-and-remote) as the branch at the top. The form's action is hidden until you have picked.

A command that can't run is dimmed; press it to see why.

## Checkpoints

A checkpoint remembers your files as they are now, so you can go back if Claude breaks something. Saving one changes nothing: your files, what is staged and your branch stay as they were.

The pane saves one before each prompt you send, named after the prompt's first line. A prompt you type while Claude is working saves one only when it starts a turn of its own. Save your own when the code is in a state worth keeping:

| Button | Where | What it does |
|---|---|---|
| **Checkpoint** | Top of the tab | Saves one. Type a name first if you want one; without it, the branch and time are the name |
| **Save checkpoint** | Source Control's ⋯ menu | Saves one named by branch and time |
| `/sc-pane-checkpoint Login works` | The prompt box | Saves one called "Login works" |

The ones you save stay until you delete them. Of the automatic ones, the last 20 stay. If nothing changed since the last one, a prompt saves no new one.

Press a checkpoint to see which files changed since, and a file for its diff. Then:

| Button | What it does |
|---|---|
| **Restore** | Puts every file back to how it was. Files added since are deleted |
| **Restore this file** | In a file's diff: the same for that file alone |
| **Switch to…** | Switches to the branch the checkpoint was made on |
| **Delete** | Deletes the checkpoint; your files stay as they are |

Before it changes anything, Restore saves your files under "Before restoring: …", one of the automatic checkpoints. Restore that one to undo it.

- **Commits stay.** If Claude committed since, those commits remain on the branch, and going back shows as changes you can commit or discard.
- **Nothing is staged afterwards.** **Restore this file** leaves the staging of your other files alone.
- **Its own branch only.** On another branch, switch first. If the branch is gone, you can still read the checkpoint but not restore it.
- **Not while Claude is working**, or while a merge, cherry-pick, revert or rebase is open.
- **Claude is told.** Your next prompt carries a short note with the files that changed back, so Claude reads them again.

Files git ignores, such as `.env`, are neither saved nor restored. New files over 50 MB and git repositories inside this one aren't saved either, and the checkpoint names them. A submodule's files are left alone.

Checkpoints live in the repository's `.git` folder on your machine. A normal push doesn't send them; `git push --mirror` does. Automatic names contain the start of your prompt, and `git log --all` shows them. A linked worktree has its own checkpoints, which go when the worktree is removed.

To save fewer, more or none automatically, set `checkpoints` in [`sc-pane.json`](configuration.md).

## Graph

The commit history, 50 commits at a time (**Load more** adds 50), with a coloured lane for each branch. The checked-out commit is hollow. Labels mark branches and tags; `main ⇄ origin` is a local branch and its remote at the same commit.

The list at the top chooses which history to draw: your branch with its upstream and the default branch, all branches, or one more branch beside the default set. It is searched like the [branch list](#branch-and-remote).

Press a commit to open it under its row: hash, author, age, full message and changed files with line counts. Then:

| Button | What it does |
|---|---|
| **Copy** | Copies the full hash |
| **Check out** | Checks the commit out with no branch |
| **Branch here…** | Creates a branch at the commit and switches to it |
| **Cherry-pick** | Applies the commit to your branch |
| **Revert** | Adds a commit that undoes it |

For a merge commit, cherry-pick and revert work against its first parent. If either stops on conflicts, [resolve them](#conflicts) on the Conflicts tab, or [abort it](#a-merge-cherry-pick-revert-or-rebase-that-stopped) on Source Control.

## Conflicts

The tab appears after Graph when a merge, pull, cherry-pick, revert, rebase or stash leaves files with conflicts, and goes once the work is committed or aborted. **Resolve conflicts** on Source Control opens it too.

**Resolve all conflicts** sends the files to Claude (Opus, unless you [choose another model](configuration.md)). Type anything it should know in the field first, such as "Keep the Irish strings from both branches". Claude resolves what it is sure of, stages those files and says in a sentence what it kept. Nothing is committed.

Where the two sides contradict each other, Claude asks, one question at a time, with both sides under the question:

| Button | What it does |
|---|---|
| A ready answer, such as **60 seconds, from main** | Settles that conflict straight away |
| **Answer** | Sends your own words to Claude, together with your other typed answers, after the last question |
| **Leave this file to me** | Leaves the file as it is |

A file is either resolved whole or left exactly as git left it, so one with an open question keeps all its conflicts until you answer. Only the conflicts change; the rest of the file stays as it was.

Press a file to see both sides of each conflict, named by their branch or commit, or, once Claude resolved it, its diff. Check that diff before you commit. Claude sees only the files with conflicts, so it can't know that a function was renamed somewhere else.

| Button | What it does |
|---|---|
| **Cancel** | Stops Claude. Files it hasn't resolved stay as they were |
| **Undo** | Puts the conflicts back in every file Claude resolved, after a question. Files you resolved stay |
| **Go to Source Control** | Takes you to the commit. An empty message box holds git's own message for it |

After a rebase stops, the tab shows the command to run once the files are resolved: `git rebase --continue`.

Some files are left to you, each with the reason:

- lock files, such as `package-lock.json`: take one side, then reinstall
- files deleted on one side, or renamed on both
- links, submodules and files that aren't UTF-8 text
- files that `generate.exclude` in [`sc-pane.json`](configuration.md) keeps from the model
- files too long for one request, or with markers that can't be read for certain

Resolve can't start while Claude is working in the session. If a file changes while Claude resolves it, your version stays.

## Git hooks

Claude Code runs git with repository hooks turned off. The pane runs these three itself, from the folder git uses (Husky's included):

| Hook | Runs before |
|---|---|
| pre-commit | **Commit**, **Commit all**, **Commit and push**, **Amend last commit** |
| commit-msg | The same, on the message; it may change it |
| pre-push | **Push**, **Publish**, **Sync** when it pushes, **Commit and push** |

A hook that fails stops the action. The status line names it, and **Details** opens this tab at its output.

The tab lists every hook in three sections: run by the pane, not run by the pane, and inactive. Each shows its file, the commands in it, lint-staged's rules, how the last run went and that run's last 40 lines of output.

Turn hooks off, skip one or name other folders in [`sc-pane.json`](configuration.md). If a repository's own file names the folders, the pane asks once before it runs anything from them.

Merges, cherry-picks, reverts and pulls from the pane run no hooks yet.

## Harness

What Claude Code loaded for this session, in seven sections: instructions, skills, commands, agents, Claude Code hooks, plugins and MCP servers. Each item shows roughly how many tokens it takes, and the line at the top adds them up. It warns about skills on disk that are not loaded, and about MCP servers that failed or need you to sign in.

Inside a section, folders sort the items by where they come from. **This project** is open to start with; press the others to open them:

| Folder | What it holds |
|---|---|
| **This project** | What applies here only: the project's `.claude` folder and settings, your local settings for it, and Claude's memory of it. Items marked **Local** are yours alone, not shared with the project |
| **All your projects** | Your own Claude Code folder and settings (`~/.claude`) |
| **From claude.ai** | Skills, plugins and connectors that come with your claude.ai account |
| **Managed by your organisation** | What your organisation's Claude Code settings add |
| **Built into Claude Code** | Plugins that ship with Claude Code |
| **This session only** | Plugins and MCP servers given to this session when it started |
| **From plugins** | MCP servers that plugins add |
| **Plugin: name** | One folder for each plugin's skills, commands and agents |

Only the folders that hold something show. A plugin your organisation turned on for you looks the same as one you chose yourself, because Claude Code doesn't tell the pane which it is. Its name is what tells them apart.

Files on disk that Claude Code did not load are marked **Not loaded** with the reason, for example a skill that is only in `.agents/skills`.

Press an item to open it:

| Button | What it does |
|---|---|
| **View file** | Shows the file in the pane, read-only |
| **Copy path** | Copies the file's full path |
| **Link into .claude/skills** | Links a skill from `.agents/skills` so Claude Code loads it. If your system refuses the link, the pane offers a copy |

Claude Code doesn't tell plugins which hooks other plugins add, or where a plugin's files are, so the tab can't show those.

## Pull requests

The repository's open pull requests (merge requests on GitLab), up to 100, on GitHub, Azure DevOps, GitLab or Bitbucket Cloud. They are grouped by this branch, waiting for your review, yours and the rest.

Press one for its description, reviews, checks and changed files, and a file for its diff, source branch against target branch. **Open in browser** opens its page. With remotes in more than one repository, a list at the top chooses which to read.

The tab reads through your host's own command-line tool and changes nothing there. It asks the host when you open the tab or a pull request, when you refresh, and, while the tab shows, after a push from the pane and after each Claude turn.

[The guide](pull-requests.md) has the sign-in steps, what works on each host and what the tab's messages mean.

## Keyboard shortcuts

Shortcuts work while the pane has the focus: click it, or press Ctrl+X then Tab in the terminal. On desktop there is one, `c` for commit. The terminal and VS Code have all of them:

| Key | Where | Does |
|---|---|---|
| `r` | Every tab | Refresh |
| `c` | Source Control | Commit |
| `g` | Source Control | Generate |
| `s` | Source Control, ahead or behind | Sync |
| `f` | Source Control and its ⋯ menu | Fetch |
| `l` | Source Control when up to date, and its ⋯ menu | Pull |
| `p` | The same, and beside a branch with no remote branch | Push, or Publish |
| `m` | Source Control | The ⋯ menu |
| `b` | A diff, a file with conflicts, a checkpoint, a Harness file, a pull request | Back |
| `[` and `]` | A diff, a file with conflicts | Previous and next file |

Enter in the message box commits on every one of them.

## What asks before it runs

- Discarding or deleting files
- Dropping a stash
- Restoring or deleting a checkpoint
- Undoing the last commit
- Deleting a branch that holds commits no other branch has
- Aborting a merge, cherry-pick, revert or rebase
- Putting back the conflicts Claude resolved
- Checking out, cherry-picking or reverting a commit on Graph
- Running hook folders that a repository's `sc-pane.json` names
- Copying a skill when it can't be linked

## What it doesn't do

- **Conflicts:** Claude can resolve them, but you can't edit one in the pane: use your editor for that. There is no button to continue a rebase or a series of picks; continue in a terminal.
- **Staging:** whole files only, not lines.
- **Diffs:** one column and read-only.
- **Checkpoints:** files git ignores aren't saved, and there is no checkpoint of the conversation. Claude Code's `/rewind` can take that back.
- **Repository management:** no blame, worktrees, clone, tags or adding and removing remotes.
- **Pull requests:** they can be read, but not created, reviewed, commented on or merged. Bitbucket Data Center and Azure DevOps Server are not supported.
