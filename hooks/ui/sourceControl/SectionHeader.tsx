import type { Kit, OnPress } from '../../types'
import { CountPill, IconButton } from '../common'

// A collapsible section's title row: the title (pressing it collapses the section, and a chevron then marks it closed),
// its count in a pill, and the section's actions on the right, always shown as the design draws them.
export function SectionHeader(props: {
  kit: Kit
  id: string
  title: string
  count: number
  isOpen: boolean
  onToggle: OnPress
  actions?: JSX.Element | null
}) {
  const { Box } = props.kit
  const title = props.title.toUpperCase()

  return (
    <Box key={`section:${props.id}`} flexDirection="row" justifyContent="space-between" alignItems="center">
      <Box flexDirection="row" gap="sm" alignItems="center">
        <IconButton
          kit={props.kit}
          id={`toggle:${props.id}`}
          icon={props.isOpen ? undefined : 'chevronRight'}
          name={props.isOpen ? title : `${title}, closed`}
          text={title}
          plain
          dimColor
          onPress={props.onToggle}
        />
        <CountPill kit={props.kit} count={props.count} />
      </Box>
      {props.actions ?? null}
    </Box>
  )
}
