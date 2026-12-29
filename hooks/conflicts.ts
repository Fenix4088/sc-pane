// Files with conflicts, in git and on disk (FR-RES-*): which there are, what Claude is shown of them, writing an answer in
// place of the conflicts, and putting them back. A file is written whole or left exactly as it was. The git calls were
// tried with real git first.
import type { EngineInterface } from 'claude-code'

import type { ConflictAnswer, ConflictFile, ConflictView, Draft, Repo, ResolvedConflict } from '../types'
import { CONFLICT_COMMITS, CONFLICT_DIFF_CHARS, CONFLICT_FILE_BYTES, DIFF_VIEW_BUDGET } from './constants'
import { pathStamp, readText } from './files'
import { failure, git, gitOrThrow } from './git'
import {
  type BareEnds,
  BOM,
  CHANGED_MEANWHILE,
  conflictPaths,
  conflictsOf,
  MARKER_SIZE,
  NOT_SETTLED,
  NOT_TEXT,
  type ParsedConflicts,
  parseConflicts,
  parseMarkerSizes,
  parseStages,
  preparedMessage,
  reasonByEntry,
  reasonByText,
  type SideName,
  sideNames,
  type Stage,
  textOfBytes,
  TOO_LONG,
  UNREADABLE,
  withAnswers,
} from './helpers/conflicts'
import { diffBody } from './helpers/diff'
import { firstLine } from './helpers/operation'
import { errorText, printable } from './helpers/text'

// How many files are read at once.
const BATCH = 20

// A file read for its conflicts: what it holds, how git marks them in it, and git's entries for it.
export type LoadedConflict = { path: string; text: string; parsed: ParsedConflicts; size: number; stages: Stage[] }

async function inBatches<Item, Result>(items: readonly Item[], action: (item: Item) => Promise<Result>): Promise<Result[]> {
  const results: Result[] = []
  for (let i = 0; i < items.length; i += BATCH) results.push(...(await Promise.all(items.slice(i, i + BATCH).map(action))))

  return results
}

// A path as git takes it: from the root, and read as it is, so `[id].tsx` matches itself alone.
function only(path: string): string {
  return `:(top,literal)${path}`
}

export async function readStages($: EngineInterface, root: string): Promise<Map<string, Stage[]>> {
  return parseStages((await gitOrThrow($, ['ls-files', '-u', '-z', '--full-name'], { cwd: root })).stdout)
}

// The length of git's markers in each file that asks for one of its own in `.gitattributes`.
async function readMarkerSizes($: EngineInterface, root: string, paths: readonly string[]): Promise<Map<string, number>> {
  const asked = await git($, ['check-attr', '-z', '--stdin', 'conflict-marker-size'], { cwd: root, stdin: paths.map(path => `${path}\0`).join('') })

  return asked.exitCode === 0 ? parseMarkerSizes(asked.stdout) : new Map<string, number>()
}

// A file's text, or why it can't be worked on.
async function readFileText($: EngineInterface, root: string, path: string): Promise<{ text: string } | { reason: string }> {
  try {
    const stat = await $.fs.stat(`${root}/${path}`)
    if (stat.kind !== 'file') return { reason: UNREADABLE }
    if (stat.size > CONFLICT_FILE_BYTES) return { reason: TOO_LONG }
    const { base64 } = await $.fs.read(`${root}/${path}`, { as: 'bytes' })
    const text = textOfBytes(base64)

    return text === null ? { reason: NOT_TEXT } : { text }
  } catch {
    return { reason: UNREADABLE }
  }
}

// What the tab's list is read from: when none of it changed, neither did the list.
export async function conflictStamps($: EngineInterface, repo: Repo, exclude: readonly string[]): Promise<string> {
  const paths = conflictPaths(repo)
  const stamps = await inBatches(paths, path => pathStamp($, `${repo.root}/${path}`))

  return JSON.stringify([exclude, paths.map((path, index) => [path, stamps[index]])])
}

// Files with conflicts, each with how many it holds, or why it is for the person (FR-RES-2). `loaded` holds the ones
// Claude can take. Reads only.
export async function readConflictFiles(
  $: EngineInterface,
  repo: Repo,
  paths: readonly string[],
  exclude: readonly string[],
): Promise<{ files: ConflictFile[]; loaded: Map<string, LoadedConflict> }> {
  const loaded = new Map<string, LoadedConflict>()
  if (paths.length === 0) return { files: [], loaded }
  const [stages, sizes] = await Promise.all([readStages($, repo.root), readMarkerSizes($, repo.root, paths)])
  const files = await inBatches(paths, async (path): Promise<ConflictFile> => {
    const entries = stages.get(path) ?? []
    const byEntry = reasonByEntry(path, entries, exclude)
    if (byEntry) return { path, count: 0, reason: byEntry }
    const file = await readFileText($, repo.root, path)
    if ('reason' in file) return { path, count: 0, reason: file.reason }
    const size = sizes.get(path) ?? MARKER_SIZE
    const parsed = parseConflicts(file.text, size)
    const reason = reasonByText(parsed)
    if (parsed && !reason) loaded.set(path, { path, text: file.text, parsed, size, stages: entries })

    return { path, count: parsed ? conflictsOf(parsed).length : 0, reason }
  })

  return { files, loaded }
}

// What a rebase builds on, by a branch's name when one stands there: git keeps the commit alone.
async function readOnto($: EngineInterface, repo: Repo): Promise<string | null> {
  if (repo.operation?.kind !== 'rebase') return null
  const gitDir = await readGitDir($, repo.root)
  const hash = firstLine((await readText($, `${gitDir}/rebase-merge/onto`)) || (await readText($, `${gitDir}/rebase-apply/onto`)))
  if (!/^[0-9a-f]{7,64}$/.test(hash)) return null
  const named = await git($, ['for-each-ref', '--points-at', hash, '--format=%(refname:short)', 'refs/heads', 'refs/remotes'], { cwd: repo.root })
  const names = named.stdout.split(/\r?\n/).filter(name => name && !name.endsWith('/HEAD') && name !== 'origin')

  return names[0] ?? hash.slice(0, 7)
}

async function readGitDir($: EngineInterface, root: string): Promise<string> {
  const found = await git($, ['rev-parse', '--absolute-git-dir'], { cwd: root })

  return (found.exitCode === 0 && found.stdout.trim()) || `${root}/.git`
}

export async function readSideNames($: EngineInterface, repo: Repo, labels: ParsedConflicts['labels']): Promise<[SideName, SideName]> {
  return sideNames(repo, labels, await readOnto($, repo))
}

// What each side changed in a file from the version both started with, as short diffs; null when there is no such version
// or git can't say.
export async function readSideChanges($: EngineInterface, root: string, stages: readonly Stage[]): Promise<{ a: string | null; b: string | null }> {
  const id = (stage: number) => stages.find(one => one.stage === stage)?.id
  const base = id(1)
  const compare = async (side: string | undefined) => {
    if (!base || !side) return null
    const diff = await git($, ['diff', '--no-color', '--no-ext-diff', '-U2', base, side], { cwd: root })
    if (diff.exitCode !== 0) return null
    const { text, isCut } = diffBody(diff.stdout, CONFLICT_DIFF_CHARS)

    return text ? `${text}${isCut ? '\n[… the rest is left out …]' : ''}` : null
  }
  const [a, b] = await Promise.all([compare(id(2)), compare(id(3))])

  return { a, b }
}

// The commits behind the conflicts, for the request: a merge's on both sides that touched these files, or the one commit
// being picked, reverted or moved.
export async function readCommits($: EngineInterface, repo: Repo, paths: readonly string[]): Promise<string> {
  const { operation, root } = repo
  if (!operation) return ''
  const plain = ['log', '--no-color', '--no-decorate']
  if (operation.kind === 'merge') {
    const format = '--format=%m %h %s'
    const range = ['-n', String(CONFLICT_COMMITS), '--left-right', format, 'HEAD...MERGE_HEAD', '--', ...paths.map(only)]
    const log = await git($, [...plain, ...range], { cwd: root })
    const lines = log.exitCode === 0 ? log.stdout.split(/\r?\n/).filter(Boolean) : []

    return lines.map(line => `${line.startsWith('<') ? 'Side A' : 'Side B'}: ${printable(line.slice(2))}`).join('\n')
  }
  const ref = { 'cherry-pick': 'CHERRY_PICK_HEAD', revert: 'REVERT_HEAD', rebase: 'REBASE_HEAD' }[operation.kind]
  const log = await git($, [...plain, '-1', '--format=%h %s%n%n%b', ref, '--'], { cwd: root })

  return log.exitCode === 0 ? log.stdout.trim().slice(0, 4_000) : ''
}

// Keeps a file's bytes as they are now in git, so that they can be compared with later and put back. Nothing points to the
// object, so git clears it away in its own time (two weeks, unless the person's settings say otherwise).
export async function keepOriginal($: EngineInterface, root: string, path: string): Promise<string> {
  return (await gitOrThrow($, ['hash-object', '-w', '--no-filters', '--', path], { cwd: root })).stdout.trim()
}

// Whether each side's version ends without a line break, asked only when the file ends in a conflict.
async function readBareEnds($: EngineInterface, root: string, file: LoadedConflict): Promise<BareEnds> {
  if (typeof file.parsed.parts.at(-1) === 'string') return { a: false, b: false }
  const isBare = async (stage: number) => {
    const id = file.stages.find(one => one.stage === stage)?.id
    const blob = id ? await git($, ['cat-file', 'blob', id], { cwd: root }) : null

    return blob !== null && blob.exitCode === 0 && blob.stdout !== '' && !blob.stdout.endsWith('\n')
  }
  const [a, b] = await Promise.all([isBare(2), isBare(3)])

  return { a, b }
}

export type Settled = { path: string; blob: string; stages: string[]; answers: (ConflictAnswer | null)[]; note: string }

// Writes a file with every conflict answered and stages it (FR-RES-7), or says why it was left alone. It is read again
// first: when it, or git's entries for it, are not what Claude was shown, nothing is written. A step that fails puts back
// what was there.
export async function writeAnswers($: EngineInterface, root: string, settled: Settled): Promise<ResolvedConflict | { reason: string }> {
  const { path, blob, note } = settled
  const place = `${root}/${path}`
  const stages = (await readStages($, root)).get(path) ?? []
  if (JSON.stringify(stages.map(one => one.record)) !== JSON.stringify(settled.stages)) return { reason: CHANGED_MEANWHILE }
  // Taken before the file is compared, so that a change made after that makes the write a miss.
  let version: number | undefined
  try {
    version = (await $.fs.stat(place)).version
  } catch {
    return { reason: CHANGED_MEANWHILE }
  }
  const now = await git($, ['hash-object', '--no-filters', '--', path], { cwd: root })
  const file = await readFileText($, root, path)
  if (now.exitCode !== 0 || now.stdout.trim() !== blob || 'reason' in file) return { reason: CHANGED_MEANWHILE }

  const size = (await readMarkerSizes($, root, [path])).get(path) ?? MARKER_SIZE
  const parsed = parseConflicts(file.text, size)
  if (!parsed) return { reason: CHANGED_MEANWHILE }
  const bare = await readBareEnds($, root, { path, text: file.text, parsed, size, stages })
  const text = withAnswers(parsed, settled.answers, bare, size)
  if (text === null) return { reason: NOT_SETTLED }

  const resolved: ResolvedConflict = { path, blob, stages: settled.stages, hasBom: file.text.startsWith(BOM), note }
  if (version === undefined) await $.fs.write(place, text)
  else if (!(await $.fs.write(place, text, { ifVersion: version })).isSet) return { reason: CHANGED_MEANWHILE }
  const added = await git($, ['add', '--', only(path)], { cwd: root })
  if (added.exitCode !== 0) {
    await $.fs.write(place, file.text)
    throw new Error(`Could not stage ${printable(path)}: ${failure(added)}`)
  }

  return resolved
}

// Puts a resolved file's conflicts back (FR-RES-11): git's entries for it, then its text with the markers in.
export async function putBack($: EngineInterface, root: string, file: ResolvedConflict) {
  const kept = await git($, ['cat-file', 'blob', file.blob], { cwd: root })
  if (kept.exitCode !== 0) throw new Error(`Git no longer has ${printable(file.path)} as it was with its conflicts, so nothing was put back.`)
  // A byte order mark can be lost on the way through git's output, so it is put back by hand.
  const text = kept.stdout.startsWith(BOM) ? kept.stdout.slice(1) : kept.stdout
  // The resolved entry goes first (mode 0): git would keep it beside the others, and count the file as resolved.
  const none = '0'.repeat(file.blob.length)
  const records = [`0 ${none}\t${file.path}`, ...file.stages]
  await gitOrThrow($, ['update-index', '-z', '--index-info'], { cwd: root, stdin: records.map(record => `${record}\0`).join('') })
  await $.fs.write(`${root}/${file.path}`, file.hasBom ? `${BOM}${text}` : text)
}

// The message git prepared for the commit that ends the operation (FR-RES-12).
export async function readPreparedMessage($: EngineInterface, root: string): Promise<Draft> {
  return preparedMessage(await readText($, `${await readGitDir($, root)}/MERGE_MSG`))
}

// A resolved file's diff against the last commit, as the tab opens it (FR-RES-10).
export async function readResolvedDiff($: EngineInterface, root: string, path: string): Promise<Pick<ConflictView, 'diff' | 'note'>> {
  try {
    const result = await git($, ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', only(path)], { cwd: root })
    if (result.exitCode !== 0) return { diff: null, note: `Could not read the diff: ${failure(result)}` }

    return { diff: diffBody(result.stdout, DIFF_VIEW_BUDGET, result.isStdoutTruncated), note: null }
  } catch (error) {
    return { diff: null, note: `Could not read the diff: ${errorText(error)}` }
  }
}
