// What the diff views share (FR-DIFF-3, FR-PR-9, FR-CKP-9): Source Control's, a pull request's file's and a checkpoint's.
// ‹ Back and the file's place among the changed ones, the file's row, and the hunks drawn by the engine's own Code
// element. Also the list of files that a pull request and a checkpoint open them from.
import type { FileChange } from '../../types'
import { LIST_LIMIT } from '../constants'
import type { DiffBody as Body } from '../helpers/diff'
import { plural, printable, shortDir, splitPath } from '../helpers/text'
import { codeColor, listGap, plainOnTerminal, shortcut } from '../helpers/view'
import type { Kit, OnPress } from '../types'
import { BackButton, Caption, CountPill, IconButton, PressRow } from './common'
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

// The files changed: a heading with their count and line counts in all, then a row each, 50 at most. `files` is null until
// they are read, and `note` says why they could not be, or could not be again. `id` starts each row's key.
export function ChangedFiles(props: {
  kit: Kit
  id: string
  title: string
  files: FileChange[] | null
  note: string | null
  none: string
  onOpen: (file: FileChange) => OnPress
}) {
  const { Box, Text } = props.kit
  const { kit, files, note } = props
  const sum = (key: 'added' | 'removed') => (files ?? []).reduce((total, file) => total + (file[key] ?? 0), 0)
  const hidden = (files?.length ?? 0) - LIST_LIMIT

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" paddingRight={kit.isDesktop ? 1 : undefined}>
        <Box flexDirection="row" gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center" height={kit.isDesktop ? 1 : undefined}>
          <Caption kit={kit}>{props.title}</Caption>
          {files && <CountPill kit={kit} count={files.length} />}
        </Box>
        <LineCounts kit={kit} file={{ path: '', code: '', added: sum('added'), removed: sum('removed') }} />
      </Box>
      {note && (
        <Text size="footnote" dimColor>
          {note}
        </Text>
      )}
      {files === null && !note && (
        <Text size="footnote" dimColor>
          Reading the files…
        </Text>
      )}
      {files?.length === 0 && (
        <Text size="footnote" dimColor>
          {props.none}
        </Text>
      )}
      {files && files.length > 0 && (
        <Box flexDirection="column">
          {files.slice(0, LIST_LIMIT).map(file => (
            <FileRow kit={kit} id={props.id} file={file} onOpen={props.onOpen(file)} />
          ))}
          {hidden > 0 && (
            <Text size="footnote" dimColor>
              {`…and ${hidden} more: step through them with › in a file's diff.`}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}

function FileRow(props: { kit: Kit; id: string; file: FileChange; onOpen: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, id, file } = props
  const { name, dir } = splitPath(file.path)

  return (
    <PressRow
      kit={kit}
      id={`${id}:${file.path}`}
      row={`${id}-row:${file.path}`}
      name={printable(file.path)}
      onPress={props.onOpen}
      aside={<LineCounts kit={kit} file={file} />}
    >
      <Text size="caption" color={codeColor(file.code)} weight="bold" mono>
        {file.code}
      </Text>
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{printable(name)}</Text>
      </Box>
      {dir ? (
        <Box flexShrink={1}>
          <Text size="footnote" dimColor wrap="truncate-end">
            {printable(shortDir(dir))}
          </Text>
        </Box>
      ) : null}
    </PressRow>
  )
}
