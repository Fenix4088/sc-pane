// The Harness tab's pure helpers (FR-HARN-*): frontmatter, matching what the session loaded to the files on disk,
// the order rows sort in, and the words the tab draws. No `$`.
import type {
  HarnessHook,
  HarnessItem,
  HarnessKind,
  HarnessPlugin,
  HarnessServer,
  HarnessSource,
  HarnessState,
} from '../../types'
import { LOADS_NEXT_SESSION, NOT_LOADED_AGENTS_MD, NOT_LOADED_AGENTS_SKILL, NOT_LOADED_UNLISTED } from '../constants'
import { codeSource } from './diff'
import { plural, printable } from './text'

// A file found on disk: a skill folder's SKILL.md, a command or an agent, in the project's .claude, the user's
// Claude folder, or the project's .agents/skills.
export type DiskFile = {
  kind: 'skill' | 'command' | 'agent'
  scope: 'project' | 'user' | 'agents'
  name: string
  path: string
  description: string
}

// What the session reports it loaded (the /context breakdown), as the engine names it.
export type Breakdown = {
  skills: readonly { name: string; source: string; pluginName?: string; tokens: number }[]
  agents: readonly { agentType: string; source: string; tokens: number }[]
  memoryFiles: readonly { path: string; type: string; tokens: number }[]
  mcpTools: readonly { name: string; serverName: string; tokens: number; isLoaded: boolean }[]
  listing: { included: number; total: number } | null
}

export type HarnessInput = {
  root: string
  home: string | null
  breakdown: Breakdown | null
  commands: readonly { name: string; description: string; source: string; plugin?: string }[] | null
  disk: readonly DiskFile[]
  agentsMd: string | null
  plugins: readonly { name: string; scope: string; state: string }[]
  servers: readonly { name: string; scope: string; state: string }[]
  hooks: readonly HarnessHook[]
  skillPaths: Readonly<Record<string, string>>
  linked: readonly string[]
}

export type HarnessLists = Pick<HarnessState, 'hasBreakdown' | 'items' | 'hooks' | 'plugins' | 'servers' | 'listing'>

export const SOURCE_ORDER: readonly HarnessSource[] = ['project', 'local', 'user', 'account', 'plugin', 'mcp', 'managed', 'auto']

// A skill file's frontmatter (`---` lines at the top) as plain fields, and the text under it. Only `key: value`
// lines are read, with `|` and `>` blocks joined into one line; enough for `name` and `description`.
export function frontmatterOf(text: string): { fields: Record<string, string>; body: string } {
  const normal = text.replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normal)
  if (!match) return { fields: {}, body: normal }

  const fields: Record<string, string> = {}
  const lines = (match[1] ?? '').split(/\r?\n/)
  for (let at = 0; at < lines.length; at += 1) {
    const line = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[at] ?? '')
    if (!line) continue
    let value = (line[2] ?? '').trim()
    if (/^[|>][+-]?$/.test(value)) {
      const parts: string[] = []
      while (at + 1 < lines.length && /^\s+\S/.test(lines[at + 1] ?? '')) {
        at += 1
        parts.push((lines[at] ?? '').trim())
      }
      value = parts.join(' ')
    }
    fields[line[1] ?? ''] = value.replace(/^(['"])(.*)\1$/, '$2')
  }

  return { fields, body: normal.slice(match[0].length) }
}

// Tokens as the tab shows them: "40", "0.3k", "14.6k".
export function formatTokens(tokens: number): string {
  return tokens < 100 ? String(Math.round(tokens)) : `${(tokens / 1000).toFixed(1)}k`
}

// A path as the tab shows it: under the root relative to it, under the home folder from `~`.
export function shownPath(path: string, root: string, home: string | null): string {
  if (root && path.startsWith(`${root}/`)) return path.slice(root.length + 1)
  if (home && path.startsWith(`${home}/`)) return `~/${path.slice(home.length + 1)}`

  return path
}

export function sourceLabel(source: HarnessSource, plugin: string | null): string {
  if (source === 'plugin') return plugin ? `Plugin: ${plugin}` : 'Plugin'
  if (source === 'mcp') return plugin ? `MCP: ${plugin}` : 'MCP'
  if (source === 'auto') return 'Auto memory'

  return { project: 'Project', local: 'Local', user: 'User', account: 'Account', managed: 'Managed' }[source]
}

// The engine's name for where a skill or agent came from, as the tab's source; null for Claude Code's own.
export function sourceOf(source: string): HarnessSource | null {
  if (source === 'built-in' || source === 'builtin') return null
  if (source === 'projectSettings') return 'project'
  if (source === 'localSettings') return 'local'
  if (source === 'policySettings') return 'managed'
  if (source === 'plugin') return 'plugin'
  if (source === 'mcp') return 'mcp'
  if (source === 'syncedSkills') return 'account'

  return 'user'
}

// A memory file's type label (`Project`, `User`, `Local`, `Managed`, `AutoMem`) as the tab's source.
export function memorySource(type: string): HarnessSource {
  const lower = type.toLowerCase()
  if (lower.startsWith('auto')) return 'auto'
  if (lower === 'project') return 'project'
  if (lower === 'local') return 'local'
  if (lower === 'managed' || lower === 'policy') return 'managed'

  return 'user'
}

export function itemId(kind: HarnessKind, source: HarnessSource, plugin: string | null, name: string): string {
  return `${kind}:${source}:${plugin ?? ''}:${name}`
}

// A plugin's skill or agent is named `<plugin>:<name>`; the tab shows the name, the source label the plugin.
function withoutPrefix(name: string, plugin: string | null): string {
  return plugin && name.startsWith(`${plugin}:`) ? name.slice(plugin.length + 1) : name
}

function item(fields: Omit<HarnessItem, 'id' | 'shownPath'> & { root: string; home: string | null; key?: string }): HarnessItem {
  const { root, home, key, ...rest } = fields

  return {
    ...rest,
    id: itemId(rest.kind, rest.source, rest.plugin, key ?? rest.name),
    name: printable(rest.name),
    description: printable(rest.description),
    shownPath: rest.path ? shownPath(rest.path, root, home) : null,
  }
}

// Ids become element keys, which must be unique in a tree (NFR-4): a repeated one takes `#2`, `#3`.
function uniqueIds(items: readonly HarnessItem[]): HarnessItem[] {
  const seen = new Map<string, number>()

  return items.map(one => {
    const count = (seen.get(one.id) ?? 0) + 1
    seen.set(one.id, count)

    return count === 1 ? one : { ...one, id: `${one.id}#${count}` }
  })
}

// Loaded first, then by source, plugin and name; an item that is not loaded follows the loaded ones (FR-HARN-4).
export function sortItems(items: readonly HarnessItem[]): HarnessItem[] {
  return [...items].sort(
    (a, b) =>
      Number(a.isLoaded === false) - Number(b.isLoaded === false) ||
      SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) ||
      (a.plugin ?? '').localeCompare(b.plugin ?? '') ||
      a.name.localeCompare(b.name),
  )
}

// A folder of a Harness section: what comes from one place, by its id, and the title it shows (FR-HARN-12).
export type HarnessPlace = { id: string; title: string }
export type HarnessFolder<T> = HarnessPlace & { entries: T[] }

// The folder of what applies to this project alone. It comes first and starts open.
export const OWN_PLACE = 'project'

const PLACES: readonly HarnessPlace[] = [
  { id: OWN_PLACE, title: 'This project' },
  { id: 'user', title: 'All your projects' },
  { id: 'account', title: 'From claude.ai' },
  { id: 'managed', title: 'Managed by your organisation' },
  { id: 'builtin', title: 'Built into Claude Code' },
  { id: 'session', title: 'This session only' },
  { id: 'plugin', title: 'From plugins' },
]

// Every word for where something comes from, the tab's own (`HarnessSource`, a hook's settings file) and the engine's
// scopes for plugins and MCP servers, by the folder it belongs in. A project's local settings and Claude's memory of
// it apply to this project alone, though they are not shared with it. A plugin synced from claude.ai may be the
// person's choice or their organisation's: the engine doesn't say which.
const PLACE_OF: Readonly<Record<string, string>> = {
  project: OWN_PLACE,
  local: OWN_PLACE,
  auto: OWN_PLACE,
  user: 'user',
  account: 'account',
  synced: 'account',
  claudeai: 'account',
  managed: 'managed',
  policy: 'managed',
  enterprise: 'managed',
  builtin: 'builtin',
  session: 'session',
  dynamic: 'session',
  sdk: 'session',
  agent: 'session',
  plugin: 'plugin',
}

// The folder of a hook, a plugin or an MCP server. A word the engine adds later gets a folder of its own, by that word.
export function placeOf(source: string): HarnessPlace {
  const id = PLACE_OF[source]

  return PLACES.find(place => place.id === id) ?? { id: `other:${source}`, title: printable(source) || 'Elsewhere' }
}

// An item's folder: each plugin and MCP server has its own, since that name is what tells an organisation's skills
// from the rest.
export function itemPlace(item: Pick<HarnessItem, 'source' | 'plugin'>): HarnessPlace {
  if (item.source !== 'plugin' && item.source !== 'mcp') return placeOf(item.source)

  return { id: `${item.source}:${item.plugin ?? ''}`, title: printable(sourceLabel(item.source, item.plugin)) }
}

// A section's entries by folder, in the order of `PLACES`, then the others by title. An entry keeps its order.
export function foldersOf<T>(entries: readonly T[], place: (entry: T) => HarnessPlace): HarnessFolder<T>[] {
  const folders = new Map<string, HarnessFolder<T>>()
  for (const entry of entries) {
    const { id, title } = place(entry)
    const folder = folders.get(id) ?? { id, title, entries: [] }
    folder.entries.push(entry)
    folders.set(id, folder)
  }
  const rank = (folder: HarnessPlace) => {
    const at = PLACES.findIndex(one => one.id === folder.id)

    return at < 0 ? PLACES.length : at
  }

  return [...folders.values()].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title))
}

function diskScope(source: HarnessSource): DiskFile['scope'] | null {
  if (source === 'project') return 'project'
  if (source === 'user') return 'user'

  return null
}

// Whether a skill was linked or copied this session: by its name, or by its folder's.
function isLinked(file: DiskFile, linked: readonly string[]): boolean {
  return linked.includes(file.name) || linked.includes(file.path.split('/').at(-2) ?? '')
}

// Why a file on disk is not loaded, once the session said what it loaded.
function unlistedReason(file: DiskFile, linked: readonly string[]): string {
  return isLinked(file, linked) ? LOADS_NEXT_SESSION : NOT_LOADED_UNLISTED
}

// The command file behind a skill the session lists. Claude Code lists a project's and a person's own commands as skills
// of the same source, so one with no SKILL.md of its name there, but a command file, is that command.
function commandFile(skill: Breakdown['skills'][number], disk: readonly DiskFile[]): DiskFile | undefined {
  const scope = diskScope(sourceOf(skill.source) ?? 'plugin')
  if (!scope) return undefined
  const named = disk.filter(file => file.scope === scope && file.name === skill.name)

  return named.some(file => file.kind === 'skill') ? undefined : named.find(file => file.kind === 'command')
}

function skills(input: HarnessInput): HarnessItem[] {
  const { root, home, breakdown, disk, linked } = input
  const onDisk = disk.filter(file => file.kind === 'skill')
  const loaded = (breakdown?.skills ?? []).flatMap(skill => {
    const source = sourceOf(skill.source)
    if (!source || commandFile(skill, disk)) return []
    const plugin = source === 'plugin' ? (skill.pluginName ?? null) : null
    const scope = diskScope(source)
    const file = scope ? onDisk.find(one => one.scope === scope && one.name === skill.name) : undefined
    const command = input.commands?.find(one => one.name === skill.name)
    const path = file?.path ?? input.skillPaths[skill.name] ?? null

    return [
      item({
        root,
        home,
        key: skill.name,
        kind: 'skill',
        name: withoutPrefix(skill.name, plugin),
        source,
        plugin,
        tokens: skill.tokens,
        description: file?.description || command?.description || '',
        path,
        isLoaded: true,
        reason: null,
        isLinkable: false,
      }),
    ]
  })
  const isLoaded = (file: DiskFile) =>
    (breakdown?.skills ?? []).some(skill => skill.name === file.name && diskScope(sourceOf(skill.source) ?? 'plugin') === file.scope)
  const projectNames = new Set(onDisk.filter(file => file.scope === 'project').map(file => file.name))
  const unloaded = onDisk.flatMap(file => {
    if (file.scope === 'agents') {
      // A skill linked or copied into .claude/skills shows from there.
      if (projectNames.has(file.name)) return []
      const wasLinked = isLinked(file, linked)

      return [
        item({
          root,
          home,
          kind: 'skill',
          name: file.name,
          source: 'project',
          plugin: null,
          tokens: null,
          description: file.description,
          path: file.path,
          isLoaded: false,
          reason: wasLinked ? LOADS_NEXT_SESSION : NOT_LOADED_AGENTS_SKILL,
          isLinkable: !wasLinked,
        }),
      ]
    }
    if (breakdown && isLoaded(file)) return []

    return [
      item({
        root,
        home,
        kind: 'skill',
        name: file.name,
        source: file.scope === 'project' ? 'project' : 'user',
        plugin: null,
        tokens: null,
        description: file.description,
        path: file.path,
        isLoaded: breakdown ? false : null,
        reason: breakdown ? unlistedReason(file, linked) : null,
        isLinkable: false,
      }),
    ]
  })

  return [...loaded, ...unloaded]
}

function commands(input: HarnessInput, skillNames: ReadonlySet<string>): HarnessItem[] {
  const { root, home, breakdown, disk } = input
  const onDisk = disk.filter(file => file.kind === 'command')
  const asSkills = (breakdown?.skills ?? []).flatMap(skill => {
    const file = commandFile(skill, disk)

    return file ? [{ file, tokens: skill.tokens }] : []
  })
  const ownCommand = (file: DiskFile, state: Pick<HarnessItem, 'tokens' | 'isLoaded' | 'reason'>) =>
    item({
      root,
      home,
      key: file.name,
      kind: 'command',
      name: `/${file.name}`,
      source: file.scope === 'project' ? 'project' : 'user',
      plugin: null,
      description: file.description,
      path: file.path,
      isLinkable: false,
      ...state,
    })
  const listed = (input.commands ?? []).filter(command => command.source !== 'builtin' && !skillNames.has(command.name))
  const loaded = listed.map(command => {
    const file =
      command.source === 'user'
        ? (onDisk.find(one => one.scope === 'project' && one.name === command.name) ?? onDisk.find(one => one.scope === 'user' && one.name === command.name))
        : undefined
    const source: HarnessSource =
      command.source === 'plugin' ? 'plugin' : command.source === 'mcp' ? 'mcp' : file?.scope === 'project' ? 'project' : 'user'
    const plugin = source === 'plugin' ? (command.plugin ?? null) : null

    return item({
      root,
      home,
      key: command.name,
      kind: 'command',
      name: `/${withoutPrefix(command.name, plugin)}`,
      source,
      plugin,
      tokens: null,
      description: file?.description || command.description,
      path: file?.path ?? null,
      isLoaded: true,
      reason: null,
      isLinkable: false,
    })
  })
  const unloaded = onDisk
    .filter(file => !asSkills.some(one => one.file.name === file.name) && !listed.some(command => command.name === file.name))
    .map(file => ownCommand(file, { tokens: null, isLoaded: input.commands ? false : null, reason: input.commands ? NOT_LOADED_UNLISTED : null }))

  return [...asSkills.map(one => ownCommand(one.file, { tokens: one.tokens, isLoaded: true, reason: null })), ...loaded, ...unloaded]
}

function agents(input: HarnessInput): HarnessItem[] {
  const { root, home, breakdown, disk } = input
  const onDisk = disk.filter(file => file.kind === 'agent')
  const loaded = (breakdown?.agents ?? []).flatMap(agent => {
    const source = sourceOf(agent.source)
    if (!source) return []
    const plugin = source === 'plugin' && agent.agentType.includes(':') ? (agent.agentType.split(':')[0] ?? null) : null
    const scope = diskScope(source)
    const file = scope ? onDisk.find(one => one.scope === scope && one.name === agent.agentType) : undefined

    return [
      item({
        root,
        home,
        key: agent.agentType,
        kind: 'agent',
        name: withoutPrefix(agent.agentType, plugin),
        source,
        plugin,
        tokens: agent.tokens,
        description: file?.description ?? '',
        path: file?.path ?? null,
        isLoaded: true,
        reason: null,
        isLinkable: false,
      }),
    ]
  })
  const unloaded = onDisk
    .filter(file => !breakdown || !breakdown.agents.some(agent => agent.agentType === file.name))
    .map(file =>
      item({
        root,
        home,
        kind: 'agent',
        name: file.name,
        source: file.scope === 'project' ? 'project' : 'user',
        plugin: null,
        tokens: null,
        description: file.description,
        path: file.path,
        isLoaded: breakdown ? false : null,
        reason: breakdown ? NOT_LOADED_UNLISTED : null,
        isLinkable: false,
      }),
    )

  return [...loaded, ...unloaded]
}

function instructions(input: HarnessInput): HarnessItem[] {
  const { root, home, breakdown } = input
  const loaded = (breakdown?.memoryFiles ?? []).map(file =>
    item({
      root,
      home,
      key: file.path,
      kind: 'instruction',
      name: shownPath(file.path, root, home),
      source: memorySource(file.type),
      plugin: null,
      tokens: file.tokens,
      description: '',
      path: file.path,
      isLoaded: true,
      reason: null,
      isLinkable: false,
    }),
  )
  const agentsMd = input.agentsMd
  const isAgentsLoaded = agentsMd !== null && (breakdown?.memoryFiles ?? []).some(file => file.path === agentsMd)
  const unloaded =
    agentsMd && !isAgentsLoaded
      ? [
          item({
            root,
            home,
            key: agentsMd,
            kind: 'instruction',
            name: shownPath(agentsMd, root, home),
            source: 'project',
            plugin: null,
            tokens: null,
            description: '',
            path: agentsMd,
            isLoaded: breakdown ? false : null,
            reason: breakdown ? NOT_LOADED_AGENTS_MD : null,
            isLinkable: false,
          }),
        ]
      : []

  return [...loaded, ...unloaded]
}

// Everything the tab lists, from what the session loaded and what is on disk (FR-HARN-2, FR-HARN-4).
export function buildHarness(input: HarnessInput): HarnessLists {
  const skillItems = skills(input)
  const skillNames = new Set((input.breakdown?.skills ?? []).map(skill => skill.name))
  const items = uniqueIds(sortItems([...instructions(input), ...skillItems, ...commands(input, skillNames), ...agents(input)]))
  const loaded = items.filter(one => one.isLoaded !== false)
  const plugins: HarnessPlugin[] = input.plugins.map(plugin => {
    const own = loaded.filter(one => one.source === 'plugin' && one.plugin === plugin.name)

    return {
      name: printable(plugin.name),
      scope: plugin.scope,
      state: plugin.state,
      skills: own.filter(one => one.kind === 'skill').length,
      commands: own.filter(one => one.kind === 'command').length,
      agents: own.filter(one => one.kind === 'agent').length,
      tokens: own.reduce((sum, one) => sum + (one.tokens ?? 0), 0),
    }
  })
  const servers: HarnessServer[] = input.servers.map(server => {
    const tools = (input.breakdown?.mcpTools ?? [])
      .filter(tool => tool.serverName === server.name)
      .map(tool => ({ name: printable(tool.name), tokens: tool.tokens, isLoaded: tool.isLoaded }))

    return {
      name: printable(server.name),
      scope: server.scope,
      state: server.state,
      tools,
      tokens: tools.reduce((sum, tool) => sum + tool.tokens, 0),
    }
  })

  return {
    hasBreakdown: input.breakdown !== null,
    items,
    hooks: [...input.hooks],
    plugins,
    servers,
    listing: input.breakdown?.listing ?? null,
  }
}

const HOOK_SOURCES: readonly HarnessHook['source'][] = ['project', 'local', 'user', 'policy']

// The Claude Code hooks a settings file holds: `hooks.<Event>[].hooks[]` with a `command`, each with the entry's
// matcher (FR-HARN-4). Anything of another shape is left out.
export function hooksFromSettings(settings: unknown, source: HarnessHook['source'], file: string): HarnessHook[] {
  const hooks = settings && typeof settings === 'object' ? (settings as { hooks?: unknown }).hooks : undefined
  if (!hooks || typeof hooks !== 'object') return []

  return Object.entries(hooks as Record<string, unknown>).flatMap(([event, entries]) =>
    (Array.isArray(entries) ? entries : []).flatMap((entry: unknown, at: number) => {
      const fields = entry && typeof entry === 'object' ? (entry as { matcher?: unknown; hooks?: unknown }) : {}
      const matcher = typeof fields.matcher === 'string' ? fields.matcher : ''
      const list = Array.isArray(fields.hooks) ? fields.hooks : []

      return list.flatMap((hook: unknown, index: number) => {
        const one = hook && typeof hook === 'object' ? (hook as { command?: unknown; timeout?: unknown }) : {}
        if (typeof one.command !== 'string') return []

        return [
          {
            id: `${source}:${event}:${at}:${index}`,
            event: printable(event),
            matcher: printable(matcher),
            command: printable(one.command),
            timeout: typeof one.timeout === 'number' ? one.timeout : null,
            source,
            file,
          },
        ]
      })
    }),
  )
}

export function sortHooks(hooks: readonly HarnessHook[]): HarnessHook[] {
  return [...hooks].sort((a, b) => HOOK_SOURCES.indexOf(a.source) - HOOK_SOURCES.indexOf(b.source))
}

// The state line (FR-HARN-3): a dim summary of what is loaded, the warnings in amber, and a note when there is
// nothing of the folder's own or the session could not say what it loaded.
export function harnessSummary(state: Pick<HarnessState, 'items' | 'hooks' | 'servers' | 'listing' | 'hasBreakdown'>): {
  summary: string
  warnings: string[]
  note: string | null
} {
  const loaded = state.items.filter(one => one.isLoaded !== false)
  const count = (kind: HarnessKind) => loaded.filter(one => one.kind === kind).length
  const tokens = loaded.reduce((sum, one) => sum + (one.tokens ?? 0), 0) + state.servers.reduce((sum, one) => sum + one.tokens, 0)
  const parts = [
    count('skill') > 0 ? plural(count('skill'), 'skill') : null,
    count('command') > 0 ? plural(count('command'), 'command') : null,
    count('agent') > 0 ? plural(count('agent'), 'agent') : null,
    state.hooks.length > 0 ? plural(state.hooks.length, 'hook') : null,
    tokens > 0 ? `${formatTokens(tokens)} tokens` : null,
  ].filter((part): part is string => part !== null)

  const unloaded = state.items.filter(one => one.kind === 'skill' && one.isLoaded === false && one.reason !== LOADS_NEXT_SESSION).length
  const over = state.listing ? state.listing.total - state.listing.included : 0
  const failed = state.servers.filter(one => one.state === 'failed').length
  const signIn = state.servers.filter(one => one.state === 'needs-auth').length
  const warnings = [
    unloaded === 1 ? '1 skill on disk is not loaded.' : unloaded > 1 ? `${unloaded} skills on disk are not loaded.` : null,
    over === 1
      ? "1 skill is over the listing budget: Claude doesn't see its description."
      : over > 1
        ? `${over} skills are over the listing budget: Claude doesn't see their descriptions.`
        : null,
    failed === 1 ? '1 MCP server failed.' : failed > 1 ? `${failed} MCP servers failed.` : null,
    signIn === 1 ? '1 MCP server needs you to sign in.' : signIn > 1 ? `${signIn} MCP servers need you to sign in.` : null,
  ].filter((warning): warning is string => warning !== null)

  const isOwn = state.items.some(one => one.source === 'project' || one.source === 'local') ||
    state.hooks.some(one => one.source === 'project' || one.source === 'local')
  const note = !state.hasBreakdown
    ? "Claude Code didn't say what it loaded: these are the files found on disk."
    : isOwn
      ? null
      : 'This folder has nothing of its own for Claude Code. Everything here comes from you and your plugins.'

  return { summary: parts.length > 0 ? `● ${parts.join(' · ')}` : '● Nothing loaded', warnings, note }
}

// A file for View file (FR-HARN-6): the frontmatter left out, control characters cleaned (NFR-2), and cut at a
// line to `budget` characters.
export function fileBody(text: string, budget: number): { text: string; lines: number; isCut: boolean } {
  const body = codeSource(frontmatterOf(text).body).replace(/^\s*\n/, '').replace(/\s+$/, '')
  if (body.length <= budget) return { text: body, lines: body ? body.split('\n').length : 0, isCut: false }
  const cut = body.slice(0, budget)
  const kept = cut.slice(0, Math.max(0, cut.lastIndexOf('\n')))

  return { text: kept, lines: kept ? kept.split('\n').length : 0, isCut: true }
}

// The line under a plugin or MCP server row (FR-HARN-4).
export function pluginDetail(plugin: HarnessPlugin): string {
  const parts = [
    plugin.scope,
    plugin.skills > 0 ? plural(plugin.skills, 'skill') : null,
    plugin.commands > 0 ? plural(plugin.commands, 'command') : null,
    plugin.agents > 0 ? plural(plugin.agents, 'agent') : null,
    plugin.tokens > 0 ? `${formatTokens(plugin.tokens)} tokens` : null,
  ]

  return parts.filter(Boolean).join(' · ')
}

export function serverDetail(server: HarnessServer): string {
  const parts = [
    server.scope,
    server.tools.length > 0 ? plural(server.tools.length, 'tool') : null,
    server.tokens > 0 ? `${formatTokens(server.tokens)} tokens` : null,
  ]

  return parts.filter(Boolean).join(' · ')
}

export const SERVER_STATE: Record<string, { text: string; tone: 'success' | 'warning' | 'dim' }> = {
  connected: { text: 'Connected', tone: 'success' },
  failed: { text: 'Failed', tone: 'warning' },
  'needs-auth': { text: 'Needs sign-in', tone: 'warning' },
  pending: { text: 'Pending', tone: 'dim' },
  disabled: { text: 'Disabled', tone: 'dim' },
}

export const PLUGIN_STATE: Record<string, { text: string; tone: 'success' | 'warning' | 'dim' }> = {
  enabled: { text: 'Enabled', tone: 'success' },
  disabled: { text: 'Disabled', tone: 'dim' },
  failed: { text: 'Failed', tone: 'warning' },
}
