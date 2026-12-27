import type { EngineInterface } from 'claude-code'

import type { FileChange } from '../../types'
import { failure, git } from '../git'
import { plural } from '../helpers/text'
import { refresh, requireRepo, setNotice, storedRepo } from '../store'
import { refreshDiff } from './diff'

// Runs one git command in the repository root, then reads the repository again, and the open diff with it: a file
// staged, unstaged or discarded from the diff view moves to its other side or closes the view (FR-DIFF-4).
export async function gitAction($: EngineInterface, args: string[]) {
  const repo = await storedRepo($)
  if (!repo) return

  const result = await git($, args, { cwd: repo.root })
  if (result.exitCode !== 0) throw new Error(failure(result))

  await refresh($)
  await refreshDiff($)
}

export async function stageFile($: EngineInterface, file: FileChange) {
  await gitAction($, ['add', '--', file.path])
}

export async function unstageFile($: EngineInterface, file: FileChange) {
  await gitAction($, ['restore', '--staged', '--', file.path])
}

// A folder row of the tree view stages or unstages everything under it.
export async function stageDir($: EngineInterface, dir: string) {
  await gitAction($, ['add', '--', dir])
}

export async function unstageDir($: EngineInterface, dir: string) {
  await gitAction($, ['restore', '--staged', '--', dir])
}

export async function stageAll($: EngineInterface) {
  await gitAction($, ['add', '-A'])
}

// While git has an operation open, a bare `git reset` would close it without a word and leave nothing to abort. Given
// paths it does not (FR-OP-5); files with conflicts keep their mark.
export async function unstageAll($: EngineInterface) {
  const repo = await storedRepo($)
  const conflicts = repo?.unstaged.filter(file => file.code === '!').map(file => `:(exclude,literal)${file.path}`) ?? []

  await gitAction($, repo?.operation ? ['reset', '-q', '--', '.', ...conflicts] : ['reset', '-q'])
}

// Discarding cannot be undone: the pane only calls these after the person confirmed in the row.
export async function discardFile($: EngineInterface, file: FileChange) {
  const args = file.code === 'U' ? ['clean', '-f', '--', file.path] : ['restore', '--worktree', '--', file.path]
  await gitAction($, args)
  await setNotice($, 'ok', file.code === 'U' ? `Deleted ${file.path}.` : `Discarded changes to ${file.path}.`)
}

export async function discardAll($: EngineInterface) {
  const repo = await requireRepo($)
  const tracked = repo.unstaged.some(file => file.code !== 'U')
  const untracked = repo.unstaged.some(file => file.code === 'U')

  if (tracked) await gitAction($, ['restore', '--worktree', '--', '.'])
  if (untracked) await gitAction($, ['clean', '-fd'])
  await setNotice($, 'ok', `Discarded ${plural(repo.unstaged.length, 'change')}.`)
}
