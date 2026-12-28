import type { EngineInterface } from 'claude-code'

import type { Repo } from '../../types'
import { NETWORK_TIMEOUT, NO_BRANCH_TO_PUSH, UP_TO_DATE } from '../constants'
import { broughtIn, git, gitOrThrow } from '../git'
import { prePushLine } from '../helpers/gitHooks'
import { plural } from '../helpers/text'
import { refresh, requireRepo, setNotice } from '../store'
import { planHooks, runPlanned } from './gitHooks'
import { stoppedOrFailed } from './operation'

async function gitLine($: EngineInterface, cwd: string, args: string[]): Promise<string> {
  const result = await git($, args, { cwd })

  return result.exitCode === 0 ? result.stdout.trim() : ''
}

// pre-push as git runs it (FR-HOOK-3): the remote's name and URL as arguments, and on its input one line for the
// branch pushed: local ref and commit, then the remote ref and the commit it holds (zeros when it is new).
// `publishTo` is the remote a branch with no upstream is published to; otherwise the upstream's remote and branch
// come from the branch's own config, or the upstream's name when that is unset.
async function runPrePush($: EngineInterface, repo: Repo, noHooks: boolean, publishTo: string | null) {
  const plan = await planHooks($, ['pre-push'], noHooks)
  if (plan['pre-push'].length === 0) return

  const cwd = repo.root
  const upstream = repo.upstream ?? ''
  const remote = publishTo ?? ((await gitLine($, cwd, ['config', '--get', `branch.${repo.branch}.remote`])) || upstream.split('/')[0] || 'origin')
  const merge = publishTo ? '' : (await gitLine($, cwd, ['config', '--get', `branch.${repo.branch}.merge`])).replace(/^refs\/heads\//, '')
  const remoteBranch = publishTo ? repo.branch : merge || upstream.slice(remote.length + 1) || repo.branch
  const url = (await gitLine($, cwd, ['remote', 'get-url', remote])) || remote
  const localSha = await gitLine($, cwd, ['rev-parse', 'HEAD'])
  const remoteSha = repo.upstream ? (await gitLine($, cwd, ['rev-parse', repo.upstream])) || null : null
  await runPlanned($, repo, plan, 'pre-push', {
    args: [remote, url],
    stdin: prePushLine(repo.branch, localSha, `refs/heads/${remoteBranch}`, remoteSha),
  })
}

// Detached, there is no branch to push, and git answers with advice on refspecs (FR-REM-6).
export function requireBranch(repo: Repo) {
  if (repo.branch === 'detached HEAD') throw new Error(NO_BRANCH_TO_PUSH)
}

// The `…Once` functions do the work and return the notice text, so commit-and-push can chain them. `noHooks` is
// Push without hooks (FR-HOOK-5).
export async function pushOnce($: EngineInterface, repo: Repo, noHooks = false): Promise<string> {
  requireBranch(repo)
  const cwd = repo.root
  let args = ['push']
  let target = repo.upstream ?? ''
  let publishTo: string | null = null
  if (!repo.upstream) {
    const remotes = (await git($, ['remote'], { cwd })).stdout.trim().split(/\r?\n/).filter(Boolean)
    const remote = remotes.includes('origin') ? 'origin' : remotes[0]
    if (!remote) throw new Error('No remote configured to push to.')
    args = ['push', '-u', remote, 'HEAD']
    target = `${remote}/${repo.branch}`
    publishTo = remote
  }
  await runPrePush($, repo, noHooks, publishTo)

  await gitOrThrow($, args, { cwd, timeoutMs: NETWORK_TIMEOUT })

  return `Pushed ${repo.branch} to ${target}.`
}

export async function pullOnce($: EngineInterface, repo: Repo, rebase = false): Promise<string> {
  const pulled = await git($, rebase ? ['pull', '--rebase'] : ['pull'], { cwd: repo.root, timeoutMs: NETWORK_TIMEOUT })
  if (pulled.exitCode !== 0) throw await stoppedOrFailed($, repo, pulled, rebase ? 'Pulling with rebase' : 'Pulling')

  // Git's own last line is often about one file ("create mode 100644 …"), so the commits are counted instead.
  const count = await broughtIn($, repo, '@{u}')
  if (count === 0) return UP_TO_DATE

  return `Pulled${count === null ? '' : ` ${plural(count, 'commit')}`}${rebase && repo.ahead > 0 ? ' and rebased' : ''}.`
}

// Pull first so the push is not refused, then push what is still ahead, as VS Code's Sync does.
export async function syncOnce($: EngineInterface): Promise<string> {
  let repo = await requireRepo($)
  if (!repo.upstream) return pushOnce($, repo)

  // A question about the repository file's hook folders comes before the pull, not between pull and push.
  if (repo.ahead > 0) await planHooks($, ['pre-push'], false)
  const pulled = repo.behind
  if (pulled > 0) {
    await pullOnce($, repo)
    repo = await requireRepo($)
  }
  const pushed = repo.ahead
  if (pushed > 0) await pushOnce($, repo)

  const done = [pulled > 0 ? `pulled ${plural(pulled, 'commit')}` : null, pushed > 0 ? `pushed ${pushed}` : null]
    .filter(Boolean)
    .join(', then ')

  return done ? `Synced: ${done}.` : 'Already in sync.'
}

export async function push($: EngineInterface, noHooks = false) {
  await setNotice($, 'ok', await pushOnce($, await requireRepo($), noHooks))
  await refresh($)
}

export async function pull($: EngineInterface) {
  await setNotice($, 'ok', await pullOnce($, await requireRepo($)))
  await refresh($)
}

export async function pullRebase($: EngineInterface) {
  await setNotice($, 'ok', await pullOnce($, await requireRepo($), true))
  await refresh($)
}

export async function sync($: EngineInterface) {
  await setNotice($, 'ok', await syncOnce($))
  await refresh($)
}

export async function fetchAll($: EngineInterface) {
  const repo = await requireRepo($)
  await gitOrThrow($, ['fetch', '--all', '--prune'], { cwd: repo.root, timeoutMs: NETWORK_TIMEOUT })

  await setNotice($, 'ok', 'Fetched from all remotes.')
  await refresh($)
}

export async function fetchPrune($: EngineInterface) {
  const repo = await requireRepo($)
  await gitOrThrow($, ['fetch', '--prune'], { cwd: repo.root, timeoutMs: NETWORK_TIMEOUT })

  await setNotice($, 'ok', 'Fetched, and removed remote branches that no longer exist.')
  await refresh($)
}
