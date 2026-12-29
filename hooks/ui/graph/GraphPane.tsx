// The Graph tab's container: reads the store, binds handlers to `$`, draws the scope picker and the rows,
// with the selected commit opened under its row (FR-GR-*). Components below it never receive `$`.
import type { EngineInterface } from 'claude-code'

import type { GraphCommit, GraphState } from '../../../types'
import { branchListActions, openBranchList } from '../../actions/branch'
import { showCheckpointsTab } from '../../actions/checkpoints'
import { showConflictsTab } from '../../actions/conflicts'
import { refreshGitHooks } from '../../actions/gitHooks'
import { showHarnessTab } from '../../actions/harness'
import { showPullsTab } from '../../actions/pullRequests'
import {
  branchAtCommit,
  checkoutDetached,
  cherryPick,
  copyHash,
  loadMoreGraph,
  refreshGraph,
  revertCommit,
  selectCommit,
  setGraphScope,
} from '../../actions/graph'
import { MAX_LANES } from '../../constants'
import { graphScopeOptions, isBranchListCut, optionText, refPills, remoteNames } from '../../helpers/branches'
import { layoutLanes } from '../../helpers/lanes'
import { errorText, printable } from '../../helpers/text'
import { branchListRoom, isListFloating } from '../../helpers/view'
import { clearNotice, readGraphView, readHasConflicts, run, setGraph, setNotice, setUi } from '../../store'
import type { Kit } from '../../types'
import { BranchList } from '../BranchList'
import { PickerButton, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { CommitPanel, OpenCommit, type CommitPanelActions } from './CommitPanel'
import { GraphRow } from './GraphRow'

export async function drawGraph($: EngineInterface, kit: Kit, columns: number) {
  const { Box, Text, Button } = kit
  const { stored, repo, graph, busy, notice, branchList } = await readGraphView($)

  const act = (label: string, action: () => Promise<void>) => () => {
    void run($, label, action)
  }
  // For actions that only move the pane's own state: no busy label, but an error still shows.
  const quietly = (action: () => Promise<void>) => () => {
    void action().catch(error => setNotice($, 'error', errorText(error)))
  }
  const closeList = () => setUi($, { branchList: null })
  // Opening a commit, its form or its question puts the branch list away, as an action does.
  const leavingList = (action: () => Promise<void>) =>
    quietly(async () => {
      if (branchList) await closeList()
      await action()
    })
  const edit = (change: Partial<GraphState>) => leavingList(() => setGraph($, change))
  const reread = act('Reading history…', () => refreshGraph($))

  // The tab moves at once and the hooks are read behind it, keeping the status line (a hook's failure and Details).
  const showHooks = quietly(async () => {
    await setUi($, { tab: 'hooks' })
    await refreshGitHooks($)
  })
  const tabs: TabActions = {
    showChanges: () => void setUi($, { tab: 'changes' }),
    showCheckpoints: quietly(() => showCheckpointsTab($)),
    showGraph: reread,
    showConflicts: (await readHasConflicts($)) ? quietly(() => showConflictsTab($)) : null,
    showHooks,
    showHarness: quietly(() => showHarnessTab($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="graph" actions={tabs}>
      <RefreshButton kit={kit} id="graph-refresh" onPress={reread} />
    </TopBar>
  )
  const toast = <Toast kit={kit} busy={busy} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />

  if (!repo) {
    return (
      <Box flexDirection="column" gap="md">
        {topBar}
        {toast}
        <Text dimColor>{stored ? 'Reading the repository…' : 'This folder is not a git repository.'}</Text>
      </Box>
    )
  }

  const scopeOptions = graphScopeOptions(repo)
  // A branch that is gone, or older than the ones kept, falls back to the first scope.
  const scope = scopeOptions.find(option => option.value === graph.scope) ?? scopeOptions[0]
  const scopeText = scope ? printable(optionText(scope)) : ''
  const toggleScopes = quietly(() => (branchList?.place === 'scope' ? closeList() : openBranchList($, 'scope')))
  const pickScope = (value: string) =>
    quietly(async () => {
      await closeList()
      if (value !== graph.scope) await setGraphScope($, value)
    })()
  const select = (hash: string) => leavingList(() => selectCommit($, hash))
  const scopeList = (
    <BranchList
      kit={kit}
      place="scope"
      open={branchList}
      options={scopeOptions}
      picked={scope?.value ?? ''}
      isCut={isBranchListCut(repo)}
      columns={columns}
      actions={branchListActions($, scopeOptions, pickScope)}
    />
  )

  const panelActions = (commit: GraphCommit): CommitPanelActions => ({
    startNaming: edit({ naming: '', confirm: null }),
    editName: value => void setGraph($, { naming: value }),
    createBranch: name => act('Creating the branch…', () => branchAtCommit($, commit, name)),
    cancelNaming: edit({ naming: null }),
    ask: kind => edit({ confirm: kind, naming: null }),
    confirm: kind =>
      kind === 'cherry-pick'
        ? act('Cherry-picking…', () => cherryPick($, commit))
        : kind === 'revert'
          ? act('Reverting…', () => revertCommit($, commit))
          : act('Checking out…', () => checkoutDetached($, commit)),
    cancel: edit({ confirm: null }),
    copyHash: press => void copyHash($, commit, press.surface),
  })

  const commits = graph.rows.flatMap(row => (row.commit ? [row.commit] : []))
  const laid = layoutLanes(commits)
  // Every row's lane block is as wide as the widest, so messages start in one column.
  const lanes = Math.min(MAX_LANES, Math.max(1, ...laid.map(row => row.width)))
  const remotes = remoteNames(repo)
  const count = `${commits.length}${graph.hasMore ? '+' : ''} commit${commits.length === 1 ? '' : 's'}`

  return (
    <Box flexDirection="column" gap="md">
      {topBar}
      <Box key="content" flexDirection="column" gap="md" minHeight={branchListRoom(kit, 'scope', branchList, scopeOptions.length)}>
        <Box flexDirection="row" gap="sm" alignItems="center" justifyContent="space-between">
          <Box flexShrink={1}>
            <PickerButton kit={kit} id="graph-scope" name={`Show: ${scopeText}`} text={scopeText} onPress={toggleScopes} />
          </Box>
          <Box flexShrink={0}>
            <Text size="footnote" dimColor>
              {count}
            </Text>
          </Box>
        </Box>
        {!isListFloating(kit, 'scope') && scopeList}
        {toast}
        {commits.length === 0 ? (
          <Text dimColor>No commits yet.</Text>
        ) : (
          <Box flexDirection="column">
            {commits.map((commit, index) => {
              const row = (
                <GraphRow
                  kit={kit}
                  commit={commit}
                  lane={laid[index]}
                  lanes={lanes}
                  pills={refPills(commit.refs, remotes)}
                  columns={columns}
                  onSelect={select(commit.hash)}
                />
              )

              return graph.selected === commit.hash ? (
                <OpenCommit kit={kit} hash={commit.hash}>
                  {row}
                  <CommitPanel
                    kit={kit}
                    commit={commit}
                    lane={laid[index]}
                    lanes={lanes}
                    columns={columns}
                    branch={repo.branch}
                    graph={graph}
                    actions={panelActions(commit)}
                  />
                </OpenCommit>
              ) : (
                row
              )
            })}
          </Box>
        )}
        {graph.hasMore && (
          <Box>
            <Button key="graph-more" label="Load more" dimColor onPress={act('Reading history…', () => loadMoreGraph($))} />
          </Box>
        )}
        {isListFloating(kit, 'scope') && scopeList}
      </Box>
    </Box>
  )
}
