// An operation git left open (a merge, cherry-pick, revert or rebase that stopped): what git's own files say about
// it, and the pane's words for it (FR-OP-*). Pure: the reading is in `operation.ts`, the abort in `actions/`.
import type { Operation, Repo } from '../../types'
import { plural, printable } from './text'

export type OperationKind = Operation['kind']

// The block's opening word, and the noun for messages.
const WORDS: Record<OperationKind, { doing: string; noun: string }> = {
  merge: { doing: 'Merging', noun: 'merge' },
  'cherry-pick': { doing: 'Cherry-picking', noun: 'cherry-pick' },
  revert: { doing: 'Reverting', noun: 'revert' },
  rebase: { doing: 'Rebasing', noun: 'rebase' },
}

const SHORT_HASH = 7

export function firstLine(text: string): string {
  return printable((text.split(/\r?\n/)[0] ?? '').trim())
}

// The branch named in the message git prepared for a merge ("Merge branch 'main' of … into dev"), or null when the
// person gave a message of their own.
export function mergedName(message: string): string | null {
  return /^Merge (?:remote-tracking )?(?:branch|commit|tag)(?:es|s)? '([^']+)'/.exec(firstLine(message))?.[1] ?? null
}

export function shortHash(text: string): string | null {
  return /^[0-9a-f]{7,64}/.exec(firstLine(text))?.[0].slice(0, SHORT_HASH) ?? null
}

// A rebase's `head-name`: `refs/heads/<branch>`, or `detached HEAD` for a rebase started on no branch.
export function rebasedBranch(text: string): string | null {
  const name = firstLine(text)

  return name.startsWith('refs/heads/') ? name.slice('refs/heads/'.length) : null
}

export function stepOf(at: string, of: string): Operation['step'] {
  const step = { at: Number.parseInt(at, 10), of: Number.parseInt(of, 10) }

  return step.at > 0 && step.of >= step.at ? step : null
}

// What a series of commits left in `sequencer/todo` is doing: its first line is `pick <hash> …` or `revert <hash> …`.
export function seriesKind(todo: string): 'cherry-pick' | 'revert' | null {
  const word = firstLine(todo).split(' ')[0]
  if (word === 'pick' || word === 'p') return 'cherry-pick'

  return word === 'revert' ? 'revert' : null
}

// Which operation a question is about, so that it goes away when that one is over (`ui.confirm`).
export function operationId(operation: Operation): string {
  return `${operation.kind}:${operation.name ?? ''}`
}

export function abortLabel(kind: OperationKind): string {
  return `Abort ${WORDS[kind].noun}`
}

// "merge of main", "cherry-pick of 3f2a9c1", or "rebase" alone when git did not say of what.
function named(operation: Operation): string {
  const { noun } = WORDS[operation.kind]

  return operation.name ? `${noun} of ${operation.name}` : noun
}

export type OperationLine = { title: string; hint: string; command: string | null; after: string | null }

// The block's lines (FR-OP-2): what is open and how far it got, what to do next, the command when only a terminal can
// do it, and what Abort does.
export function operationLine(operation: Operation, repo: Pick<Repo, 'staged' | 'unstaged' | 'conflicts'>): OperationLine {
  const { kind, name, step, series } = operation
  const { doing, noun } = WORDS[kind]
  const isClean = repo.staged.length + repo.unstaged.length === 0
  const title = (state: string) =>
    `${doing}${name ? ` ${name}` : series === 'stays' ? ' a series of commits' : ''}${step ? `, step ${step.at} of ${step.of}` : ''}: ${state}`
  const conflicts = `${plural(repo.conflicts, 'file')} with conflicts`
  const back = `Abort goes back to before the ${noun}.`
  const them = repo.conflicts === 1 ? 'it' : 'them'

  if (kind === 'rebase') {
    return repo.conflicts > 0
      ? {
          title: title(conflicts),
          hint: `Let Claude resolve ${them}, or resolve and stage ${them} yourself. Then run this in a terminal:`,
          command: 'git rebase --continue',
          after: back,
        }
      : { title: title('ready to continue'), hint: 'Run this in a terminal:', command: 'git rebase --continue', after: back }
  }
  // The person committed in the middle of a series: git waits to go on with the rest, and Abort undoes nothing.
  const closes = 'Abort closes the series and keeps the commits already made.'
  if (repo.conflicts > 0) {
    const abort = series === 'stays' ? closes : back
    return { title: title(conflicts), hint: `${resolveHint(repo.conflicts)} ${abort}`, command: null, after: null }
  }
  if (series === 'stays') {
    return { title: title('ready to continue'), hint: 'Run this in a terminal:', command: `git ${kind} --continue`, after: closes }
  }
  if (repo.staged.length > 0) return { title: title('ready to commit'), hint: `Commit to finish the ${noun}, or abort it.`, command: null, after: null }
  // What is changed but not staged may have nothing to do with the operation, so the person says what belongs to it.
  if (!isClean) {
    return { title: title('nothing staged'), hint: `Stage what belongs to the ${noun}, then commit, or abort it.`, command: null, after: null }
  }
  // The pane commits no clean tree, and a merge still has a commit to make.
  if (kind === 'merge') {
    return { title: title('nothing to commit'), hint: 'Run this in a terminal to finish it:', command: 'git commit', after: back }
  }

  return { title: title('nothing to commit'), hint: 'It changes nothing here. Abort to close it.', command: null, after: null }
}

function resolveHint(count: number): string {
  const them = count === 1 ? 'it' : 'them'

  return `Let Claude resolve ${them}, or resolve the ${count === 1 ? 'file' : 'files'} marked ! yourself and stage ${them}.`
}

// The same lines for conflicts with no operation behind them (FR-OP-6): a stash that was put back, or a squashed merge. Git
// has no abort for either. Null when there are no conflicts.
export function strayLine(repo: Pick<Repo, 'conflicts' | 'isStashConflict'>): OperationLine | null {
  if (repo.conflicts === 0) return null
  const hint = resolveHint(repo.conflicts)
  const files = plural(repo.conflicts, 'file')
  if (repo.isStashConflict) return { title: `The stash left conflicts in ${files}`, hint: `${hint} The stash is kept.`, command: null, after: null }

  return { title: `${files} with conflicts`, hint, command: null, after: null }
}

// The question before an abort (BR-1): what is lost, as git behaves. A merge, cherry-pick or revert resets every staged
// file and keeps the rest; a rebase resets every tracked file. Both delete new files that are staged.
export function abortQuestion(operation: Operation, repo: Pick<Repo, 'staged' | 'unstaged' | 'conflicts'>): string {
  const ask = `Abort the ${named(operation)}?`
  if (operation.series === 'stays') return `${ask} The commits already made stay, and so do your changes. The rest of the series is dropped.`

  const undone = operation.series === 'rewinds' ? ' Commits already made in this series are undone too.' : ''
  if (operation.kind === 'rebase') {
    return `${ask} The branch goes back to where it was. Changes to tracked files made since, and new files you staged, are lost. This cannot be undone.`
  }
  if (repo.staged.length === 0 && repo.conflicts === 0) {
    if (undone) return `${ask}${undone} This cannot be undone.`

    return `${ask} ${repo.unstaged.length > 0 ? 'Nothing is staged, so your changes stay.' : 'There are no changes to lose.'}`
  }

  return `${ask} Your conflict fixes and everything staged since are lost, and new files you staged are deleted.${undone} This cannot be undone.`
}

// The status line after an abort: files git left alone are named by number, since they still show in the list.
export function abortedText(operation: Operation, left: number): string {
  if (operation.series === 'stays') return `Closed the ${WORDS[operation.kind].noun} series. The commits already made stay.`

  const kept = left === 1 ? ' 1 file that was not staged is as it was.' : left > 1 ? ` ${left} files that were not staged are as they were.` : ''

  return `Aborted the ${named(operation)}.${kept}`
}

// Why git refused an abort. It will not reset a file staged and then changed again: unstaged, the file is kept; staged
// again, it is reset with the rest.
export function refusedAbort(reason: string): string {
  const path = /Entry '(.+)' not uptodate/.exec(reason)?.[1]
  if (!path) return reason

  return `Git can't abort yet: ${path} was staged, then changed again. Unstage it to keep your version, or stage it again to let Abort discard it.`
}

// Why an action of the pane's own stopped: on conflicts, or on a commit that changes nothing here; null for anything
// else (no name set for the commit, say), which git's own words explain. `isElsewhere` when the tab it was pressed on
// has no block to look at.
export function stopText(doing: string, now: Pick<Repo, 'staged' | 'conflicts' | 'operation'>, isElsewhere: boolean): string | null {
  if (now.conflicts > 0) {
    return `${doing} stopped on conflicts.${isElsewhere ? ' Resolve them on the Conflicts tab, or abort on Source Control.' : ''}`
  }
  const isEmpty = (now.operation?.kind === 'cherry-pick' || now.operation?.kind === 'revert') && now.staged.length === 0

  return isEmpty ? `${doing} changes nothing here.${isElsewhere ? ' Abort it on the Source Control tab.' : ''}` : null
}
