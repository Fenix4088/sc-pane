// The pane's state: every `$.state` value is declared, read and written here and nowhere else.
// The validator only follows an atom read or written in the file that declares it, so other files go
// through these functions. Reads made while drawing subscribe the pane; writes come from handlers.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type {
  Checkpoint,
  CheckpointsState,
  CheckpointView,
  ConfigState,
  ConflictsState,
  ConflictView,
  Draft,
  FileDiff,
  GitHooksState,
  GraphState,
  HarnessFile,
  HarnessState,
  HookRun,
  Notice,
  OpenBranchList,
  PaneUi,
  Prompt,
  PullFileDiff,
  PullsState,
  PullView,
  Repo,
  TurnsState,
} from '../types'
import {
  CHECKPOINTS_START,
  CONFIG_START,
  CONFLICTS_START,
  GIT_HOOKS_START,
  GRAPH_START,
  HARNESS_START,
  PANE_UI_START,
  PULLS_START,
  TRUST_KEY,
  TURNS_START,
} from './constants'
import { readPreparedMessage } from './conflicts'
import { DEFAULT_SETTINGS } from './helpers/config'
import { hasConflictsTab, isConflictsOver } from './helpers/conflicts'
import { errorText } from './helpers/text'
import { isCurrentRepo, readRepo } from './repo'

const repoState = atom({ plugin: 'sc-pane', key: 'repo' } as const, null)
const draftState = atom({ plugin: 'sc-pane', key: 'draft' } as const, { subject: '', body: '' })
const busyState = atom({ plugin: 'sc-pane', key: 'busy' } as const, null)
const noticeState = atom({ plugin: 'sc-pane', key: 'notice' } as const, null)
const uiState = atom({ plugin: 'sc-pane', key: 'ui' } as const, PANE_UI_START)
const diffState = atom({ plugin: 'sc-pane', key: 'diff' } as const, null)
const graphState = atom({ plugin: 'sc-pane', key: 'graph' } as const, GRAPH_START)
const configState = atom({ plugin: 'sc-pane', key: 'config' } as const, CONFIG_START)
const gitHooksState = atom({ plugin: 'sc-pane', key: 'gitHooks' } as const, GIT_HOOKS_START)
const harnessState = atom({ plugin: 'sc-pane', key: 'harness' } as const, HARNESS_START)
const harnessFileState = atom({ plugin: 'sc-pane', key: 'harnessFile' } as const, null)
const pullsState = atom({ plugin: 'sc-pane', key: 'pulls' } as const, PULLS_START)
const pullViewState = atom({ plugin: 'sc-pane', key: 'pullView' } as const, null)
const checkpointsState = atom({ plugin: 'sc-pane', key: 'checkpoints' } as const, CHECKPOINTS_START)
const checkpointViewState = atom({ plugin: 'sc-pane', key: 'checkpointView' } as const, null)
const conflictsState = atom({ plugin: 'sc-pane', key: 'conflicts' } as const, CONFLICTS_START)
const conflictViewState = atom({ plugin: 'sc-pane', key: 'conflictView' } as const, null)
const turnsState = atom({ plugin: 'sc-pane', key: 'turns' } as const, TURNS_START)

// `stored` is whatever was saved, `repo` the same only when it has the current shape.
export type PaneView = {
  stored: Repo | null
  repo: Repo | null
  draft: Draft
  busy: string | null
  notice: Notice | null
  ui: PaneUi
  diff: FileDiff | null
  config: ConfigState
  gitHooks: GitHooksState
}

export type GraphView = Omit<PaneView, 'draft' | 'ui' | 'diff' | 'config' | 'gitHooks'> & {
  graph: GraphState
  branchList: OpenBranchList | null
}

// Everything the Source Control pane draws from, in one read.
export async function readPaneView($: EngineInterface): Promise<PaneView> {
  const stored = await read($, repoState)
  const draft = await read($, draftState)
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  // A value saved by an earlier version of the pane may lack the newer fields.
  const saved: Partial<PaneUi> = await read($, uiState)
  const diff = await readDiff($)
  const config = await readConfigState($)
  const gitHooks = await readGitHooksState($)

  return {
    stored,
    repo: isCurrentRepo(stored) ? stored : null,
    draft,
    busy,
    notice,
    ui: { ...PANE_UI_START, ...saved },
    diff,
    config,
    gitHooks,
  }
}

// The last resolve of the sc-pane.json files (FR-CFG-*); read while drawing, it subscribes the pane to it.
export async function readConfigState($: EngineInterface): Promise<ConfigState> {
  const saved: Partial<ConfigState> | null = await read($, configState)
  const config = { ...CONFIG_START, ...saved }
  // Settings saved by an earlier version may lack the newer keys (`hooks`, `pullHosts`, `checkpoints`, `conflicts`).
  const settings = config.settings
    ? {
        ...DEFAULT_SETTINGS,
        ...config.settings,
        hooks: { ...DEFAULT_SETTINGS.hooks, ...config.settings.hooks },
        checkpoints: { ...DEFAULT_SETTINGS.checkpoints, ...config.settings.checkpoints },
        conflicts: { ...DEFAULT_SETTINGS.conflicts, ...config.settings.conflicts },
      }
    : null

  return { ...config, settings }
}

export async function setConfigState($: EngineInterface, next: ConfigState) {
  await update($, configState, () => next)
}

// Everything the Graph pane draws from, in one read.
export async function readGraphView($: EngineInterface): Promise<GraphView> {
  const stored = await read($, repoState)
  const graph = await readGraphState($)
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  const ui: Partial<PaneUi> = await read($, uiState)

  return { stored, repo: isCurrentRepo(stored) ? stored : null, graph, busy, notice, branchList: ui.branchList ?? null }
}

// The last read of the repository, without reading it again; null when missing or saved in an old shape.
export async function storedRepo($: EngineInterface): Promise<Repo | null> {
  const stored = await read($, repoState)

  return isCurrentRepo(stored) ? stored : null
}

export async function refresh($: EngineInterface): Promise<Repo | null> {
  const before = await storedRepo($)
  const next = await readRepo($)

  // Write only on a change, so the periodic refresh does not redraw a pane mid-typing.
  if (JSON.stringify(await read($, repoState)) !== JSON.stringify(next)) {
    await update($, repoState, () => next)
  }
  if (next && isConflictsOver(before, next)) await fillPreparedMessage($, next)

  return next
}

// The last conflict is resolved, whoever did it: an empty message box takes the message git has ready (FR-RES-12).
async function fillPreparedMessage($: EngineInterface, repo: Repo) {
  const isEmpty = (draft: Draft) => `${draft.subject}${draft.body}`.trim() === ''
  if (!isEmpty(await readDraft($))) return
  const message = await readPreparedMessage($, repo.root).catch(() => null)
  if (message?.subject) await setDraft($, draft => (isEmpty(draft) ? message : draft))
}

export async function requireRepo($: EngineInterface): Promise<Repo> {
  const repo = await refresh($)
  if (!repo) throw new Error('Not a git repository.')

  return repo
}

export async function busyLabel($: EngineInterface): Promise<string | null> {
  return read($, busyState)
}

export async function isBusy($: EngineInterface): Promise<boolean> {
  return (await read($, busyState)) !== null
}

export async function setNotice($: EngineInterface, kind: Notice['kind'], text: string, link?: Notice['link']) {
  await update($, noticeState, () => (link ? { kind, text, link } : { kind, text }))
}

// The running action's label, changed mid-action (a hook running inside a commit, FR-HOOK-3).
export async function setBusy($: EngineInterface, label: string) {
  if ((await read($, busyState)) !== null) await update($, busyState, () => label)
}

// Lets the pane act again after an action that can't end by itself: the code that ran it was reloaded meanwhile.
export async function clearBusy($: EngineInterface) {
  await update($, busyState, () => null)
}

// `start` clears the line only when it begins with those words, once what it says no longer holds.
export async function clearNotice($: EngineInterface, start = '') {
  await update($, noticeState, notice => (notice && !notice.text.startsWith(start) ? notice : null))
}

// Which tab the pane shows; read while drawing, it subscribes the pane to tab changes.
export async function readTab($: EngineInterface): Promise<PaneUi['tab']> {
  const saved: Partial<PaneUi> = await read($, uiState)

  return saved.tab ?? PANE_UI_START.tab
}

export async function setUi($: EngineInterface, change: Partial<PaneUi>) {
  await update($, uiState, ui => ({ ...ui, ...change }))
}

// The file the Source Control tab shows as a diff (FR-DIFF-*), or null for its lists; read while drawing, it
// subscribes the pane to it. A value without the fields this version reads counts as none.
export async function readDiff($: EngineInterface): Promise<FileDiff | null> {
  const saved: Partial<FileDiff> | null = await read($, diffState)
  if (!saved || typeof saved.path !== 'string' || (saved.side !== 'staged' && saved.side !== 'changes')) return null

  return { text: null, note: null, isCut: false, lines: 0, ...saved, path: saved.path, side: saved.side }
}

export async function setDiff($: EngineInterface, next: FileDiff | null) {
  await update($, diffState, () => next)
}

// Changes the shown diff only while it still shows `path` when the write lands, and only when the change is new,
// so a read that finishes after the person stepped to another file is dropped and the 5 s timer redraws nothing.
export async function editDiff($: EngineInterface, path: string, change: Partial<FileDiff>) {
  const shown = await readDiff($)
  if (!shown || shown.path !== path) return
  const next = { ...shown, ...change }
  if (JSON.stringify(next) !== JSON.stringify(shown)) {
    await update($, diffState, diff => (diff && diff.path === path ? next : diff))
  }
}

// Changes the open form only if one is still open when the write lands.
export async function editPrompt($: EngineInterface, change: Partial<Prompt>) {
  await update($, uiState, ui => (ui.prompt ? { ...ui, prompt: { ...ui.prompt, ...change } } : ui))
}

// Edits the open branch list; a letter that lands after it closed opens nothing.
export async function editBranchList($: EngineInterface, change: (list: OpenBranchList) => Partial<OpenBranchList>) {
  await update($, uiState, ui => (ui.branchList ? { ...ui, branchList: { ...ui.branchList, ...change(ui.branchList) } } : ui))
}

export async function readDraft($: EngineInterface): Promise<Draft> {
  return read($, draftState)
}

export async function setDraft($: EngineInterface, change: (draft: Draft) => Draft) {
  await update($, draftState, change)
}

// One action at a time (FR-PANE-6): the label shows while it runs, and an error becomes the notice.
export async function run($: EngineInterface, label: string, action: () => Promise<void>) {
  if (await isBusy($)) return

  await update($, busyState, () => label)
  await update($, noticeState, () => null)
  await setUi($, { menu: null, confirm: null, more: null, prompt: null, branchList: null })
  try {
    await action()
  } catch (error) {
    // A failed hook carries `link: 'hooks'`, so the status line offers Details (FR-HOOK-7).
    const link = error instanceof Error && 'link' in error && error.link === 'hooks' ? 'hooks' : undefined
    await setNotice($, 'error', errorText(error), link)
  } finally {
    await update($, busyState, () => null)
  }
}

export async function readGraphState($: EngineInterface): Promise<GraphState> {
  const saved: Partial<GraphState> = await read($, graphState)

  return { ...GRAPH_START, ...saved }
}

export async function setGraph($: EngineInterface, change: Partial<GraphState>) {
  await update($, graphState, graph => ({ ...GRAPH_START, ...graph, ...change }))
}

// The last read of the repository's hooks and each event's last run (FR-HOOK-2, FR-HOOK-7); read while drawing,
// it subscribes the pane to it.
export async function readGitHooksState($: EngineInterface): Promise<GitHooksState> {
  const saved: Partial<GitHooksState> | null = await read($, gitHooksState)

  return { ...GIT_HOOKS_START, ...saved }
}

// Writes the hooks read only when they changed, so the 5 s timer does not redraw the pane for nothing.
export async function setGitHooksState($: EngineInterface, next: GitHooksState) {
  if (JSON.stringify(await readGitHooksState($)) !== JSON.stringify(next)) await update($, gitHooksState, () => next)
}

export async function recordHookRun($: EngineInterface, event: string, run: HookRun) {
  await update($, gitHooksState, state => ({ ...GIT_HOOKS_START, ...state, runs: { ...state.runs, [event]: run } }))
}

export async function setHookTrustState($: EngineInterface, trust: GitHooksState['trust']) {
  await update($, gitHooksState, state => ({ ...GIT_HOOKS_START, ...state, trust }))
}

// The answer to running the folders a repository's sc-pane.json names, kept across sessions (FR-HOOK-6): `allowed`
// or `denied` while the list is the one answered for, null when there is no answer or the list changed. A store
// that cannot be read counts as no answer.
type TrustAnswer = { folders: string[]; isAllowed: boolean }

export async function readHookTrust($: EngineInterface, root: string, folders: readonly string[]): Promise<GitHooksState['trust']> {
  try {
    const saved = (await $.store.get(`${TRUST_KEY}${root}`)) as TrustAnswer | undefined
    if (!saved || JSON.stringify(saved.folders) !== JSON.stringify(folders)) return null

    return saved.isAllowed ? 'allowed' : 'denied'
  } catch {
    return null
  }
}

export async function writeHookTrust($: EngineInterface, root: string, folders: readonly string[], isAllowed: boolean | null) {
  const answer: TrustAnswer | null = isAllowed === null ? null : { folders: [...folders], isAllowed }
  await $.store.set(`${TRUST_KEY}${root}`, answer)
}

// Everything the Harness tab draws from, in one read (FR-HARN-*).
export type HarnessView = {
  busy: string | null
  notice: Notice | null
  ui: PaneUi
  harness: HarnessState
  file: HarnessFile | null
}

export async function readHarnessView($: EngineInterface): Promise<HarnessView> {
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  const saved: Partial<PaneUi> = await read($, uiState)
  const harness = await readHarnessState($)
  const file = await readHarnessFile($)

  return { busy, notice, ui: { ...PANE_UI_START, ...saved }, harness, file }
}

// The last read of the harness; a value saved by an earlier version is merged over the defaults.
export async function readHarnessState($: EngineInterface): Promise<HarnessState> {
  const saved: Partial<HarnessState> | null = await read($, harnessState)

  return { ...HARNESS_START, ...saved }
}

// What a read writes: everything but the open row, the copied path and what this session learnt, which it keeps.
export type HarnessRead = Omit<HarnessState, 'open' | 'copied' | 'skillPaths' | 'linked'>

// Writes a read only when it changed, so the 5 s tick redraws nothing for nothing (FR-HARN-10).
export async function writeHarnessRead($: EngineInterface, next: HarnessRead) {
  const current = await readHarnessState($)
  const merged: HarnessState = { ...current, ...next }
  if (JSON.stringify(merged) !== JSON.stringify(current)) await update($, harnessState, state => ({ ...HARNESS_START, ...state, ...next }))
}

export async function editHarness($: EngineInterface, change: (state: HarnessState) => Partial<HarnessState>) {
  await update($, harnessState, state => {
    const whole = { ...HARNESS_START, ...state }

    return { ...whole, ...change(whole) }
  })
}

// The file View file shows (FR-HARN-6), or null for the lists. A value without the fields this version reads
// counts as none.
export async function readHarnessFile($: EngineInterface): Promise<HarnessFile | null> {
  const saved: Partial<HarnessFile> | null = await read($, harnessFileState)
  if (!saved || typeof saved.path !== 'string' || typeof saved.id !== 'string') return null

  return {
    name: '',
    label: '',
    tokens: null,
    shownPath: saved.path,
    description: '',
    text: null,
    note: null,
    isCut: false,
    lines: 0,
    ...saved,
    id: saved.id,
    path: saved.path,
  }
}

export async function setHarnessFile($: EngineInterface, next: HarnessFile | null) {
  await update($, harnessFileState, () => next)
}

// Changes the shown file only while it still shows `id`, and only when the change is new.
export async function editHarnessFile($: EngineInterface, id: string, change: Partial<HarnessFile>) {
  const shown = await readHarnessFile($)
  if (!shown || shown.id !== id) return
  const next = { ...shown, ...change }
  if (JSON.stringify(next) !== JSON.stringify(shown)) {
    await update($, harnessFileState, file => (file && file.id === id ? next : file))
  }
}

// Everything the Pull requests tab draws from, in one read (FR-PR-*).
export type PullsView = {
  stored: Repo | null
  repo: Repo | null
  busy: string | null
  notice: Notice | null
  ui: PaneUi
  pulls: PullsState
  view: PullView | null
}

export async function readPullsView($: EngineInterface): Promise<PullsView> {
  const stored = await read($, repoState)
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  const saved: Partial<PaneUi> = await read($, uiState)
  const pulls = await readPullsState($)
  const view = await readPullView($)

  return { stored, repo: isCurrentRepo(stored) ? stored : null, busy, notice, ui: { ...PANE_UI_START, ...saved }, pulls, view }
}

// The last read of the pull requests; a value saved by an earlier version is merged over the defaults.
export async function readPullsState($: EngineInterface): Promise<PullsState> {
  const saved: Partial<PullsState> | null = await read($, pullsState)

  return { ...PULLS_START, ...saved }
}

// Changes the list's state, and only when the change is new.
export async function editPulls($: EngineInterface, change: Partial<PullsState>) {
  const current = await readPullsState($)
  if (JSON.stringify({ ...current, ...change }) !== JSON.stringify(current)) {
    await update($, pullsState, state => ({ ...PULLS_START, ...state, ...change }))
  }
}

// The open pull request (FR-PR-7), or null for the list. A value without the fields this version reads counts as none.
export async function readPullView($: EngineInterface): Promise<PullView | null> {
  const saved: Partial<PullView> | null = await read($, pullViewState)
  if (!saved || typeof saved.remote !== 'string' || typeof saved.pull?.id !== 'number') return null

  return {
    body: null,
    isWhole: false,
    review: null,
    checks: null,
    detailsNote: null,
    base: null,
    head: null,
    files: null,
    filesNote: null,
    diff: null,
    ...saved,
    remote: saved.remote,
    pull: saved.pull,
  }
}

export async function setPullView($: EngineInterface, next: PullView | null) {
  await update($, pullViewState, () => next)
}

// Changes the open pull request only while `opened` is still the one open when the write lands, and only when the
// change is new, so a read that finishes after the person went back or opened another is dropped (FR-PR-10).
export async function editPullView($: EngineInterface, opened: PullView, change: Partial<PullView>) {
  const isSame = (view: PullView | null) => view?.remote === opened.remote && view.pull.id === opened.pull.id
  const shown = await readPullView($)
  if (!shown || !isSame(shown)) return
  if (JSON.stringify({ ...shown, ...change }) !== JSON.stringify(shown)) {
    await update($, pullViewState, view => (view && isSame(view) ? { ...view, ...change } : view))
  }
}

// The same for the diff open in it, by its file.
export async function editPullDiff($: EngineInterface, opened: PullView, path: string, change: Partial<PullFileDiff>) {
  const shown = (await readPullView($))?.diff
  if (shown && shown.path === path) await editPullView($, opened, { diff: { ...shown, ...change } })
}

// Everything the Checkpoints tab draws from, in one read (FR-CKP-*).
export type CheckpointsView = {
  stored: Repo | null
  repo: Repo | null
  busy: string | null
  notice: Notice | null
  ui: PaneUi
  config: ConfigState
  checkpoints: CheckpointsState
  view: CheckpointView | null
  isWorking: boolean
}

export async function readCheckpointsView($: EngineInterface): Promise<CheckpointsView> {
  const stored = await read($, repoState)
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  const saved: Partial<PaneUi> = await read($, uiState)
  const config = await readConfigState($)
  const checkpoints = await readCheckpointsState($)
  const view = await readCheckpointView($)
  const { running } = await readTurns($)

  return {
    stored,
    repo: isCurrentRepo(stored) ? stored : null,
    busy,
    notice,
    ui: { ...PANE_UI_START, ...saved },
    config,
    checkpoints,
    view,
    isWorking: running.length > 0,
  }
}

// The last read of the checkpoints; a value saved by an earlier version is merged over the defaults.
export async function readCheckpointsState($: EngineInterface): Promise<CheckpointsState> {
  const saved: Partial<CheckpointsState> | null = await read($, checkpointsState)

  return { ...CHECKPOINTS_START, ...saved }
}

// Changes the list's state, and only when the change is new.
export async function editCheckpoints($: EngineInterface, change: Partial<CheckpointsState>) {
  const current = await readCheckpointsState($)
  if (JSON.stringify({ ...current, ...change }) !== JSON.stringify(current)) {
    await update($, checkpointsState, state => ({ ...CHECKPOINTS_START, ...state, ...change }))
  }
}

// The open checkpoint (FR-CKP-8), or null for the list. A value without the fields this version reads counts as none.
export async function readCheckpointView($: EngineInterface): Promise<CheckpointView | null> {
  const saved: Partial<CheckpointView> | null = await read($, checkpointViewState)
  if (!saved || typeof saved.checkpoint?.id !== 'string' || typeof saved.checkpoint.commit !== 'string') return null

  return { now: null, files: null, filesNote: null, diff: null, ...saved, checkpoint: saved.checkpoint }
}

export async function openCheckpointView($: EngineInterface, checkpoint: Checkpoint | null) {
  const next = checkpoint && { checkpoint, now: null, files: null, filesNote: null, diff: null }
  await update($, checkpointViewState, () => next)
}

// Changes the open checkpoint only while `opened` is still the one open when the write lands, and only when the change is
// new, so a read that finishes after the person went back or opened another is dropped.
export async function editCheckpointView($: EngineInterface, opened: CheckpointView, change: Partial<CheckpointView>) {
  const shown = await readCheckpointView($)
  if (!shown || shown.checkpoint.id !== opened.checkpoint.id) return
  if (JSON.stringify({ ...shown, ...change }) !== JSON.stringify(shown)) {
    await update($, checkpointViewState, view => (view?.checkpoint.id === opened.checkpoint.id ? { ...view, ...change } : view))
  }
}

// The same for the diff open in it, by its file.
export async function editCheckpointDiff($: EngineInterface, opened: CheckpointView, path: string, change: Partial<NonNullable<CheckpointView['diff']>>) {
  const shown = (await readCheckpointView($))?.diff
  if (shown && shown.path === path) await editCheckpointView($, opened, { diff: { ...shown, ...change } })
}

// Everything the Conflicts tab draws from, in one read (FR-RES-*).
export type ConflictsView = Omit<CheckpointsView, 'checkpoints' | 'view' | 'config'> & {
  conflicts: ConflictsState
  view: ConflictView | null
}

export async function readConflictsView($: EngineInterface): Promise<ConflictsView> {
  const stored = await read($, repoState)
  const busy = await read($, busyState)
  const notice = await read($, noticeState)
  const saved: Partial<PaneUi> = await read($, uiState)
  const conflicts = await readConflictsState($)
  const view = await readConflictView($)
  const { running } = await readTurns($)

  return {
    stored,
    repo: isCurrentRepo(stored) ? stored : null,
    busy,
    notice,
    ui: { ...PANE_UI_START, ...saved },
    conflicts,
    view,
    isWorking: running.length > 0,
  }
}

// Whether the tab bar shows Conflicts (FR-RES-1); read while drawing, it subscribes the pane.
export async function readHasConflicts($: EngineInterface): Promise<boolean> {
  return hasConflictsTab(await storedRepo($), await readConflictsState($))
}

// The Conflicts tab's state; a value saved by an earlier version is merged over the defaults.
export async function readConflictsState($: EngineInterface): Promise<ConflictsState> {
  const saved: Partial<ConflictsState> | null = await read($, conflictsState)

  return { ...CONFLICTS_START, ...saved }
}

// Changes it from what it is when the write lands, so that nothing typed meanwhile is lost, and only when the change is new.
export async function editConflicts($: EngineInterface, change: (state: ConflictsState) => Partial<ConflictsState>) {
  const current = await readConflictsState($)
  if (JSON.stringify({ ...current, ...change(current) }) === JSON.stringify(current)) return
  await update($, conflictsState, saved => {
    const state = { ...CONFLICTS_START, ...saved }

    return { ...state, ...change(state) }
  })
}

// The file open in the tab (FR-RES-3), or null for the lists. A value without the fields this version reads counts as none.
export async function readConflictView($: EngineInterface): Promise<ConflictView | null> {
  const saved: Partial<ConflictView> | null = await read($, conflictViewState)
  if (!saved || typeof saved.path !== 'string') return null

  return { isResolved: false, spots: null, hidden: 0, note: null, diff: null, ...saved, path: saved.path }
}

export async function openConflictView($: EngineInterface, path: string | null, isResolved = false) {
  await update($, conflictViewState, () => (path === null ? null : { path, isResolved, spots: null, hidden: 0, note: null, diff: null }))
}

// Changes the open file only while it is still the one open, so a read that lands later is dropped.
export async function editConflictView($: EngineInterface, path: string, change: Partial<ConflictView>) {
  const shown = await readConflictView($)
  if (shown?.path !== path || JSON.stringify({ ...shown, ...change }) === JSON.stringify(shown)) return
  await update($, conflictViewState, view => (view?.path === path ? { ...view, ...change } : view))
}

// What the pane follows of Claude's turns (FR-CKP-4, FR-CKP-10, FR-CKP-15); read while drawing, it subscribes the pane.
export async function readTurns($: EngineInterface): Promise<TurnsState> {
  const saved: Partial<TurnsState> | null = await read($, turnsState)

  return { ...TURNS_START, ...saved }
}

export async function editTurns($: EngineInterface, change: (turns: TurnsState) => Partial<TurnsState>) {
  await update($, turnsState, saved => {
    const turns = { ...TURNS_START, ...saved }

    return { ...turns, ...change(turns) }
  })
}

// The plugins and MCP servers the engine reports for the session (FR-HARN-2); none when it cannot say.
export async function readEnginePlugins($: EngineInterface): Promise<{ name: string; scope: string; state: string }[]> {
  try {
    const { value } = await $.state.get({ plugin: 'engine', key: 'plugins' })

    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

export async function readEngineServers($: EngineInterface): Promise<{ name: string; scope: string; state: string }[]> {
  try {
    const { value } = await $.state.get({ plugin: 'engine', key: 'servers' })

    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}
