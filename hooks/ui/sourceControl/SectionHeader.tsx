import { ICON } from '../../constants'
import type { Kit, OnPress } from '../../types'
import { Caption, CountPill, Icon, IconButton } from '../common'

type Props = {
  kit: Kit
  id: string
  title: string
  count: number
  isOpen: boolean
  onToggle: OnPress
  actions?: JSX.Element | null
}

// A collapsible section's title row: the title (pressing it collapses the section, and a chevron then marks it closed),
// its count in a pill, and the section's actions on the right, always shown as the design draws them.
export function SectionHeader(props: Props) {
  const { Box } = props.kit

  return (
    <Box key={`section:${props.id}`} flexDirection="row" justifyContent="space-between" alignItems="center">
      <SectionTitle {...props} />
      {props.actions ?? null}
    </Box>
  )
}

// The title and its count. On a desktop one Button holds both, with the chevron of a closed section: a caption, level
// with the tab's other text at the left, and lit as one under the pointer. It is a card for the reason `WordButton`
// gives. Elsewhere the title is the Button, its glyph leading, and the count stands beside it.
function SectionTitle(props: Props) {
  const { Box, Button, Svg } = props.kit
  const { kit, isOpen } = props
  const id = `toggle:${props.id}`
  const title = props.title.toUpperCase()
  const name = isOpen ? title : `${title}, closed`
  if (!kit.isDesktop || !Svg) {
    return (
      <Box flexDirection="row" gap="sm" alignItems="center">
        <IconButton kit={kit} id={id} icon={isOpen ? undefined : 'chevronRight'} name={name} text={title} plain dimColor onPress={props.onToggle} />
        <CountPill kit={kit} count={props.count} />
      </Box>
    )
  }

  return (
    <Button key={id} label={name} plain dimColor onPress={props.onToggle}>
      <Box key={`icon:${id}`} flexDirection="row" gap="xs" alignItems="center" height={1} paddingRight="xs">
        {!isOpen && <Icon kit={kit} paths={ICON.chevronRight} alt={name} />}
        <Caption kit={kit} isLit>
          {title}
        </Caption>
        <CountPill kit={kit} count={props.count} />
      </Box>
    </Button>
  )
}
