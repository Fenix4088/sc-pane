// COMMIT MESSAGE with Generate beside it, the message box, then the commit split button and its menu
// (FR-MSG-1, FR-MSG-2, FR-COM-1 to 5).
import type { Draft, Repo } from '../../../types'
import { GENERATING, MESSAGE_PLACEHOLDER, NOTHING_TO_COMMIT } from '../../constants'
import { messageText, plural } from '../../helpers/text'
import { rewriteBlock, shortcut } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { IconButton, MenuCard, type MenuEntry } from '../common'

export type CommitActions = {
  editMessage: (value: string) => void
  // Enter in the message box commits, as the design's keyboard commit does.
  submitMessage: (value: string) => void
  generate: OnPress
  commit: OnPress
  toggleMenu: OnPress
  commitAll: OnPress
  // Commit without hooks: the repository's hooks and the built-in commitlint check are skipped (FR-HOOK-5).
  commitNoHooks: OnPress
  commitAndPush: OnPress
  amend: OnPress
  askUndo: OnPress
  // Explains why a dimmed command cannot run (FR-COM-2, FR-MENU-3).
  tell: (text: string) => OnPress
}

type Props = {
  kit: Kit
  repo: Repo
  draft: Draft
  // The subject length the box warns past: sc-pane.json's message.subjectMaxLength, 72 without it.
  subjectLimit: number
  isGenerating: boolean
  isMenuOpen: boolean
  // A pre-commit or commit-msg hook would run, so the menu offers Commit without hooks (FR-HOOK-5).
  canCommitWithoutHooks?: boolean
  actions: CommitActions
}

export function CommitSection(props: Props) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="column" gap="sm">
      <MessageHeader {...props} />
      <MessageBox {...props} />
      <CommitButton {...props} />
      {props.isMenuOpen && <CommitMenu {...props} />}
    </Box>
  )
}

// COMMIT MESSAGE with ✦ Generate right beside it, above the box, as the design sets them (FR-MSG-1, FR-MSG-2).
function MessageHeader(props: Props) {
  const { Box, Text } = props.kit
  const { kit, actions } = props
  const hasChanges = props.repo.staged.length + props.repo.unstaged.length > 0

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      <Text size="caption" weight="semibold" dimColor>
        COMMIT MESSAGE
      </Text>
      <IconButton
        kit={kit}
        id="generate"
        icon="sparkles"
        text="Generate"
        hotkey={shortcut(kit, 'g')}
        dimColor={!hasChanges}
        onPress={hasChanges ? actions.generate : actions.tell('No changes to describe.')}
      />
    </Box>
  )
}

// The box holds the whole message, subject first. Under it, only when there is something to say: Generate's
// progress, or the subject's length once it passes the limit.
function MessageBox(props: Props) {
  const { Box, Text, Input } = props.kit
  const { draft, actions } = props
  const length = draft.subject.length

  return (
    <Box flexDirection="column" gap="xs">
      {Input ? (
        <Input
          key="message"
          rows={6}
          placeholder={MESSAGE_PLACEHOLDER}
          value={messageText(draft)}
          // The engine draws this beside the field and offers no way to hide it; ↵ says it is the Enter key's
          // action, so it does not read as a second Commit button (OPEN-12).
          submitLabel="↵"
          onInput={actions.editMessage}
          onSubmit={actions.submitMessage}
        />
      ) : (
        <Text>{messageText(draft) || 'No message yet.'}</Text>
      )}
      {props.isGenerating ? (
        <Text size="footnote" color="suggestion">
          {GENERATING}
        </Text>
      ) : length > props.subjectLimit ? (
        <Text size="footnote" tabular color="warning">
          {`Subject ${length}/${props.subjectLimit}`}
        </Text>
      ) : null}
    </Box>
  )
}

// What the commit button says: the staged count, every change when nothing is staged, or Commit all, dimmed, on a
// clean tree (FR-COM-1, FR-COM-2).
export function commitLabel(repo: Repo): string {
  const total = repo.staged.length + repo.unstaged.length
  if (total === 0) return 'Commit all'
  if (repo.staged.length > 0) return `Commit ${repo.staged.length} staged`

  return `Commit all ${plural(total, 'change')}`
}

// The commit button and ▾ side by side: the main button always, dimmed on a clean tree; ▾ a grey one.
function CommitButton(props: Props) {
  const { Box, Button } = props.kit
  const { repo, actions } = props
  const hasChanges = repo.staged.length + repo.unstaged.length > 0

  return (
    <Box flexDirection="row" alignItems="center">
      <Button
        key="commit"
        label={commitLabel(repo)}
        variant="primary"
        hotkey="c"
        dimColor={!hasChanges}
        onPress={hasChanges ? actions.commit : actions.tell(NOTHING_TO_COMMIT)}
      />
      <IconButton kit={props.kit} id="commit-menu" icon="chevronDown" name="More commit options" onPress={actions.toggleMenu} />
    </Box>
  )
}

// One list, as the design orders it: commit everything, commit and push, commit without hooks when a hook would
// run, amend, and undo (FR-COM-4, FR-COM-5, FR-HOOK-5).
function CommitMenu(props: Props) {
  const { kit, repo, actions } = props
  const total = repo.staged.length + repo.unstaged.length
  const blocked = rewriteBlock(repo)
  const unlessClean = (press: OnPress) => (total > 0 ? press : actions.tell(NOTHING_TO_COMMIT))
  const commands: MenuEntry[] = [
    {
      id: 'commit-all',
      label: total > 0 ? `Commit all ${plural(total, 'change')}` : 'Commit all',
      isBlocked: total === 0,
      onPress: unlessClean(actions.commitAll),
    },
    { id: 'commit-push', label: 'Commit and push', isBlocked: total === 0, onPress: unlessClean(actions.commitAndPush) },
    ...(props.canCommitWithoutHooks
      ? [{ id: 'commit-no-hooks', label: 'Commit without hooks', isBlocked: total === 0, onPress: unlessClean(actions.commitNoHooks) }]
      : []),
    {
      id: 'commit-amend',
      label: 'Amend last commit',
      isBlocked: blocked !== null,
      onPress: blocked ? actions.tell(blocked) : actions.amend,
    },
    {
      id: 'commit-undo',
      label: 'Undo last commit',
      isBlocked: blocked !== null,
      onPress: blocked ? actions.tell(blocked) : actions.askUndo,
    },
  ]

  return <MenuCard kit={kit} groups={[commands]} isWide />
}
