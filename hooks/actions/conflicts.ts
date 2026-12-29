// The Conflicts tab's actions (FR-RES-*): reading the list, having Claude resolve, its questions and their answers, Undo, and
// opening a file. What git and the disk are asked is in `hooks/conflicts.ts`, the request's words in `helpers/`.
import type { EngineInterface } from 'claude-code'

import type { ConflictAnswer, ConflictDraft, ConflictQuestion, ConflictsState, Repo, ResolvedConflict } from '../../types'
import { loadSettings } from '../config'
import {
  conflictStamps,
  keepOriginal,
  type LoadedConflict,
  putBack,
  readCommits,
  readConflictFiles,
  readResolvedDiff,
  readSideChanges,
  readSideNames,
  writeAnswers,
} from '../conflicts'
import { CONFLICT_TIMEOUT, CONFLICT_TOKENS, CONFLICTS_START } from '../constants'
import { type AskedFile, batches, type FileReply, isQuestion, readReply, replySchema, requestPrompt, systemPrompt } from '../helpers/conflictPrompt'
import {
  CHANGED_MEANWHILE,
  CLAUDE_BUSY,
  conflictPaths,
  conflictsKey,
  conflictsOf,
  doingText,
  forClaude,
  isSameConflicts,
  KEPT_BY_YOU,
  NOT_SETTLED,
  openQuestion,
  type SideName,
  sidesOf,
  spotsOf,
  undoable,
  undoneText,
  viewOrder,
} from '../helpers/conflicts'
import { errorText, plural, printable } from '../helpers/text'
import {
  clearBusy,
  clearNotice,
  editConflicts,
  editConflictView,
  openConflictView,
  readConfigState,
  readConflictsState,
  readConflictView,
  refresh,
  requireRepo,
  setNotice,
  setUi,
  storedRepo,
} from '../store'
import type { ConfigOptions } from '../types'
import { isClaudeWorking } from './checkpoints'
import { refreshDiff } from './diff'

// The characters of each side a question shows.
const QUESTION_SIDE_CHARS = 6_000

// Counts the reads, so that one overtaken by a later one writes nothing.
let latestRead = 0
// The resolving that runs now, from its first read to its last request, for Cancel.
let request: AbortController | null = null

async function excluded($: EngineInterface): Promise<string[]> {
  return (await readConfigState($)).settings?.exclude ?? []
}

// The list as the repository stands (FR-RES-4): what belongs to an operation or a commit that is over goes, and so do the
// questions and answers of files that no longer have conflicts. Nothing is read again while no file changed.
export async function refreshConflicts($: EngineInterface) {
  const repo = await storedRepo($)
  if (!repo) return
  latestRead += 1
  const read = latestRead
  const paths = conflictPaths(repo)
  const exclude = await excluded($)
  const stamps = await conflictStamps($, repo, exclude)
  const saved = await readConflictsState($)
  const isKnown = isSameConflicts(repo, saved) && saved.stamps === stamps && saved.files.length === paths.length
  const files = isKnown ? saved.files : (await readConflictFiles($, repo, paths, exclude)).files
  if (read !== latestRead) return

  const open = new Set(paths)
  await editConflicts($, state => {
    // With no operation git gives nothing to tell one stash from the next, so conflicts after all were resolved start anew.
    const isNext = !repo.operation && state.files.length === 0 && state.resolved.length > 0 && files.length > 0
    const base = isSameConflicts(repo, state) && !isNext ? state : { ...CONFLICTS_START, root: repo.root, key: conflictsKey(repo) }
    const questions = base.questions.filter(question => question.isAnswered || open.has(question.path))

    return {
      ...base,
      files,
      stamps,
      seen: [...new Set([...base.seen, ...paths])],
      questions: base.working || questions.some(question => !question.isAnswered) ? questions : [],
      drafts: base.drafts.filter(draft => open.has(draft.path)),
      left: Object.fromEntries(Object.entries(base.left).filter(([path]) => open.has(path))),
    }
  })
  await followOpened($, repo)
}

// The open file after a read: drawn again, or closed once it is in none of the lists.
async function followOpened($: EngineInterface, repo: Repo) {
  const view = await readConflictView($)
  if (!view) return
  const place = viewOrder(repo, await readConflictsState($)).find(file => file.path === view.path)
  if (!place) await openConflictView($, null)
  else {
    if (place.isResolved !== view.isResolved) await openConflictView($, view.path, place.isResolved)
    await readOpened($, repo, view.path, place.isResolved)
  }
}

async function readOpened($: EngineInterface, repo: Repo, path: string, isResolved: boolean) {
  if (isResolved) {
    await editConflictView($, path, await readResolvedDiff($, repo.root, path))
    return
  }
  try {
    const { files, loaded } = await readConflictFiles($, repo, [path], await excluded($))
    const file = loaded.get(path)
    if (!file) {
      await editConflictView($, path, { spots: [], hidden: 0, note: files[0]?.reason ?? null })
      return
    }
    const names = await readSideNames($, repo, file.parsed.labels)
    await editConflictView($, path, { ...spotsOf(file.parsed, names), note: null })
  } catch (error) {
    await editConflictView($, path, { spots: [], hidden: 0, note: `Could not read it: ${printable(errorText(error))}` })
  }
}

// The tab moves at once and the files are read behind it.
export async function showConflictsTab($: EngineInterface) {
  await setUi($, { tab: 'conflicts', confirm: null })
  await refreshConflicts($)
}

// ↻: the repository, then the list.
export async function rereadConflicts($: EngineInterface) {
  await clearNotice($)
  await requireRepo($)
  await refreshConflicts($)
}

// A row pressed: the file's conflicts, or its diff once Claude resolved it (FR-RES-3, FR-RES-10).
export async function openConflict($: EngineInterface, path: string, isResolved: boolean) {
  const repo = await storedRepo($)
  if (!repo) return
  await openConflictView($, path, isResolved)
  await readOpened($, repo, path, isResolved)
}

export async function closeConflict($: EngineInterface) {
  await openConflictView($, null)
}

async function requireIdleClaude($: EngineInterface) {
  if (await isClaudeWorking($)) throw new Error(CLAUDE_BUSY)
}

// The files of a request, as they stand on disk now: each one's bytes are kept in git before it is read, so that what is
// written later can be checked against what Claude was shown.
type Asked = { files: AskedFile[]; loaded: Map<string, LoadedConflict>; blobs: Map<string, string>; names: [SideName, SideName] | null }

async function loadAsked($: EngineInterface, repo: Repo, paths: readonly string[], drafts: readonly ConflictDraft[], state: ConflictsState): Promise<Asked> {
  const blobs = new Map<string, string>()
  const open = new Set(conflictPaths(repo))
  const present = paths.filter(path => open.has(path))
  for (const path of present) blobs.set(path, await keepOriginal($, repo.root, path))
  const { loaded } = await readConflictFiles($, repo, present, await excluded($))

  const files: AskedFile[] = []
  for (const path of present) {
    const file = loaded.get(path)
    const draft = drafts.find(one => one.path === path)
    if (!file || (draft && draft.blob !== blobs.get(path))) continue
    const said = state.questions.flatMap(({ path: asked, conflict, text, said: answer }) =>
      asked === path && answer !== null ? [{ conflict, question: text, text: answer }] : [],
    )
    files.push({
      path,
      parsed: file.parsed,
      answers: draft?.answers ?? conflictsOf(file.parsed).map(() => null),
      said: draft ? said : [],
      changes: await readSideChanges($, repo.root, file.stages),
    })
  }
  const labels = loaded.get(files[0]?.path ?? '')?.parsed.labels

  return { files, loaded, blobs, names: labels ? await readSideNames($, repo, labels) : null }
}

function without<Value>(record: Record<string, Value>, path: string): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== path))
}

async function leave($: EngineInterface, path: string, reason: string, isMine = false) {
  await editConflicts($, state => ({
    left: { ...state.left, [path]: { reason, isMine } },
    drafts: state.drafts.filter(draft => draft.path !== path),
  }))
}

// Writes a file whose conflicts are all answered, or leaves it with the reason (FR-RES-7).
async function settle($: EngineInterface, root: string, draft: ConflictDraft) {
  const written = await writeAnswers($, root, draft)
  if ('reason' in written) {
    await leave($, draft.path, written.reason)
    return
  }
  const isOther = (file: ResolvedConflict) => file.path !== draft.path
  await editConflicts($, state => ({
    resolved: [...state.resolved.filter(isOther), written],
    drafts: state.drafts.filter(one => one.path !== draft.path),
    left: without(state.left, draft.path),
  }))
}

function questionsOf(file: LoadedConflict, reply: FileReply, names: readonly [SideName, SideName]): ConflictQuestion[] {
  const conflicts = conflictsOf(file.parsed)

  return reply.answers.flatMap((answer, conflict) => {
    const spot = conflicts[conflict]
    if (!answer || !isQuestion(answer) || !spot) return []

    return [{ path: file.path, conflict, line: spot.line, ...answer, sides: sidesOf(spot, names, QUESTION_SIDE_CHARS), isAnswered: false, said: null }]
  })
}

// One request and what comes of it: files answered whole are written, the rest wait with their questions. Each file leaves
// `waiting` as it is dealt with. The questions are stored together at the end, since every write draws the tab again.
async function askBatch(
  $: EngineInterface,
  repo: Repo,
  asked: Asked,
  batch: readonly AskedFile[],
  prompt: string,
  model: ConflictsModel,
  signal: AbortSignal,
  waiting: Set<string>,
) {
  if (signal.aborted) return 'cancelled'
  const reply = await $.model.complete(
    { ...model, system: systemPrompt(), prompt, schema: replySchema(), thinking: true, maxTokens: CONFLICT_TOKENS, timeoutMs: CONFLICT_TIMEOUT },
    { signal },
  )
  // An answer that lands as Cancel is pressed is dropped too.
  if (signal.aborted) return 'cancelled'
  if (!reply.isAnswered) {
    if (reply.reason === 'aborted') throw new Error('Claude could not answer: it took longer than 5 minutes. Try again, or resolve some files yourself first.')
    const status = 'status' in reply && reply.status ? `, HTTP ${reply.status}` : ''
    throw new Error(`Claude could not answer (${reply.reason === 'api-error' ? printable(String(reply.error)) : reply.reason}${status}). Try again.`)
  }
  const answers = readReply(reply.text, batch)
  if (!answers) throw new Error('Claude did not answer in the expected shape. Try again.')

  const questions: ConflictQuestion[] = []
  const drafts: ConflictDraft[] = []
  try {
    for (const { path } of batch) {
      const file = asked.loaded.get(path)
      const answer = answers.get(path)
      if (!file || !answer || !asked.names) await leave($, path, NOT_SETTLED)
      else {
        const own = questionsOf(file, answer, asked.names)
        const draft: ConflictDraft = {
          path,
          blob: asked.blobs.get(path) ?? '',
          stages: file.stages.map(stage => stage.record),
          answers: answer.answers.map(one => (one && !isQuestion(one) ? one : null)),
          note: answer.note,
        }
        if (own.length === 0) await settle($, repo.root, draft)
        else {
          questions.push(...own)
          drafts.push(draft)
        }
      }
      waiting.delete(path)
    }
  } finally {
    const held = new Set(drafts.map(draft => draft.path))
    await editConflicts($, state => ({
      questions: [...state.questions, ...questions],
      drafts: [...state.drafts.filter(draft => !held.has(draft.path)), ...drafts],
      left: Object.fromEntries(Object.entries(state.left).filter(([path]) => !held.has(path))),
    }))
  }

  return 'answered'
}

type ConflictsModel = { model: string; effort: ReturnType<typeof modelOf>['effort'] }

function modelOf(settings: Awaited<ReturnType<typeof loadSettings>>['settings']) {
  return { model: settings.conflicts.model, effort: settings.conflicts.effort }
}

// Has Claude resolve these files, one request after another where they don't fit in one (FR-RES-6). Its questions of
// before are over: they are part of the request.
async function askClaude($: EngineInterface, repo: Repo, options: ConfigOptions, paths: readonly string[], drafts: readonly ConflictDraft[]) {
  const { settings } = await loadSettings($, repo.root, options)
  const before = await readConflictsState($)
  const note = before.text.trim()
  const sent = new Set(paths)
  const isSent = ([path]: [string, unknown]) => sent.has(path)
  const stop = new AbortController()
  request = stop
  await editConflicts($, state => ({
    working: { count: paths.length, text: note },
    left: Object.fromEntries(Object.entries(state.left).filter(entry => !isSent(entry))),
  }))
  let isCancelled = false
  // The files the request has not come to an answer for.
  const waiting = new Set(paths)
  try {
    const asked = await loadAsked($, repo, paths, drafts, before)
    const { names, files } = asked
    for (const path of paths) {
      if (files.some(file => file.path === path)) continue
      waiting.delete(path)
      await leave($, path, CHANGED_MEANWHILE)
    }
    await editConflicts($, () => ({ questions: [], answer: '' }))
    if (!names) return
    const commits = await readCommits($, repo, files.map(file => file.path))
    const all = { doing: doingText(repo, names), sides: names, commits, instructions: settings.conflicts.instructions, note }
    for (const batch of batches(files)) {
      const outcome = await askBatch($, repo, asked, batch, requestPrompt(all, batch), modelOf(settings), stop.signal, waiting)
      if (outcome === 'cancelled') {
        isCancelled = true
        break
      }
    }
  } finally {
    if (request === stop) request = null
    await askAgain($, before, waiting)
    await editConflicts($, () => ({ working: null }))
    await refresh($)
    await refreshConflicts($)
    await refreshDiff($)
  }
  if (isCancelled) await setNotice($, 'ok', waiting.size < paths.length ? 'Cancelled. The files not resolved yet are as they were.' : 'Cancelled. Your files are as they were.')
}

// After a request that failed or was cancelled: the questions it was to settle are asked again, with what was typed for them.
async function askAgain($: EngineInterface, before: ConflictsState, waiting: ReadonlySet<string>) {
  const again = before.questions
    .filter(question => waiting.has(question.path))
    .map(question => (question.said === null ? question : { ...question, isAnswered: false }))
  if (again.length === 0) return
  await editConflicts($, state => {
    const questions = [...state.questions, ...again]

    return { questions, answer: questions.find(question => !question.isAnswered)?.said ?? '' }
  })
}

// ✦ Resolve all conflicts (FR-RES-6).
export async function resolveConflicts($: EngineInterface, options: ConfigOptions) {
  await requireIdleClaude($)
  const repo = await requireRepo($)
  await refreshConflicts($)
  const paths = forClaude(await readConflictsState($)).map(file => file.path)
  if (paths.length === 0) throw new Error('There is nothing here for Claude to resolve.')
  await askClaude($, repo, options, paths, [])
}

// Cancel: the request is dropped, and the files stay as they are (FR-RES-6). With no request of its own to stop, the code
// that ran it was reloaded, so the tab is only let go.
export async function cancelResolving($: EngineInterface) {
  if (request) {
    request.abort()
    return
  }
  await editConflicts($, () => ({ working: null }))
  await clearBusy($)
}

// Moves on after an answer (FR-RES-9): a file with all its answers is written, and after the last question the answers in
// the person's own words go to Claude together.
async function moveOn($: EngineInterface, repo: Repo, options: ConfigOptions) {
  const state = await readConflictsState($)
  const isOpen = openQuestion(state) >= 0
  for (const draft of state.drafts) {
    const own = state.questions.filter(question => question.path === draft.path)
    if (own.every(question => question.isAnswered && question.said === null) && draft.answers.every(Boolean)) await settle($, repo.root, draft)
  }
  const drafts = (await readConflictsState($)).drafts
  if (!isOpen && drafts.length > 0) await askClaude($, repo, options, drafts.map(draft => draft.path), drafts)
  else {
    await refresh($)
    await refreshConflicts($)
    await refreshDiff($)
  }
}

// Answers the open question, and shows the next with what was typed for it before, if anything.
async function answerWith($: EngineInterface, change: (question: ConflictQuestion, state: ConflictsState) => Partial<ConflictsState> & Pick<ConflictsState, 'questions'>) {
  await editConflicts($, state => {
    const question = state.questions[openQuestion(state)]
    if (!question) return {}
    const next = change(question, state)

    return { answer: next.questions.find(one => !one.isAnswered)?.said ?? '', ...next }
  })
}

function answered(state: ConflictsState, question: ConflictQuestion, said: string | null): ConflictQuestion[] {
  return state.questions.map(one => (one === question ? { ...one, isAnswered: true, said } : one))
}

// A ready answer pressed: no request is needed for it.
export async function pickAnswer($: EngineInterface, options: ConfigOptions, option: ConflictAnswer) {
  await requireIdleClaude($)
  const repo = await requireRepo($)
  const { use, lines } = option
  await answerWith($, (question, state) => ({
    questions: answered(state, question, null),
    drafts: state.drafts.map(draft =>
      draft.path === question.path ? { ...draft, answers: draft.answers.map((one, index) => (index === question.conflict ? { use, lines } : one)) } : draft,
    ),
  }))
  await moveOn($, repo, options)
}

// An answer in the person's own words. It waits for the last question, then goes to Claude with the others.
export async function typeAnswer($: EngineInterface, options: ConfigOptions, text: string) {
  const said = text.trim()
  if (!said) throw new Error('Type your answer first, or press one of the ready ones.')
  await requireIdleClaude($)
  const repo = await requireRepo($)
  await answerWith($, (question, state) => ({ questions: answered(state, question, said) }))
  await moveOn($, repo, options)
}

// Leave this file to me: its other questions go with it, and so do the answers Claude had for the rest of it.
export async function leaveToMe($: EngineInterface, options: ConfigOptions) {
  const repo = await requireRepo($)
  await answerWith($, ({ path }, state) => ({
    questions: state.questions.map(one => (one.path === path ? { ...one, isAnswered: true, said: null } : one)),
    drafts: state.drafts.filter(draft => draft.path !== path),
    left: { ...state.left, [path]: { reason: KEPT_BY_YOU, isMine: true } },
  }))
  await moveOn($, repo, options)
}

// Undo, after the question (BR-1, FR-RES-11): the conflicts come back in every file Claude resolved.
export async function undoConflicts($: EngineInterface) {
  await requireIdleClaude($)
  const repo = await requireRepo($)
  const files = undoable(repo, await readConflictsState($))
  if (files.length === 0) throw new Error('There is nothing to undo any more: the conflicts Claude resolved are committed or aborted.')
  try {
    for (const file of files) {
      await putBack($, repo.root, file)
      await editConflicts($, state => ({ resolved: state.resolved.filter(one => one.path !== file.path) }))
    }
    await setNotice($, 'ok', undoneText(files.length))
  } finally {
    await refresh($)
    await refreshConflicts($)
    await refreshDiff($)
  }
}

export function resolvingLabel(count: number): string {
  return `Claude is resolving ${plural(count, 'file')}…`
}
