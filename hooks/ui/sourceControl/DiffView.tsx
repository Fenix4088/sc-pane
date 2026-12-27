// One file's diff in place of the Source Control tab's lists (FR-DIFF-*): ‹ Back and the file's place among the
// changed files with ‹ and ›, the file's row, which side the diff compares and that side's actions, the status
// line and any question, then the hunks drawn by the engine's own Code element.
import type { FileChange, FileDiff } from '../../../types'
import { discardFace, plainOnTerminal } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { IconButton } from '../common'
import { DiffBody, DiffFileLine, DiffSteps } from '../diffParts'

export type DiffActions = {
  back: OnPress
  prev: OnPress
  next: OnPress
  stage: OnPress
  unstage: OnPress
  discard: OnPress
}

type Props = {
  kit: Kit
  diff: FileDiff
  // The file's row as the lists hold it now; absent for a moment after it moved, until the diff is read again.
  file: FileChange | undefined
  // Where the file sits among the changed files (0-based), -1 when it is not among them.
  position: number
  total: number
  actions: DiffActions
  children?: JSX.Children
}

// What the diff compares, in git's own words.
function sideText(diff: FileDiff, file: FileChange | undefined): string {
  if (diff.side === 'staged') return 'Staged: the index against the last commit'
  if (file?.code === 'U') return 'Untracked: every line is new'
  if (file?.code === '!') return 'Conflicts'

  return 'Not staged: the working tree against the index'
}

export function DiffView(props: Props) {
  const { Box, Text } = props.kit
  const { kit, diff, file, position, total, actions } = props
  const grey = plainOnTerminal(kit)
  const discard = discardFace(file?.code ?? '')

  return (
    <Box flexDirection="column" gap="md">
      <DiffSteps kit={kit} position={position} total={total} back={actions.back} prev={actions.prev} next={actions.next} />
      <Box flexDirection="column" gap="xs">
        <DiffFileLine kit={kit} path={diff.path} file={file} />
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Box flexShrink={1}>
            <Text size="footnote" dimColor>
              {sideText(diff, file)}
            </Text>
          </Box>
          {file && (
            <Box flexDirection="row" gap="xs" flexShrink={0}>
              {diff.side === 'staged' ? (
                <IconButton kit={kit} id="diff-unstage" icon="minus" text="Unstage" plain={grey} onPress={actions.unstage} />
              ) : (
                [
                  <IconButton
                    kit={kit}
                    id="diff-discard"
                    icon={discard.icon}
                    text={discard.word}
                    plain={grey}
                    onPress={actions.discard}
                  />,
                  <IconButton kit={kit} id="diff-stage" icon="plus" text="Stage" plain={grey} onPress={actions.stage} />,
                ]
              )}
            </Box>
          )}
        </Box>
      </Box>
      {props.children}
      <DiffBody kit={kit} diff={diff} />
    </Box>
  )
}
