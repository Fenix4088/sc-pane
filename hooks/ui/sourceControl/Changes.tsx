// STAGED and CHANGES, as a list or as a folder tree, with their row actions (FR-CHG-1 to 4); the clean-tree
// state when there are none (FR-CHG-5). Pressing a file opens its diff (FR-DIFF-1).
import type { FileChange } from '../../../types'
import { CLEAN_TEXT, CLEAN_TITLE, GAP, ICON, LIST_LIMIT, ROW_HEIGHT, TONE } from '../../constants'
import { printable, shortDir, splitPath } from '../../helpers/text'
import { fileTree } from '../../helpers/tree'
import { codeColor, discardFace, listGap, plainOnTerminal } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { Caption, CountPill, HoverActions, Icon, IconButton, PressRow } from '../common'
import { SectionHeader } from './SectionHeader'

type FileKind = 'staged' | 'changes'

export type ChangesActions = {
  open: (file: FileChange, kind: FileKind) => OnPress
  toggle: (id: string) => OnPress
  ask: (confirm: string) => OnPress
  stage: (file: FileChange) => OnPress
  unstage: (file: FileChange) => OnPress
  stageDir: (dir: string) => OnPress
  unstageDir: (dir: string) => OnPress
  stageAll: OnPress
  unstageAll: OnPress
}

type Props = {
  kit: Kit
  staged: FileChange[]
  unstaged: FileChange[]
  collapsed: string[]
  isTree: boolean
  actions: ChangesActions
}

export function Changes(props: Props) {
  const { Box } = props.kit
  const { staged, unstaged, collapsed, actions } = props

  // The two sections stand as far apart as the tab's other areas on a desktop; each heading has room under it.
  return (
    <Box flexDirection="column" gap={props.kit.isDesktop ? GAP.area : 'sm'}>
      {staged.length > 0 && (
        <Box flexDirection="column" gap={listGap(props.kit)}>
          <SectionHeader
            kit={props.kit}
            id="staged"
            title="Staged"
            count={staged.length}
            isOpen={!collapsed.includes('staged')}
            onToggle={actions.toggle('staged')}
            actions={<IconButton kit={props.kit} id="unstage-all" icon="minus" name="Unstage all" plain={plainOnTerminal(props.kit)} onPress={actions.unstageAll} />}
          />
          <FileList {...props} kind="staged" files={staged} />
        </Box>
      )}
      {unstaged.length > 0 && (
        <Box flexDirection="column" gap={listGap(props.kit)}>
          <SectionHeader
            kit={props.kit}
            id="changes"
            title="Changes"
            count={unstaged.length}
            isOpen={!collapsed.includes('changes')}
            onToggle={actions.toggle('changes')}
            actions={
              <Box flexDirection="row" gap="xs">
                <IconButton kit={props.kit} id="discard-all" icon="undo2" name="Discard all changes" plain={plainOnTerminal(props.kit)} onPress={actions.ask('all')} />
                <IconButton kit={props.kit} id="stage-all" icon="plus" name="Stage all" plain={plainOnTerminal(props.kit)} onPress={actions.stageAll} />
              </Box>
            }
          />
          <FileList {...props} kind="changes" files={unstaged} />
        </Box>
      )}
    </Box>
  )
}

function FileList(props: Props & { kind: FileKind; files: FileChange[] }) {
  const { Box, Text } = props.kit
  const { kind, files, collapsed } = props
  if (collapsed.includes(kind)) return null

  const shown = files.slice(0, LIST_LIMIT)
  const isFolderOpen = (dir: string) => !collapsed.includes(`${kind}:dir:${dir}`)
  // In list view a desktop row starts where every list's row does, the room of its highlight in; the terminal's is
  // set in under its heading.
  const inset = props.kit.isDesktop ? 1 : 2

  return (
    <Box flexDirection="column">
      {props.isTree
        ? fileTree(shown, isFolderOpen).map((row, index) =>
            row.kind === 'folder' ? (
              <FolderRow
                {...props}
                dir={row.dir}
                label={row.label}
                count={row.count}
                depth={row.depth}
                isOpen={isFolderOpen(row.dir)}
              />
            ) : (
              <FileRow {...props} index={index} file={row.file} indent={2 * Math.max(1, row.depth)} showDir={false} />
            ),
          )
        : shown.map((file, index) => <FileRow {...props} index={index} file={file} indent={inset} showDir />)}
      {files.length > LIST_LIMIT && (
        <Box paddingLeft={props.isTree ? 2 : inset}>
          <Text size="footnote" dimColor>
            …and {files.length - LIST_LIMIT} more
          </Text>
        </Box>
      )}
    </Box>
  )
}

// Tree view: ▾/▸, the folder icon, its name and how many changed files it holds; + or − stages the whole folder. On a
// desktop the row is as high as the file rows around it.
function FolderRow(
  props: Props & { kind: FileKind; dir: string; label: string; count: number; depth: number; isOpen: boolean },
) {
  const { Box, Text } = props.kit
  const { kind, dir, actions } = props

  return (
    <Box
      key={`folder:${kind}:${dir}`}
      flexDirection="row"
      gap="sm"
      alignItems="center"
      height={props.kit.isDesktop ? ROW_HEIGHT : undefined}
      paddingLeft={2 * props.depth}
    >
      <IconButton
        kit={props.kit}
        id={`toggle:${kind}:dir:${dir}`}
        icon={props.isOpen ? 'chevronDown' : 'chevronRight'}
        name={props.isOpen ? 'Close folder' : 'Open folder'}
        plain
        dimColor
        onPress={actions.toggle(`${kind}:dir:${dir}`)}
      />
      <Icon kit={props.kit} paths={ICON.folder} alt="Folder" />
      <Box flexShrink={1}>
        <Text wrap="truncate-start">{printable(props.label)}</Text>
      </Box>
      <Box flexGrow={1}>
        <Text size="footnote" dimColor>
          {String(props.count)}
        </Text>
      </Box>
      <HoverActions kit={props.kit}>
        {kind === 'staged' ? (
          <IconButton kit={props.kit} id={`unstage-dir:${dir}`} icon="minus" name="Unstage folder" plain onPress={actions.unstageDir(dir)} />
        ) : (
          <IconButton kit={props.kit} id={`stage-dir:${dir}`} icon="plus" name="Stage folder" plain onPress={actions.stageDir(dir)} />
        )}
      </HoverActions>
    </Box>
  )
}

// The status letter, the file name, its folder dimmed (list view), the row actions on hover, and the line counts.
// A press on the row, anywhere but on its actions, opens the file's diff (FR-DIFF-1). `index` is its place in its list.
// Row actions and the title row's section actions are icons alone (FR-CHG-2, FR-CHG-3).
function FileRow(props: Props & { kind: FileKind; index: number; file: FileChange; indent: number; showDir: boolean }) {
  const { Box, Text } = props.kit
  const { kit, file, kind, actions } = props
  const { name, dir } = splitPath(file.path)
  const discard = discardFace(file.code)
  const group = `${kind}-${props.index}`

  return (
    <PressRow
      kit={kit}
      id={`diff:${kind}:${file.path}`}
      row={`${kind}:${file.path}`}
      name={printable(file.path)}
      indent={props.indent}
      group={group}
      onPress={actions.open(file, kind)}
      actions={
        <HoverActions kit={kit} group={group}>
          {kind === 'staged' ? (
            <IconButton kit={kit} id={`unstage:${file.path}`} icon="minus" name="Unstage" plain onPress={actions.unstage(file)} />
          ) : (
            [
              <IconButton
                kit={kit}
                id={`discard:${file.path}`}
                icon={discard.icon}
                name={discard.word}
                plain
                onPress={actions.ask(`file:${file.path}`)}
              />,
              <IconButton kit={kit} id={`stage:${file.path}`} icon="plus" name="Stage" plain onPress={actions.stage(file)} />,
            ]
          )}
        </HoverActions>
      }
      aside={<LineCounts kit={kit} file={file} />}
    >
      <Text size="caption" color={codeColor(file.code)} weight="bold" mono>
        {file.code}
      </Text>
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{printable(name)}</Text>
      </Box>
      {props.showDir && dir ? (
        <Box flexShrink={1}>
          <Text size="footnote" dimColor wrap="truncate-end">
            {printable(shortDir(dir))}
          </Text>
        </Box>
      ) : null}
    </PressRow>
  )
}

// `+a −r` in green and red; nothing for an untracked or binary file, which has no counts.
export function LineCounts(props: { kit: Kit; file: FileChange }) {
  const { Box, Text } = props.kit
  const { added, removed } = props.file
  if (!added && !removed) return null

  return (
    <Box flexDirection="row" gap="xs" flexShrink={0}>
      {added ? (
        <Text size="caption" mono color="success">
          {`+${added}`}
        </Text>
      ) : null}
      {removed ? (
        <Text size="caption" mono color="error">
          {`−${removed}`}
        </Text>
      ) : null}
    </Box>
  )
}

// No changes: the CHANGES heading at 0, then the tick and "Working tree clean" on one row with the note centred
// under them; beside incoming or outgoing commits, the heading and that one row alone.
export function CleanTree(props: { kit: Kit; isCompact: boolean }) {
  const { Box, Text } = props.kit
  const { kit } = props
  const tick = kit.Svg ? <Icon kit={kit} paths={ICON.check} alt="Clean" tone={TONE.green} size={16} /> : <Text color="success">✓</Text>
  const title = (
    <Box flexDirection="row" gap="sm" alignItems="center">
      {tick}
      <Text weight="semibold">{CLEAN_TITLE}</Text>
    </Box>
  )

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      <Box flexDirection="row" gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center" height={kit.isDesktop ? 1 : undefined}>
        <Caption kit={kit}>CHANGES</Caption>
        <CountPill kit={kit} count={0} />
      </Box>
      {props.isCompact ? (
        title
      ) : (
        <Box flexDirection="column" alignItems="center" gap="xs" paddingY={2}>
          {title}
          <Text size="footnote" dimColor>
            {CLEAN_TEXT}
          </Text>
        </Box>
      )}
    </Box>
  )
}
