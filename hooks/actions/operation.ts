// Aborting the operation git has open (FR-OP-3), and the error for an action of the pane's own that opened one.
import type { EngineInterface, ProcessRunResult } from 'claude-code'

import type { Operation, Repo } from '../../types'
import { failure, git, isConflict } from '../git'
import { abortedText, operationId, refusedAbort, stopText } from '../helpers/operation'
import { refresh, requireRepo, setNotice } from '../store'
import { refreshDiff } from './diff'

// The pane only calls this after the person confirmed in the question card (BR-1). The repository is read again first:
// the operation asked about may be over, or another one open, since a terminal or Claude can finish it meanwhile.
export async function abortOperation($: EngineInterface, asked: Operation) {
  const repo = await requireRepo($)
  const open = repo.operation
  if (!open) throw new Error(`The ${asked.kind} is already over: there is nothing to abort.`)
  if (operationId(open) !== operationId(asked)) {
    throw new Error(`Git has another ${open.kind} open now, so nothing was aborted. Look at it again first.`)
  }

  const aborted = await git($, [open.kind, '--abort'], { cwd: repo.root })
  const now = await refresh($)
  await refreshDiff($)
  if (aborted.exitCode !== 0) throw new Error(refusedAbort(failure(aborted)))

  await setNotice($, 'ok', abortedText(open, now?.unstaged.length ?? 0))
}

// The error for a merge, pull, cherry-pick or revert that git did not finish. It reads the repository again, so the
// block shows at once. An operation that was not open before is one this action opened and git stopped; otherwise git
// refused or failed, and its own words say why.
export async function stoppedOrFailed($: EngineInterface, before: Repo, result: ProcessRunResult, doing: string, isElsewhere = false): Promise<Error> {
  const now = await refresh($)
  const hasStopped = now !== null && ((!before.operation && Boolean(now.operation)) || isConflict(result))

  return new Error((hasStopped && stopText(doing, now, isElsewhere)) || failure(result))
}
