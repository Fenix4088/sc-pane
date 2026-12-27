// The Pull requests tab's actions (FR-PR-*): reading the list, opening a pull request and one of its files. All of them
// read: nothing here writes to the host or moves a branch (FR-PR-11). A read has a label of its own (`pulls.reading`),
// so it neither waits for a commit or a push nor holds one up (FR-PR-10).
import type { EngineInterface } from 'claude-code'

import type { FileChange, PullRemote, PullRequest, PullView } from '../../types'
import { loadSettingsAndReport } from '../config'
import { PANE } from '../constants'
import { DEFAULT_SETTINGS } from '../helpers/config'
import { pullNumber } from '../helpers/pullRequests'
import { errorText } from '../helpers/text'
import { readPullDetails, readPullFileDiff, readPullFiles, readPullList } from '../pullRequests'
import {
  clearNotice,
  editPullDiff,
  editPulls,
  editPullView,
  readConfigState,
  readPullsState,
  readPullView,
  readTab,
  refresh,
  setNotice,
  setPullView,
  setUi,
  storedRepo,
} from '../store'
import type { ConfigOptions } from '../types'

// Runs a read under its label; a second read started meanwhile takes the label over, and only its end clears it.
async function reading($: EngineInterface, label: string, action: () => Promise<void>) {
  await editPulls($, { reading: label })
  try {
    await action()
  } catch (error) {
    await setNotice($, 'error', errorText(error))
  } finally {
    if ((await readPullsState($)).reading === label) await editPulls($, { reading: null })
  }
}

async function openedRemote($: EngineInterface, view: PullView): Promise<PullRemote | undefined> {
  return (await readPullsState($)).remotes.find(one => one.name === view.remote)
}

const REFRESH_FAILED = 'Could not refresh the list: '

// Reads the list and writes it, unless the person chose another repository while it was read. A failed read keeps a list
// of the same repository on screen and says why in the status line (FR-PR-5).
async function readList($: EngineInterface) {
  const repo = (await storedRepo($)) ?? (await refresh($))
  if (!repo) return
  const before = await readPullsState($)
  const isSameRoot = before.root === repo.root
  const chosen = isSameRoot ? before.remote : null
  const hosts = ((await readConfigState($)).settings ?? DEFAULT_SETTINGS).pullHosts
  const next = await readPullList($, repo.root, hosts, chosen)

  const now = await readPullsState($)
  if (now.root !== before.root || now.remote !== before.remote) return
  if (next.problem !== null && isSameRoot && before.rows !== null && next.remote === before.remote) {
    await setNotice($, 'error', `${REFRESH_FAILED}${next.problem}`)
    return
  }
  await clearNotice($, REFRESH_FAILED)
  // A pull request left open for another repository is not this one's.
  if (!isSameRoot) await setPullView($, null)
  await editPulls($, { root: repo.root, ...next })
  await followList($, next.rows, next.hasMore, next.remote)
}

// The open pull request after a read of the list: its row may have changed, and one that is no longer listed was merged
// or closed, so the list shows again (FR-PR-10).
async function followList($: EngineInterface, rows: PullRequest[] | null, hasMore: boolean, remote: string | null) {
  const view = await readPullView($)
  if (!view) return
  if (view.remote !== remote || rows === null) {
    await setPullView($, null)
    return
  }
  const pull = rows.find(one => one.id === view.pull.id)
  if (pull) await editPullView($, view, { pull })
  else if (!hasMore) {
    const host = (await openedRemote($, view))?.host ?? null
    await setPullView($, null)
    await setNotice($, 'ok', `${pullNumber(host, view.pull.id)} is no longer open.`)
  }
}

// The open pull request's description, reviews, checks and files, each shown as it lands, then its open file's diff. A part
// that can't be read again keeps what it showed, with why.
async function readOpened($: EngineInterface, view: PullView) {
  const repo = await storedRepo($)
  const remote = await openedRemote($, view)
  if (!repo || !remote) return

  await Promise.all([
    readPullDetails($, remote, view.pull.id).then(details =>
      editPullView($, view, details.body === null ? { detailsNote: details.detailsNote } : details),
    ),
    readPullFiles($, repo.root, remote, view.pull).then(read =>
      editPullView($, view, read.files === null ? { filesNote: read.filesNote } : read),
    ),
  ])

  const now = await readPullView($)
  if (!now?.diff || now.remote !== view.remote || now.pull.id !== view.pull.id) return
  const path = now.diff.path
  // Its file may no longer be among the changed ones, after a push to the source.
  if (now.files && !now.files.some(file => file.path === path)) await editPullView($, now, { diff: null })
  else await readDiff($, now, path)
}

async function readDiff($: EngineInterface, view: PullView, path: string) {
  const repo = await storedRepo($)
  const file = view.files?.find(one => one.path === path)
  if (!repo || !file || !view.base || !view.head) return

  await editPullDiff($, view, path, await readPullFileDiff($, repo.root, { base: view.base, head: view.head }, file))
}

// The list, and the pull request open in its place, read again.
export async function refreshPulls($: EngineInterface) {
  await reading($, 'Reading pull requests…', async () => {
    await readList($)
    const view = await readPullView($)
    if (view) await readOpened($, view)
  })
}

// The tab moves at once and the pull requests are read behind it (FR-PR-10).
export async function showPullsTab($: EngineInterface) {
  await setUi($, { tab: 'prs' })
  await refreshPulls($)
}

// ↻: sc-pane.json first, since it may name a server (FR-PR-3).
export async function refreshPullsWithSettings($: EngineInterface, options: ConfigOptions) {
  await clearNotice($)
  const repo = await refresh($)
  if (repo) await loadSettingsAndReport($, repo.root, options)
  await refreshPulls($)
}

// After the pane's own push and after a Claude turn: only while the tab shows (FR-PR-10).
export async function refreshPullsIfShown($: EngineInterface) {
  const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
  if (isOpen && (await readTab($)) === 'prs') await refreshPulls($)
}

// Another remote's repository: its own list, with nothing of the one before it (FR-PR-2).
export async function pickPullRemote($: EngineInterface, name: string) {
  if ((await readPullsState($)).remote === name) return
  await clearNotice($)
  await setPullView($, null)
  await editPulls($, { remote: name, rows: null, hasMore: false, note: null, setup: null, problem: null })
  await refreshPulls($)
}

// A pull request in place of the list: at once with what the list knew, the rest as it is read (FR-PR-7).
export async function openPull($: EngineInterface, pull: PullRequest) {
  const { remote, remotes } = await readPullsState($)
  if (!remote) return
  const view: PullView = {
    remote,
    pull,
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
  }
  const host = remotes.find(one => one.name === remote)?.host ?? null
  await clearNotice($)
  await setPullView($, view)
  await reading($, `Fetching ${pullNumber(host, pull.id)}…`, () => readOpened($, view))
}

export async function closePull($: EngineInterface) {
  await setPullView($, null)
}

export async function toggleWholeBody($: EngineInterface) {
  const view = await readPullView($)
  if (view) await editPullView($, view, { isWhole: !view.isWhole })
}

// One of its files' diff in place of the pull request (FR-PR-9).
export async function openPullFile($: EngineInterface, file: FileChange) {
  const view = await readPullView($)
  if (!view) return
  await editPullView($, view, { diff: { path: file.path, text: null, note: null, isCut: false, lines: 0 } })
  await readDiff($, view, file.path)
}

export async function closePullFile($: EngineInterface) {
  const view = await readPullView($)
  if (view) await editPullView($, view, { diff: null })
}
