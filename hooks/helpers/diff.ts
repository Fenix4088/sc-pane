// One file's diff as the diff view draws it (FR-DIFF-*): the git call, the hunks cut to fit, and the order the
// view steps through the changed files. Pure, no `$`.
import type { FileChange, FileDiff } from '../../types'
import { DIFF_VIEW_BUDGET } from '../constants'
import { fileTree } from './tree'

export type DiffSide = FileDiff['side']
export type DiffTarget = { side: DiffSide; path: string }
export type DiffBody = Pick<FileDiff, 'text' | 'note' | 'isCut' | 'lines'>

export const CONFLICT_NOTE = 'This file has conflicts: the Conflicts tab shows both sides, and Claude can resolve them there.'

// What git prints for one file on one side. Staged: the index against HEAD. Not staged: the working tree against
// the index, or for an untracked file the whole file against nothing (`--no-index`, which exits 1 when they
// differ). Never colours, never an external diff tool, whatever the person's git config says.
export function diffArgs(file: FileChange, side: DiffSide): string[] {
  const plain = ['--no-color', '--no-ext-diff']
  if (side === 'staged') return ['diff', '--cached', ...plain, '--', file.path]
  if (file.code === 'U') return ['diff', '--no-index', ...plain, '--', '/dev/null', file.path]

  return ['diff', ...plain, '--', file.path]
}

// The Code element takes tab and newline as its only control characters, and a tree holding another is refused
// whole (NFR-2): Windows line ends lose their \r, and any other control character becomes a space.
export function codeSource(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ')
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/

type Hunk = { header: string; lines: string[] }

// A hunk's header counted again from the lines it keeps, so a hunk cut short (or by git's output limit) still
// parses: ` ` and `-` lines count on the old side, ` ` and `+` on the new, `\ No newline` on neither.
function renumbered(hunk: Hunk): string {
  const match = HUNK_HEADER.exec(hunk.header)
  if (!match) return hunk.header
  const old = hunk.lines.filter(line => line.startsWith(' ') || line.startsWith('-')).length
  const now = hunk.lines.filter(line => line.startsWith(' ') || line.startsWith('+')).length

  return `@@ -${match[1]},${old} +${match[2]},${now} @@${match[3] ?? ''}`
}

// Why a diff has no hunks to draw.
function noHunksNote(lines: string[]): string {
  if (lines.some(line => line.startsWith('Binary files ') || line === 'GIT binary patch')) {
    return 'Binary file: there are no lines to compare.'
  }
  const oldMode = lines.find(line => line.startsWith('old mode '))?.slice('old mode '.length)
  const newMode = lines.find(line => line.startsWith('new mode '))?.slice('new mode '.length)
  if (oldMode && newMode) return `Only its mode changed, from ${oldMode} to ${newMode}.`
  if (lines.some(line => line.startsWith('rename from '))) return 'Renamed, with no change to its lines.'

  return 'No line changes to show.'
}

// git's diff of one file as the Code element reads it: the hunks alone (the `diff --git` header dropped), cut at a
// line to `budget` characters with each kept hunk renumbered. A first line longer than the budget is cut itself.
// `isTruncated` (git's output was cut by the engine) marks the result cut too.
export function diffBody(raw: string, budget = DIFF_VIEW_BUDGET, isTruncated = false): DiffBody {
  const all = codeSource(raw).split('\n')
  // The last newline leaves an empty string; git writes an empty context line as a single space.
  if (all.at(-1) === '') all.pop()
  const start = all.findIndex(line => HUNK_HEADER.test(line))
  if (start < 0) return { text: '', note: noHunksNote(all), isCut: false, lines: 0 }

  const hunks: Hunk[] = []
  for (const line of all.slice(start)) {
    if (HUNK_HEADER.test(line)) hunks.push({ header: line, lines: [] })
    else hunks.at(-1)?.lines.push(line === '' ? ' ' : line)
  }

  const kept: string[] = []
  let used = 0
  let lines = 0
  let isCut = isTruncated
  for (const hunk of hunks) {
    const room = budget - used - hunk.header.length - 1
    let take = 0
    let size = 0
    while (take < hunk.lines.length && size + (hunk.lines[take]?.length ?? 0) + 1 <= room) {
      size += (hunk.lines[take]?.length ?? 0) + 1
      take += 1
    }
    const part = hunk.lines.slice(0, take)
    // Nothing fits yet: the first line is longer than the whole budget, so it is cut to fit rather than lost.
    if (take === 0 && kept.length === 0 && hunk.lines.length > 0 && room > 1) {
      part.push((hunk.lines[0] ?? '').slice(0, room - 1))
      take = 1
    }
    if (take === 0 && hunk.lines.length > 0) {
      isCut = true
      break
    }
    const header = renumbered({ header: hunk.header, lines: part })
    kept.push(header, ...part)
    used += header.length + 1 + part.reduce((sum, line) => sum + line.length + 1, 0)
    lines += part.filter(line => !line.startsWith('\\')).length
    if (take < hunk.lines.length || part.at(-1) !== hunk.lines[take - 1]) {
      isCut = true
      break
    }
  }

  return { text: kept.join('\n'), note: null, isCut, lines }
}

// The files Previous and Next step through, in the order the tab lists them: staged first, then the rest; in the
// tree view in tree order, every folder open.
export function diffOrder(staged: FileChange[], unstaged: FileChange[], isTree: boolean): DiffTarget[] {
  const inOrder = (files: FileChange[]) =>
    isTree ? fileTree(files, () => true).flatMap(row => (row.kind === 'file' ? [row.file] : [])) : files

  return [
    ...inOrder(staged).map(file => ({ side: 'staged' as const, path: file.path })),
    ...inOrder(unstaged).map(file => ({ side: 'changes' as const, path: file.path })),
  ]
}

// Where the file of a diff sits now: on its side, else on the other (it was staged or unstaged), else nowhere (it
// has no changes left, and the view closes).
export function diffSideNow(staged: FileChange[], unstaged: FileChange[], target: DiffTarget): DiffSide | null {
  const has = (side: DiffSide) => (side === 'staged' ? staged : unstaged).some(file => file.path === target.path)
  if (has(target.side)) return target.side
  const other = target.side === 'staged' ? 'changes' : 'staged'

  return has(other) ? other : null
}
