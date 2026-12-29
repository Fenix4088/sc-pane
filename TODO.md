# To do

Planned work that is not built yet. Each item names the requirement it extends in [`.claude/REQUIREMENTS.md`](.claude/REQUIREMENTS.md).

## Git hooks (section 4.13, OPEN-19)

The pane runs pre-commit, commit-msg and pre-push around its own commits and pushes. These actions still run no hooks:

- **Merge into this branch** (FR-BOP-6): git runs `pre-merge-commit` and `commit-msg` on a merge commit, and `prepare-commit-msg` with the merge message. Run `pre-merge-commit` before `git merge --no-edit`, and `commit-msg` on the merge message, the way `commit()` does.
- **Cherry-pick** and **Revert** on the Graph tab (FR-GR-9): find out which hooks git runs for each (`commit-msg` at least when the commit is created) and run the same.
- **Check out** and **Branch here** on the Graph tab, and branch switches from the picker (FR-BR-2, FR-GR-9): git runs `post-checkout`. Run it after the switch with git's three arguments (old HEAD, new HEAD, 1).
- **Pull** (FR-REM-5): run `pre-rebase` before a rebase pull and `post-merge` after a merge pull, as git does.
- A **Run** button for each hook on the Git hooks tab, to try a hook without committing. Decide what pre-commit sees with nothing staged and what pre-push gets on its input when there is nothing to push.
- Read the rules of lefthook (`lefthook.yml`) and the pre-commit framework (`.pre-commit-config.yaml`) for the tab. Today they are named, not parsed.

## Unfinished operations (section 4.17, OPEN-40, OPEN-41)

- A **Continue** button for a rebase and for a series of cherry-picks or reverts (FR-OP-2). Run `git <operation> --continue` with `GIT_EDITOR=true`, so git keeps each message and never waits for an editor (BR-3), and first the hooks git runs for the commits it makes, once cherry-pick and revert run hooks at all (above).
- Finish a merge that leaves a clean tree: let Commit run while a merge is open, though there is nothing to commit.

## Conflicts tab (section 4.19, OPEN-52, OPEN-55)

- Resolve by hand: buttons on each conflict of an open file (FR-RES-3) to take one side or both, and a field to type the result, written and staged the way Claude's answers are (`writeAnswers`), with the same Undo.
- Undo for one file alone, from its row or its open diff (FR-RES-11).

When one is built: add its FR rows and tests, move it out of its OPEN item, and delete it here.
