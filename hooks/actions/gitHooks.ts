// Runs the repository's git hooks around the pane's commits and pushes (FR-HOOK-3 to 7). The engine runs git
// with hooks off, so the pane starts them itself, the way git would, only when a Commit or Push is pressed.
import type { EngineInterface } from 'claude-code'

import type { GitHook, GitHooksState, Repo } from '../../types'
import { problemText } from '../config'
import { GIT_ENV, HOOK_OUTPUT_LINES, HOOK_TIMEOUT } from '../constants'
import { git } from '../git'
import { readGitHooks } from '../gitHooks'
import { DEFAULT_SETTINGS } from '../helpers/config'
import {
  hookFailure,
  outputLines,
  relativeTo,
  resolveFrom,
  runnableHooks,
  trustNeeded,
  type RunEvent,
} from '../helpers/gitHooks'
import { errorText } from '../helpers/text'
import {
  busyLabel,
  readConfigState,
  readGitHooksState,
  recordHookRun,
  setBusy,
  setGitHooksState,
  setHookTrustState,
  setNotice,
  storedRepo,
  writeHookTrust,
} from '../store'
import type { Settings } from '../types'

async function settingsNow($: EngineInterface): Promise<Settings> {
  return (await readConfigState($)).settings ?? DEFAULT_SETTINGS
}

async function now($: EngineInterface): Promise<number> {
  try {
    return await $.clock.now()
  } catch {
    return 0
  }
}

// Reads the hooks again, keeping the last runs of the same repository. Outside an action, a problem found for the
// first time (a folder in hooks.paths that does not exist) is reported once in the status line.
export async function refreshGitHooks($: EngineInterface, shouldReport = true): Promise<GitHooksState | null> {
  const repo = await storedRepo($)
  if (!repo) return null

  const saved = await readGitHooksState($)
  const read = await readGitHooks($, repo.root, await settingsNow($))
  const next: GitHooksState = { ...read, runs: saved.root === repo.root ? saved.runs : {} }
  await setGitHooksState($, next)
  const fresh = read.problems.filter(problem => !saved.problems.includes(problem))
  if (shouldReport && fresh.length > 0) await setNotice($, 'error', problemText(fresh))

  return next
}

// The hooks each event of an action will run, read fresh, before the action changes anything (FR-HOOK-3).
// Off, skipped or `noHooks` (the one-off "without hooks" items): none. Folders the repository's sc-pane.json names
// that the person has not answered for stop the action here, so the question card can ask (FR-HOOK-6).
export type HookPlan = Record<RunEvent, GitHook[]>

export async function planHooks($: EngineInterface, events: readonly RunEvent[], noHooks: boolean): Promise<HookPlan> {
  const plan: HookPlan = { 'pre-commit': [], 'commit-msg': [], 'pre-push': [] }
  if (noHooks) return plan
  const settings = await settingsNow($)
  if (!settings.hooks.enabled) return plan
  const state = await refreshGitHooks($, false)
  if (!state) return plan

  const wanted = events.filter(event => !settings.hooks.skip.includes(event))
  const isWaiting =
    state.trust === null && state.hooks.some(hook => hook.fromRepoFile && hook.state === 'active' && wanted.includes(hook.event as RunEvent))
  if (isWaiting) throw trustNeeded(state.repoFolders)
  for (const event of wanted) plan[event] = runnableHooks(state.hooks, event, state.trust)

  return plan
}

// Runs an event's hooks in order, the busy label naming it; the first that fails stops the action, and the tab
// keeps what they printed (FR-HOOK-3, FR-HOOK-7).
export async function runPlanned(
  $: EngineInterface,
  repo: Repo,
  plan: HookPlan,
  event: RunEvent,
  init: { args?: string[]; stdin?: string } = {},
) {
  const hooks = plan[event]
  if (hooks.length === 0) return

  const label = await busyLabel($)
  await setBusy($, `Running ${event}…`)
  const lines: string[] = []
  let isOk = true
  for (const hook of hooks) {
    try {
      const result = await $.process.run([...(hook.argv ?? []), ...(init.args ?? [])], {
        cwd: repo.root,
        env: GIT_ENV,
        stdin: init.stdin,
        timeoutMs: HOOK_TIMEOUT,
      })
      lines.push(...outputLines(result.stdout, result.stderr, HOOK_OUTPUT_LINES))
      if (result.exitCode !== 0) {
        isOk = false
        lines.push(`${hook.file} exited with code ${result.exitCode}.`)
      }
    } catch (error) {
      isOk = false
      lines.push(`${hook.file} could not run: ${errorText(error)}`)
    }
    if (!isOk) break
  }
  await recordHookRun($, event, { isOk, at: await now($), lines: lines.slice(-HOOK_OUTPUT_LINES) })
  if (label) await setBusy($, label)
  if (!isOk) throw hookFailure(`${event} failed: ${event === 'pre-push' ? 'push' : 'commit'} stopped.`)
}

// commit-msg gets the message in a file, as git gives it, and may change it: what the file holds afterwards is the
// message committed (FR-HOOK-3).
export async function runCommitMsg($: EngineInterface, repo: Repo, plan: HookPlan, message: string): Promise<string> {
  if (plan['commit-msg'].length === 0) return message

  const gitDir = resolveFrom(repo.root, (await git($, ['rev-parse', '--git-dir'], { cwd: repo.root })).stdout.trim() || '.git')
  const path = `${gitDir}/COMMIT_EDITMSG`
  await $.fs.write(path, message)
  await runPlanned($, repo, plan, 'commit-msg', { args: [relativeTo(repo.root, path)] })
  const edited = await $.fs.read(path)
  if (!edited.trim()) throw new Error('commit-msg left the message empty, so nothing was committed.')

  return edited
}

// The answer to running the folders the repository's sc-pane.json names: kept for this repository and this list
// (FR-HOOK-6). null clears it, so the question is asked again.
export async function answerHookTrust($: EngineInterface, isAllowed: boolean | null) {
  const repo = await storedRepo($)
  const state = await readGitHooksState($)
  if (!repo || state.repoFolders.length === 0) return

  await writeHookTrust($, repo.root, state.repoFolders, isAllowed)
  await setHookTrustState($, isAllowed === null ? null : isAllowed ? 'allowed' : 'denied')
}
