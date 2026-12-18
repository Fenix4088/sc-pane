// Reads the repository's git hooks (FR-HOOK-2): the folder git takes hooks from, the folders sc-pane.json names,
// folders that hold hooks git does not use, and what each hook runs. Reads only: nothing here runs a hook.
import type { EngineInterface } from 'claude-code'

import type { ConfigSource, GitHook, GitHooksState, Settings } from '../types'
import { git } from './git'
import {
  gitBinFrom,
  hookCommands,
  hookEventOf,
  hookLaunch,
  lintStagedRules,
  relativeTo,
  resolveFrom,
  usesLintStaged,
} from './helpers/gitHooks'
import { readHookTrust } from './store'

const LINT_STAGED_JSON = ['.lintstagedrc.json', '.lintstagedrc']
const LINT_STAGED_OTHER = [
  '.lintstagedrc.yaml',
  '.lintstagedrc.yml',
  '.lintstagedrc.js',
  '.lintstagedrc.cjs',
  '.lintstagedrc.mjs',
  'lint-staged.config.js',
  'lint-staged.config.cjs',
  'lint-staged.config.mjs',
  'lint-staged.config.ts',
]
// Other tools that write hooks into the folder git uses, named on the tab with their config file (not parsed).
const TOOLS = [
  { file: 'lefthook.yml', name: 'lefthook' },
  { file: '.lefthook.yml', name: 'lefthook' },
  { file: 'lefthook.yaml', name: 'lefthook' },
  { file: '.pre-commit-config.yaml', name: 'pre-commit' },
]
const SOURCE_LABEL: Record<ConfigSource, string> = { user: 'Your sc-pane.json', repo: "This repository's sc-pane.json" }

// A folder to read: where it is, whether git (or sc-pane.json) makes its hooks run, and whether the repository's
// file named it.
type Folder = { path: string; isActive: boolean; fromRepoFile: boolean }

async function exists($: EngineInterface, path: string): Promise<boolean> {
  try {
    return await $.fs.exists(path)
  } catch {
    return false
  }
}

async function readText($: EngineInterface, path: string, length = 65_536): Promise<string> {
  try {
    return await $.fs.read(path, { offset: 0, length })
  } catch {
    return ''
  }
}

async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await readText($, path))
  } catch {
    return undefined
  }
}

async function isWindowsHost($: EngineInterface): Promise<boolean> {
  try {
    return (await $.session.machine()).sysname === 'Windows_NT'
  } catch {
    return false
  }
}

async function gitOut($: EngineInterface, root: string, args: string[]): Promise<string> {
  try {
    const result = await git($, args, { cwd: root })
    return result.exitCode === 0 ? result.stdout.trim() : ''
  } catch {
    return ''
  }
}

// The hook files of a folder, by event; an unreadable or missing folder holds none.
async function hookFiles($: EngineInterface, folder: string, isWindows: boolean): Promise<{ event: string; path: string }[]> {
  try {
    const entries = await $.fs.list(folder)
    return entries
      .filter(entry => entry.kind !== 'dir')
      .map(entry => ({ event: hookEventOf(entry.name, isWindows), path: `${folder}/${entry.name}` }))
      .filter((file): file is { event: string; path: string } => file.event !== null)
  } catch {
    return []
  }
}

// Which of the files git would run on macOS and Linux: executable ones, in one call (FR-HOOK-4).
async function executableFiles($: EngineInterface, root: string, files: readonly string[]): Promise<Set<string>> {
  if (files.length === 0) return new Set()
  try {
    const result = await $.process.run(['sh', '-c', 'for f; do [ -x "$f" ] && printf "%s\\n" "$f"; done', 'sh', ...files], {
      cwd: root,
    })
    return new Set(result.stdout.split(/\r?\n/).filter(Boolean))
  } catch {
    return new Set()
  }
}

// lint-staged's rules: from package.json or a JSON config, else the name of the file that holds them.
async function lintStaged($: EngineInterface, root: string, pkg: Record<string, unknown> | null): Promise<string[]> {
  if (pkg && 'lint-staged' in pkg) return lintStagedRules(pkg['lint-staged'])
  for (const name of LINT_STAGED_JSON) {
    const config = await readJson($, `${root}/${name}`)
    if (config !== undefined) return lintStagedRules(config)
  }
  for (const name of LINT_STAGED_OTHER) {
    if (await exists($, `${root}/${name}`)) return [`rules in ${name}`]
  }

  return []
}

// The folders to read: those sc-pane.json names (they replace the one git uses, FR-HOOK-1), else the one git uses;
// then folders that hold hooks git does not use (`.husky` before Husky is set up, `.git/hooks` beside another).
function foldersOf(root: string, settings: Settings, gitFolder: string, commonHooks: string, hasHusky: boolean): Folder[] {
  const paths = settings.hooks.paths
  const named: Folder[] = paths
    ? paths.map(path => ({ path: resolveFrom(root, path), isActive: true, fromRepoFile: settings.hooks.pathsFrom === 'repo' }))
    : [{ path: gitFolder, isActive: true, fromRepoFile: false }]
  const used = new Set(named.map(folder => folder.path))
  const husky = `${root}/.husky`
  const others = [
    ...(hasHusky && !used.has(husky) && !used.has(`${husky}/_`) ? [husky] : []),
    ...(!used.has(commonHooks) ? [commonHooks] : []),
  ]

  return [...named, ...others.map(path => ({ path, isActive: false, fromRepoFile: false }))]
}

// Everything the Git hooks tab shows and the runner needs, read fresh. Never throws: what cannot be read is left out.
export async function readGitHooks(
  $: EngineInterface,
  root: string,
  settings: Settings,
): Promise<Omit<GitHooksState, 'runs'>> {
  const isWindows = await isWindowsHost($)
  const commonDir = resolveFrom(root, (await gitOut($, root, ['rev-parse', '--git-common-dir'])) || '.git')
  // `--local` reads the repository's own config, so a setting given to git on its command line or in its
  // environment (as the engine may do to keep hooks off) cannot hide it.
  const hooksPath = await gitOut($, root, ['config', '--local', '--get', 'core.hooksPath'])
  const commonHooks = `${commonDir}/hooks`
  const gitFolder = hooksPath ? resolveFrom(root, hooksPath) : commonHooks
  const hasHusky = await exists($, `${root}/.husky`)
  const pkgValue = await readJson($, `${root}/package.json`)
  const pkg = typeof pkgValue === 'object' && pkgValue !== null ? (pkgValue as Record<string, unknown>) : null

  const folders = foldersOf(root, settings, gitFolder, commonHooks, hasHusky)
  const problems: string[] = []
  const found: { folder: Folder; event: string; file: string; source: string }[] = []
  for (const folder of folders) {
    const isNamed = settings.hooks.paths !== null && folder.isActive
    if (isNamed && !(await exists($, folder.path))) {
      const label = SOURCE_LABEL[settings.hooks.pathsFrom ?? 'user']
      problems.push(`${label}: hooks.paths names ${relativeTo(root, folder.path)}, which does not exist.`)
      continue
    }
    const files = await hookFiles($, folder.path, isWindows)
    // Husky 9 sets git to its `.husky/_` folder of wrappers, one per event, each running `.husky/<event>` when that
    // file exists: show the person's own file, and only the events that have one.
    const isHuskyWrappers = /\/\.husky\/_$/.test(folder.path)
    for (const file of files) {
      const source = isHuskyWrappers ? `${folder.path.slice(0, -2)}/${file.event}` : file.path
      if (isHuskyWrappers && !(await exists($, source))) continue
      found.push({ folder, event: file.event, file: file.path, source })
    }
  }

  const executable = isWindows ? new Set<string>() : await executableFiles($, root, found.map(one => one.file))
  const gitBin = isWindows ? gitBinFrom(await gitOut($, root, ['--exec-path'])) : null
  let rules: string[] | null = null
  const hooks: GitHook[] = []
  for (const one of found) {
    const text = await readText($, one.source)
    // Husky 4 writes one runner into .git/hooks for every event; what it runs is in package.json.
    const husky4 = pkg?.husky as { hooks?: Record<string, unknown> } | undefined
    const husky4Command = /husky/.test(text) && typeof husky4?.hooks?.[one.event] === 'string' ? husky4.hooks[one.event] : null
    const commands = typeof husky4Command === 'string' ? [husky4Command] : hookCommands(text)
    if (usesLintStaged(commands) && rules === null) rules = await lintStaged($, root, pkg)
    const firstLine = isWindows ? (await readText($, one.file, 256)).split(/\r?\n/)[0] ?? '' : ''
    const launch = hookLaunch(relativeTo(root, one.file), firstLine, {
      isWindows,
      isExecutable: executable.has(one.file),
      gitBin,
    })
    const isBlocked = 'problem' in launch
    hooks.push({
      event: one.event,
      file: relativeTo(root, one.file),
      source: relativeTo(root, one.source),
      folder: relativeTo(root, one.folder.path),
      commands,
      rules: usesLintStaged(commands) ? (rules ?? []) : [],
      state: !one.folder.isActive ? 'inactive' : isBlocked ? 'blocked' : 'active',
      problem: isBlocked ? launch.problem : null,
      argv: isBlocked ? null : launch.argv,
      fromRepoFile: one.folder.fromRepoFile,
    })
  }

  const tools: string[] = []
  for (const tool of TOOLS) {
    if (!tools.some(named => named.startsWith(tool.name)) && (await exists($, `${root}/${tool.file}`))) {
      tools.push(`${tool.name} (${tool.file})`)
    }
  }
  if (pkg && 'simple-git-hooks' in pkg) tools.push('simple-git-hooks (package.json)')
  const isHusky = /(^|\/)\.husky(\/_)?$/.test(gitFolder) || (pkg?.husky !== undefined && hooks.some(hook => /husky/.test(hook.source)))

  const repoFolders = folders.filter(folder => folder.fromRepoFile).map(folder => relativeTo(root, folder.path))
  const trust = repoFolders.length > 0 ? await readHookTrust($, root, repoFolders) : null

  return {
    root,
    gitFolder: relativeTo(root, gitFolder),
    manager: isHusky ? 'Husky' : (tools[0]?.split(' ')[0] ?? null),
    hooks,
    tools,
    // Husky 9's `.husky/_` holds only its wrappers: the person's hooks are in `.husky`, so that is the folder named.
    looked: folders.filter(folder => folder.isActive).map(folder => relativeTo(root, folder.path).replace(/(^|\/)\.husky\/_$/, '$1.husky')),
    problems,
    repoFolders,
    trust,
  }
}
