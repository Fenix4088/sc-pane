// sc-pane.json (FR-CFG-*): checks one file's text and resolves the files over the `/config` options. Pure, no `$`.
import type { CheckpointSettings, ConfigSource, ConflictSettings, Effort, HookSettings, OwnHost, Settings } from '../../types'
import { CHECKPOINTS_KEPT, SUBJECT_LIMIT } from '../constants'
import type { ConfigOptions } from '../types'
import { RUN_EVENTS } from './gitHooks'
import { isKnownPart, placeholdersOf } from './template'

export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const PRESET_NAMES = ['conventional', 'jira', 'plain'] as const
export type PresetName = (typeof PRESET_NAMES)[number]

// Sections the file will take in a later version: named in a problem rather than called unknown.
const LATER_SECTIONS = ['commit', 'branches', 'pane', 'graph']

type Preset = { subject: string; body: string[]; types: string[] | null; ticketPattern: string | null }

export const PRESETS: Record<PresetName, Preset> = {
  conventional: {
    subject: '{type}({scope}): {summary}',
    body: ['{details}'],
    // The types commitlint's config-conventional allows.
    types: ['build', 'chore', 'ci', 'docs', 'feat', 'fix', 'perf', 'refactor', 'revert', 'style', 'test'],
    ticketPattern: null,
  },
  jira: { subject: '{ticket} {summary}', body: ['{details}'], types: null, ticketPattern: '[A-Z][A-Z0-9]+-\\d+' },
  plain: { subject: '{summary}', body: ['{details}'], types: null, ticketPattern: null },
}

// One file's settings after checking: only the keys that passed. `source` is set by the loader, so the hooks
// settings know which file turned them off or named their folders (FR-HOOK-1).
export type ConfigLayer = {
  source?: ConfigSource
  generate?: { model?: string; effort?: Effort; instructions?: string; exclude?: string[] }
  message?: {
    preset?: PresetName
    subject?: string
    body?: string[] | false
    types?: string[]
    scopes?: string[]
    subjectMaxLength?: number
    ticket?: { fromBranch?: string }
  }
  hooks?: { enabled?: boolean; skip?: string[]; paths?: string[] }
  pullRequests?: { hosts?: Record<string, OwnHost> }
  checkpoints?: { auto?: boolean; keep?: number }
  conflicts?: { model?: string; effort?: Effort; instructions?: string }
}

export type ParsedConfig = { layer: ConfigLayer; problems: string[] }

type Checked<T> = { value: T } | { problem: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function text(value: unknown, key: string, isRequired = false): Checked<string> {
  if (typeof value !== 'string') return { problem: `${key} must be text` }
  if (isRequired && !value.trim()) return { problem: `${key} must not be empty` }

  return { value }
}

function textList(value: unknown, key: string, isRequired = false): Checked<string[]> {
  if (!isTextList(value)) return { problem: `${key} must be a list of text` }
  const items = value.map(item => item.trim()).filter(Boolean)
  if (isRequired && items.length === 0) return { problem: `${key} must list at least one value` }

  return { value: items }
}

function yesNo(value: unknown, key: string): Checked<boolean> {
  return typeof value === 'boolean' ? { value } : { problem: `${key} must be true or false` }
}

// Hook events the pane runs, for `hooks.skip`.
function runEvents(value: unknown, key: string): Checked<string[]> {
  const listed = textList(value, key)
  if ('problem' in listed) return listed
  const unknown = listed.value.find(event => !(RUN_EVENTS as readonly string[]).includes(event))

  return unknown ? { problem: `${key} lists ${unknown}: the pane runs only ${RUN_EVENTS.join(', ')}` } : listed
}

function oneOf<T extends string>(value: unknown, key: string, choices: readonly T[]): Checked<T> {
  return typeof value === 'string' && (choices as readonly string[]).includes(value)
    ? { value: value as T }
    : { problem: `${key} must be one of ${choices.join(', ')}` }
}

// A template may only use the known placeholders; `{details}` spans lines, so only the body takes it.
function placeholderProblem(template: string, key: string, isSubject: boolean): string | null {
  const names = placeholdersOf(template)
  const unknown = names.find(name => !isKnownPart(name))
  if (unknown) return `${key} uses {${unknown}}, which is not a placeholder`
  if (isSubject && names.includes('details')) return `${key} cannot use {details}: put it in message.body`

  return null
}

function subjectTemplate(value: unknown, key: string): Checked<string> {
  const checked = text(value, key, true)
  if ('problem' in checked) return checked
  if (!placeholdersOf(checked.value).includes('summary')) return { problem: `${key} must hold {summary}` }
  const problem = placeholderProblem(checked.value, key, true)

  return problem ? { problem } : checked
}

function bodyTemplate(value: unknown, key: string): Checked<string[] | false> {
  if (value === false) return { value: false }
  if (!isTextList(value)) return { problem: `${key} must be a list of lines, or false` }
  const problem = value.map(line => placeholderProblem(line, key, false)).find(Boolean)

  return problem ? { problem } : { value }
}

function wholeNumber(value: unknown, key: string, from: number, to: number): Checked<number> {
  return typeof value === 'number' && Number.isInteger(value) && value >= from && value <= to
    ? { value }
    : { problem: `${key} must be a whole number from ${from} to ${to}` }
}

function regularExpression(value: unknown, key: string): Checked<string> {
  const checked = text(value, key, true)
  if ('problem' in checked) return checked
  try {
    new RegExp(checked.value)

    return checked
  } catch {
    return { problem: `${key} is not a valid regular expression` }
  }
}

const OWN_HOSTS: readonly OwnHost[] = ['github', 'gitlab']
const SERVER_NAME = /^[a-z0-9][a-z0-9.-]*$/

// Servers of the person's own and what runs on each, by name in lower case (FR-PR-3).
function ownHosts(value: unknown, key: string): Checked<Record<string, OwnHost>> {
  if (!isRecord(value)) return { problem: `${key} must be an object of server names` }
  const hosts: Record<string, OwnHost> = {}
  for (const [name, host] of Object.entries(value)) {
    const server = name.trim().toLowerCase()
    if (!SERVER_NAME.test(server)) return { problem: `${key} lists ${name}, which is not a server's name` }
    const checked = oneOf(host, `${key}.${server}`, OWN_HOSTS)
    if ('problem' in checked) return checked
    hosts[server] = checked.value
  }

  return { value: hosts }
}

type Rule = (value: unknown, key: string) => Checked<unknown>

const GENERATE_RULES: Record<string, Rule> = {
  model: (value, key) => text(value, key, true),
  effort: (value, key) => oneOf(value, key, EFFORTS),
  instructions: (value, key) => text(value, key),
  exclude: (value, key) => textList(value, key),
}

const MESSAGE_RULES: Record<string, Rule> = {
  preset: (value, key) => oneOf(value, key, PRESET_NAMES),
  subject: subjectTemplate,
  body: bodyTemplate,
  types: (value, key) => textList(value, key, true),
  scopes: (value, key) => textList(value, key, true),
  subjectMaxLength: (value, key) => wholeNumber(value, key, 20, 200),
}

const TICKET_RULES: Record<string, Rule> = { fromBranch: regularExpression }

const HOOKS_RULES: Record<string, Rule> = {
  enabled: yesNo,
  skip: runEvents,
  paths: (value, key) => textList(value, key, true),
}

const PULL_REQUESTS_RULES: Record<string, Rule> = { hosts: ownHosts }

const CHECKPOINTS_RULES: Record<string, Rule> = { auto: yesNo, keep: (value, key) => wholeNumber(value, key, 1, 200) }

const CONFLICTS_RULES: Record<string, Rule> = {
  model: (value, key) => text(value, key, true),
  effort: (value, key) => oneOf(value, key, EFFORTS),
  instructions: (value, key) => text(value, key),
}

// Checks one section against its rules: a key that passes is kept, any other is reported and left out.
function section(value: unknown, name: string, rules: Record<string, Rule>, problems: string[]): Record<string, unknown> {
  if (!isRecord(value)) {
    problems.push(`${name} must be an object`)
    return {}
  }

  const kept: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const path = `${name}.${key}`
    const rule = rules[key]
    if (name === 'message' && key === 'ticket') {
      const ticket = section(item, path, TICKET_RULES, problems)
      if (Object.keys(ticket).length > 0) kept.ticket = ticket
      continue
    }
    if (!rule) {
      problems.push(`${path} is not a setting`)
      continue
    }
    const checked = rule(item, path)
    if ('problem' in checked) problems.push(checked.problem)
    else kept[key] = checked.value
  }

  return kept
}

// One file's text: the settings that passed, and a problem for each that did not. Invalid JSON keeps nothing.
// `from` is the file it came from: the repository's may not set `pullRequests`, since a host's command-line tool can
// send a token to the server named there (FR-PR-3).
export function parseConfig(source: string, from: ConfigSource = 'user'): ParsedConfig {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch (error) {
    return { layer: {}, problems: [`is not valid JSON (${error instanceof Error ? error.message : String(error)})`] }
  }
  if (!isRecord(value)) return { layer: {}, problems: ['must hold a JSON object'] }

  const problems: string[] = []
  const layer: ConfigLayer = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === '$schema') continue
    if (key === 'generate') layer.generate = section(item, key, GENERATE_RULES, problems)
    else if (key === 'message') layer.message = section(item, key, MESSAGE_RULES, problems)
    else if (key === 'hooks') layer.hooks = section(item, key, HOOKS_RULES, problems)
    else if (key === 'checkpoints') layer.checkpoints = section(item, key, CHECKPOINTS_RULES, problems)
    else if (key === 'conflicts') layer.conflicts = section(item, key, CONFLICTS_RULES, problems)
    else if (key === 'pullRequests' && from === 'repo') problems.push(`${key} works in your own sc-pane.json only`)
    else if (key === 'pullRequests') layer.pullRequests = section(item, key, PULL_REQUESTS_RULES, problems)
    else if (LATER_SECTIONS.includes(key)) problems.push(`${key} is not supported in this version yet`)
    else problems.push(`${key} is not a setting`)
  }

  return { layer, problems }
}

export const DEFAULT_SETTINGS: Settings = {
  model: 'haiku',
  effort: 'low',
  instructions: '',
  exclude: [],
  subject: null,
  body: ['{details}'],
  types: null,
  scopes: null,
  subjectMaxLength: SUBJECT_LIMIT,
  ticketPattern: null,
  hooks: { enabled: true, enabledFrom: null, skip: [], paths: null, pathsFrom: null },
  pullHosts: {},
  checkpoints: { auto: true, autoFrom: null, keep: CHECKPOINTS_KEPT },
  conflicts: { model: 'opus', effort: 'high', instructions: '' },
}

// The hooks settings: on unless a file turns them off; each key from the last file that sets it, with that file.
function resolveHooks(layers: readonly ConfigLayer[]): HookSettings {
  const hooks: HookSettings = { ...DEFAULT_SETTINGS.hooks }
  for (const layer of layers) {
    const set = layer.hooks
    if (!set) continue
    if (set.enabled !== undefined) {
      hooks.enabled = set.enabled
      hooks.enabledFrom = layer.source ?? null
    }
    if (set.skip) hooks.skip = set.skip
    if (set.paths) {
      hooks.paths = set.paths
      hooks.pathsFrom = layer.source ?? null
    }
  }

  return hooks
}

// Checkpoints: each key from the last file that sets it, with the file that turned automatic saving on or off (FR-CKP-16).
function resolveCheckpoints(layers: readonly ConfigLayer[]): CheckpointSettings {
  const settings: CheckpointSettings = { ...DEFAULT_SETTINGS.checkpoints }
  for (const { checkpoints: set, source } of layers) {
    if (set?.auto !== undefined) {
      settings.auto = set.auto
      settings.autoFrom = source ?? null
    }
    if (set?.keep !== undefined) settings.keep = set.keep
  }

  return settings
}

// Conflicts: each key from the last file that sets it (FR-RES-15).
function resolveConflicts(layers: readonly ConfigLayer[]): ConflictSettings {
  const settings: ConflictSettings = Object.assign({}, DEFAULT_SETTINGS.conflicts, ...layers.map(layer => layer.conflicts ?? {}))

  return { ...settings, instructions: settings.instructions.trim() }
}

// The settings in force: the built-in defaults, then the `/config` options, then each file in order (the user's,
// then the repository's). Sections merge key by key; a list or any other value replaces the earlier one whole.
// A preset fills what the files leave unset.
export function resolveSettings(options: ConfigOptions, layers: readonly ConfigLayer[]): Settings {
  const generate = Object.assign({}, ...layers.map(layer => layer.generate ?? {})) as NonNullable<ConfigLayer['generate']>
  const message = Object.assign({}, ...layers.map(layer => layer.message ?? {})) as NonNullable<ConfigLayer['message']>
  const ticket = Object.assign({}, ...layers.map(layer => layer.message?.ticket ?? {})) as { fromBranch?: string }
  const preset = message.preset ? PRESETS[message.preset] : null
  const body = preset?.body ?? DEFAULT_SETTINGS.body

  return {
    model: generate.model ?? (options.model || DEFAULT_SETTINGS.model),
    effort: generate.effort ?? DEFAULT_SETTINGS.effort,
    instructions: (generate.instructions ?? '').trim(),
    exclude: generate.exclude ?? [],
    subject: message.subject ?? preset?.subject ?? null,
    body: message.body ?? (options.includeBody ? body : false),
    types: message.types ?? preset?.types ?? null,
    scopes: message.scopes ?? null,
    subjectMaxLength: message.subjectMaxLength ?? DEFAULT_SETTINGS.subjectMaxLength,
    ticketPattern: ticket.fromBranch ?? preset?.ticketPattern ?? null,
    hooks: resolveHooks(layers),
    pullHosts: layers.findLast(layer => layer.source !== 'repo' && layer.pullRequests?.hosts)?.pullRequests?.hosts ?? {},
    checkpoints: resolveCheckpoints(layers),
    conflicts: resolveConflicts(layers),
  }
}
