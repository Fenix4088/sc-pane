// The operation git left open, between the branch area and the message box: what it is and how far it got, what to do
// next, Resolve conflicts, which opens the Conflicts tab, and Abort, which asks first (FR-OP-2, FR-OP-3). A stash that left
// conflicts has the same block without Abort (FR-OP-6). Nothing while there is neither.
import type { Repo } from '../../../types'
import { abortLabel, operationLine, strayLine } from '../../helpers/operation'
import { tightGap } from '../../helpers/view'
import type { Kit, OnPress } from '../../types'
import { IconButton } from '../common'

export function OperationBlock(props: { kit: Kit; repo: Repo; onResolve: OnPress; onAbort: OnPress }) {
  const { Box, Text, Button } = props.kit
  const { kit, repo } = props
  const { operation } = repo
  const line = operation ? operationLine(operation, repo) : strayLine(repo)
  if (!line) return null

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
      <Box flexDirection="row" flexWrap="wrap" gap="xs">
        {repo.conflicts > 0 && <Button key="operation-resolve" label="Resolve conflicts" variant="primary" onPress={props.onResolve} />}
        {operation && <IconButton kit={kit} id="operation-abort" icon="undo2" text={abortLabel(operation.kind)} onPress={props.onAbort} />}
      </Box>
    </Box>
  )
}
