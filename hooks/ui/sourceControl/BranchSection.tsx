// The branch area, as the design stacks it: the button that opens the branch list (and the list, where it can't float),
// the sync state under it and the remote buttons; then what the container draws under them: what Sync's menu holds, and
// the words on what Sync will do (FR-BR-*, FR-REM-1 to 3).
import type { Repo } from '../../../types'
import { ICON } from '../../constants'
import { plural, printable } from '../../helpers/text'
import { shortcut } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { Icon, IconButton, PickerButton, type MenuEntry } from '../common'

export type BranchActions = {
  toggleList: OnPress
  publish: OnPress
  fetch: OnPress
  sync: OnPress
  pull: OnPress
  push: OnPress
  // Push without hooks: pre-push is skipped this once (FR-HOOK-5).
  pushNoHooks: OnPress
  toggleRemoteMenu: OnPress
}

type Props = {
  kit: Kit
  repo: Repo
  actions: BranchActions
  // The branch list, in the flow under its button; on a desktop it floats and the container draws it.
  children?: JSX.Children
}

export function BranchSection(props: Props) {
  const { Box } = props.kit

  return (
    <Box flexDirection="column" gap="xs">
      <BranchPicker {...props} />
      {props.children}
      <SyncLine {...props} />
      <RemoteButtons {...props} />
    </Box>
  )
}

function BranchPicker(props: Props) {
  const { Box, Text } = props.kit
  const { kit, repo, actions } = props
  const branch = printable(repo.branch)

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      {kit.Svg ? <Icon kit={kit} paths={ICON.gitBranch} alt="Branch" size={16} /> : <Text dimColor>⎇</Text>}
      <Box flexShrink={1}>
        <PickerButton kit={kit} id="branch" name={`Branch: ${branch}`} text={branch} onPress={actions.toggleList} />
      </Box>
    </Box>
  )
}

type SyncState = { tone: 'success' | 'warning' | 'suggestion' | null; lead: string; upstream: string | null }

// The words of the line under the picker, the dot leading them, all in the state's colour (FR-BR-4).
export function syncState(repo: Repo): SyncState {
  if (repo.branch === 'detached HEAD') return { tone: null, lead: 'No branch checked out', upstream: null }
  if (!repo.upstream) return { tone: null, lead: 'Not published', upstream: null }

  const { upstream, ahead, behind } = repo
  if (ahead > 0 && behind > 0) return { tone: 'warning', lead: 'Diverged from', upstream }
  if (behind > 0) return { tone: 'warning', lead: 'Behind', upstream }
  if (ahead > 0) return { tone: 'suggestion', lead: 'Ahead of', upstream }

  return { tone: 'success', lead: 'Up to date with', upstream }
}

// "● Up to date with" in the state's colour, then the upstream dimmed in mono.
function SyncLine(props: Props) {
  const { Box, Text } = props.kit
  const state = syncState(props.repo)

  return (
    <Box flexDirection="row" gap="xs" alignItems="center">
      <Text size="footnote" color={state.tone ?? undefined} dimColor={state.tone === null}>
        {`● ${state.lead}`}
      </Text>
      {state.upstream && (
        <Box flexShrink={1}>
          <Text size="caption" mono dimColor wrap="truncate-end">
            {printable(state.upstream)}
          </Text>
        </Box>
      )}
    </Box>
  )
}

// In sync: Fetch, Pull and Push, dimmed at 0. Ahead or behind: Sync, then fetch and ⋯ (pull or push only).
// No upstream: Publish alone (Fetch stays in the ⋯ menu).
function RemoteButtons(props: Props) {
  const { Box } = props.kit
  const { kit, repo, actions } = props
  const fetchKey = shortcut(kit, 'f')

  if (repo.branch === 'detached HEAD') {
    return (
      <Box flexDirection="row" gap="sm">
        <IconButton kit={kit} id="fetch" icon="arrowDownToLine" text="Fetch" hotkey={fetchKey} onPress={actions.fetch} />
      </Box>
    )
  }

  if (!repo.upstream) {
    return (
      <Box flexDirection="row" gap="sm" alignItems="center">
        <IconButton kit={kit} id="publish" icon="cloudUpload" text="Publish" isPrimary hotkey={shortcut(kit, 'p')} onPress={actions.publish} />
      </Box>
    )
  }

  if (repo.ahead === 0 && repo.behind === 0) {
    return (
      <Box flexDirection="row" gap="sm" alignItems="center">
        <IconButton kit={kit} id="fetch" icon="arrowDownToLine" text="Fetch" hotkey={fetchKey} onPress={actions.fetch} />
        <IconButton
          kit={kit}
          id="pull"
          icon="arrowDown"
          text={`Pull ${repo.behind}`}
          hotkey={shortcut(kit, 'l')}
          dimColor={repo.behind === 0}
          onPress={actions.pull}
        />
        <IconButton
          kit={kit}
          id="push"
          icon="arrowUp"
          text={`Push ${repo.ahead}`}
          hotkey={shortcut(kit, 'p')}
          dimColor={repo.ahead === 0}
          onPress={actions.push}
        />
      </Box>
    )
  }

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      <IconButton
        kit={kit}
        id="sync"
        icon="refreshCw"
        text="Sync"
        counts={[
          { icon: 'arrowDown', text: String(repo.behind) },
          { icon: 'arrowUp', text: String(repo.ahead) },
        ]}
        name={`Sync: pull ${repo.behind}, push ${repo.ahead}`}
        isPrimary
        hotkey={shortcut(kit, 's')}
        onPress={actions.sync}
      />
      <IconButton kit={kit} id="fetch" icon="arrowDownToLine" name="Fetch" hotkey={fetchKey} onPress={actions.fetch} />
      <IconButton kit={kit} id="remote-menu" icon="ellipsis" name="More sync actions" onPress={actions.toggleRemoteMenu} />
    </Box>
  )
}

// The menu ⋯ beside Sync opens: the two halves of Sync on their own, and Push without hooks when a pre-push would run
// (FR-REM-3, FR-HOOK-5).
export function remoteMenu(actions: BranchActions, canPushWithoutHooks: boolean): MenuEntry[][] {
  return [
    [
      { id: 'remote-pull', label: 'Pull only', onPress: actions.pull },
      { id: 'remote-push', label: 'Push only', onPress: actions.push },
      ...(canPushWithoutHooks ? [{ id: 'remote-push-no-hooks', label: 'Push without hooks', onPress: actions.pushNoHooks }] : []),
    ],
  ]
}

// What the main remote button will do, under it: Sync's pull and push (FR-REM-3), or where Publish pushes (FR-REM-1).
export function syncHint(repo: Repo): string | null {
  if (repo.branch === 'detached HEAD') return null
  if (!repo.upstream) {
    return repo.remote
      ? `Publish pushes ${repo.branch} to ${repo.remote} and tracks it from now on.`
      : 'This repository has no remote to publish to.'
  }
  const { ahead, behind } = repo
  if (behind > 0 && ahead > 0) return `Sync pulls ${plural(behind, 'commit')}, then pushes your ${ahead}.`
  if (behind > 0) return `Sync pulls ${plural(behind, 'commit')}.`
  if (ahead > 0) return `Sync pushes your ${plural(ahead, 'commit')}.`

  return null
}
