// The Pull requests tab's reads (FR-PR-2, FR-PR-4, FR-PR-7 to FR-PR-9): the list and one pull request's details from
// its host's command-line tool, its files and their diffs from git. None throws: a failure comes back as words.
import type { EngineInterface } from 'claude-code'

import type { FileChange, OwnHost, PullFileDiff, PullRemote, PullRequest, PullSetup, PullSignal, PullsState } from '../types'
import { DIFF_VIEW_BUDGET, NETWORK_TIMEOUT, PULL_FORK_NOTE, PULL_LIMIT } from './constants'
import { failure, git, gitOrThrow } from './git'
import { diffBody } from './helpers/diff'
import { parseNameStatus, parseNumstat, withCounts } from './helpers/parse'
import { detailCalls, listCalls, pullRefs, pullRemotes, setupWords, sshNicknames } from './helpers/pullHosts'
import { markOwn, parseDetails, parsePulls, pullIds, pullPathspecs, remoteTips, signedInAs, type ListedPull } from './helpers/pullRequests'
import { errorText, lastLines, printable } from './helpers/text'
import { hostJson, sshServers, type HostAnswer } from './hosts'

export type PullListRead = Pick<PullsState, 'remotes' | 'remote' | 'rows' | 'hasMore' | 'note' | 'setup' | 'problem'>

// The remotes that stand for different repositories, and the one to read: the one chosen, else the first (FR-PR-2).
async function readRemotes($: EngineInterface, root: string, own: Record<string, OwnHost>, chosen: string | null) {
  const listed = await gitOrThrow($, ['remote', '-v'], { cwd: root })
  const remotes = pullRemotes(listed.stdout, own, await sshServers($, sshNicknames(listed.stdout, own)))

  return { remotes, remote: remotes.find(one => one.name === chosen) ?? remotes[0] }
}

function setupTitle(setup: PullSetup, remote: PullRemote): string {
  return setupWords(setup, remote).title
}

// Which of the list are the person's own and which wait for their review, from the calls that say so. When one of them
// fails the list still shows, with why under it.
async function readOwn($: EngineInterface, remote: PullRemote, listed: ListedPull[]): Promise<{ rows: PullRequest[]; note: string | null }> {
  const { own } = listCalls(remote)
  const ask = async (call: string[] | undefined): Promise<HostAnswer | null> => (call ? hostJson($, remote, call) : null)
  const [mine, waiting, me] = await Promise.all([ask(own.mine), ask(own.waiting), ask(own.me)])
  const value = (answer: HostAnswer | null) => (answer && 'value' in answer ? answer.value : undefined)
  const failed = [mine, waiting, me].find(answer => answer && !('value' in answer))
  const reason = !failed ? null : 'setup' in failed ? setupTitle(failed.setup, remote) : 'problem' in failed ? failed.problem : null

  return {
    rows: markOwn(listed, {
      mine: mine && 'value' in mine ? pullIds(mine.value) : undefined,
      waiting: waiting && 'value' in waiting ? pullIds(waiting.value) : undefined,
      me: remote.host && value(me) !== undefined ? signedInAs(remote.host, value(me)) : undefined,
    }),
    note: reason === null ? null : `Could not tell which are yours or waiting for you: ${reason}`,
  }
}

// The open pull requests of the chosen remote's repository (FR-PR-4). The list is asked for first and alone.
export async function readPullList(
  $: EngineInterface,
  root: string,
  own: Record<string, OwnHost>,
  chosen: string | null,
): Promise<PullListRead> {
  const nothing = { remotes: [], remote: null, rows: null, hasMore: false, note: null, setup: null, problem: null }
  try {
    const { remotes, remote } = await readRemotes($, root, own, chosen)
    if (!remote) return { ...nothing, setup: { kind: 'noRemote', refusedToken: null } }
    const at = { ...nothing, remotes, remote: remote.name }
    try {
      const answer = await hostJson($, remote, listCalls(remote).list)
      if ('setup' in answer) return { ...at, setup: answer.setup }
      if ('problem' in answer) return { ...at, problem: answer.problem }
      const listed = parsePulls(remote, answer.value)
      const read = listed.length > 0 ? await readOwn($, remote, listed) : { rows: [], note: null }

      return { ...at, ...read, hasMore: listed.length >= PULL_LIMIT }
    } catch (error) {
      return { ...at, problem: printable(errorText(error)) }
    }
  } catch (error) {
    return { ...nothing, problem: printable(errorText(error)) }
  }
}

export type PullDetailsRead = { body: string | null; review: PullSignal | null; checks: PullSignal | null; detailsNote: string | null }

// One pull request's description, reviews and checks (FR-PR-7). A part whose call failed is left out, with why.
export async function readPullDetails($: EngineInterface, remote: PullRemote, id: number): Promise<PullDetailsRead> {
  const none = { body: null, review: null, checks: null }
  if (!remote.host) return { ...none, detailsNote: null }
  try {
    const answers = await Promise.all(detailCalls(remote, id).map(call => hostJson($, remote, call)))
    const failed = answers.find(answer => !('value' in answer))
    const reason = !failed || 'value' in failed ? null : 'setup' in failed ? setupTitle(failed.setup, remote) : failed.problem
    const [first] = answers
    if (!first || !('value' in first)) return { ...none, detailsNote: `Could not read its description, reviews and checks: ${reason}` }
    const read = parseDetails(
      remote.host,
      answers.map(answer => ('value' in answer ? answer.value : undefined)),
    )

    return { ...read, detailsNote: reason === null ? null : `Could not read all of its reviews and checks: ${reason}` }
  } catch (error) {
    return { ...none, detailsNote: `Could not read its description, reviews and checks: ${printable(errorText(error))}` }
  }
}

export type PullFilesRead = { base: string | null; head: string | null; files: FileChange[] | null; filesNote: string | null }

async function hasCommit($: EngineInterface, cwd: string, commit: string): Promise<boolean> {
  return (await git($, ['cat-file', '-e', `${commit}^{commit}`], { cwd })).exitCode === 0
}

// The files a pull request changes (FR-PR-8): the tips of its two branches as the remote has them now, fetched only
// when a commit is not here, then what the source added since it left the target. The fetch names no destination, so
// it adds commits and moves no branch.
export async function readPullFiles($: EngineInterface, root: string, remote: PullRemote, pull: PullRequest): Promise<PullFilesRead> {
  const none = { base: null, head: null, files: null }
  try {
    if (!remote.host) return { ...none, filesNote: null }
    const refs = pullRefs(remote.host, pull)
    if (!refs.head) return { ...none, filesNote: PULL_FORK_NOTE }

    const network = { cwd: root, timeoutMs: NETWORK_TIMEOUT }
    const listed = await git($, ['ls-remote', remote.name, refs.base, refs.head], network)
    if (listed.exitCode !== 0) throw new Error(lastLines(failure(listed), 2))
    const tips = remoteTips(listed.stdout)
    const base = tips.get(refs.base)
    const head = tips.get(refs.head)
    if (!base) throw new Error(`${remote.name} no longer has the branch ${pull.target}`)
    if (!head) throw new Error(`${remote.name} no longer has the branch ${pull.source}`)

    const isHere = (await Promise.all([hasCommit($, root, base), hasCommit($, root, head)])).every(Boolean)
    if (!isHere) {
      const fetched = await git($, ['fetch', '--no-tags', '--no-recurse-submodules', '--refmap=', remote.name, refs.base, refs.head], network)
      if (fetched.exitCode !== 0) throw new Error(lastLines(failure(fetched), 2))
    }

    const range = `${base}...${head}`
    const [names, counts] = await Promise.all([
      gitOrThrow($, ['diff', '--name-status', '-z', range], { cwd: root }),
      git($, ['diff', '--numstat', '-z', range], { cwd: root }),
    ])

    return { base, head, files: withCounts(parseNameStatus(names.stdout), parseNumstat(counts.stdout)), filesNote: null }
  } catch (error) {
    return { ...none, filesNote: `Could not read its files: ${printable(errorText(error))}` }
  }
}

// One file's diff between the two commits compared (FR-PR-9).
export async function readPullFileDiff(
  $: EngineInterface,
  root: string,
  range: { base: string; head: string },
  file: FileChange,
): Promise<Omit<PullFileDiff, 'path'>> {
  try {
    const args = ['diff', '--no-color', '--no-ext-diff', `${range.base}...${range.head}`, '--', ...pullPathspecs(file)]
    const result = await gitOrThrow($, args, { cwd: root })

    return diffBody(result.stdout, DIFF_VIEW_BUDGET, result.isStdoutTruncated)
  } catch (error) {
    return { text: '', note: `Could not read the diff: ${printable(errorText(error))}`, isCut: false, lines: 0 }
  }
}
