import type { EngineInterface } from 'claude-code'

import type { Repo } from '../../types'
import { STASH_LABEL } from '../constants'
import { failure, git, isConflict } from '../git'
import { refresh, requireRepo, setNotice } from '../store'
import type { StashMode } from '../types'
import { gitAction } from './files'

async function stashCommit($: EngineInterface, cwd: string): Promise<string> {
  return (await git($, ['rev-parse', '--quiet', '--verify', 'refs/stash'], { cwd })).stdout.trim()
}

// `git stash push --staged` saves its entry before it takes the changes out of the files, so one that fails there
// leaves an entry behind with every change still in place. Dropped only when it is new and holds exactly what is
// still staged: nothing is lost, and a stash made elsewhere meanwhile is never the one that goes.
async function dropLeftover($: EngineInterface, cwd: string, before: string) {
  const left = await stashCommit($, cwd)
  if (!left || left === before) return
  const saved = await git($, ['rev-parse', `${left}^{tree}`], { cwd })
  const staged = await git($, ['write-tree'], { cwd })
  if (saved.exitCode !== 0 || staged.exitCode !== 0 || saved.stdout.trim() !== staged.stdout.trim()) return

  await git($, ['stash', 'drop', 'stash@{0}'], { cwd })
}

// Why git could not take the staged changes out of the files, when it names a file that also has changes that are not
// staged; otherwise git's own words.
function stagedFailure(repo: Repo, output: string): string {
  const mixed = repo.unstaged.map(file => file.path).filter(path => output.includes(`error: ${path}: patch does not apply`))
  if (mixed.length === 0) return output
  const files = mixed.length > 1 ? `${mixed[0]} and ${mixed.length - 1} more also have` : `${mixed[0]} also has`

  return `Git can't stash only what is staged: ${files} unstaged changes too close to the staged ones. Stage or discard those first.`
}

export async function stash($: EngineInterface, mode: StashMode, message: string) {
  const repo = await requireRepo($)
  const tracked = repo.staged.length + repo.unstaged.filter(file => file.code !== 'U').length
  const untracked = repo.unstaged.filter(file => file.code === 'U').length
  if (mode === 'staged' && repo.staged.length === 0) throw new Error('Nothing is staged to stash.')
  if (mode === 'tracked' && tracked === 0) {
    throw new Error(untracked > 0 ? `Only new files changed: use ${STASH_LABEL.untracked}.` : 'Nothing to stash.')
  }
  if (mode === 'untracked' && tracked + untracked === 0) throw new Error('Nothing to stash.')

  const flags = mode === 'untracked' ? ['--include-untracked'] : mode === 'staged' ? ['--staged'] : []
  const named = message.trim() ? ['-m', message.trim()] : []
  const before = mode === 'staged' ? await stashCommit($, repo.root) : ''
  const pushed = await git($, ['stash', 'push', ...flags, ...named], { cwd: repo.root })
  if (pushed.exitCode !== 0) {
    if (mode !== 'staged') throw new Error(failure(pushed))
    await dropLeftover($, repo.root, before)
    throw new Error(stagedFailure(repo, failure(pushed)))
  }

  await setNotice($, 'ok', `Stashed ${mode === 'staged' ? 'the staged changes' : 'your changes'}${message.trim() ? ` as “${message.trim()}”` : ''}.`)
  await refresh($)
}

// Apply keeps the stash; pop removes it, unless the restore hits a conflict, when git keeps it too.
export async function restoreStash($: EngineInterface, ref: string, pop: boolean) {
  const repo = await requireRepo($)
  const restored = await git($, ['stash', pop ? 'pop' : 'apply', ref], { cwd: repo.root })
  await refresh($)
  if (restored.exitCode !== 0) {
    if (isConflict(restored)) {
      throw new Error(`${ref} restored with conflicts: resolve them on the Conflicts tab. The stash was kept.`)
    }
    throw new Error(failure(restored))
  }

  await setNotice($, 'ok', pop ? `Restored and removed ${ref}.` : `Applied ${ref}; it stays in the list.`)
}

export async function dropStash($: EngineInterface, ref: string) {
  await gitAction($, ['stash', 'drop', ref])
  await setNotice($, 'ok', `Dropped ${ref}.`)
}
