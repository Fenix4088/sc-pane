// Reads the sc-pane.json files (FR-CFG-*): the user's under the Claude Code configuration folder, then the
// repository's, re-read only when one changes. A broken file never stops the pane: its problems are reported and
// the settings that passed still apply.
import type { EngineInterface } from 'claude-code'

import type { Settings } from '../types'
import { REPO_CONFIG, USER_CONFIG } from './constants'
import { type ConfigLayer, parseConfig, resolveSettings } from './helpers/config'
import { errorText } from './helpers/text'
import { readConfigState, setConfigState, setNotice } from './store'
import type { ConfigOptions } from './types'

// `fresh`: the problems not reported before, so each is reported once after its file changes.
export type LoadedSettings = { settings: Settings; problems: string[]; fresh: string[] }

const NO_FILE = 'none'
// Part of the stamps, so settings saved by a version that resolved fewer keys (before `hooks`) are resolved again.
const SETTINGS_SHAPE = 2

function trimSlash(path: string): string {
  return path.replace(/[\\/]+$/, '')
}

// `CLAUDE_CONFIG_DIR` when set, else `.claude` in the home folder (`USERPROFILE` on Windows when `HOME` is unset).
async function userConfigPath($: EngineInterface): Promise<string | null> {
  try {
    const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
    if (configDir) return `${trimSlash(configDir)}/${USER_CONFIG}`
    const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))

    return home ? `${trimSlash(home)}/.claude/${USER_CONFIG}` : null
  } catch {
    return null
  }
}

// A file's size and time, so an unchanged file is not read again; any failure counts as no file.
async function stampOf($: EngineInterface, path: string | null): Promise<string> {
  if (!path) return NO_FILE
  try {
    if (!(await $.fs.exists(path))) return NO_FILE
    const stat = await $.fs.stat(path)

    return stat.kind === 'file' ? `${stat.mtimeMs}:${stat.size}` : NO_FILE
  } catch {
    return NO_FILE
  }
}

export function problemText(problems: readonly string[]): string {
  return problems.length > 1 ? `${problems[0]} (and ${problems.length - 1} more)` : (problems[0] ?? '')
}

// The settings in force for this repository. Never throws.
export async function loadSettings($: EngineInterface, root: string, options: ConfigOptions): Promise<LoadedSettings> {
  const repoPath = `${root}/${REPO_CONFIG}`
  const userPath = await userConfigPath($)
  const userStamp = await stampOf($, userPath)
  const repoStamp = await stampOf($, repoPath)
  const stamps = JSON.stringify([SETTINGS_SHAPE, root, options, userPath, userStamp, repoStamp])

  const saved = await readConfigState($)
  if (saved.settings && saved.stamps === stamps) return { settings: saved.settings, problems: saved.problems, fresh: [] }

  const sources = [
    { label: 'Your sc-pane.json', path: userPath, stamp: userStamp, source: 'user' as const },
    { label: "This repository's sc-pane.json", path: repoPath, stamp: repoStamp, source: 'repo' as const },
  ]
  const layers: ConfigLayer[] = []
  const problems: string[] = []
  for (const source of sources) {
    if (!source.path || source.stamp === NO_FILE) continue
    try {
      const parsed = parseConfig(await $.fs.read(source.path))
      layers.push({ ...parsed.layer, source: source.source })
      problems.push(...parsed.problems.map(problem => `${source.label}: ${problem}`))
    } catch (error) {
      problems.push(`${source.label} could not be read (${errorText(error)})`)
    }
  }

  const settings = resolveSettings(options, layers)
  await setConfigState($, { settings, problems, stamps, hasRepoFile: repoStamp !== NO_FILE })

  return { settings, problems, fresh: problems.filter(problem => !saved.problems.includes(problem)) }
}

// Loads the settings outside an action (session start, the timer, after a turn) and reports new problems there.
export async function loadSettingsAndReport($: EngineInterface, root: string, options: ConfigOptions) {
  const loaded = await loadSettings($, root, options)
  if (loaded.fresh.length > 0) await setNotice($, 'error', problemText(loaded.fresh))
}
