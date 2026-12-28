import type { EngineInterface } from 'claude-code'

import type { Draft, LastCommit, Repo } from '../../types'
import { git, gitOrThrow } from '../git'
import { lastLines } from '../helpers/text'
import { readDraft, refresh, requireRepo, setDraft, setNotice } from '../store'
import { planHooks, runCommitMsg, runPlanned } from './gitHooks'
import { pushOnce, requireBranch } from './remote'

const EMPTY_DRAFT: Draft = { subject: '', body: '' }

// The message git receives on stdin, or null when the box is empty.
function messageOf(draft: Draft): string | null {
  const subject = draft.subject.trim()
  const body = draft.body.trim()
  if (!subject) return null

  return body ? `${subject}\n\n${body}\n` : `${subject}\n`
}

// The engine runs git with repo hooks off. Where the repository has no commit-msg hook the pane runs, or hooks are
// off, and commitlint is installed, the pane runs commitlint itself (FR-COM-6, FR-HOOK-3).
async function commitlint($: EngineInterface, root: string, message: string): Promise<string | null> {
  const cli = `${root}/node_modules/@commitlint/cli/cli.js`
  if (!(await $.fs.exists(cli))) return null

  try {
    const result = await $.process.run(['node', cli], { cwd: root, stdin: message, timeoutMs: 30_000 })
    if (result.exitCode === 0) return null

    const problems = result.stdout
      .split(/\r?\n/)
      .filter(line => line.startsWith('✖') && !/found \d+ problems/.test(line))
      .map(line => line.replace(/^✖\s*/, ''))

    return `commitlint: ${problems.join('; ') || lastLines(result.stdout || result.stderr, 4)}`
  } catch {
    return null // node missing or commitlint broken: commit as git would without the hook
  }
}

// `auto` commits what is staged, or everything when nothing is; `staged` and `all` are the commit menu's
// Commit staged and Commit all (FR-COM-4).
export type CommitMode = 'auto' | 'staged' | 'all'

// Order (FR-HOOK-3): checks; the hooks to run, read before anything changes (the repository file's folders may need
// an answer first); the built-in commitlint check when no commit-msg hook runs; staging; pre-commit; commit-msg,
// which may change the message; the commit. `noHooks` is Commit without hooks: neither hooks nor the built-in check.
export async function commit($: EngineInterface, mode: CommitMode = 'auto', noHooks = false): Promise<string> {
  const draft = await readDraft($)
  const typed = messageOf(draft)
  if (!typed) throw new Error('Write a message or press Generate first.')

  const repo = await requireRepo($)
  if (repo.conflicts > 0) throw new Error('Resolve the merge conflicts first.')
  if (repo.staged.length === 0 && repo.unstaged.length === 0) throw new Error('Nothing to commit.')
  if (mode === 'staged' && repo.staged.length === 0) throw new Error('Nothing is staged: stage files with +, or use Commit all.')

  const plan = await planHooks($, ['pre-commit', 'commit-msg'], noHooks)
  if (!noHooks && plan['commit-msg'].length === 0) {
    const lint = await commitlint($, repo.root, typed)
    if (lint) throw new Error(lint)
  }

  const cwd = repo.root
  const stagesAll = mode === 'all' ? repo.unstaged.length > 0 : mode === 'auto' && repo.staged.length === 0
  if (stagesAll) await gitOrThrow($, ['add', '-A'], { cwd })
  await runPlanned($, repo, plan, 'pre-commit')
  const message = await runCommitMsg($, repo, plan, typed)
  await gitOrThrow($, ['commit', '-F', '-'], { cwd, stdin: message })

  const sha = (await git($, ['rev-parse', '--short', 'HEAD'], { cwd })).stdout.trim()
  await setDraft($, () => EMPTY_DRAFT)
  await refresh($)

  return `Committed ${sha}: ${draft.subject.trim()}`
}

export async function commitWithNotice($: EngineInterface, mode: CommitMode = 'auto', noHooks = false) {
  await setNotice($, 'ok', await commit($, mode, noHooks))
}

export async function commitAndPush($: EngineInterface) {
  requireBranch(await requireRepo($))
  // Any question about the repository file's hook folders comes before the commit, not between commit and push.
  await planHooks($, ['pre-commit', 'commit-msg', 'pre-push'], false)
  const committed = await commit($)
  const pushed = await pushOnce($, await requireRepo($))
  await setNotice($, 'ok', `${committed}. ${pushed}`)
  await refresh($)
}

// Amend and undo rewrite the last commit, so both refuse once a remote holds it (BR-2).
function unpushedLastCommit(repo: Repo, verb: string): LastCommit {
  if (!repo.lastCommit) throw new Error(`There is no commit to ${verb} yet.`)
  if (repo.lastCommit.isPushed) {
    throw new Error(`${repo.lastCommit.hash} is already pushed: ${verb === 'amend' ? 'amending' : 'undoing'} it would rewrite shared history.`)
  }

  return repo.lastCommit
}

// With a message in the box it replaces the last commit's message; empty, it keeps it and only adds what is staged.
// pre-commit and commit-msg run as git runs them on an amend; commit-msg gets the last message when the box is empty,
// and whatever it leaves becomes the message (FR-HOOK-3).
export async function amend($: EngineInterface) {
  const repo = await requireRepo($)
  const last = unpushedLastCommit(repo, 'amend')
  const draft = await readDraft($)
  const typed = messageOf(draft)

  const plan = await planHooks($, ['pre-commit', 'commit-msg'], false)
  const hasCommitMsg = plan['commit-msg'].length > 0
  if (typed && !hasCommitMsg) {
    const lint = await commitlint($, repo.root, typed)
    if (lint) throw new Error(lint)
  }

  await runPlanned($, repo, plan, 'pre-commit')
  const current = hasCommitMsg && !typed ? (await gitOrThrow($, ['log', '-1', '--format=%B'], { cwd: repo.root })).stdout : null
  const message = hasCommitMsg ? await runCommitMsg($, repo, plan, typed ?? current ?? '') : typed
  const args = message ? ['commit', '--amend', '-F', '-'] : ['commit', '--amend', '--no-edit']
  await gitOrThrow($, args, { cwd: repo.root, stdin: message ?? undefined })

  if (typed) await setDraft($, () => EMPTY_DRAFT)
  await setNotice($, 'ok', `Amended ${last.hash}${typed ? `: ${draft.subject.trim()}` : ''}.`)
  await refresh($)
}

// Keeps the undone commit's changes staged and puts its message back in the box.
export async function undoLastCommit($: EngineInterface) {
  const repo = await requireRepo($)
  const last = unpushedLastCommit(repo, 'undo')

  await gitOrThrow($, ['reset', '--soft', 'HEAD~1'], { cwd: repo.root })

  await setDraft($, draft => (draft.subject.trim() ? draft : { subject: last.subject, body: '' }))
  await setNotice($, 'ok', `Undid ${last.hash}: its changes are staged again.`)
  await refresh($)
}
