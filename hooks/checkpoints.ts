// Checkpoints in git (FR-CKP-*): saving the working tree without touching it, listing what was saved, comparing it with the
// files now, and putting files back. The steps, and what each one guards against, were tried with real git first.
import type { EngineInterface, FsEntry } from 'claude-code'

import type { Checkpoint, CheckpointView, FileChange } from '../types'
import {
  CHECKPOINT_IDENTITY,
  CHECKPOINT_REFS,
  CHECKPOINT_TIMEOUT,
  DIFF_VIEW_BUDGET,
  GIT_ENV,
  LEFT_OUT_BYTES,
  SIZED_FOLDERS,
} from './constants'
import { exists, isWindowsHost, listFolder } from './files'
import { failure, git, gitOrThrow } from './git'
import {
  CHECKPOINT_FORMAT,
  checkpointMessage,
  expired,
  linkedIds,
  parseChangeCounts,
  parseCheckpoints,
  type Restored,
} from './helpers/checkpoints'
import { diffBody } from './helpers/diff'
import { parseNameStatus, parseNumstat, withCounts } from './helpers/parse'
import { errorText, printable, splitPath } from './helpers/text'

// Where a repository's checkpoints live: `refs` is this working tree's own part of them, so a linked one has its own.
export type Place = { root: string; gitDir: string; commonDir: string; refs: string }

// How many files are asked about or removed at once.
const BATCH = 50
// An index left behind by a save that was killed goes after an hour.
const STALE_INDEX = 60 * 60 * 1000
const INDEX_NAME = /^sc-pane-(\d+)-[a-z0-9]+\.index(\.lock)?$/

// Paths go to git on its input, separated by NUL and read as they are, so no name is taken for a pattern or an option.
const FROM_STDIN = ['--pathspec-from-file=-', '--pathspec-file-nul']

export async function findPlace($: EngineInterface): Promise<Place | null> {
  const found = await git($, ['rev-parse', '--show-toplevel', '--absolute-git-dir'])
  if (found.exitCode !== 0) return null
  const [root = '', gitDir = `${root}/.git`] = found.stdout.trim().split(/\r?\n/)
  // A linked working tree's own folder is `worktrees/<id>` in the folder it shares with the others, and says so in a file.
  const linked = /[\\/]worktrees[\\/]([^\\/]+)$/.exec(gitDir)
  if (!linked || !(await exists($, `${gitDir}/commondir`))) return { root, gitDir, commonDir: gitDir, refs: `${CHECKPOINT_REFS}/main` }

  return { root, gitDir, commonDir: gitDir.slice(0, linked.index), refs: `${CHECKPOINT_REFS}/worktrees/${linked[1]}` }
}

export async function requirePlace($: EngineInterface): Promise<Place> {
  const place = await findPlace($)
  if (!place) throw new Error('Not a git repository.')

  return place
}

async function inBatches<Item, Result>(items: readonly Item[], action: (item: Item) => Promise<Result>): Promise<Result[]> {
  const results: Result[] = []
  for (let i = 0; i < items.length; i += BATCH) results.push(...(await Promise.all(items.slice(i, i + BATCH).map(action))))

  return results
}

// The milliseconds a git call may still take when all of them together must end by `until` (FR-CKP-18).
async function timeLeft($: EngineInterface, until: number): Promise<number> {
  const left = until - (await $.clock.now())
  if (left <= 0) throw new Error('It took too long.')

  return left
}

function at(place: Place, path: string): string {
  return path ? `${place.root}/${path}` : place.root
}

function uniqueName(now: number): string {
  return `${now}-${Math.random().toString(36).slice(2, 8) || '0'}`
}

// The entries of the folders that hold `paths`, by folder; '' is the root.
async function foldersOf($: EngineInterface, place: Place, paths: readonly string[], limit = Infinity): Promise<Map<string, FsEntry[]>> {
  const dirs = [...new Set(paths.map(path => splitPath(path).dir))].slice(0, limit)

  return new Map(await inBatches(dirs, async (dir): Promise<[string, FsEntry[]]> => [dir, await listFolder($, at(place, dir))]))
}

// The new files a checkpoint leaves out and names (FR-CKP-3): those too large, and repositories of their own inside this
// one, which git would save as a commit's name alone, or refuse. Their paths end in a slash.
async function findLeftOut($: EngineInterface, place: Place, until: number): Promise<string[]> {
  const listed = await gitOrThrow($, ['ls-files', '--others', '--exclude-standard', '-z'], {
    cwd: place.root,
    timeoutMs: await timeLeft($, until),
  })
  const paths = listed.stdout.split('\0').filter(Boolean)
  const files = paths.filter(path => !path.endsWith('/'))
  const folders = await foldersOf($, place, files, SIZED_FOLDERS)
  const large = new Set<string>()
  for (const [dir, entries] of folders) {
    for (const entry of entries) {
      if (entry.kind === 'file' && entry.size > LEFT_OUT_BYTES) large.add((dir ? `${dir}/${entry.name}` : entry.name).normalize('NFC'))
    }
  }

  return [...paths.filter(path => path.endsWith('/')), ...files.filter(path => large.has(path.normalize('NFC')))]
}

// A copy of git's index to work on. git takes a file as unchanged when its size and time are the index's, unless that time
// is as late as the index's own. A copy with a later time of its own would so hide an edit made in the second before it,
// and the checkpoint would hold what the file was. So the copy keeps the index's time; where it did not, it is written anew
// with no times in it, and git reads every file.
async function copyIndex($: EngineInterface, place: Place, copy: string, until: number) {
  const index = `${place.gitDir}/index`
  if (!(await exists($, index))) return
  if (await isWindowsHost($)) await $.fs.copy(index, copy)
  else await $.process.run(['cp', '-p', index, copy], { timeoutMs: await timeLeft($, until) }).catch(() => undefined)
  const seconds = async (path: string) => Math.floor((await $.fs.stat(path)).mtimeMs / 1000)
  if ((await exists($, copy)) && (await seconds(copy)) <= (await seconds(index))) return

  if (await exists($, copy)) await $.fs.remove(copy)
  const entries = await gitOrThrow($, ['ls-files', '--stage', '-z'], { cwd: place.root, timeoutMs: await timeLeft($, until) })
  if (entries.isStdoutTruncated) throw new Error("Could not copy git's index.")
  await gitOrThrow($, ['update-index', '-z', '--index-info'], {
    cwd: place.root,
    env: { ...GIT_ENV, GIT_INDEX_FILE: copy },
    stdin: entries.stdout,
    timeoutMs: await timeLeft($, until),
  })
}

type Snapshot = { tree: string; leftOut: string[] }

// The files as they are now, as a git tree. git works on a copy of its index, so what is staged stays as it is. `forced`
// are paths saved even though git ignores them or they are too large.
async function snapshot($: EngineInterface, place: Place, until: number, forced: readonly string[] = []): Promise<Snapshot> {
  const leftOut = (await findLeftOut($, place, until)).filter(path => !forced.includes(path))
  const index = `${place.gitDir}/sc-pane-${uniqueName(await $.clock.now())}.index`
  const init = { cwd: place.root, env: { ...GIT_ENV, GIT_INDEX_FILE: index } }
  try {
    await copyIndex($, place, index, until)
    const without = leftOut.map(path => `:(exclude,top,literal)${path.replace(/\/$/, '')}`)
    // A line ending git would warn about, or refuse, is no reason to save nothing.
    await gitOrThrow($, ['-c', 'core.safecrlf=false', 'add', '-A', '--', '.', ...without], { ...init, timeoutMs: await timeLeft($, until) })
    if (forced.length > 0) {
      await gitOrThrow($, ['--literal-pathspecs', '-c', 'core.safecrlf=false', 'add', '-f', ...FROM_STDIN], {
        ...init,
        stdin: forced.join('\0'),
        timeoutMs: await timeLeft($, until),
      })
    }
    const written = await gitOrThrow($, ['write-tree'], { ...init, timeoutMs: await timeLeft($, until) })

    return { tree: written.stdout.trim(), leftOut }
  } finally {
    // git leaves a lock beside the index when it is stopped halfway.
    for (const path of [index, `${index}.lock`]) if (await exists($, path)) await $.fs.remove(path).catch(() => undefined)
  }
}

export async function listCheckpoints($: EngineInterface, place: Place, timeoutMs = CHECKPOINT_TIMEOUT): Promise<Checkpoint[]> {
  const listed = await gitOrThrow($, ['for-each-ref', `--format=${CHECKPOINT_FORMAT}`, place.refs], { cwd: place.root, timeoutMs })

  return parseCheckpoints(listed.stdout, place.refs)
}

type SaveOptions = {
  name: (branch: string | null, at: number) => string
  isNamed: boolean
  // How long the whole save may take, in milliseconds.
  limit: number
  // Saves nothing when the files are as the newest checkpoint of the same branch holds them (FR-CKP-4).
  isSkippedWhenSame?: boolean
  forced?: readonly string[]
}

// Saves one (FR-CKP-2), or returns null when there was nothing new to save. The files, the index, the branch and an open
// merge stay as they are; the ref is written last, so a save that fails leaves no checkpoint.
export async function saveCheckpoint($: EngineInterface, place: Place, options: SaveOptions): Promise<Checkpoint | null> {
  const now = await $.clock.now()
  const until = now + options.limit
  const init = async () => ({ cwd: place.root, timeoutMs: await timeLeft($, until) })
  const { tree, leftOut } = await snapshot($, place, until, options.forced)
  const [head, checkedOut] = await Promise.all([
    git($, ['rev-parse', '-q', '--verify', 'HEAD'], await init()),
    git($, ['symbolic-ref', '-q', '--short', 'HEAD'], await init()),
  ])
  const branch = checkedOut.exitCode === 0 ? checkedOut.stdout.trim() || null : null
  if (options.isSkippedWhenSame) {
    const newest = (await listCheckpoints($, place, await timeLeft($, until))).find(row => row.branch === branch)
    if (newest?.tree === tree) return null
  }

  const saved = { name: options.name(branch, now), isNamed: options.isNamed, branch, leftOut }
  const parent = head.exitCode === 0 && head.stdout.trim() ? ['-p', head.stdout.trim()] : []
  const made = await gitOrThrow($, ['commit-tree', tree, ...parent], {
    ...(await init()),
    env: { ...GIT_ENV, ...CHECKPOINT_IDENTITY },
    stdin: checkpointMessage(saved),
  })
  const commit = made.stdout.trim()
  const id = uniqueName(now)
  await gitOrThrow($, ['update-ref', `${place.refs}/${id}`, commit], await init())

  return { id, commit, tree, at: now, ...saved }
}

async function removeRefs($: EngineInterface, place: Place, refs: readonly string[]) {
  if (refs.length === 0) return
  await gitOrThrow($, ['update-ref', '--stdin'], { cwd: place.root, stdin: refs.map(ref => `delete ${ref}\n`).join('') })
}

export async function deleteCheckpoint($: EngineInterface, place: Place, id: string) {
  await removeRefs($, place, [`${place.refs}/${id}`])
}

// After a save (FR-CKP-6): the automatic checkpoints past the last `keep` go, and those of linked working trees that are no
// longer there, and an index an earlier save left behind when it was killed. None of it is worth failing a save for.
export async function tidyCheckpoints($: EngineInterface, place: Place, keep: number, openId?: string) {
  try {
    const old = expired(await listCheckpoints($, place), keep, openId).map(row => `${place.refs}/${row.id}`)
    const all = await gitOrThrow($, ['for-each-ref', '--format=%(refname)', `${CHECKPOINT_REFS}/worktrees`], { cwd: place.root })
    const gone: string[] = []
    for (const id of linkedIds(all.stdout, CHECKPOINT_REFS)) {
      if (!(await exists($, `${place.commonDir}/worktrees/${id}`))) gone.push(`${CHECKPOINT_REFS}/worktrees/${id}/`)
    }
    const orphans = all.stdout.split(/\r?\n/).filter(ref => gone.some(start => ref.startsWith(start)))
    await removeRefs($, place, [...old, ...orphans])

    const now = await $.clock.now()
    for (const { name } of await listFolder($, place.gitDir)) {
      const made = INDEX_NAME.exec(name)?.[1]
      if (made && now - Number(made) > STALE_INDEX) await $.fs.remove(`${place.gitDir}/${name}`).catch(() => undefined)
    }
  } catch {
    // The next save tries again.
  }
}

// What the list shows (FR-CKP-7): the checkpoints, how many files each differs from now in, and which of their branches no
// longer exist. When the files now can't be read, the list still shows, and `note` says why it has no counts.
export type CheckpointsRead = { rows: Checkpoint[]; changed: Record<string, number>; missing: string[]; note: string | null }

export async function readCheckpoints($: EngineInterface, place: Place): Promise<CheckpointsRead> {
  const rows = await listCheckpoints($, place)
  if (rows.length === 0) return { rows, changed: {}, missing: [], note: null }

  const names = [...new Set(rows.flatMap(row => row.branch ?? []))]
  const found = await gitOrThrow($, ['for-each-ref', '--format=%(refname)', ...names.map(name => `refs/heads/${name}`)], { cwd: place.root })
  const heads = new Set(found.stdout.split(/\r?\n/))
  const missing = names.length > 0 ? names.filter(name => !heads.has(`refs/heads/${name}`)) : []

  try {
    const { tree: now } = await snapshot($, place, (await $.clock.now()) + CHECKPOINT_TIMEOUT)
    const trees = [...new Set(rows.map(row => row.tree))]
    const compared = await gitOrThrow($, ['diff-tree', '-r', '--name-only', '--no-renames', '--ignore-submodules=all', '--stdin'], {
      cwd: place.root,
      stdin: trees.map(tree => `${tree} ${now}\n`).join(''),
      timeoutMs: CHECKPOINT_TIMEOUT,
    })
    const counts = parseChangeCounts(compared.stdout, compared.isStdoutTruncated)
    const changed: Record<string, number> = {}
    for (const row of rows) {
      const count = counts.get(row.tree)
      if (count !== undefined) changed[row.id] = count
    }

    return { rows, changed, missing, note: null }
  } catch (error) {
    return { rows, changed: {}, missing, note: `Could not tell what changed since: ${printable(errorText(error))}` }
  }
}

// The files that differ between two trees. A submodule is saved as its commit alone, so it is neither shown nor put back;
// a file that became a link, or the other way round, counts as changed.
async function compare($: EngineInterface, place: Place, from: string, to: string, only: string | null = null): Promise<FileChange[]> {
  const scope = only === null ? [] : ['--', `:(top,literal)${only}`]
  const args = ['diff', '--name-status', '--no-renames', '--ignore-submodules=all', '-z', from, to, ...scope]
  const result = await gitOrThrow($, args, { cwd: place.root, timeoutMs: CHECKPOINT_TIMEOUT })
  if (result.isStdoutTruncated) throw new Error('Too many files changed to list them here.')

  return parseNameStatus(result.stdout).map(file => (file.code === 'T' ? { ...file, code: 'M' } : file))
}

// What changed since a checkpoint (FR-CKP-8). It does not throw: `filesNote` says why the files could not be read.
export async function readSince($: EngineInterface, place: Place, checkpoint: Checkpoint): Promise<Pick<CheckpointView, 'now' | 'files' | 'filesNote'>> {
  try {
    const { tree: now } = await snapshot($, place, (await $.clock.now()) + CHECKPOINT_TIMEOUT)
    const files = await compare($, place, checkpoint.commit, now)
    const args = ['diff', '--numstat', '--no-renames', '--ignore-submodules=all', '-z', checkpoint.commit, now]
    const counts = await git($, args, { cwd: place.root, timeoutMs: CHECKPOINT_TIMEOUT })

    return { now, files: withCounts(files, parseNumstat(counts.exitCode === 0 ? counts.stdout : '')), filesNote: null }
  } catch (error) {
    return { now: null, files: null, filesNote: `Could not read the files: ${printable(errorText(error))}` }
  }
}

// One of those files' diff, from the checkpoint to `now` (FR-CKP-9).
export async function readSinceDiff($: EngineInterface, root: string, from: string, now: string, path: string): Promise<Omit<NonNullable<CheckpointView['diff']>, 'path'>> {
  try {
    const args = ['diff', '--no-color', '--no-ext-diff', '--no-renames', from, now, '--', `:(top,literal)${path}`]
    const result = await gitOrThrow($, args, { cwd: root })

    return diffBody(result.stdout, DIFF_VIEW_BUDGET, result.isStdoutTruncated)
  } catch (error) {
    return { text: '', note: `Could not read the diff: ${printable(errorText(error))}`, isCut: false, lines: 0 }
  }
}

// The files on disk that a restore would write over although no snapshot holds them, since git ignores them now or they are
// too large (FR-CKP-12): one at a path the checkpoint has, or one where the checkpoint has a folder.
async function findHidden($: EngineInterface, place: Place, gone: readonly string[]): Promise<string[]> {
  const ways = gone.map(path => path.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')))
  const folders = await foldersOf($, place, [...new Set(ways.flat())])
  const entryOf = (path: string) => {
    const { name, dir } = splitPath(path)

    return folders.get(dir)?.find(entry => entry.name.normalize('NFC') === name.normalize('NFC'))
  }

  // The first thing on the way that is not a folder: what is past it is not there.
  return [...new Set(ways.flatMap(way => way.find(path => (entryOf(path)?.kind ?? 'dir') !== 'dir') ?? []))]
}

// A folder itself, not a link to one.
async function isFolder($: EngineInterface, path: string): Promise<boolean> {
  try {
    if (!(await $.fs.exists(path))) return false
    const stat = await $.fs.stat(path)

    return stat.kind === 'dir' && !stat.isLink
  } catch {
    return false
  }
}

// Removes files, then the folders that held nothing else, as git does.
async function removeFiles($: EngineInterface, place: Place, paths: readonly string[]) {
  await inBatches(paths, async path => {
    await $.fs.remove(at(place, path)).catch(async (error: unknown) => {
      // One that is gone already is as it should be.
      if (await exists($, at(place, path))) throw error
    })
  })
  const dirs = new Set(paths.flatMap(path => path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'))))
  const deepestFirst = [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)
  for (const dir of deepestFirst) {
    const path = at(place, dir)
    if ((await isFolder($, path)) && (await listFolder($, path)).length === 0) await $.fs.remove(path).catch(() => undefined)
  }
}

async function putFiles($: EngineInterface, place: Place, checkpoint: Checkpoint, paths: readonly string[]) {
  if (paths.length === 0) return
  const args = ['--literal-pathspecs', 'restore', `--source=${checkpoint.commit}`, '--worktree', ...FROM_STDIN]
  await gitOrThrow($, args, { cwd: place.root, stdin: paths.join('\0'), timeoutMs: CHECKPOINT_TIMEOUT })
}

// Which of `paths` git ignores by the rules on disk, tracked or not.
async function ignoredOf($: EngineInterface, place: Place, paths: readonly string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set()
  const checked = await git($, ['check-ignore', '--no-index', '--stdin', '-z'], { cwd: place.root, stdin: paths.join('\0'), timeoutMs: CHECKPOINT_TIMEOUT })
  // 1 says none of them is.
  if (checked.exitCode > 1) throw new Error(failure(checked))

  return new Set(checked.stdout.split('\0').filter(Boolean))
}

function isIgnoreFile(path: string): boolean {
  return splitPath(path).name === '.gitignore'
}

// Nothing stays staged after a restore (FR-CKP-11); one file leaves the others' staging alone. Before the first commit
// there is nothing to reset to, so the index is emptied.
async function unstage($: EngineInterface, place: Place, only: string | null) {
  const init = { cwd: place.root, timeoutMs: CHECKPOINT_TIMEOUT }
  const hasHead = (await git($, ['rev-parse', '-q', '--verify', 'HEAD'], init)).exitCode === 0
  const scope = only === null ? [] : ['--', `:(top,literal)${only}`]
  if (hasHead) await gitOrThrow($, ['reset', '-q', ...scope], init)
  else await gitOrThrow($, ['rm', '-r', '-f', '-q', '--cached', '--ignore-unmatch', ...(only === null ? ['.'] : scope)], init)
}

// Puts back every file, or `only` one, as the checkpoint has it (FR-CKP-11 to 13). The files as they are now are saved
// first, under `safetyName`, and nothing changes when that fails. The branch and its commits stay.
export async function restoreFiles(
  $: EngineInterface,
  place: Place,
  checkpoint: Checkpoint,
  only: string | null,
  safetyName: string,
): Promise<Restored> {
  const first = await snapshot($, place, (await $.clock.now()) + CHECKPOINT_TIMEOUT)
  const gone = (await compare($, place, checkpoint.commit, first.tree, only)).filter(file => file.code === 'D').map(file => file.path)
  const forced = await findHidden($, place, gone)
  const safety = await saveCheckpoint($, place, { name: () => safetyName, isNamed: false, limit: CHECKPOINT_TIMEOUT, forced })
  if (!safety) throw new Error('Could not save your files first, so nothing was restored.')

  try {
    const changes = await compare($, place, checkpoint.commit, safety.commit, only)
    // A file that stands where the checkpoint has a folder goes too, although only that folder's file was asked for.
    const blocking = only === null ? [] : forced.filter(path => path !== only)
    const added = [...changes.filter(file => file.code === 'A').map(file => file.path), ...blocking]
    const back = changes.filter(file => file.code !== 'A').map(file => file.path)

    // The ignore rules go back first, so that a file they cover then, such as a `.env`, is known and left where it is.
    await removeFiles($, place, added.filter(isIgnoreFile))
    await putFiles($, place, checkpoint, back.filter(isIgnoreFile))
    const rest = added.filter(path => !isIgnoreFile(path))
    const ignored = only === null ? await ignoredOf($, place, rest.filter(path => !forced.includes(path))) : new Set<string>()
    await removeFiles($, place, rest.filter(path => !ignored.has(path)))

    // git would remove a folder that stands where the checkpoint has a file, with the ignored files that are all it still
    // holds, so that one file is left out instead.
    const blocked = new Set((await inBatches(back, async path => ((await isFolder($, at(place, path))) ? path : ''))).filter(Boolean))
    const put = back.filter(path => !isIgnoreFile(path) && !blocked.has(path))
    await putFiles($, place, checkpoint, put)
    await unstage($, place, only)

    const gonePaths = added.filter(path => !ignored.has(path))

    return { files: [...gonePaths, ...back.filter(path => !blocked.has(path))], deleted: gonePaths, kept: [...ignored, ...blocked] }
  } catch (error) {
    throw new Error(`The restore stopped partway: ${errorText(error)}\nYour files as they were are in “${safetyName}”.`)
  }
}
