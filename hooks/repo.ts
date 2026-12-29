import type { EngineInterface } from 'claude-code'

import type { Commit, LastCommit, Repo } from '../types'
import { COMMIT_FORMAT, COMMIT_LIMIT, STASH_FORMAT } from './constants'
import { failure, git, userEmail } from './git'
import { STASH_MARKER } from './helpers/conflicts'
import { parseBranches, parseCommits, parseNumstat, parseStashes, parseStatus, withCounts } from './helpers/parse'
import { readOperation } from './operation'

// The files with conflicts looked in for a stash's marker: one is enough, and the first may have been resolved by hand.
const STASH_FILES = 50

// One full read of the repository (FR-READ-*), or null outside a git repository.
export async function readRepo($: EngineInterface): Promise<Repo | null> {
  const top = await git($, ['rev-parse', '--show-toplevel', '--absolute-git-dir'])
  if (top.exitCode !== 0) return null

  const [root = '', gitDir = `${root}/.git`] = top.stdout.trim().split(/\r?\n/)
  const cwd = root
  const status = await git($, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], { cwd })
  if (status.exitCode !== 0) throw new Error(failure(status))

  const parsed = parseStatus(status.stdout)
  // Line counts for the file rows (FR-READ-3), read only for the sides that hold tracked changes, so a clean tree
  // costs no extra call. Untracked files have no diff and show no counts.
  const hasWorktree = parsed.unstaged.some(file => file.code !== 'U' && file.code !== '!')
  const [refs, worktree, index, stashes, originHead, head, pushedTo] = await Promise.all([
    git($, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/heads', 'refs/remotes'], { cwd }),
    hasWorktree ? git($, ['diff', '--numstat', '-z'], { cwd }) : null,
    parsed.staged.length > 0 ? git($, ['diff', '--cached', '--numstat', '-z'], { cwd }) : null,
    git($, ['stash', 'list', `--format=${STASH_FORMAT}`], { cwd }),
    git($, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd }),
    git($, ['log', '-1', '--format=%h%x1f%s'], { cwd }),
    git($, ['branch', '-r', '--contains', 'HEAD'], { cwd }),
  ])

  let lastCommit: LastCommit | null = null
  if (head.exitCode === 0 && head.stdout.trim()) {
    const [hash = '', subject = ''] = head.stdout.trim().split('\x1f')
    // When git cannot answer, count it as pushed: refusing an amend is safer than rewriting shared history.
    lastCommit = { hash, subject, isPushed: pushedTo.exitCode !== 0 || pushedTo.stdout.trim() !== '' }
  }
  const defaultBranch = originHead.exitCode === 0 ? originHead.stdout.trim().replace(/^origin\//, '') || null : null

  let incoming: Commit[] = []
  let outgoing: Commit[] = []
  if (parsed.upstream && (parsed.ahead > 0 || parsed.behind > 0)) {
    const me = await userEmail($, cwd)
    const log = (range: string) => git($, ['log', `--format=${COMMIT_FORMAT}`, '-n', String(COMMIT_LIMIT), range], { cwd })
    const [into, out] = await Promise.all([
      parsed.behind > 0 ? log('HEAD..@{u}') : null,
      parsed.ahead > 0 ? log('@{u}..HEAD') : null,
    ])
    incoming = into ? parseCommits(into.stdout, me) : []
    outgoing = out ? parseCommits(out.stdout, me) : []
  }

  // Where Publish would push, for the line under its button (FR-READ-9): read only while there is no upstream.
  let remote: string | null = null
  if (!parsed.upstream && parsed.branch !== 'detached HEAD') {
    const remotes = await git($, ['remote'], { cwd })
    const names = remotes.exitCode === 0 ? remotes.stdout.split(/\r?\n/).map(name => name.trim()).filter(Boolean) : []
    remote = names.includes('origin') ? 'origin' : (names[0] ?? null)
  }

  // What git has open: a merge, cherry-pick, revert or rebase that stopped (FR-OP-1).
  const operation = await readOperation($, root, gitDir, lastCommit?.hash ?? null)

  // Git does not remember that a stash left conflicts, so its own marker is looked for in the files (FR-OP-6).
  const conflicts = parsed.unstaged.filter(file => file.code === '!').map(file => `:(top,literal)${file.path}`)
  const isStashConflict =
    operation === null &&
    conflicts.length > 0 &&
    (await git($, ['grep', '-q', '-F', '-e', STASH_MARKER, '--', ...conflicts.slice(0, STASH_FILES)], { cwd })).exitCode === 0

  const counted = (result: { exitCode: number; stdout: string } | null) =>
    parseNumstat(result && result.exitCode === 0 ? result.stdout : '')

  return {
    root,
    ...parsed,
    staged: withCounts(parsed.staged, counted(index)),
    unstaged: withCounts(parsed.unstaged, counted(worktree)),
    branches: parseBranches(refs.stdout, parsed.branch),
    incoming,
    outgoing,
    stashes: stashes.exitCode === 0 ? parseStashes(stashes.stdout) : [],
    defaultBranch,
    lastCommit,
    remote,
    operation,
    ...(isStashConflict ? { isStashConflict } : {}),
  }
}

// A value kept from an earlier version of the pane (state outlives a reload) is read as missing (NFR-8).
export function isCurrentRepo(repo: Repo | null): repo is Repo {
  return (
    repo !== null && Array.isArray(repo.incoming) && Array.isArray(repo.branches?.remote) && Array.isArray(repo.stashes)
  )
}
