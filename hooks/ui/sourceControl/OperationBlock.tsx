// The operation git left open, between the branch area and the message box: what it is and how far it got, what to do
// next, and Abort, which asks first (FR-OP-2, FR-OP-3). Nothing while none is open.
import type { Repo } from '../../../types'
import { abortLabel, operationLine } from '../../helpers/operation'
import { tightGap } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { IconButton } from '../common'

export function OperationBlock(props: { kit: Kit; repo: Repo; onAbort: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, repo } = props
  if (!repo.operation) return null

  const line = operationLine(repo.operation, repo)

  return (
    <Box key="operation" flexDirection="column" gap="xs">
      <Box flexDirection="column" gap={tightGap(kit)}>
        <Text size="footnote" color="warning">
          {`● ${line.title}`}
        </Text>
        <Text size="footnote" dimColor>
          {line.hint}
        </Text>
        {line.command && (
          <Text size="caption" mono dimColor>
            {line.command}
          </Text>
        )}
        {line.after && (
          <Text size="footnote" dimColor>
            {line.after}
          </Text>
        )}
      </Box>
      <Box flexDirection="row">
        <IconButton kit={kit} id="operation-abort" icon="undo2" text={abortLabel(repo.operation.kind)} onPress={props.onAbort} />
      </Box>
    </Box>
  )
}
