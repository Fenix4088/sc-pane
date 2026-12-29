// The one pane: draws the tab the store says is shown (FR-PANE-1, FR-PANE-2).
import type { EngineInterface } from 'claude-code'

import { readTab } from '../store'
import type { ConfigOptions, Kit } from '../types'
import { drawCheckpoints } from './checkpoints/CheckpointsPane'
import { drawConflicts } from './conflicts/ConflictsPane'
import { drawGitHooks } from './gitHooks/GitHooksPane'
import { drawGraph } from './graph/GraphPane'
import { drawHarness } from './harness/HarnessPane'
import { drawPullRequests } from './pullRequests/PullRequestsPane'
import { drawSourceControl } from './sourceControl/SourceControlPane'

export async function drawPane($: EngineInterface, kit: Kit, columns: number, options: ConfigOptions) {
  const tab = await readTab($)
  if (tab === 'checkpoints') return drawCheckpoints($, kit, options)
  if (tab === 'graph') return drawGraph($, kit, columns)
  if (tab === 'conflicts') return drawConflicts($, kit, options)
  if (tab === 'hooks') return drawGitHooks($, kit, options)
  if (tab === 'harness') return drawHarness($, kit)
  if (tab === 'prs') return drawPullRequests($, kit, options)

  return drawSourceControl($, kit, columns, options)
}
