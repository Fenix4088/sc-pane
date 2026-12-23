// The branch area, as the design stacks it: the branch picker (and its search while open), the sync state under
// it, the remote buttons, and what Sync will do (FR-BR-*, FR-REM-1 to 3).
import type { Repo } from '../../../types'
import { ICON } from '../../constants'
import { branchOptions, pickerOptions, searchOptions } from '../../helpers/branches'
import { plural, printable } from '../../helpers/text'
import { shortcut } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { Icon, IconButton, MenuCard } from '../common'

export type BranchActions = {
  pick: (value: string) => void
  search: (text: string) => void
  closeSearch: OnPress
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
  filter: string | null
  isRemoteMenuOpen: boolean
  // A pre-push hook would run, so the card beside Sync offers Push without hooks (FR-HOOK-5).
  canPushWithoutHooks?: boolean
  actions: BranchActions
}

export function BranchSection(props: Props) {
  const { Box } = props.kit

  return (
    <Box flexDirection="column" gap="sm">
      <BranchPicker {...props} />
      <BranchSearch {...props} />
      <SyncLine {...props} />
      <RemoteButtons {...props} />
      {props.isRemoteMenuOpen && <RemoteMenu {...props} />}
      <SyncHint {...props} />
    </Box>
  )
}

function BranchPicker(props: Props) {
  const { Box, Text, Select } = props.kit
  const { repo, actions } = props
  const picker = pickerOptions(branchOptions(repo))

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      {props.kit.Svg ? <Icon kit={props.kit} paths={ICON.gitBranch} alt="Branch" size={16} /> : <Text dimColor>⎇</Text>}
      {Select && picker.length > 0 ? (
        <Select
          key="branch"
          options={picker}
          value={repo.branch === 'detached HEAD' ? 'detached' : `local:${repo.branch}`}
          onSelect={actions.pick}
        />
      ) : (
        <Text weight="semibold">{repo.branch}</Text>
      )}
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
          <Text size="footnote" mono dimColor wrap="truncate-end">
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

// Opened by ⋯ beside Sync: the two halves of Sync on their own, and Push without hooks when a pre-push would run.
function RemoteMenu(props: Props) {
  const { kit, actions } = props

  return (
    <MenuCard
      kit={kit}
      groups={[
        [
          { id: 'remote-pull', label: 'Pull only', onPress: actions.pull },
          { id: 'remote-push', label: 'Push only', onPress: actions.push },
          ...(props.canPushWithoutHooks ? [{ id: 'remote-push-no-hooks', label: 'Push without hooks', onPress: actions.pushNoHooks }] : []),
        ],
      ]}
      isWide
    />
  )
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

function SyncHint(props: Props) {
  const { Text } = props.kit
  const hint = syncHint(props.repo)
  if (!hint) return null

  return (
    <Text size="footnote" dimColor>
      {printable(hint)}
    </Text>
  )
}

// Opened by the picker's "More branches…" row: an Input filters every branch, a second Select lists the matches.
function BranchSearch(props: Props) {
  const { Box, Text, Button, Input, Select } = props.kit
  const { filter, actions } = props
  if (filter === null || !Input || !Select) return null

  const found = searchOptions(branchOptions(props.repo), filter)

  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row" gap="sm" alignItems="center">
        <Input
          key="branch-filter"
          placeholder="Search all branches"
          value={filter}
          submitLabel="search"
          autoFocus
          onInput={actions.search}
          onSubmit={actions.search}
        />
        <Button key="branch-filter-close" label="Cancel" dimColor onPress={actions.closeSearch} />
      </Box>
      {found.length > 0 ? (
        <Select key="branch-search" options={found} value="pick" onSelect={value => (value === 'pick' ? undefined : actions.pick(value))} />
      ) : (
        <Text size="footnote" dimColor>
          No branch matches “{filter}”.
        </Text>
      )}
    </Box>
  )
}
