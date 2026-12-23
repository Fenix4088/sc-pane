// Reads the session's harness for the Harness tab (FR-HARN-2): what Claude Code says it loaded (the /context
// breakdown, the command list, each settings file's hooks, the plugins and MCP servers) and the files on disk
// behind it. Reads only: nothing here runs a hook or writes a file, and nothing throws.
import type { EngineInterface } from 'claude-code'

import type { HarnessHook } from '../types'
import { FRONTMATTER_BYTES } from './constants'
import { claudeFolder, exists, homeFolder, listFolder, pathStamp, readText } from './files'
import { type Breakdown, buildHarness, type DiskFile, frontmatterOf, hooksFromSettings, sortHooks } from './helpers/harness'
import { type HarnessRead, readEnginePlugins, readEngineServers, readHarnessState, storedRepo } from './store'

const HOOK_SOURCES = ['project', 'local', 'user', 'policy'] as const

// The folder the tab scans: the repository's root, else the session's working folder.
async function scannedRoot($: EngineInterface): Promise<{ root: string; isRepo: boolean }> {
  const repo = await storedRepo($)
  if (repo) return { root: repo.root, isRepo: true }
  try {
    return { root: (await $.session.cwd()).replace(/[\\/]+$/, ''), isRepo: false }
  } catch {
    return { root: '.', isRepo: false }
  }
}

async function frontmatter($: EngineInterface, path: string): Promise<Record<string, string>> {
  return frontmatterOf(await readText($, path, FRONTMATTER_BYTES)).fields
}

// A command file's description: its frontmatter's, else its first line of text.
async function commandDescription($: EngineInterface, path: string): Promise<string> {
  const text = await readText($, path, FRONTMATTER_BYTES)
  const { fields, body } = frontmatterOf(text)
  if (fields.description) return fields.description
  const first = body.split(/\r?\n/).find(line => line.trim() !== '') ?? ''

  return first.replace(/^#+\s*/, '').trim()
}

// Whether a folder entry is a folder, a link to one included.
async function isFolder($: EngineInterface, path: string, entry: { kind: string; isLink: boolean }): Promise<boolean> {
  if (entry.kind === 'dir') return true
  if (!entry.isLink) return false
  try {
    return (await $.fs.stat(path, { resolve: true })).kind === 'dir'
  } catch {
    return false
  }
}

// The skills of a skills folder: each subfolder holding a SKILL.md, named by its frontmatter, else the folder.
async function scanSkills($: EngineInterface, folder: string, scope: DiskFile['scope']): Promise<DiskFile[]> {
  const found: DiskFile[] = []
  for (const entry of await listFolder($, folder)) {
    const dir = `${folder}/${entry.name}`
    if (!(await isFolder($, dir, entry))) continue
    const path = `${dir}/SKILL.md`
    if (!(await exists($, path))) continue
    const fields = await frontmatter($, path)
    found.push({ kind: 'skill', scope, name: fields.name || entry.name, path, description: fields.description ?? '' })
  }

  return found
}

// The commands of a commands folder: each .md file, one folder deep as `<folder>:<name>`, as Claude Code names them.
async function scanCommands($: EngineInterface, folder: string, scope: DiskFile['scope'], prefix = ''): Promise<DiskFile[]> {
  const found: DiskFile[] = []
  for (const entry of await listFolder($, folder)) {
    const path = `${folder}/${entry.name}`
    if (entry.kind === 'dir' && prefix === '') {
      found.push(...(await scanCommands($, path, scope, `${entry.name}:`)))
    } else if (entry.kind !== 'dir' && entry.name.endsWith('.md')) {
      found.push({ kind: 'command', scope, name: `${prefix}${entry.name.slice(0, -3)}`, path, description: await commandDescription($, path) })
    }
  }

  return found
}

async function scanAgents($: EngineInterface, folder: string, scope: DiskFile['scope']): Promise<DiskFile[]> {
  const found: DiskFile[] = []
  for (const entry of await listFolder($, folder)) {
    if (entry.kind === 'dir' || !entry.name.endsWith('.md')) continue
    const path = `${folder}/${entry.name}`
    const fields = await frontmatter($, path)
    found.push({ kind: 'agent', scope, name: fields.name || entry.name.slice(0, -3), path, description: fields.description ?? '' })
  }

  return found
}

// The folders and files a change to shows up in, so the 5 s tick reads again only after one (FR-HARN-10).
function watchedPaths(root: string, claude: string | null): string[] {
  const own = [
    `${root}/.claude/skills`,
    `${root}/.claude/commands`,
    `${root}/.claude/agents`,
    `${root}/.claude/settings.json`,
    `${root}/.claude/settings.local.json`,
    `${root}/.claude/CLAUDE.md`,
    `${root}/.agents/skills`,
    `${root}/AGENTS.md`,
    `${root}/CLAUDE.md`,
  ]
  const user = claude
    ? [`${claude}/skills`, `${claude}/commands`, `${claude}/agents`, `${claude}/settings.json`, `${claude}/CLAUDE.md`]
    : []

  return [...own, ...user]
}

export async function harnessStamps($: EngineInterface): Promise<string> {
  const { root } = await scannedRoot($)
  const claude = await claudeFolder($)
  const stamps: string[] = []
  for (const path of watchedPaths(root, claude)) stamps.push(await pathStamp($, path))

  return JSON.stringify([root, stamps])
}

// What the session reports it loaded, or null when it cannot say (no session bound).
async function readBreakdown($: EngineInterface): Promise<Breakdown | null> {
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const breakdown = usage.context.breakdown
    if (!breakdown) return null

    return {
      skills: breakdown.skills?.skillFrontmatter ?? [],
      agents: breakdown.agents ?? [],
      memoryFiles: breakdown.memoryFiles ?? [],
      mcpTools: breakdown.mcpTools ?? [],
      listing: breakdown.skills ? { included: breakdown.skills.includedSkills, total: breakdown.skills.totalSkills } : null,
    }
  } catch {
    return null
  }
}

async function readHooks($: EngineInterface, root: string, claude: string | null): Promise<{ hooks: HarnessHook[]; problems: string[] }> {
  const files: Record<(typeof HOOK_SOURCES)[number], string> = {
    project: `${root}/.claude/settings.json`,
    local: `${root}/.claude/settings.local.json`,
    user: claude ? `${claude}/settings.json` : 'settings.json',
    policy: 'managed settings',
  }
  const hooks: HarnessHook[] = []
  const problems: string[] = []
  for (const source of HOOK_SOURCES) {
    try {
      hooks.push(...hooksFromSettings(await $.settings.read({ source }), source, files[source]))
    } catch {
      problems.push(`Could not read the ${source} settings.`)
    }
  }

  return { hooks: sortHooks(hooks), problems }
}

export async function readHarness($: EngineInterface): Promise<HarnessRead> {
  const { root, isRepo } = await scannedRoot($)
  const home = await homeFolder($)
  const claude = await claudeFolder($)
  const kept = await readHarnessState($)

  const breakdown = await readBreakdown($)
  let commands: Awaited<ReturnType<EngineInterface['command']['list']>> | null = null
  try {
    commands = await $.command.list()
  } catch {
    commands = null
  }
  const { hooks, problems } = await readHooks($, root, claude)
  const disk = [
    ...(await scanSkills($, `${root}/.claude/skills`, 'project')),
    ...(claude ? await scanSkills($, `${claude}/skills`, 'user') : []),
    ...(await scanSkills($, `${root}/.agents/skills`, 'agents')),
    ...(await scanCommands($, `${root}/.claude/commands`, 'project')),
    ...(claude ? await scanCommands($, `${claude}/commands`, 'user') : []),
    ...(await scanAgents($, `${root}/.claude/agents`, 'project')),
    ...(claude ? await scanAgents($, `${claude}/agents`, 'user') : []),
  ]
  const agentsMd = (await exists($, `${root}/AGENTS.md`)) ? `${root}/AGENTS.md` : null
  if (!commands) problems.push('Could not read the command list.')

  const lists = buildHarness({
    root,
    home,
    breakdown,
    commands,
    disk,
    agentsMd,
    plugins: await readEnginePlugins($),
    servers: await readEngineServers($),
    hooks,
    skillPaths: kept.skillPaths,
    linked: kept.linked,
  })

  return { root, isRepo, problems, stamps: await harnessStamps($), ...lists }
}
