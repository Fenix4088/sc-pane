import type { EngineInterface } from 'claude-code'

import type { PaneUi } from '../../types'
import { loadSettingsAndReport } from '../config'
import { PANE, TITLE } from '../constants'
import { isBusy, readTab, refresh, requireRepo, setUi, storedRepo } from '../store'
import type { ConfigOptions } from '../types'
import { isClaudeWorking, refreshCheckpoints, refreshCheckpointsIfShown } from './checkpoints'
import { refreshConflicts } from './conflicts'
import { refreshDiff } from './diff'
import { refreshGitHooks } from './gitHooks'
import { refreshGraph } from './graph'
import { refreshHarnessAll, refreshHarnessIfChanged } from './harness'
import { refreshPulls, refreshPullsIfShown } from './pullRequests'

// One pane with seven tabs: Source Control, Checkpoints, Graph, Conflicts (while there are any), Git hooks, Harness and Pull
// requests (FR-PANE-1, FR-PANE-2).
export async function openPane($: EngineInterface, tab: PaneUi['tab'] = 'changes') {
  await setUi($, { tab })
  return $.ui.open({ id: PANE, title: TITLE })
}

export async function isPaneOpen($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(pane => pane.id === PANE)
}

export async function runPaneCommand($: EngineInterface) {
  await refresh($).catch(() => null)
  await openPane($)

  return { text: 'Source Control pane opened.' }
}

export async function runGraphCommand($: EngineInterface) {
  await refresh($).catch(() => null)
  await openPane($, 'graph')
  await refreshGraph($).catch(() => undefined)

  return { text: 'Commit graph opened.' }
}

export async function runHooksCommand($: EngineInterface) {
  await refresh($).catch(() => null)
  await openPane($, 'hooks')
  await refreshGitHooks($).catch(() => null)

  return { text: 'Git hooks opened.' }
}

// A host may take many seconds to answer, so the command does not wait for the list (FR-PR-10).
export async function runPullsCommand($: EngineInterface) {
  await refresh($).catch(() => null)
  await openPane($, 'prs')
  void refreshPulls($).catch(() => undefined)

  return { text: 'Pull requests opened.' }
}

// Answers a pane command that threw or ran out of time, so the person sees why instead of a skipped hook.
export function commandFailed() {
  return { text: 'Could not open the pane. Run the command again, or refresh the pane if it opened.' }
}

// ↻ on Source Control and on Git hooks: the repository, the sc-pane.json files, the hooks and the open diff read
// again.
export async function refreshWithSettings($: EngineInterface, options: ConfigOptions) {
  const repo = await requireRepo($)
  await loadSettingsAndReport($, repo.root, options)
  await refreshGitHooks($)
  await refreshDiff($)
}

// Picks up edits made outside the session (an editor, a terminal) while the pane is open, sc-pane.json included.
export async function refreshOpenPanes($: EngineInterface, options: ConfigOptions) {
  if (await isBusy($)) return
  if (!(await isPaneOpen($))) return

  const before = JSON.stringify(await storedRepo($))
  const repo = await refresh($)
  if (repo) await loadSettingsAndReport($, repo.root, options)
  const tab = await readTab($)
  if (tab === 'changes') await refreshDiff($)
  if (tab === 'checkpoints') {
    // Comparing with the files now costs a snapshot, so only when something changed (FR-CKP-17). Asking whether Claude works
    // also clears a turn whose end the pane did not hear of, which would keep Restore dimmed.
    if (JSON.stringify(repo) !== before) await refreshCheckpoints($)
    await isClaudeWorking($)
  }
  if (tab === 'graph') await refreshGraph($)
  // It reads the files again only when one of them changed (FR-RES-4).
  if (tab === 'conflicts') {
    await refreshConflicts($)
    await isClaudeWorking($)
  }
  if (tab === 'hooks') await refreshGitHooks($)
  if (tab === 'harness') await refreshHarnessIfChanged($)
}

// After Claude's turn: the files may have changed under the pane. A subagent's end is a turn too, `isMain` false.
export async function refreshAfterTurn($: EngineInterface, options: ConfigOptions, isMain: boolean) {
  const repo = await refresh($).catch(() => null)
  if (repo) await loadSettingsAndReport($, repo.root, options)
  const isGraphShown = (await isPaneOpen($).catch(() => false)) && (await readTab($)) === 'graph'
  if (isGraphShown) await refreshGraph($).catch(() => undefined)
  // Claude may have added or changed hooks; the Source Control menus read whether any would run.
  if (repo) await refreshGitHooks($).catch(() => undefined)
  // Claude may have edited, staged or committed the file the diff view shows.
  if (repo) await refreshDiff($).catch(() => undefined)
  // Claude may have resolved a conflict itself.
  const isConflictsShown = (await isPaneOpen($).catch(() => false)) && (await readTab($)) === 'conflicts'
  if (repo && isConflictsShown) await refreshConflicts($).catch(() => undefined)
  // Claude may have added a skill, a command or a hook (FR-HARN-10).
  const isHarnessShown = (await isPaneOpen($).catch(() => false)) && (await readTab($)) === 'harness'
  if (isHarnessShown) await refreshHarnessAll($).catch(() => undefined)
  if (isMain) await refreshCheckpointsIfShown($).catch(() => undefined)
  // Claude may have pushed or opened a pull request. A host may be slow, so the turn does not wait for it; and many
  // subagents may end in one turn, so only the main one asks it (FR-PR-10).
  if (isMain) void refreshPullsIfShown($).catch(() => undefined)
}
