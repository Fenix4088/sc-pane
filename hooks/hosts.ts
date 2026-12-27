// Every call to a host's command-line tool goes through here (NFR-18), as every git call goes through `git.ts`, so
// none can wait on a prompt and none can blank the pane: whatever goes wrong comes back as words (FR-PR-5).
import type { EngineInterface, ProcessRunResult } from 'claude-code'

import type { PullRemote, PullSetup } from '../types'
import { HOST_TIMEOUT, SSH_SETTINGS_TIMEOUT } from './constants'
import { isWindowsHost } from './files'
import { hasNoChecks, hostFailure, isRefusedToken, PULL_HOSTS, refusedTokenIn, setupProblem, sshServerIn } from './helpers/pullHosts'
import { errorText, printable } from './helpers/text'

// A call's JSON, or what is not set up, or why it failed.
export type HostAnswer = { value: unknown } | { setup: PullSetup } | { problem: string }

function notSetUp(kind: PullSetup['kind'], refusedToken: string | null = null): HostAnswer {
  return { setup: { kind, refusedToken } }
}

// Which environment variable holds the token GitHub refused; `gh` itself names it, so the pane never reads one.
async function refusedToken($: EngineInterface, remote: PullRemote): Promise<string | null> {
  try {
    const { env } = PULL_HOSTS.github
    const status = await $.process.run(['gh', 'auth', 'status', '--hostname', remote.server], { env, timeoutMs: HOST_TIMEOUT })

    return refusedTokenIn(`${status.stdout}\n${status.stderr}`)
  } catch {
    return null
  }
}

// Through `cmd`, a missing `az` is an exit code and words in the system's own language, so `where` answers instead.
async function isMissingOnWindows($: EngineInterface): Promise<boolean> {
  try {
    return (await $.process.run(['where', 'az'], { timeoutMs: HOST_TIMEOUT })).exitCode !== 0
  } catch {
    return false
  }
}

// The server each SSH nickname stands for, by the person's own SSH settings (FR-PR-2): `ssh -G` prints the settings it
// would use and connects to nothing. A name it says nothing about is left out, so the remote keeps the name it has.
export async function sshServers($: EngineInterface, names: readonly string[]): Promise<Map<string, string>> {
  const found = await Promise.all(
    names.map(async name => {
      try {
        const settings = await $.process.run(['ssh', '-G', name], { timeoutMs: SSH_SETTINGS_TIMEOUT })

        return settings.exitCode === 0 ? sshServerIn(settings.stdout) : null
      } catch {
        return null
      }
    }),
  )

  return new Map(names.flatMap((name, at) => (found[at] ? [[name, found[at]] as const] : [])))
}

export async function hostJson($: EngineInterface, remote: PullRemote, call: readonly string[]): Promise<HostAnswer> {
  const { host } = remote
  if (!host) return notSetUp('unknownHost')

  // `az` is a script on Windows, which only `cmd` starts.
  const isScript = host === 'azure' && (await isWindowsHost($))
  let result: ProcessRunResult
  try {
    result = await $.process.run(isScript ? ['cmd', '/c', ...call] : [...call], { env: PULL_HOSTS[host].env, timeoutMs: HOST_TIMEOUT })
  } catch (error) {
    // The engine rejects a command that cannot start and one that runs out of time.
    const said = printable(errorText(error))

    return /ENOENT|not found|no such file/i.test(said) ? notSetUp('noCli') : { problem: said }
  }

  if (hasNoChecks(host, result)) return { value: [] }
  if (result.exitCode !== 0) {
    const kind = setupProblem(host, result)
    if (kind) return notSetUp(kind, host === 'github' && isRefusedToken(result) ? await refusedToken($, remote) : null)
    if (isScript && (await isMissingOnWindows($))) return notSetUp('noCli')

    return { problem: printable(hostFailure(host, result)) }
  }

  try {
    return { value: JSON.parse(result.stdout) }
  } catch {
    const why = result.isStdoutTruncated ? 'more than the pane can read' : 'without JSON'

    return { problem: `${PULL_HOSTS[host].cli} answered ${why}` }
  }
}
