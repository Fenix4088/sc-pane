// Reads which operation git has open, from the files it keeps in its own folder (FR-OP-1). Reads only, never throws:
// one listing of the folder a refresh, and the files behind a marker only when there is one.
import type { EngineInterface } from 'claude-code'

import type { Operation } from '../types'
import { exists, listFolder, readText } from './files'
import { git } from './git'
import { firstLine, mergedName, rebasedBranch, seriesKind, shortHash, stepOf } from './helpers/operation'

// `gitDir` is this working tree's own git folder (a linked worktree has one of its own). `head` is the checked-out
// commit's short hash.
export async function readOperation($: EngineInterface, root: string, gitDir: string, head: string | null): Promise<Operation | null> {
  const names = new Set((await listFolder($, gitDir)).map(entry => entry.name))
  const read = (name: string) => readText($, `${gitDir}/${name}`)

  // A rebase comes first: one that stops on a merge commit of its own has a MERGE_HEAD too.
  if (names.has('rebase-merge')) {
    const [branch, at, of] = await Promise.all([read('rebase-merge/head-name'), read('rebase-merge/msgnum'), read('rebase-merge/end')])

    return { kind: 'rebase', name: rebasedBranch(branch), step: stepOf(at, of), series: null }
  }
  // `git am` keeps its patches in the same folder; it is not one of the pane's.
  if (names.has('rebase-apply') && !(await exists($, `${gitDir}/rebase-apply/applying`))) {
    const [branch, at, of] = await Promise.all([read('rebase-apply/head-name'), read('rebase-apply/next'), read('rebase-apply/last')])

    return { kind: 'rebase', name: rebasedBranch(branch), step: stepOf(at, of), series: null }
  }
  if (names.has('MERGE_HEAD')) {
    const [message, commit] = await Promise.all([read('MERGE_MSG'), read('MERGE_HEAD')])

    return { kind: 'merge', name: mergedName(message) ?? shortHash(commit), step: null, series: null }
  }

  // With the reftable format these two are not files, so git is asked for them.
  const hasFiles = !names.has('reftable')
  const commitOf = async (name: string) => {
    if (hasFiles) return names.has(name) ? shortHash(await read(name)) : null
    const found = await git($, ['rev-parse', '-q', '--verify', name], { cwd: root })

    return found.exitCode === 0 ? shortHash(found.stdout) : null
  }
  const todo = names.has('sequencer') ? await read('sequencer/todo') : ''
  const picked = await commitOf('CHERRY_PICK_HEAD')
  const reverted = picked ? null : await commitOf('REVERT_HEAD')
  const kind = picked ? 'cherry-pick' : reverted ? 'revert' : seriesKind(todo)
  if (!kind) return null

  // In a series an abort goes back to its start only while the last commit is one git made or started from: after a
  // commit of the person's own git closes the series and undoes nothing.
  let series: Operation['series'] = null
  if (todo.trim()) {
    const safe = firstLine(await read('sequencer/abort-safety'))
    series = head && safe.startsWith(head) ? 'rewinds' : 'stays'
  }

  return { kind, name: picked ?? reverted, step: null, series }
}
