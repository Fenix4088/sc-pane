// Files with conflicts (FR-RES-*): reading git's markers, putting the answers in their place, naming the two sides, why a
// file is for the person to resolve, and the Conflicts tab's words. Pure: git and the disk are in `conflicts.ts`, the
// request to Claude in `conflictPrompt.ts`.
import type { ConflictAnswer, ConflictFile, ConflictSide, ConflictSpot, ConflictsState, Draft, Repo } from '../../types'
import { CONFLICT_CHARS, CONFLICT_VIEW_BUDGET, LOCK_FILES } from '../constants'
import { codeSource } from './diff'
import { operationId, operationLine, strayLine } from './operation'
import { isExcluded } from './template'
import { draftOf, plural, printable, splitPath } from './text'

// One side's lines as the file has them, line ends included, and the number of the first one.
export type SideText = { line: number; text: string }
// `line` is where its first marker stands, `eol` how git ended that marker, which is how the file ends its lines there.
export type Conflict = { line: number; eol: string; a: SideText; b: SideText }
// A file cut at its conflicts, in order: text outside them, and the conflicts. `labels` are what git wrote after the first
// conflict's outer markers.
export type ParsedConflicts = { parts: (string | Conflict)[]; labels: { a: string; b: string } }

export const MARKER_SIZE = 7

type Marker = { kind: 'start' | 'base' | 'middle' | 'end'; label: string }

const MARKER_KIND: Record<string, Marker['kind']> = { '<': 'start', '|': 'base', '=': 'middle', '>': 'end' }

// A line git wrote around a conflict: exactly `size` of one character, then nothing or a space and a name. A longer run is
// not one: git makes the markers of a conflict inside the common version longer.
function markerOf(line: string, size: number): Marker | null {
  const char = line.charAt(0)
  const kind = MARKER_KIND[char]
  if (!kind || !line.startsWith(char.repeat(size)) || line.charAt(size) === char) return null
  const rest = line.replace(/\r?\n$/, '').slice(size)
  if (rest !== '' && (kind === 'middle' || !rest.startsWith(' '))) return null

  return { kind, label: rest.trim() }
}

function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

// Reads the markers, in any of git's three styles (merge, diff3, zdiff3). Null when they can't be read for certain: one is
// missing, out of order, or a line of the file's own looks like one.
export function parseConflicts(text: string, size = MARKER_SIZE): ParsedConflicts | null {
  const parts: ParsedConflicts['parts'] = []
  const labels = { a: '', b: '' }
  let outside = ''
  let open: Conflict | null = null
  let place: 'outside' | 'a' | 'base' | 'b' = 'outside'
  let hasConflict = false
  for (const [index, line] of linesOf(text).entries()) {
    const marker = markerOf(line, size)
    if (!open) {
      if (marker?.kind === 'end') return null
      if (marker?.kind !== 'start') {
        outside += line
        continue
      }
      if (outside) parts.push(outside)
      outside = ''
      open = { line: index + 1, eol: line.endsWith('\r\n') ? '\r\n' : '\n', a: { line: index + 2, text: '' }, b: { line: 0, text: '' } }
      if (!hasConflict) labels.a = marker.label
      place = 'a'
      continue
    }
    if (marker?.kind === 'start') return null
    if (marker?.kind === 'base') {
      if (place !== 'a') return null
      place = 'base'
    } else if (marker?.kind === 'middle') {
      if (place === 'b') return null
      place = 'b'
      open.b.line = index + 2
    } else if (marker?.kind === 'end') {
      if (place !== 'b') return null
      parts.push(open)
      if (!hasConflict) labels.b = marker.label
      hasConflict = true
      open = null
    } else if (place === 'a') open.a.text += line
    else if (place === 'b') open.b.text += line
  }
  if (open) return null
  if (outside) parts.push(outside)

  return { parts, labels }
}

export function conflictsOf(parsed: ParsedConflicts): Conflict[] {
  return parsed.parts.filter(part => typeof part !== 'string')
}

// Whether a text has a line of its own that looks like an outer marker: a file about conflicts, or a test of one. Its
// markers then can't be told from git's.
export function hasMarkers(text: string, size = MARKER_SIZE): boolean {
  return linesOf(text).some(line => {
    const kind = markerOf(line, size)?.kind

    return kind !== undefined && kind !== 'middle'
  })
}

// Whether each side's version of the file ends without a line break. git always ends its last marker with one, so a
// conflict at the end of the file does not say.
export type BareEnds = { a: boolean; b: boolean }

// What an answer puts in a conflict's place, with the file's own line ends.
export function answerText(conflict: Conflict, answer: ConflictAnswer): string {
  if (answer.use === 'A') return conflict.a.text
  if (answer.use === 'B') return conflict.b.text
  if (answer.use === 'AB') return conflict.a.text + conflict.b.text
  if (answer.use === 'BA') return conflict.b.text + conflict.a.text

  return answer.lines.map(line => line + conflict.eol).join('')
}

function isBare(answer: ConflictAnswer, bare: BareEnds): boolean {
  if (answer.use === 'A' || answer.use === 'BA') return bare.a
  if (answer.use === 'B' || answer.use === 'AB') return bare.b

  return bare.a && bare.b
}

// The file with every conflict answered and nothing else changed, or null when an answer is missing or leaves a marker in.
export function withAnswers(parsed: ParsedConflicts, answers: readonly (ConflictAnswer | null | undefined)[], bare: BareEnds, size = MARKER_SIZE): string | null {
  const { parts } = parsed
  let next = 0
  let text = ''
  for (const [index, part] of parts.entries()) {
    if (typeof part === 'string') {
      text += part
      continue
    }
    const answer = answers[next]
    next += 1
    if (!answer) return null
    if (answer.lines.some(line => markerOf(line, size))) return null
    const written = answerText(part, answer)
    text += index === parts.length - 1 && isBare(answer, bare) ? written.replace(/\r?\n$/, '') : written
  }
  if (answers.length !== next || hasMarkers(text, size)) return null

  return text
}

// A file's bytes as text, or null when they are not text that reads back the same: a NUL, or anything that is not UTF-8. A
// byte order mark stays in the text.
export function textOfBytes(base64: string): string | null {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  if (bytes.includes(0)) return null
  const start = hasBomBytes(bytes) ? 3 : 0
  const text = (start > 0 ? BOM : '') + new TextDecoder().decode(bytes.subarray(start))
  const back = new TextEncoder().encode(text)
  if (back.length !== bytes.length || back.some((byte, index) => byte !== bytes[index])) return null

  return text
}

export const BOM = '\uFEFF'

function hasBomBytes(bytes: Uint8Array): boolean {
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
}

// git's entries for a file with conflicts, as `git ls-files -u -z` prints them and `git update-index -z --index-info` takes
// them back: stage 1 is the common version, 2 the checked-out side, 3 the other.
export type Stage = { mode: string; id: string; stage: number; record: string }

export function parseStages(stdout: string): Map<string, Stage[]> {
  const files = new Map<string, Stage[]>()
  for (const record of stdout.split('\0').filter(Boolean)) {
    const match = /^(\d+) ([0-9a-f]+) ([123])\t([^]+)$/.exec(record)
    if (!match) continue
    const [, mode = '', id = '', stage = '', path = ''] = match
    files.set(path, [...(files.get(path) ?? []), { mode, id, stage: Number(stage), record }])
  }

  return files
}

// The marker size each file asks for in `.gitattributes`, from `git check-attr -z --stdin conflict-marker-size`.
export function parseMarkerSizes(stdout: string): Map<string, number> {
  const fields = stdout.split('\0')
  const sizes = new Map<string, number>()
  for (let at = 0; at + 2 < fields.length; at += 3) {
    const size = Number.parseInt(fields[at + 2] ?? '', 10)
    if (size > 0) sizes.set(fields[at] ?? '', size)
  }

  return sizes
}

// Why a file is for the person, from its entries and its name alone (FR-RES-2), or null when its text has to be read. Each
// says what to do.
export function reasonByEntry(path: string, stages: readonly Stage[], exclude: readonly string[]): string | null {
  const has = (stage: number) => stages.some(one => one.stage === stage)
  if (stages.some(one => one.mode === '160000')) return 'Submodule: check out the commit you want, then stage it.'
  if (stages.some(one => one.mode === '120000')) return 'Link: point it where it should go, then stage it.'
  if (!has(2) || !has(3)) {
    return has(1) && (has(2) || has(3))
      ? 'Deleted on one side: keep it or delete it, then stage it.'
      : 'Renamed on both sides: keep the one you want, then stage it.'
  }
  if (LOCK_FILES.includes(splitPath(path).name.toLowerCase())) return 'Lock file: take one side, then reinstall.'
  if (isExcluded(path, exclude)) return 'Left out by generate.exclude in sc-pane.json: resolve it yourself.'

  return null
}

export const NOT_TEXT = 'Not UTF-8 text: take one side, or resolve it in its own editor.'
export const NO_MARKERS = 'No conflict markers left: stage it when it is ready.'
export const UNCLEAR_MARKERS = "Its conflict markers can't be read for certain: resolve it in your editor."
export const TOO_LONG = 'Too long for one request: resolve it in your editor.'
export const UNREADABLE = 'It could not be read: resolve it in your editor.'
export const CHANGED_MEANWHILE = 'It changed while Claude was working, so it was left as it is.'
export const NOT_SETTLED = 'Claude could not settle it. Say more in the field and try again, or resolve it yourself.'
export const KEPT_BY_YOU = 'You are resolving this one.'
export const CLAUDE_BUSY = 'Claude is still working. Stop it or wait, then resolve.'

// Why a file is for the person, from its text.
export function reasonByText(parsed: ParsedConflicts | null): string | null {
  if (!parsed) return UNCLEAR_MARKERS
  const conflicts = conflictsOf(parsed)
  if (conflicts.length === 0) return NO_MARKERS
  const size = conflicts.reduce((sum, one) => sum + one.a.text.length + one.b.text.length, 0)

  return size > CONFLICT_CHARS ? TOO_LONG : null
}

// What each side is called (FR-RES-3): by branch or commit, never "ours" and "theirs", which git swaps in a rebase.
// `labels` are git's own words from the markers, `onto` the branch or commit a rebase builds on. `model` says it to Claude.
export type SideName = { name: string; role: string; model: string }

export function sideNames(repo: Repo, labels: ParsedConflicts['labels'], onto: string | null): [SideName, SideName] {
  const { operation, branch } = repo
  const mine: SideName = { name: branch, role: 'your branch', model: "the developer's branch, checked out now" }
  if (operation?.kind === 'rebase') {
    return [
      { name: onto ?? 'the new base', role: 'the new base', model: 'what the branch is being rebased onto, with the commits already moved' },
      { name: operation.name ?? 'your commit', role: 'your commit', model: "the developer's own commit, being moved onto side A" },
    ]
  }
  if (operation?.kind === 'cherry-pick') {
    return [mine, { name: operation.name ?? 'the commit', role: 'the commit picked', model: 'the commit being cherry-picked' }]
  }
  if (operation?.kind === 'revert') {
    return [
      mine,
      { name: `before ${operation.name ?? 'the commit'}`, role: 'after the revert', model: 'the code as it was before the commit being reverted' },
    ]
  }
  if (!operation && repo.isStashConflict) return [mine, { name: 'stash', role: 'from the stash', model: "the developer's own stashed changes, being put back" }]

  const other = operation?.name ?? (/^[0-9a-f]{12,}$/.test(labels.b) ? labels.b.slice(0, 7) : labels.b || 'the other side')
  // A pull merges the branch of the same name from the remote.
  const isSame = other === branch

  return [mine, { name: isSame ? (repo.upstream ?? `${other} on the remote`) : other, role: 'coming in', model: 'being merged into side A' }]
}

// Both sides as they are drawn, each cut at a line to `limit` characters.
export function sidesOf(conflict: Conflict, names: readonly [SideName, SideName], limit = CONFLICT_VIEW_BUDGET): ConflictSide[] {
  return [conflict.a, conflict.b].map((side, index) => ({
    name: printable(names[index]?.name ?? ''),
    role: names[index]?.role ?? '',
    line: side.line,
    text: cutLines(codeSource(side.text).replace(/\n$/, ''), limit),
  }))
}

// The conflicts as the tab draws them, as many as fit in `budget` characters. The first always shows, cut at a line.
export function spotsOf(parsed: ParsedConflicts, names: readonly [SideName, SideName], budget = CONFLICT_VIEW_BUDGET): { spots: ConflictSpot[]; hidden: number } {
  const conflicts = conflictsOf(parsed)
  const spots: ConflictSpot[] = []
  let left = budget
  for (const conflict of conflicts) {
    const sides = sidesOf(conflict, names)
    const size = sides.reduce((sum, side) => sum + side.text.length, 0)
    if (size > left && spots.length > 0) break
    spots.push({ line: conflict.line, sides: size > left ? sidesOf(conflict, names, Math.floor(left / 2)) : sides })
    left -= size
  }

  return { spots, hidden: conflicts.length - spots.length }
}

function cutLines(text: string, limit: number): string {
  if (text.length <= limit) return text
  const cut = text.slice(0, limit)

  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0)) || cut}\n…`
}

// Names the operation and the commit the conflicts belong to. A commit, an abort and a rebase's next step each change it.
export function conflictsKey(repo: Repo): string {
  const { operation, lastCommit, branch } = repo

  return JSON.stringify([operation ? operationId(operation) : 'none', operation?.step ?? null, lastCommit?.hash ?? null, branch])
}

export function conflictPaths(repo: Repo): string[] {
  return repo.unstaged.filter(file => file.code === '!').map(file => file.path)
}

// Whether what is stored belongs to the repository as it stands.
export function isSameConflicts(repo: Repo, state: ConflictsState): boolean {
  return state.root === repo.root && state.key === conflictsKey(repo)
}

// The files Claude resolved that Undo can still put back: one with conflicts again is not among them.
export function undoable(repo: Repo, state: ConflictsState): ConflictsState['resolved'] {
  if (!isSameConflicts(repo, state)) return []
  const open = new Set(conflictPaths(repo))

  return state.resolved.filter(file => !open.has(file.path))
}

// The tab shows while there is something on it: files with conflicts, or Claude's work to check or undo (FR-RES-1).
export function hasConflictsTab(repo: Repo | null, state: ConflictsState): boolean {
  return repo !== null && (repo.conflicts > 0 || undoable(repo, state).length > 0)
}

// The files in the tab's lists: one for the person, by what it is or by what came of it, in `left` with the reason, one that
// waits for an answer in `waiting`, and one Claude has still to take in `open`.
export type ConflictLists = { open: ConflictFile[]; waiting: ConflictFile[]; left: ConflictFile[] }

export function conflictLists(state: ConflictsState): ConflictLists {
  const asked = new Set(state.questions.map(question => question.path))
  const lists: ConflictLists = { open: [], waiting: [], left: [] }
  for (const file of state.files) {
    const reason = state.left[file.path]?.reason ?? file.reason
    if (reason) lists.left.push({ ...file, reason })
    else if (asked.has(file.path)) lists.waiting.push(file)
    else lists.open.push(file)
  }

  return lists
}

// The files Resolve all conflicts sends: those Claude has not tried and those it could not settle. The ones the person kept
// go only when there are no others, so that a file kept by mistake can still be given back.
export function forClaude(state: ConflictsState): ConflictFile[] {
  const able = state.files.filter(file => file.reason === null)
  const free = able.filter(file => !state.left[file.path]?.isMine)

  return free.length > 0 ? free : able
}

// Whether a refresh found the last conflict of a merge, cherry-pick or revert resolved. A rebase makes its own commit, with
// the message it has, and a stash makes none.
export function isConflictsOver(before: Repo | null, now: Repo): boolean {
  if (!before || before.root !== now.root || before.conflicts === 0 || now.conflicts > 0) return false
  const { operation } = now

  return operation !== null && operation !== undefined && operation.kind !== 'rebase' && conflictsKey(before) === conflictsKey(now)
}

// The files in the order the lists show them, which Previous and Next follow.
export function viewOrder(repo: Repo, state: ConflictsState): { path: string; isResolved: boolean }[] {
  const lists = conflictLists(state)
  const plain = (files: ConflictFile[]) => files.map(({ path }) => ({ path, isResolved: false }))

  return [
    ...plain(lists.open),
    ...plain(lists.waiting),
    ...undoable(repo, state).map(({ path }) => ({ path, isResolved: true })),
    ...plain(lists.left),
  ]
}

export function openQuestion(state: ConflictsState): number {
  return state.questions.findIndex(question => !question.isAnswered)
}

export type ConflictsLine = { tone: 'warning' | 'success'; title: string; hint: string | null; command: string | null; after: string | null }

function them(count: number): string {
  return count === 1 ? 'it' : 'them'
}

// The tab's state line and what stands under it (FR-RES-5): a question, the work done, or what is open.
export function conflictsLine(repo: Repo, state: ConflictsState): ConflictsLine {
  const plain = { command: null, after: null }
  const open = (repo.operation ? operationLine(repo.operation, repo) : strayLine(repo)) ?? { title: '', command: null }
  const question = openQuestion(state)
  if (question >= 0 && !state.working) {
    return {
      tone: 'warning',
      title: `Claude needs your answer: question ${question + 1} of ${state.questions.length}`,
      hint: 'A file with a question stays as it is until you answer.',
      ...plain,
    }
  }
  if (state.working) return { tone: 'warning', title: open.title, hint: null, ...plain }

  const done = undoable(repo, state).length
  if (done === 0) {
    const hint =
      forClaude(state).length > 0
        ? 'Claude resolves what it is sure of and asks you about the rest. Nothing is committed.'
        : "Claude can't resolve these for you. Each says why, and what to do."
    return { tone: 'warning', title: open.title, hint, ...plain }
  }

  // What comes after: a command only a terminal can run, or a commit.
  const { command } = open
  const finish = command ? 'run this in a terminal:' : repo.operation ? 'commit on Source Control.' : null
  if (repo.conflicts > 0) {
    const waits = conflictLists(state).open.length > 0
    const are = done === 1 ? 'It is' : 'They are'
    const rest = repo.conflicts === 1 ? 'the file left to you' : 'the files left to you'
    const hint = waits
      ? `${are} staged, not committed. Press Resolve all conflicts again for the rest.`
      : `${are} staged, not committed. Check ${them(done)}${finish ? `, resolve ${rest}, then ${finish}` : ` and resolve ${rest}. The stash is kept.`}`

    return { tone: 'success', title: `Claude resolved ${done} of ${plural(done + repo.conflicts, 'file')}`, hint, command: waits ? null : command, after: null }
  }

  const mine = state.seen.length - done
  const who = `Claude resolved ${plural(done, 'file')}${mine > 0 ? ` and you resolved ${mine}` : ''}. Check ${them(done + Math.max(mine, 0))}`
  if (command) {
    const after = repo.operation?.kind === 'rebase' ? 'If a later step stops on conflicts, they show here.' : null
    return { tone: 'warning', title: open.title, hint: `${who}, then ${finish}`, command, after }
  }
  const hint = finish ? `${who}, then ${finish}` : `${who} on Source Control.${repo.isStashConflict ? ' The stash is kept.' : ''}`

  return { tone: 'success', title: 'All conflicts are resolved', hint, ...plain }
}

// The question before Undo (BR-1, FR-RES-11).
export function undoQuestion(repo: Repo, state: ConflictsState): string {
  const done = undoable(repo, state)
  const files = new Set([...done.map(file => file.path), ...conflictPaths(repo)])
  const mine = state.seen.filter(path => !files.has(path))
  const one = mine[0]
  const kept =
    mine.length === 1 && one ? ` ${printable(splitPath(one).name)} stays as it is.` : mine.length > 1 ? ` The ${mine.length} files you resolved stay as they are.` : ''
  const only = done.length === 1 ? done[0] : undefined
  const place = only ? printable(splitPath(only.path).name) : `the ${done.length} files Claude resolved`

  return `Put the conflicts back in ${place}? ${only ? "Claude's" : 'Its'} work is lost, and so is anything you changed in ${them(done.length)} since.${kept}`
}

export function undoneText(count: number): string {
  return `Put the conflicts back in ${plural(count, 'file')}.`
}

// The message git prepared for the commit that ends a merge, cherry-pick or revert, without its comment lines, which git
// takes out only when its own editor ran (FR-RES-12).
export function preparedMessage(text: string): Draft {
  const lines = text
    .split(/\r?\n/)
    .filter(line => !line.startsWith('#'))
    .join('\n')

  return draftOf(lines.trim())
}

// What the developer is doing, for the request (FR-RES-6).
export function doingText(repo: Repo, sides: readonly [SideName, SideName]): string {
  const { operation } = repo
  const name = printable(operation?.name ?? '')
  const on = printable(repo.branch)
  if (operation?.kind === 'merge') return `The developer is merging ${printable(sides[1].name)} into ${on}, and git stopped on conflicts.`
  if (operation?.kind === 'cherry-pick') return `The developer is cherry-picking commit ${name} onto ${on}, and git stopped on conflicts.`
  if (operation?.kind === 'revert') {
    return `The developer is reverting commit ${name} on ${on}, which means taking its changes out again, and git stopped on conflicts.`
  }
  if (operation?.kind === 'rebase') {
    return `The developer is rebasing ${name || 'their commits'} onto ${printable(sides[0].name)}, and git stopped on conflicts in one of the commits it moves.`
  }
  if (repo.isStashConflict) return `The developer is putting stashed changes back on ${on}, and git stopped on conflicts.`

  return `The developer is bringing changes into ${on}, and git stopped on conflicts.`
}

// git's own line at the end of a stash's conflict, which nothing else writes: how a stash is told from a squashed merge.
export const STASH_MARKER = '>>>>>>> Stashed changes'
