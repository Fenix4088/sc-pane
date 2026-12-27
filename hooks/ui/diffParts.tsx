// What the two diff views share (FR-DIFF-3, FR-PR-9): Source Control's, and a pull request's file. ‹ Back and the file's
// place among the changed ones, the file's row, and the hunks drawn by the engine's own Code element.
import type { FileChange } from '../../types'
import type { DiffBody as Body } from '../helpers/diff'
import { plural, printable, shortDir, splitPath } from '../helpers/text'
import { codeColor, plainOnTerminal, shortcut } from '../helpers/view'
import type { Kit, OnPress } from '../types'
import { BackButton, IconButton } from './common'
import { LineCounts } from './sourceControl/Changes'

// `position` is where the file sits among the changed files (0-based), -1 when it is not among them. At either end the
// button is dimmed, and what it does then is the caller's to say.
export function DiffSteps(props: { kit: Kit; position: number; total: number; back: OnPress; prev: OnPress; next: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, position, total } = props
  const grey = plainOnTerminal(kit)

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center">
      <BackButton kit={kit} id="diff-back" onPress={props.back} />
      <Box flexDirection="row" gap="xs" alignItems="center">
        <IconButton
          kit={kit}
          id="diff-prev"
          icon="chevronLeft"
          name="Previous file"
          plain={grey}
          dimColor={position <= 0}
          hotkey={shortcut(kit, '[')}
          onPress={props.prev}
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
          onPress={props.next}
        />
      </Box>
    </Box>
  )
}

// The file's status letter, name, folder and line counts; the name and folder alone while its row is not known.
export function DiffFileLine(props: { kit: Kit; path: string; file: FileChange | undefined }) {
  const { Box, Text } = props.kit
  const { file } = props
  const { name, dir } = splitPath(props.path)

  return (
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
      {file && <LineCounts kit={props.kit} file={file} />}
    </Box>
  )
}

// The hunks, or why there are none: still reading, a binary file, a mode change, conflicts, a failed read.
export function DiffBody(props: { kit: Kit; diff: Body & { path: string } }) {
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
