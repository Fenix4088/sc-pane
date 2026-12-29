// The Source Control tab's container: reads the store, binds every handler to `$`, and composes the
// sections. Components below it get data and handlers only, never `$` (the validator refuses it in props).
import type { EngineInterface } from 'claude-code'

import type { FileChange, MoreMenu as MoreGroup, OpenBranchList, Operation, PaneUi, Prompt, Repo, Stash } from '../../../types'
import { saveNamed, showCheckpointsTab } from '../../actions/checkpoints'
import { commitAndPush, commitWithNotice, amend, undoLastCommit } from '../../actions/commit'
import { showConflictsTab } from '../../actions/conflicts'
import {
  branchListActions,
  createBranch,
  deleteBranch,
  mergeBranch,
  openBranchList,
  pickFormBranch,
  renameBranch,
  switchBranch,
} from '../../actions/branch'
import { discardAll, discardFile, stageAll, stageDir, stageFile, unstageAll, unstageDir, unstageFile } from '../../actions/files'
import { answerHookTrust, refreshGitHooks } from '../../actions/gitHooks'
import { showHarnessTab } from '../../actions/harness'
import { refreshPullsIfShown, showPullsTab } from '../../actions/pullRequests'
import { refreshGraph } from '../../actions/graph'
import { refreshWithSettings } from '../../actions/panes'
import { createConfig } from '../../actions/config'
import { closeDiff, openDiff } from '../../actions/diff'
import { generate } from '../../actions/message'
import { abortOperation } from '../../actions/operation'
import { fetchAll, fetchPrune, pull, pullRebase, push, sync } from '../../actions/remote'
import { dropStash, restoreStash, stash } from '../../actions/stash'
import { GAP, GENERATING, MENU_TOP, REPO_CONFIG, SAVING_CHECKPOINT, SUBJECT_LIMIT } from '../../constants'
import { branchOptions, currentOption, formOptions, isBranchListCut } from '../../helpers/branches'
import { DEFAULT_SETTINGS } from '../../helpers/config'
import { diffOrder, type DiffSide } from '../../helpers/diff'
import { hooksWouldRun, isTrustNeeded, trustQuestion } from '../../helpers/gitHooks'
import { abortLabel, abortQuestion, operationId } from '../../helpers/operation'
import { draftOf, errorText, plural, printable, splitPath } from '../../helpers/text'
import { branchListRoom, menuRoom, plainOnTerminal, shortcut } from '../../helpers/view'
import {
  clearNotice,
  editPrompt,
  readHasConflicts,
  readPaneView,
  run,
  setDraft,
  setNotice,
  setUi,
} from '../../store'
import type { ConfigOptions, Kit, OnPress, StashMode } from '../../types'
import { BranchList } from '../BranchList'
import { ConfirmCard, IconButton, MenuCard, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { BranchSection, remoteMenu, syncHint, type BranchActions } from './BranchSection'
import { Changes, CleanTree, type ChangesActions } from './Changes'
import { CommitList } from './CommitList'
import { CommitSection, commitMenu, type CommitActions } from './CommitSection'
import { DiffView, type DiffActions } from './DiffView'
import { MoreMenu, moreGroups, type MoreActions } from './MoreMenu'
import { OperationBlock } from './OperationBlock'
import { Stashes, type StashActions } from './Stashes'

// The actions that run hooks, by the name the trust question keeps to run the action again once answered
// (FR-HOOK-6).
type HookAction = 'commit' | 'commit-all' | 'commit-no-hooks' | 'commit-push' | 'amend' | 'push' | 'push-no-hooks' | 'sync'

const HOOK_LABEL: Record<HookAction, string> = {
  commit: 'Committing…',
  'commit-all': 'Committing…',
  'commit-no-hooks': 'Committing without hooks…',
  'commit-push': 'Committing and pushing…',
  amend: 'Amending…',
  push: 'Pushing…',
  'push-no-hooks': 'Pushing without hooks…',
  sync: 'Syncing…',
}

const HOOK_ACTIONS: readonly string[] = Object.keys(HOOK_LABEL)
const PUSH_ACTIONS: readonly HookAction[] = ['commit-push', 'push', 'push-no-hooks', 'sync']

// What a pending question is about: the pane keeps one at a time and draws it in one card above the list.
type Asked =
  | { kind: 'all'; count: number; untracked: number }
  | { kind: 'file'; file: FileChange }
  | { kind: 'stash'; stash: Stash }
  | { kind: 'undo'; hash: string; subject: string }
  | { kind: 'trust'; action: HookAction; folders: string[] }
  | { kind: 'abort'; operation: Operation; text: string }

function askedOf(repo: Repo, confirm: string | null, repoFolders: string[]): Asked | null {
  if (confirm?.startsWith('hooks-trust:') && repoFolders.length > 0) {
    const action = confirm.slice('hooks-trust:'.length)
    return HOOK_ACTIONS.includes(action) ? { kind: 'trust', action: action as HookAction, folders: repoFolders } : null
  }
  if (confirm === 'all' && repo.unstaged.length > 0) {
    return { kind: 'all', count: repo.unstaged.length, untracked: repo.unstaged.filter(file => file.code === 'U').length }
  }
  if (confirm === 'undo' && repo.lastCommit) return { kind: 'undo', hash: repo.lastCommit.hash, subject: repo.lastCommit.subject }
  // The question goes away by itself when the operation it is about is over.
  if (repo.operation && confirm === `abort:${operationId(repo.operation)}`) {
    return { kind: 'abort', operation: repo.operation, text: abortQuestion(repo.operation, repo) }
  }
  if (confirm?.startsWith('file:')) {
    const file = repo.unstaged.find(one => one.path === confirm.slice('file:'.length))
    return file ? { kind: 'file', file } : null
  }
  if (confirm?.startsWith('stash:')) {
    const found = repo.stashes.find(one => String(one.index) === confirm.slice('stash:'.length))
    return found ? { kind: 'stash', stash: found } : null
  }

  return null
}

// The card's words and its buttons' keys and labels (BR-1, FR-CHG-4, FR-STA-3, FR-COM-5, FR-HOOK-6, FR-OP-3).
function questionOf(asked: Asked): { text: string; confirmKey: string; cancelKey: string; label: string; cancelLabel?: string } {
  if (asked.kind === 'trust') {
    return { text: trustQuestion(asked.folders), confirmKey: 'hooks-allow', cancelKey: 'hooks-deny', label: 'Run them', cancelLabel: "Don't run" }
  }
  if (asked.kind === 'abort') {
    return { text: asked.text, confirmKey: 'abort-confirm', cancelKey: 'abort-cancel', label: abortLabel(asked.operation.kind) }
  }
  if (asked.kind === 'all') {
    const text =
      `Discard all ${plural(asked.count, 'change')}?` +
      (asked.untracked > 0 ? ` ${plural(asked.untracked, 'untracked file')} will be deleted.` : '') +
      ' This cannot be undone.'
    return { text, confirmKey: 'confirm-all', cancelKey: 'cancel-all', label: 'Discard all' }
  }
  if (asked.kind === 'file') {
    const { name } = splitPath(asked.file.path)
    const isUntracked = asked.file.code === 'U'
    return {
      text: isUntracked ? `Delete ${name}? It is not tracked, so this cannot be undone.` : `Discard changes to ${name}? This cannot be undone.`,
      confirmKey: `confirm:${asked.file.path}`,
      cancelKey: `cancel:${asked.file.path}`,
      label: isUntracked ? 'Delete' : 'Discard',
    }
  }
  if (asked.kind === 'stash') {
    return {
      text: `Drop ${asked.stash.ref} “${asked.stash.message}”? This cannot be undone.`,
      confirmKey: `stash-confirm:${asked.stash.index}`,
      cancelKey: `stash-cancel:${asked.stash.index}`,
      label: 'Drop',
    }
  }

  return {
    text: `Undo ${asked.hash} “${asked.subject}”? Its changes stay staged and its message goes back in the box.`,
    confirmKey: 'undo-confirm',
    cancelKey: 'undo-cancel',
    label: 'Undo',
  }
}

export async function drawSourceControl($: EngineInterface, kit: Kit, columns: number, options: ConfigOptions) {
  const { Box, Text } = kit
  const { stored, repo, draft, busy, notice, ui, diff, config, gitHooks } = await readPaneView($)

  // Handler factories: each returns a press handler, so nothing runs while drawing.
  const act = (label: string, action: () => Promise<void>) => () => {
    void run($, label, action)
  }
  const tell = (text: string) => () => {
    void setNotice($, 'error', text)
  }
  const show = (change: Partial<PaneUi>) => () => {
    void setUi($, change)
  }
  const isOpen = (id: string) => !ui.collapsed.includes(id)
  const toggle = (id: string) =>
    show({ collapsed: isOpen(id) ? [...ui.collapsed, id] : ui.collapsed.filter(one => one !== id) })
  const ask = (confirm: string) => show({ confirm, menu: null, more: null, branchList: null })
  const cancel = show({ confirm: null })

  // The tab moves at once and the hooks are read behind it, keeping the status line (a hook's failure and Details).
  const showHooks = () => {
    void (async () => {
      await setUi($, { tab: 'hooks' })
      await refreshGitHooks($)
    })().catch(error => setNotice($, 'error', errorText(error)))
  }
  const showConflicts = () => void showConflictsTab($).catch(error => setNotice($, 'error', errorText(error)))
  const tabs: TabActions = {
    showChanges: show({ tab: 'changes' }),
    showCheckpoints: () => void showCheckpointsTab($).catch(error => setNotice($, 'error', errorText(error))),
    // The tab moves at once; the history is read behind it.
    showGraph: () => {
      void (async () => {
        await setUi($, { tab: 'graph' })
        await run($, 'Reading history…', () => refreshGraph($))
      })()
    },
    showConflicts: (await readHasConflicts($)) ? showConflicts : null,
    showHooks,
    showHarness: () => void showHarnessTab($).catch(error => setNotice($, 'error', errorText(error))),
    showPulls: () => void showPullsTab($).catch(error => setNotice($, 'error', errorText(error))),
  }
  const isGenerating = busy === GENERATING
  const toast = (
    <Toast kit={kit} busy={isGenerating ? null : busy} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />
  )
  const refreshButton = (
    <RefreshButton kit={kit} id="refresh" onPress={act('Refreshing…', () => refreshWithSettings($, options))} />
  )

  if (!repo) {
    return (
      <Box flexDirection="column" gap="md">
        <TopBar kit={kit} tab="changes" actions={tabs}>
          {refreshButton}
        </TopBar>
        {toast}
        <Text dimColor>{stored ? 'Reading the repository…' : 'This folder is not a git repository.'}</Text>
      </Box>
    )
  }

  const hasChanges = repo.staged.length + repo.unstaged.length > 0
  const isOutOfSync = repo.upstream !== null && (repo.ahead > 0 || repo.behind > 0)
  const isTree = ui.view === 'tree'
  const hooks = hooksWouldRun(gitHooks.hooks, gitHooks.trust, (config.settings ?? DEFAULT_SETTINGS).hooks)

  // The actions that run hooks: when the repository's sc-pane.json names hook folders not answered for yet, the
  // action stops before it changes anything and the question card asks; once answered it runs again (FR-HOOK-6).
  const hookRuns: Record<HookAction, () => Promise<void>> = {
    commit: () => commitWithNotice($),
    'commit-all': () => commitWithNotice($, 'all'),
    'commit-no-hooks': () => commitWithNotice($, 'auto', true),
    'commit-push': () => commitAndPush($),
    amend: () => amend($),
    push: () => push($),
    'push-no-hooks': () => push($, true),
    sync: () => sync($),
  }
  const runHooked = (action: HookAction, label = HOOK_LABEL[action]) =>
    run($, label, async () => {
      try {
        await hookRuns[action]()
      } catch (error) {
        if (!isTrustNeeded(error)) throw error
        await setUi($, { confirm: `hooks-trust:${action}`, menu: null, more: null })
      }
    })
  // A push may open or change a pull request, so the Pull requests tab, if it shows by then, is read again (FR-PR-10).
  const runAndFollow = async (action: HookAction, label?: string) => {
    await runHooked(action, label)
    if (PUSH_ACTIONS.includes(action)) await refreshPullsIfShown($).catch(() => undefined)
  }
  const hookAct = (action: HookAction, label?: string) => () => {
    void runAndFollow(action, label)
  }
  const answerTrust = (isAllowed: boolean, action: HookAction): OnPress => () => {
    void (async () => {
      await setUi($, { confirm: null })
      await answerHookTrust($, isAllowed)
      await runAndFollow(action)
    })().catch(error => setNotice($, 'error', errorText(error)))
  }

  const pickBranch = (value: string) => {
    void (async () => {
      await setUi($, { branchList: null })
      // The one checked out only closes the list, and the last result stays in the status line.
      if (value !== currentOption(repo)) await run($, 'Switching branch…', () => switchBranch($, value))
    })()
  }
  const branches = branchOptions(repo)
  // Opens a button's branch list, or closes it when it is open.
  const toggleList = (place: OpenBranchList['place']): OnPress =>
    ui.branchList?.place === place ? show({ branchList: null }) : () => void openBranchList($, place)
  const branch: BranchActions = {
    toggleList: toggleList('switch'),
    publish: hookAct('push', 'Publishing…'),
    fetch: act('Fetching…', () => fetchAll($)),
    sync: hookAct('sync'),
    pull: act('Pulling…', () => pull($)),
    push: hookAct('push'),
    pushNoHooks: hookAct('push-no-hooks'),
    toggleRemoteMenu: show({ menu: ui.menu === 'remote' ? null : 'remote', more: null, prompt: null, branchList: null }),
  }

  const commit: CommitActions = {
    editMessage: value => void setDraft($, () => draftOf(value)),
    submitMessage: value => {
      void (async () => {
        await setDraft($, () => draftOf(value))
        await runHooked('commit')
      })()
    },
    generate: act(GENERATING, () => generate($, options)),
    commit: hookAct('commit'),
    toggleMenu: show({ menu: ui.menu === 'commit' ? null : 'commit', more: null, prompt: null, branchList: null }),
    commitAll: hookAct('commit-all'),
    commitNoHooks: hookAct('commit-no-hooks'),
    commitAndPush: hookAct('commit-push'),
    amend: hookAct('amend'),
    askUndo: ask('undo'),
    tell,
  }

  // A file's diff shows in place of the lists (FR-DIFF-1); a question, menu or form left open is put away.
  const openDiffOf = (side: DiffSide, path: string): OnPress => () => {
    void (async () => {
      await setUi($, { confirm: null, menu: null, more: null, prompt: null, branchList: null })
      await openDiff($, side, path)
    })().catch(error => setNotice($, 'error', errorText(error)))
  }

  const changes: ChangesActions = {
    open: (file, kind) => openDiffOf(kind, file.path),
    toggle,
    ask,
    stage: file => act('Staging…', () => stageFile($, file)),
    unstage: file => act('Unstaging…', () => unstageFile($, file)),
    stageDir: dir => act('Staging…', () => stageDir($, dir)),
    unstageDir: dir => act('Unstaging…', () => unstageDir($, dir)),
    stageAll: act('Staging…', () => stageAll($)),
    unstageAll: act('Unstaging…', () => unstageAll($)),
  }

  const stashes: StashActions = {
    toggle: toggle('stashes'),
    apply: one => act('Applying the stash…', () => restoreStash($, one.ref, false)),
    pop: one => act('Restoring the stash…', () => restoreStash($, one.ref, true)),
    askDrop: one => ask(`stash:${one.index}`),
  }

  const submitPrompt = (prompt: Prompt) => {
    const { kind, text, choice } = prompt
    if (kind === 'stash') void run($, 'Stashing…', () => stash($, choice as StashMode, text))
    else if (kind === 'create') void run($, 'Creating the branch…', () => createBranch($, text))
    else if (kind === 'createFrom') void run($, 'Creating the branch…', () => createBranch($, text, choice))
    else if (kind === 'rename') void run($, 'Renaming…', () => renameBranch($, text))
    else if (kind === 'delete' || kind === 'forceDelete') {
      const name = choice.replace(/^local:/, '')
      void run($, 'Deleting the branch…', () => deleteBranch($, name, kind === 'forceDelete'))
    } else void run($, 'Merging…', () => mergeBranch($, choice))
  }

  const more: MoreActions = {
    open: (group: MoreGroup | null): OnPress => show({ more: group, prompt: null, confirm: null, menu: null, branchList: null }),
    openPrompt: prompt => show({ prompt, more: null, confirm: null, branchList: null }),
    tell,
    pull: act('Pulling…', () => pull($)),
    push: hookAct('push'),
    pushNoHooks: hookAct('push-no-hooks'),
    fetch: act('Fetching…', () => fetchAll($)),
    pullRebase: act('Pulling with rebase…', () => pullRebase($)),
    fetchPrune: act('Fetching…', () => fetchPrune($)),
    saveCheckpoint: act(SAVING_CHECKPOINT, () => saveNamed($)),
    restoreLatest: (ref, pop) => act(pop ? 'Restoring the stash…' : 'Applying the stash…', () => restoreStash($, ref, pop)),
    toggleList: toggleList('form'),
    list: branchListActions($, formOptions(repo, ui.prompt?.kind), value => void pickFormBranch($, value, ui.prompt?.kind === 'createFrom')),
    editText: value => void editPrompt($, { text: value }),
    submit: submitPrompt,
    closePrompt: show({ prompt: null, branchList: null }),
    toggleView: show({ view: isTree ? 'list' : 'tree', more: null }),
    createConfig: config.hasRepoFile
      ? tell(`${REPO_CONFIG} already exists in this repository.`)
      : act('Creating the config file…', () => createConfig($, options)),
  }

  const asked = askedOf(repo, ui.confirm, gitHooks.repoFolders)
  const confirmAsked = (): OnPress => {
    if (!asked) return cancel
    if (asked.kind === 'trust') return answerTrust(true, asked.action)
    if (asked.kind === 'abort') return act('Aborting…', () => abortOperation($, asked.operation))
    if (asked.kind === 'all') return act('Discarding…', () => discardAll($))
    if (asked.kind === 'file') return act('Discarding…', () => discardFile($, asked.file))
    if (asked.kind === 'stash') return act('Dropping the stash…', () => dropStash($, asked.stash.ref))

    return act('Undoing…', () => undoLastCommit($))
  }
  const question = asked ? questionOf(asked) : null
  const questionCard = question && (
    <ConfirmCard
      kit={kit}
      text={question.text}
      confirmKey={question.confirmKey}
      cancelKey={question.cancelKey}
      confirmLabel={question.label}
      cancelLabel={question.cancelLabel}
      onConfirm={confirmAsked()}
      onCancel={asked?.kind === 'trust' ? answerTrust(false, asked.action) : cancel}
    />
  )

  // One file's diff in place of everything under the top bar (FR-DIFF-*). Previous and Next step through the
  // changed files in the order the lists show them; at either end they are dimmed and say why.
  if (diff) {
    const order = diffOrder(repo.staged, repo.unstaged, isTree)
    const position = order.findIndex(one => one.side === diff.side && one.path === diff.path)
    const before = position > 0 ? order[position - 1] : undefined
    const after = position >= 0 ? order[position + 1] : undefined
    const file = (diff.side === 'staged' ? repo.staged : repo.unstaged).find(one => one.path === diff.path)
    const diffActions: DiffActions = {
      back: () => {
        void (async () => {
          await setUi($, { confirm: null })
          await closeDiff($)
        })()
      },
      prev: before ? openDiffOf(before.side, before.path) : tell('This is the first changed file.'),
      next: after ? openDiffOf(after.side, after.path) : tell('This is the last changed file.'),
      stage: file ? changes.stage(file) : cancel,
      unstage: file ? changes.unstage(file) : cancel,
      discard: ask(`file:${diff.path}`),
    }

    return (
      <Box flexDirection="column" gap={GAP.area}>
        <TopBar kit={kit} tab="changes" actions={tabs}>
          {refreshButton}
        </TopBar>
        <DiffView kit={kit} diff={diff} file={file} position={position} total={order.length} actions={diffActions}>
          {toast}
          {questionCard}
        </DiffView>
      </Box>
    )
  }

  // On desktop every menu floats over the content instead of pushing it down; a form, and every menu on the terminal,
  // stays in the flow (FR-MENU-1).
  const isMenuFloating = kit.isDesktop && ui.prompt === null
  const moreProps = {
    kit,
    repo,
    group: ui.more,
    prompt: ui.prompt,
    branchList: ui.branchList,
    view: ui.view,
    hasConfigFile: config.hasRepoFile,
    canPushWithoutHooks: hooks.push,
    actions: more,
  }
  const moreMenu = <MoreMenu {...moreProps} />
  const commitGroups = ui.menu === 'commit' ? commitMenu(repo, commit, hooks.commit) : null
  const commitCard = commitGroups && <MenuCard kit={kit} groups={commitGroups} top={MENU_TOP.md} />
  const remoteCard = ui.menu === 'remote' && isOutOfSync && (
    <MenuCard kit={kit} groups={remoteMenu(branch, hooks.push)} top={MENU_TOP.xs} />
  )
  const hint = syncHint(repo)

  const list = (
    <BranchList
      kit={kit}
      place="switch"
      open={ui.branchList}
      options={branches}
      picked={currentOption(repo)}
      pickedAs="checked out"
      isCut={isBranchListCut(repo)}
      columns={columns}
      actions={branchListActions($, branches, pickBranch)}
    />
  )

  // Areas sit further apart than the rows inside them (`GAP`). What floats is painted over what comes before it alone, so
  // it is the last child of a Box that holds all it can cover: everything under the top bar for the ⋯ menu and the
  // branch list, what is under Sync's row for Sync's menu, and what is under the commit button for the commit menu.
  return (
    <Box flexDirection="column" gap={GAP.area}>
      <TopBar kit={kit} tab="changes" actions={tabs}>
        {refreshButton}
        <IconButton
          kit={kit}
          id="more"
          icon="ellipsis"
          name="More actions"
          plain={plainOnTerminal(kit)}
          hotkey={shortcut(kit, 'm')}
          onPress={show({ more: ui.more ? null : 'main', prompt: null, confirm: null, menu: null, branchList: null })}
        />
      </TopBar>
      <Box
        key="content"
        flexDirection="column"
        gap={GAP.area}
        minHeight={branchListRoom(kit, 'switch', ui.branchList, branches.length) ?? menuRoom(kit, moreGroups(moreProps))}
      >
        {!isMenuFloating && moreMenu}
        <Box flexDirection="column" gap={hint ? GAP.list : GAP.area}>
          <BranchSection kit={kit} repo={repo} actions={branch}>
            {!kit.isDesktop && list}
          </BranchSection>
          <Box key="below-remote" flexDirection="column" gap={GAP.area}>
            {hint && (
              <Box flexDirection="column">
                {!kit.isDesktop && remoteCard}
                <Text size="footnote" dimColor>
                  {printable(hint)}
                </Text>
              </Box>
            )}
            <OperationBlock
              kit={kit}
              repo={repo}
              onResolve={showConflicts}
              onAbort={ask(`abort:${repo.operation ? operationId(repo.operation) : ''}`)}
            />
            <CommitSection
              kit={kit}
              repo={repo}
              draft={draft}
              subjectLimit={config.settings?.subjectMaxLength ?? SUBJECT_LIMIT}
              isGenerating={isGenerating}
              actions={commit}
            >
              {!kit.isDesktop && commitCard}
            </CommitSection>
            <Box key="below-commit" flexDirection="column" gap={GAP.area} minHeight={menuRoom(kit, commitGroups, MENU_TOP.md)}>
              {toast}
              {questionCard}
              {hasChanges ? (
                <Changes
                  kit={kit}
                  staged={repo.staged}
                  unstaged={repo.unstaged}
                  collapsed={ui.collapsed}
                  isTree={isTree}
                  actions={changes}
                />
              ) : (
                <CleanTree kit={kit} isCompact={isOutOfSync} />
              )}
              {isOutOfSync && (
                <Box flexDirection="column" gap={kit.isDesktop ? GAP.area : 'sm'}>
                  <CommitList
                    kit={kit}
                    id="incoming"
                    title="Incoming"
                    count={repo.behind}
                    commits={repo.incoming}
                    direction="in"
                    isOpen={isOpen('incoming')}
                    onToggle={toggle('incoming')}
                  />
                  <CommitList
                    kit={kit}
                    id="outgoing"
                    title="Outgoing"
                    count={repo.ahead}
                    commits={repo.outgoing}
                    direction="out"
                    isOpen={isOpen('outgoing')}
                    onToggle={toggle('outgoing')}
                  />
                </Box>
              )}
              <Stashes kit={kit} stashes={repo.stashes} isOpen={isOpen('stashes')} actions={stashes} />
              {kit.isDesktop && commitCard}
            </Box>
            {kit.isDesktop && remoteCard}
          </Box>
        </Box>
        {isMenuFloating && moreMenu}
        {kit.isDesktop && list}
      </Box>
    </Box>
  )
}
