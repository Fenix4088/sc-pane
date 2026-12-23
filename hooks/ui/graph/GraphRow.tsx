// One commit row of the graph: lanes, ref labels, the subject and a short age (FR-GR-4, FR-GR-5). On a desktop the whole
// row is the click target (NFR-16); elsewhere the subject is.
import type { GraphCommit } from '../../../types'
import { ON_TONE } from '../../constants'
import { laneCells, laneTone } from '../../helpers/lanes'
import { middleCut, shortAge, shortSubject } from '../../helpers/text'
import type { Kit, LaneCell, LaneRow, OnPress, RefPill } from '../../types'
import { RowButton } from '../common'

type Props = {
  kit: Kit
  commit: GraphCommit
  lane: LaneRow | undefined
  // Lanes drawn in every row, so messages start in one column.
  lanes: number
  pills: RefPill[]
  // The pane's width in cells, to cut the subject so the row stays one line.
  columns: number
  onSelect: OnPress
}

export function GraphRow(props: Props) {
  const { Box, Text, Button } = props.kit
  const { kit, commit, lane, lanes } = props
  // Labels give way to the subject: one in a narrow pane, two in a wide one, each cut to a third of the row. On a
  // desktop, where the subject is Text that cuts itself, they give way no further.
  const shown = props.pills
    .slice(0, props.columns >= 80 ? 2 : 1)
    .map(pill => ({ ...pill, text: middleCut(pill.text, Math.max(12, Math.floor(props.columns / 3))) }))
  const extra = props.pills.length - shown.length
  const tone = laneTone(lane?.col ?? 0)
  const pillChars = shown.reduce((sum, pill) => sum + pill.text.length + 3, 0) + (extra > 0 ? 4 : 0)
  const subject = shortSubject(commit.subject, Math.max(16, props.columns - lanes * 2 - pillChars - 8)) || '(no message)'
  const id = `commit:${commit.hash}`

  return (
    <Box
      key={`graph:${commit.hash}`}
      flexDirection="row"
      alignItems="center"
      gap="sm"
      paddingX={rowPadding(kit)}
    >
      <Lanes kit={kit} cells={lane ? laneCells(lane, lanes) : []} lanes={lanes} />
      {shown.map(pill => (
        <Box flexShrink={kit.isDesktop ? 0 : 1}>
          {pill.isHead ? (
            <Text size="footnote" weight="semibold" color={ON_TONE} backgroundColor={tone} wrap="truncate-middle">
              {` ${pill.text} `}
            </Text>
          ) : (
            <Text size="footnote" weight="semibold" color={tone} wrap="truncate-middle">
              {pill.text}
            </Text>
          )}
        </Box>
      ))}
      {extra > 0 && (
        <Text size="footnote" dimColor>
          {`+${extra}`}
        </Text>
      )}
      <Box flexGrow={1} flexShrink={1}>
        {kit.isDesktop ? <Text wrap="truncate-end">{subject}</Text> : <Button key={id} label={subject} plain onPress={props.onSelect} />}
      </Box>
      <Box width={4} flexShrink={0} justifyContent="flex-end">
        <Text size="footnote" dimColor tabular>
          {shortAge(commit.when)}
        </Text>
      </Box>
      {kit.isDesktop && <RowButton kit={kit} id={id} name={subject} onPress={props.onSelect} />}
    </Box>
  )
}

// A desktop row's highlight has room at its sides. The open commit's lines take the same, so their lanes stay in line.
export function rowPadding(kit: Kit): number {
  return kit.isDesktop ? 1 : 0
}

// Coloured box-drawing text, two cells per lane; the block never shrinks.
export function Lanes(props: { kit: Kit; cells: LaneCell[]; lanes: number }) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="row" width={props.lanes * 2} flexShrink={0}>
      {props.cells.map(cell => (
        <Box flexDirection="row" width={2} flexShrink={0}>
          <Text mono bold color={laneTone(cell.glyphLane)}>
            {cell.glyph}
          </Text>
          <Text mono bold color={laneTone(cell.jointLane)}>
            {cell.joint}
          </Text>
        </Box>
      ))}
    </Box>
  )
}
