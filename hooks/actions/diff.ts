// The diff view's reads (FR-DIFF-*): opening a file's diff, and reading it again when the files change under it.
// Reading never changes the repository.
import type { EngineInterface } from 'claude-code'

import type { FileChange, Repo } from '../../types'
import { DIFF_VIEW_BUDGET } from '../constants'
import { failure, git } from '../git'
import { CONFLICT_NOTE, diffArgs, diffBody, diffSideNow, type DiffBody, type DiffSide } from '../helpers/diff'
import { errorText } from '../helpers/text'
import { editDiff, readDiff, setDiff, storedRepo } from '../store'

function fileOn(repo: Repo, side: DiffSide, path: string): FileChange | undefined {
  return (side === 'staged' ? repo.staged : repo.unstaged).find(file => file.path === path)
}

// One file's diff on one side; a file with conflicts gets a note instead (git's combined diff has no hunks the
// Code element reads). A git failure becomes the note, so the view says why it is empty.
async function readBody($: EngineInterface, repo: Repo, file: FileChange, side: DiffSide): Promise<DiffBody> {
  if (file.code === '!' && side === 'changes') return { text: '', note: CONFLICT_NOTE, isCut: false, lines: 0 }
  try {
    const result = await git($, diffArgs(file, side), { cwd: repo.root })
    // `--no-index` exits 1 when the files differ, which is the answer wanted here.
    const isUntracked = file.code === 'U' && side === 'changes'
    if (result.exitCode !== 0 && !(isUntracked && result.exitCode === 1)) throw new Error(failure(result))

    return diffBody(result.stdout, DIFF_VIEW_BUDGET, result.isStdoutTruncated)
  } catch (error) {
    return { text: '', note: `Could not read the diff: ${errorText(error)}`, isCut: false, lines: 0 }
  }
}

// Shows a file's diff in place of the lists: at once with "Reading the diff…", then the hunks once git answers.
export async function openDiff($: EngineInterface, side: DiffSide, path: string) {
  const repo = await storedRepo($)
  const file = repo ? fileOn(repo, side, path) : undefined
  if (!repo || !file) return

  await setDiff($, { path, side, text: null, note: null, isCut: false, lines: 0 })
  await editDiff($, path, await readBody($, repo, file, side))
}

export async function closeDiff($: EngineInterface) {
  await setDiff($, null)
}

// Reads the shown diff again after the repository was read: the file may have been staged or unstaged (the view
// follows it to the other side) or have no changes left (the view closes and the lists show). Nothing is written
// when nothing changed.
export async function refreshDiff($: EngineInterface) {
  const shown = await readDiff($)
  if (!shown) return

  const repo = await storedRepo($)
  const side = repo ? diffSideNow(repo.staged, repo.unstaged, shown) : null
  const file = repo && side ? fileOn(repo, side, shown.path) : undefined
  if (!repo || !side || !file) {
    // Unless the person opened another file meanwhile.
    if ((await readDiff($))?.path === shown.path) await closeDiff($)
    return
  }

  await editDiff($, shown.path, { side, ...(await readBody($, repo, file, side)) })
}
