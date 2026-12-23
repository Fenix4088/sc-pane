// INCOMING and OUTGOING commits while the branch is ahead or behind, each on two lines: the subject, then the
// hash, author and a short age (FR-CHG-6). Incoming arrows are blue, outgoing ones dimmed.
import type { Commit } from '../../../types'
import { ICON, TONE } from '../../constants'
import { shortAge } from '../../helpers/text'
import { listGap } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { LeadIcon } from '../common'
import { SectionHeader } from './SectionHeader'

type Props = {
  kit: Kit
  id: string
  title: string
  count: number
  commits: Commit[]
  direction: 'in' | 'out'
  isOpen: boolean
  onToggle: OnPress
}

export function CommitList(props: Props) {
  const { Box, Text } = props.kit
  const { id, commits, direction } = props
  if (props.count === 0) return null

  const { isDesktop } = props.kit

  return (
    <Box flexDirection="column" gap={listGap(props.kit)}>
      <SectionHeader kit={props.kit} id={id} title={props.title} count={props.count} isOpen={props.isOpen} onToggle={props.onToggle} />
      {props.isOpen &&
        commits.map(one => (
          <Box key={`${id}:${one.hash}`} flexDirection="row" gap="sm" alignItems="flex-start" paddingLeft={isDesktop ? 1 : 2}>
            <LeadIcon
              kit={props.kit}
              paths={direction === 'in' ? ICON.arrowDown : ICON.arrowUp}
              alt={direction === 'in' ? 'Incoming' : 'Outgoing'}
              tone={direction === 'in' ? TONE.blue : TONE.muted}
            >
              <Text color={direction === 'in' ? 'suggestion' : undefined} dimColor={direction === 'out'}>
                {direction === 'in' ? '↓' : '↑'}
              </Text>
            </LeadIcon>
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Text wrap="truncate-end">{one.subject}</Text>
              <Text size="footnote" dimColor wrap="truncate-end">
                <Text size="caption" mono>
                  {one.hash}
                </Text>{' '}
                · {one.author} · {ageAgo(one.when)}
              </Text>
            </Box>
          </Box>
        ))}
    </Box>
  )
}

// git's relative date cut short, as the design writes it: "12 minutes ago" reads "12m ago".
export function ageAgo(when: string): string {
  const short = shortAge(when)

  return short === when ? when : `${short} ago`
}
