// The Checkpoints tab's actions (FR-CKP-*): saving by hand and before each prompt, reading the list and what changed since
// one, restoring, deleting, and what Claude is told afterwards. The git steps are in `hooks/checkpoints.ts`.
import type { EngineInterface } from 'claude-code'

import type { Checkpoint, CheckpointView, FileChange } from '../../types'
import {
  deleteCheckpoint,
  findPlace,
  listCheckpoints,
  readCheckpoints,
  readSince,
  readSinceDiff,
  requirePlace,
  restoreFiles,
  saveCheckpoint,
  tidyCheckpoints,
  type Place,
} from '../checkpoints'
import { loadSettingsAndReport } from '../config'
import { CHECKPOINT_TIMEOUT, PANE, PROMPT_SAVE_TIMEOUT, RESTORING } from '../constants'
import {
  chosenName,
  NOTHING_CHANGED,
  promptName,
  refusal,
  restoredFileText,
  restoredText,
  restoreNote,
  restoreNoteText,
  restoringName,
  savedText,
} from '../helpers/checkpoints'
import { DEFAULT_SETTINGS } from '../helpers/config'
import { errorText, lastLines, printable } from '../helpers/text'
import {
  busyLabel,
  clearNotice,
  editCheckpointDiff,
  editCheckpoints,
  editCheckpointView,
  editTurns,
  openCheckpointView,
  readCheckpointsState,
  readCheckpointView,
  readConfigState,
  readTab,
  readTurns,
  refresh,
  requireRepo,
  setNotice,
  setUi,
} from '../store'
import type { ConfigOptions } from '../types'
import { switchBranch } from './branch'
import { refreshDiff } from './diff'

const MAIN_LOOP = 'main'

// Counts the reads, so that one overtaken by a later one writes nothing.
let latestRead = 0

// After a save: the automatic ones past the number kept go, but not the one the person has open.
async function tidy($: EngineInterface, place: Place) {
  const { keep } = ((await readConfigState($)).settings ?? DEFAULT_SETTINGS).checkpoints
  await tidyCheckpoints($, place, keep, (await readCheckpointView($))?.checkpoint.id)
}

// The list, then the open checkpoint, read again (FR-CKP-17). `label` shows while it runs, where the person asked for it.
export async function refreshCheckpoints($: EngineInterface, label: string | null = null) {
  latestRead += 1
  const read = latestRead
  if (label) await editCheckpoints($, { reading: label })
  try {
    const place = await findPlace($)
    if (!place) return
    const next = await readCheckpoints($, place)
    if (read !== latestRead) return
    const isSameRoot = (await readCheckpointsState($)).root === place.root
    // A checkpoint left open for another repository is not this one's.
    if (!isSameRoot) await openCheckpointView($, null)
    await editCheckpoints($, { root: place.root, ...next })
    await followList($, next.rows)
  } catch (error) {
    await setNotice($, 'error', `Could not read the checkpoints: ${printable(errorText(error))}`)
  } finally {
    if (label && read === latestRead) await editCheckpoints($, { reading: null })
  }
}

// The open checkpoint after a read of the list: gone when an automatic one expired or another window deleted it.
async function followList($: EngineInterface, rows: readonly Checkpoint[]) {
  const view = await readCheckpointView($)
  if (!view) return
  if (rows.some(row => row.id === view.checkpoint.id)) await readOpened($, view)
  else {
    await openCheckpointView($, null)
    await setNotice($, 'ok', `“${view.checkpoint.name}” is no longer kept.`)
  }
}

// What changed since the open checkpoint, then its open file's diff. Files that can't be read again stay, with why.
async function readOpened($: EngineInterface, view: CheckpointView) {
  const place = await requirePlace($)
  const since = await readSince($, place, view.checkpoint)
  await editCheckpointView($, view, since.files === null ? { filesNote: since.filesNote } : since)

  const now = await readCheckpointView($)
  if (!now?.diff || now.checkpoint.id !== view.checkpoint.id) return
  const { path } = now.diff
  if (now.files && !now.files.some(file => file.path === path)) await editCheckpointView($, now, { diff: null })
  else await readDiffOf($, now, path)
}

async function readDiffOf($: EngineInterface, view: CheckpointView, path: string) {
  if (!view.now) return
  const place = await requirePlace($)
  await editCheckpointDiff($, view, path, await readSinceDiff($, place.root, view.checkpoint.commit, view.now, path))
}

const READING = 'Reading checkpoints…'

// The tab moves at once and the checkpoints are read behind it.
export async function showCheckpointsTab($: EngineInterface) {
  await setUi($, { tab: 'checkpoints' })
  await refreshCheckpoints($, READING)
}

// ↻: sc-pane.json first, since it says what saves automatically (FR-CKP-16).
export async function refreshCheckpointsWithSettings($: EngineInterface, options: ConfigOptions) {
  await clearNotice($)
  const repo = await refresh($)
  if (repo) await loadSettingsAndReport($, repo.root, options)
  await refreshCheckpoints($, READING)
}

export async function refreshCheckpointsIfShown($: EngineInterface) {
  const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
  if (isOpen && (await readTab($)) === 'checkpoints') await refreshCheckpoints($)
}

export async function editCheckpointName($: EngineInterface, text: string) {
  await editCheckpoints($, { text })
}

// Saves one by hand (FR-CKP-5), at any time, also while Claude works. With no name it takes the branch and the time.
async function saveByHand($: EngineInterface, text: string): Promise<string> {
  await restoreEnd($)
  const place = await requirePlace($)
  const saved = await saveCheckpoint($, place, {
    name: (branch, at) => chosenName(text, branch, at),
    isNamed: true,
    limit: CHECKPOINT_TIMEOUT,
  })
  if (!saved) throw new Error('Could not save a checkpoint.')
  await tidy($, place)

  return savedText(saved)
}

export async function saveNamed($: EngineInterface, text = '') {
  const done = await saveByHand($, text)
  await editCheckpoints($, { text: '' })
  await refreshCheckpointsIfShown($)
  await setNotice($, 'ok', done)
}

// `/sc-pane-checkpoint <name>`: saves without opening the pane.
export async function runCheckpointCommand($: EngineInterface, args: string) {
  try {
    const text = await saveByHand($, args)
    void refreshCheckpointsIfShown($).catch(() => undefined)

    return { text }
  } catch (error) {
    return { text: `Could not save a checkpoint: ${printable(errorText(error))}` }
  }
}

// Waits for a restore that is running, so that no save holds half of it and Claude starts on whole files.
async function restoreEnd($: EngineInterface) {
  const until = (await $.clock.now()) + PROMPT_SAVE_TIMEOUT
  while ((await busyLabel($)) === RESTORING && (await $.clock.now()) < until) await $.clock.sleep(100)
}

// The automatic save (FR-CKP-4). It never stops a prompt: a failure shows on the tab's state line and the prompt goes on
// (FR-CKP-18).
async function saveAutomatically($: EngineInterface, options: ConfigOptions, name: string) {
  const place = await findPlace($)
  if (!place) return
  await loadSettingsAndReport($, place.root, options)
  const { checkpoints } = (await readConfigState($)).settings ?? DEFAULT_SETTINGS
  if (!checkpoints.auto) return

  const started = await $.clock.now()
  try {
    const saved = await saveCheckpoint($, place, {
      name: () => name,
      isNamed: false,
      limit: PROMPT_SAVE_TIMEOUT,
      isSkippedWhenSame: true,
    })
    await editCheckpoints($, { saveProblem: null })
    if (saved) void followSave($, place).catch(() => undefined)
  } catch (error) {
    const isLate = (await $.clock.now()) - started >= PROMPT_SAVE_TIMEOUT
    const why = isLate ? `It took more than ${PROMPT_SAVE_TIMEOUT / 1000} seconds.` : printable(lastLines(errorText(error), 2))
    await editCheckpoints($, { saveProblem: why })
  }
}

// What the prompt does not wait for: the old ones go, and the tab, if it shows, is read again.
async function followSave($: EngineInterface, place: Place) {
  await tidy($, place)
  await refreshCheckpointsIfShown($)
}

// As a prompt is sent to an idle session: saved before it goes on, so Claude can't change a file first. One typed while
// Claude works saves nothing here, since the files are half changed; `saveAtTurnStart` does when it gets its own turn.
export async function saveBeforePrompt($: EngineInterface, options: ConfigOptions, text: string, source: string) {
  await restoreEnd($)
  await editTurns($, () => ({ savedFor: promptName(text) }))
  await saveAutomatically($, options, promptName(text, source))
}

export async function saveAtTurnStart($: EngineInterface, options: ConfigOptions, text: string) {
  const name = promptName(text)
  const { savedFor } = await readTurns($)
  await editTurns($, () => ({ savedFor: null }))
  if (text.trim() && savedFor !== name) await saveAutomatically($, options, name)
}

// The loops running now: Restore waits for all of them (FR-CKP-10).
export async function recordTurnStart($: EngineInterface, loop = MAIN_LOOP) {
  await editTurns($, ({ running }) => ({ running: [...running.filter(one => one !== loop), loop] }))
}

export async function recordTurnEnd($: EngineInterface, loop = MAIN_LOOP) {
  await editTurns($, ({ running }) => ({ running: running.filter(one => one !== loop) }))
}

export async function forgetTurns($: EngineInterface) {
  await editTurns($, () => ({ running: [], savedFor: null }))
}

// The session's own word is asked too, so an end the pane did not hear of never blocks Restore for good.
export async function isClaudeWorking($: EngineInterface): Promise<boolean> {
  if ((await readTurns($)).running.length === 0) return false
  try {
    if ((await $.session.info()).state?.status !== 'idle') return true
  } catch {
    return true
  }
  await forgetTurns($)

  return false
}

// What Claude is still to be told of restores (FR-CKP-15), and how many it covers, or null.
export async function untoldRestores($: EngineInterface): Promise<{ text: string; count: number } | null> {
  const { restores } = await readTurns($)

  return restores.length > 0 ? { text: restoreNoteText(restores), count: restores.length } : null
}

export async function restoresTold($: EngineInterface, count: number) {
  await editTurns($, ({ restores }) => ({ restores: restores.slice(count) }))
}

// A checkpoint in place of the list (FR-CKP-8), at once with what the list knew; its files as they are read.
export async function openCheckpoint($: EngineInterface, checkpoint: Checkpoint) {
  await clearNotice($)
  await setUi($, { confirm: null })
  await openCheckpointView($, checkpoint)
  const view = await readCheckpointView($)
  if (view) await readOpened($, view)
}

export async function closeCheckpoint($: EngineInterface) {
  await setUi($, { confirm: null })
  await openCheckpointView($, null)
}

// One of its files' diff in place of the checkpoint (FR-CKP-9).
export async function openCheckpointFile($: EngineInterface, file: FileChange) {
  const view = await readCheckpointView($)
  if (!view) return
  await setUi($, { confirm: null })
  await editCheckpointView($, view, { diff: { path: file.path, text: null, note: null, isCut: false, lines: 0 } })
  await readDiffOf($, view, file.path)
}

export async function closeCheckpointFile($: EngineInterface) {
  const view = await readCheckpointView($)
  if (!view) return
  await setUi($, { confirm: null })
  await editCheckpointView($, view, { diff: null })
}

// Restore and Restore this file ask first (BR-1), or say why they can't run (FR-CKP-10).
export async function askRestore($: EngineInterface, view: CheckpointView, only: string | null) {
  const repo = await requireRepo($)
  const { missing } = await readCheckpointsState($)
  const refused = refusal(view.checkpoint, repo, missing, await isClaudeWorking($))
  if (refused) await setNotice($, 'error', refused.text)
  else if (view.files === null) await setNotice($, 'error', view.filesNote ?? 'Still reading what changed. Press Restore again in a moment.')
  else if (view.files.length === 0) await setNotice($, 'error', NOTHING_CHANGED)
  else {
    await clearNotice($)
    await setUi($, { confirm: only === null ? `checkpoint-restore:${view.checkpoint.id}` : `checkpoint-file:${only}` })
  }
}

// Called only after the person confirmed (BR-1). Everything is read again first: the branch, an open operation and whether
// Claude works can all have changed since the question was asked.
export async function restoreCheckpoint($: EngineInterface, asked: Checkpoint, only: string | null) {
  const repo = await requireRepo($)
  const place = await requirePlace($)
  const checkpoint = (await listCheckpoints($, place)).find(row => row.id === asked.id)
  if (!checkpoint) throw new Error(`“${asked.name}” is no longer kept, so nothing was restored.`)
  const refused = refusal(checkpoint, repo, (await readCheckpointsState($)).missing, await isClaudeWorking($))
  if (refused) throw new Error(refused.text)

  const { name } = checkpoint
  try {
    const restored = await restoreFiles($, place, checkpoint, only, restoringName(name))
    if (restored.files.length > 0) {
      await editTurns($, ({ restores }) => ({ restores: [...restores, restoreNote(name, restored.files)] }))
    }
    if (only === null) {
      await openCheckpointView($, null)
      await setNotice($, 'ok', restoredText(name, restored))
    } else {
      await setNotice($, 'ok', restoredFileText(name, only, restored))
    }
  } finally {
    // The one it saved first may be one too many now.
    await tidy($, place)
    await refresh($)
    await refreshDiff($)
    await refreshCheckpoints($)
  }
}

export async function removeCheckpoint($: EngineInterface, checkpoint: Checkpoint) {
  await deleteCheckpoint($, await requirePlace($), checkpoint.id)
  await openCheckpointView($, null)
  await refreshCheckpoints($)
  await setNotice($, 'ok', `Deleted the checkpoint “${checkpoint.name}”.`)
}

export async function switchToCheckpointBranch($: EngineInterface, branch: string) {
  await switchBranch($, `local:${branch}`)
  await refreshCheckpoints($)
}
