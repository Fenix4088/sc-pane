// The branch list, opened by a `PickerButton` (FR-BR-3): a search field first, then the branches it leaves, most recent
// first. The branch button, the forms that take a branch (FR-BOP-*) and the Graph's scope (FR-GR-1) share it. A Select
// takes options alone, 64 at most, so the pane draws the list itself. On a desktop it floats over what is under its
// button, as the ⋯ menu does; elsewhere it stands in the flow, and in a form it is a part of the form.
import type { OpenBranchList } from '../../types'
import { DROPDOWN, ICON, LIST_TOP, TONE } from '../constants'
import { matchingBranches, noMatchText, optionText } from '../helpers/branches'
import { printable } from '../helpers/text'
import { branchListWidth, isListFloating, listGap } from '../helpers/view'
import type { BranchListActions, BranchOption, Kit, OnPress } from '../types'
import { LeadIcon, PressRow } from './common'

type Props = {
  kit: Kit
  // The button this list belongs to, and the list that is open, which may be another button's.
  place: OpenBranchList['place']
  open: OpenBranchList | null
  options: BranchOption[]
  // The value with the tick, and what the tick says to a screen reader.
  picked: string
  pickedAs?: string
  // Git holds more branches than the pane keeps, so a search can miss one (FR-READ-4).
  isCut: boolean
  // The room a floating list has across, in cells.
  columns?: number
  actions: BranchListActions
}

export function BranchList(props: Props) {
  const { Box, Text, Button, Input } = props.kit
  const { kit, place, open, options, picked, pickedAs = 'picked', actions } = props
  if (open?.place !== place || !Input) return null

  const found = matchingBranches(options, open.filter)
  const shown = found.slice(0, open.rows)
  const left = found.length - shown.length
  const isTyped = open.filter.trim() !== ''

  return (
    <Box key="branch-list" flexDirection="column" gap={listGap(kit)} {...frameOf(kit, place, props.columns)}>
      <Input
        key="branch-filter"
        placeholder="Search branches"
        value={open.filter}
        submitLabel="↵"
        autoFocus
        onInput={actions.search}
        onSubmit={actions.pickFirst}
      />
      {shown.length > 0 ? (
        <Box flexDirection="column">
          {shown.map((option, index) => (
            <BranchRow
              kit={kit}
              option={option}
              row={`branch-line:${index}`}
              pickedAs={option.value === picked ? pickedAs : null}
              isFirst={isTyped && index === 0}
              onPress={actions.pick(option.value)}
            />
          ))}
        </Box>
      ) : (
        <Text size="footnote" dimColor>
          {printable(noMatchText(open.filter, props.isCut))}
        </Text>
      )}
      {left > 0 && (
        <Box flexDirection="row">
          <Button key="branch-more" label={`Show more (${left})`} plain dimColor onPress={actions.showMore} />
        </Box>
      )}
    </Box>
  )
}

// What stands around the list: its own card, floating or in the flow, and nothing in a form, which is a card already.
function frameOf(kit: Kit, place: OpenBranchList['place'], columns = 0) {
  if (place === 'form') return {}
  if (!isListFloating(kit, place)) return { borderStyle: 'round', borderDimColor: true, paddingX: 1 } as const

  return { position: 'absolute', top: LIST_TOP, left: 0, width: branchListWidth(columns), ...DROPDOWN } as const
}

// A branch: its name, then a tick on the one picked, or ↵ on the one Enter picks.
function BranchRow(props: { kit: Kit; option: BranchOption; row: string; pickedAs: string | null; isFirst: boolean; onPress: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, option, pickedAs, isFirst, onPress } = props
  const name = printable(optionText(option))
  const mark = pickedAs ? (
    <LeadIcon kit={kit} paths={ICON.check} alt={pickedAs} tone={TONE.muted}>
      <Text dimColor>✓</Text>
    </LeadIcon>
  ) : (
    isFirst && <Text dimColor>↵</Text>
  )

  return (
    <PressRow
      kit={kit}
      id={`branch-pick:${option.value}`}
      row={props.row}
      name={pickedAs ? `${name}, ${pickedAs}` : name}
      onPress={onPress}
      aside={mark || undefined}
    >
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{name}</Text>
      </Box>
    </PressRow>
  )
}
