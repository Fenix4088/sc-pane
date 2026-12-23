// One file's diff in place of the Source Control tab's lists (FR-DIFF-*): ‹ Back and the file's place among the
// changed files with ‹ and ›, the file's row, which side the diff compares and that side's actions, the status
// line and any question, then the hunks drawn by the engine's own Code element.
import type { FileChange, FileDiff } from '../../../types'
import { plural, printable, shortDir, splitPath } from '../../helpers/text'
import { codeColor, discardFace, plainOnTerminal, shortcut } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { BackButton, IconButton } from '../common'
import { LineCounts } from './Changes'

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
  const { name, dir } = splitPath(diff.path)
  const grey = plainOnTerminal(kit)
  const discard = discardFace(file?.code ?? '')

  return (
    <Box flexDirection="column" gap="md">
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <BackButton kit={kit} id="diff-back" onPress={actions.back} />
        <Box flexDirection="row" gap="xs" alignItems="center">
          <IconButton
            kit={kit}
            id="diff-prev"
            icon="chevronLeft"
            name="Previous file"
            plain={grey}
            dimColor={position <= 0}
            hotkey={shortcut(kit, '[')}
            onPress={actions.prev}
          />
          {position >= 0 && (
            <Text size="footnote" dimColor tabular>
              {`${position + 1} of ${total}`}
            </Text>
          )}
          <IconButton
            kit={kit}
            id="diff-next"
            icon="chevronRight"
            name="Next file"
            glyph="›"
            plain={grey}
            dimColor={position < 0 || position >= total - 1}
            hotkey={shortcut(kit, ']')}
            onPress={actions.next}
          />
        </Box>
      </Box>
      <Box flexDirection="column" gap="xs">
        <Box key="diff-file" flexDirection="row" gap="sm" alignItems="center">
          {file && (
            <Text size="caption" color={codeColor(file.code)} weight="bold" mono>
              {file.code}
            </Text>
          )}
          <Box flexShrink={1}>
            <Text weight="semibold" wrap="truncate-end">
              {printable(name)}
            </Text>
          </Box>
          <Box flexGrow={1} flexShrink={1}>
            <Text size="footnote" dimColor wrap="truncate-end">
              {dir ? printable(shortDir(dir)) : ' '}
            </Text>
          </Box>
          {file && <LineCounts kit={kit} file={file} />}
        </Box>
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

// The hunks, or why there are none: still reading, a binary file, a mode change, conflicts, a failed read.
function DiffBody(props: { kit: Kit; diff: FileDiff }) {
  const { Box, Text, Code } = props.kit
  const { diff } = props
  if (diff.text === null) return <Text dimColor>Reading the diff…</Text>
  if (!diff.text) return <Text dimColor>{diff.note ?? 'No line changes to show.'}</Text>

  return (
    <Box flexDirection="column" gap="sm">
      <Code source={diff.text} format="diff" path={printable(diff.path)} />
      {diff.isCut && (
        <Text size="footnote" dimColor>
          {`Showing the first ${plural(diff.lines, 'line')}: the rest is too long to draw here.`}
        </Text>
      )}
    </Box>
  )
}
