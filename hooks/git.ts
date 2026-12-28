import type { EngineInterface, ProcessRunResult } from 'claude-code'

import type { Repo } from '../types'
import { GIT_ENV } from './constants'
import { lastLines } from './helpers/text'
import type { RunInit } from './types'

// Every git call goes through here, so none can wait on a prompt or an editor (BR-3).
export function git($: EngineInterface, args: string[], init: RunInit = {}): Promise<ProcessRunResult> {
  return $.process.run(['git', ...args], { env: GIT_ENV, ...init })
}

export function failure(result: ProcessRunResult): string {
  const text = lastLines(result.stderr || result.stdout, 8)

  return text || `git exited with code ${result.exitCode}`
}

// Runs git and throws git's own words when it fails.
export async function gitOrThrow($: EngineInterface, args: string[], init: RunInit = {}): Promise<ProcessRunResult> {
  const result = await git($, args, init)
  if (result.exitCode !== 0) throw new Error(failure(result))

  return result
}

// How many commits `ref` holds that the branch did not when `repo` was read: what a pull or a merge brought in. Null
// when git can't say.
export async function broughtIn($: EngineInterface, repo: Repo, ref: string): Promise<number | null> {
  if (!repo.lastCommit) return null
  const counted = await git($, ['rev-list', '--count', `${repo.lastCommit.hash}..${ref}`], { cwd: repo.root })
  const text = counted.stdout.trim()

  return counted.exitCode === 0 && /^\d+$/.test(text) ? Number(text) : null
}

export async function userEmail($: EngineInterface, cwd: string): Promise<string> {
  return (await git($, ['config', 'user.email'], { cwd })).stdout.trim().toLowerCase()
}

export function isConflict(result: ProcessRunResult): boolean {
  return /CONFLICT/.test(result.stdout + result.stderr)
}
