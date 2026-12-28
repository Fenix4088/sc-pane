// Checkpoints as the tab reads and words them (FR-CKP-*): the text of a checkpoint's commit, its name, which automatic ones
// go, why Restore can't run, and the questions, results and note to Claude. Pure, no `$`.
import type { Checkpoint, CheckpointSettings, FileChange, Repo, RestoreNote } from '../../types'
import { CHECKPOINT_NAME_CHARS, LEFT_OUT_BYTES, PROMPT_NAME_CHARS, REPO_CONFIG, RESTORED_FILES_NAMED, USER_CONFIG } from '../constants'
import { plural, printable, shortSubject, splitPath } from './text'

// What `for-each-ref` prints for each checkpoint: its ref, commit, tree and message, parted by control characters no ref
// or name holds.
export const CHECKPOINT_FORMAT = '%(refname)%1f%(objectname)%1f%(tree)%1f%(contents)%1e'

const SOURCES: Record<string, string> = {
  'task-notification': 'a background task that finished',
  'scheduled-trigger': 'a scheduled prompt',
  peer: 'a message from another session',
  plugin: 'a prompt from a plugin',
}

// Notes the app puts ahead of what the person typed, as the desktop app does when an MCP server did not start. Only
// whole ones at the start go, so a prompt that is about the tag keeps its words.
const APP_NOTES = /^\s*(?:<system-reminder>[\s\S]*?<\/system-reminder>\s*)+/

// The name of the checkpoint a prompt saves: its first line with words on it, or what sent it when the person did not
// (FR-CKP-4).
export function promptName(text: string, source = ''): string {
  const line = text.replace(APP_NOTES, '').split(/\r?\n/).map(one => printable(one).trim()).find(Boolean)

  return `Before: ${SOURCES[source] ?? shortSubject(line ?? 'a prompt with no text', PROMPT_NAME_CHARS)}`
}

export function restoringName(name: string): string {
  return shortSubject(`Before restoring: ${name}`, CHECKPOINT_NAME_CHARS)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// The name the person typed, else the branch and the time (FR-CKP-5).
export function chosenName(text: string, branch: string | null, at: number): string {
  const typed = printable(text).trim()
  if (typed) return shortSubject(typed, CHECKPOINT_NAME_CHARS)
  const date = new Date(at)
  const time = [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':')

  return shortSubject(`${branch ?? 'No branch'}, ${date.getDate()} ${MONTHS[date.getMonth()]} ${time}`, CHECKPOINT_NAME_CHARS)
}

// A checkpoint's commit message: the name, then what the list needs to know about it. The files are JSON, so a name with a
// line break stays on its line.
export function checkpointMessage(checkpoint: Pick<Checkpoint, 'name' | 'isNamed' | 'branch' | 'leftOut'>): string {
  const { name, isNamed, branch, leftOut } = checkpoint
  const lines = [`kind: ${isNamed ? 'named' : 'auto'}`]
  if (branch) lines.push(`branch: ${branch}`)
  if (leftOut.length > 0) lines.push(`left-out: ${JSON.stringify(leftOut)}`)

  return `${name}\n\n${lines.join('\n')}\n`
}

function filesOf(text: string | undefined): string[] {
  try {
    const files: unknown = JSON.parse(text ?? '[]')

    return Array.isArray(files) ? files.filter(file => typeof file === 'string') : []
  } catch {
    return []
  }
}

// Every checkpoint under `refs`, newest first. A ref that is not one of the pane's is left out.
export function parseCheckpoints(output: string, refs: string): Checkpoint[] {
  const rows: Checkpoint[] = []
  for (const record of output.split('\x1e')) {
    const [ref = '', commit = '', tree = '', message = ''] = record.trimStart().split('\x1f')
    const id = ref.startsWith(`${refs}/`) ? ref.slice(refs.length + 1) : ''
    const time = /^(\d+)-[a-z0-9]+$/.exec(id)?.[1]
    if (!time || !commit || !tree) continue
    const [name = '', , ...lines] = message.split('\n')
    const field = (key: string) => lines.find(line => line.startsWith(`${key}: `))?.slice(key.length + 2)
    const kind = field('kind')
    if (kind !== 'named' && kind !== 'auto') continue
    rows.push({
      id,
      commit,
      tree,
      name: printable(name),
      isNamed: kind === 'named',
      branch: field('branch') ?? null,
      leftOut: filesOf(field('left-out')),
      at: Number(time),
    })
  }

  return rows.sort((a, b) => b.at - a.at)
}

// The automatic checkpoints past the newest `keep` (FR-CKP-6). `rows` are newest first; the person's own never go, and the
// one open in the tab waits until it is closed.
export function expired(rows: readonly Checkpoint[], keep: number, openId?: string): Checkpoint[] {
  return rows
    .filter(row => !row.isNamed)
    .slice(keep)
    .filter(row => row.id !== openId)
}

// The working trees that `output`'s refs belong to, other than the main one: the ids git gave them.
export function linkedIds(output: string, refs: string): string[] {
  const start = `${refs}/worktrees/`
  const ids = output
    .split(/\r?\n/)
    .filter(ref => ref.startsWith(start))
    .map(ref => ref.slice(start.length).split('/')[0] ?? '')

  return [...new Set(ids.filter(Boolean))]
}

// How many files each tree differs from now in, from `git diff-tree --stdin`: a line naming the pair, then a line a file.
// The last pair of an answer the engine cut short is left out.
export function parseChangeCounts(output: string, isTruncated: boolean): Map<string, number> {
  const counts = new Map<string, number>()
  let tree = ''
  for (const line of output.split('\n')) {
    const pair = /^([0-9a-f]{40,64}) [0-9a-f]{40,64}$/.exec(line)
    if (pair) {
      tree = pair[1] ?? ''
      counts.set(tree, 0)
    } else if (line && tree) counts.set(tree, (counts.get(tree) ?? 0) + 1)
  }
  if (isTruncated) counts.delete(tree)

  return counts
}

export function sinceText(count: number | undefined): string {
  if (count === undefined) return ''

  return count === 0 ? 'No changes since' : `${plural(count, 'file')} changed since`
}

// What an open checkpoint does not hold (FR-CKP-3), or null: new files over the limit, and repositories inside this one,
// whose paths end in a slash.
export function leftOutText(leftOut: readonly string[]): string | null {
  const listed = (paths: readonly string[], why: string) => {
    if (paths.length === 0) return ''
    const more = paths.length > 5 ? ` and ${paths.length - 5} more` : ''

    return `${paths.slice(0, 5).map(printable).join(', ')}${more} (${why})`
  }
  const parts = [
    listed(leftOut.filter(path => !path.endsWith('/')), `over ${LEFT_OUT_BYTES / 1024 / 1024} MB`),
    listed(leftOut.filter(path => path.endsWith('/')), 'a git repository of its own'),
  ].filter(Boolean)

  return parts.length > 0 ? `Not saved: ${parts.join(', ')}.` : null
}

// Why Restore can't run (FR-CKP-10), or null when it can. `branch`: another one is checked out, so the tab offers to
// switch; `gone`: it can never run; `later`: it can once something else is over.
export type Refusal = { kind: 'branch' | 'gone' | 'later'; text: string }

export function refusal(
  checkpoint: Pick<Checkpoint, 'branch'>,
  repo: Pick<Repo, 'branch' | 'operation'>,
  missing: readonly string[],
  isWorking: boolean,
): Refusal | null {
  const { branch } = checkpoint
  if (!branch) return { kind: 'gone', text: 'No branch was checked out when this was saved. You can read this checkpoint, not restore it.' }
  if (branch !== repo.branch && missing.includes(branch)) {
    return { kind: 'gone', text: `${branch} no longer exists. You can read this checkpoint, not restore it.` }
  }
  if (repo.operation) return { kind: 'later', text: `Finish or abort the ${repo.operation.kind} on the Source Control tab first.` }
  if (branch !== repo.branch) {
    const at = repo.branch === 'detached HEAD' ? 'No branch is checked out' : `You are on ${repo.branch}`

    return { kind: 'branch', text: `${at}. Switch to ${branch} to restore this checkpoint.` }
  }

  return isWorking ? { kind: 'later', text: 'Claude is still working. Stop it or wait, then restore.' } : null
}

export const NOTHING_CHANGED = 'Nothing changed since this checkpoint, so there is nothing to restore.'

// The question before every file goes back (FR-CKP-11): how many change and how many are deleted.
export function restoreQuestion(name: string, files: readonly FileChange[], hasStaged: boolean): string {
  const added = files.filter(file => file.code === 'A').length
  const back = files.length - added
  const goes = back > 0 ? `${plural(back, 'file')} ${back === 1 ? 'goes back to how it was' : 'go back to how they were'}` : ''
  const deleted = added > 0 ? `${goes ? added : plural(added, 'file')} added since ${added === 1 ? 'is' : 'are'} deleted` : ''

  return (
    `Restore “${name}”? ${[goes, deleted].filter(Boolean).join(' and ')}. ` +
    'Your files as they are now are saved first, so you can undo this.' +
    (hasStaged ? ' Nothing stays staged.' : '')
  )
}

// The same for one file (FR-CKP-13), with the word on its button.
export function restoreFileQuestion(name: string, file: FileChange): { text: string; label: string } {
  const shown = printable(splitPath(file.path).name)
  if (file.code === 'A') return { text: `Delete ${shown}? It was not there at “${name}”. It is saved first.`, label: 'Delete' }

  return { text: `Restore ${shown} from “${name}”? The file as it is now is saved first, so you can undo this.`, label: 'Restore' }
}

export function deleteQuestion(name: string): string {
  return `Delete the checkpoint “${name}”? This cannot be undone. Your files stay as they are.`
}

// What a restore did: the files that changed on disk, those of them it deleted, and the ones it left alone, since the
// checkpoint's own ignore rules cover them or a folder with ignored files stands in the way.
export type Restored = { files: string[]; deleted: string[]; kept: string[] }

export function restoredText(name: string, restored: Pick<Restored, 'files' | 'kept'>): string {
  const { files, kept } = restored
  const named = kept.slice(0, 3).map(printable).join(', ')
  const more = kept.length > 3 ? ` and ${kept.length - 3} more` : ''

  return `Restored “${name}”: ${plural(files.length, 'file')}${kept.length > 0 ? `. Left as they are, since git ignores them there: ${named}${more}` : ''}`
}

// The same for one file (FR-CKP-13). It throws when the file could not go back.
export function restoredFileText(name: string, path: string, restored: Restored): string {
  const shown = printable(splitPath(path).name)
  if (restored.deleted.includes(path)) return `Deleted ${shown}, which was not there at “${name}”.`
  if (restored.files.length > 0) return `Restored ${shown} from “${name}”.`

  throw new Error(`${shown} was left as it is: a folder with files git ignores stands in its place.`)
}

export function savedText(checkpoint: Pick<Checkpoint, 'name' | 'leftOut'>): string {
  const without = leftOutText(checkpoint.leftOut)

  return `Saved “${checkpoint.name}”.${without ? ` ${without}` : ''}`
}

// What Claude reads beside the next prompt (FR-CKP-15): which files are no longer as it left them.
export function restoreNoteText(restores: readonly RestoreNote[]): string {
  return restores
    .map(({ name, files, count }) => {
      const more = count > files.length ? `\n- and ${count - files.length} more` : ''

      return (
        `The user restored files from the checkpoint “${name}” in the Source Control pane after your last turn. ` +
        `${plural(count, 'file')} changed on disk, and may differ from what you last read or wrote:\n` +
        `${files.map(file => `- ${file}`).join('\n')}${more}\n` +
        'Read them again before you edit or rely on them. The branch and its commits did not change.'
      )
    })
    .join('\n\n')
}

export function restoreNote(name: string, files: readonly string[]): RestoreNote {
  return { name, files: files.slice(0, RESTORED_FILES_NAMED).map(printable), count: files.length }
}

// The state line (FR-CKP-7): what saves automatically, or why nothing does.
export type CheckpointsLine = { tone: 'success' | 'warning' | 'dim'; lead: string; file: string | null; hint: string }

export function checkpointsLine(settings: CheckpointSettings, saveProblem: string | null): CheckpointsLine {
  if (!settings.auto) {
    return {
      tone: 'dim',
      lead: '● Turned off in',
      file: settings.autoFrom === 'repo' ? REPO_CONFIG : `~/.claude/${USER_CONFIG}`,
      hint: 'Prompts save no checkpoint. Remove checkpoints.auto, or set it to true, to turn this back on.',
    }
  }
  if (saveProblem !== null) return { tone: 'warning', lead: '● The last automatic save failed', file: null, hint: saveProblem }

  return {
    tone: 'success',
    lead: '● Saving before each prompt',
    file: null,
    hint: `Keeps the last ${settings.keep}. Files git ignores are not saved.`,
  }
}
