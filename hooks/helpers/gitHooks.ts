// Git hooks (FR-HOOK-*): reading hook files and starting them the way git does. Pure, no `$`.
import type { GitHook, HookSettings } from '../../types'
import { printable } from './text'

// Every hook git knows (githooks(5)); a file by any other name in a hooks folder is not a hook.
export const HOOK_EVENTS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'pre-receive',
  'update',
  'proc-receive',
  'post-receive',
  'post-update',
  'reference-transaction',
  'push-to-checkout',
  'pre-auto-gc',
  'post-rewrite',
  'sendemail-validate',
  'fsmonitor-watchman',
  'p4-changelist',
  'p4-prepare-changelist',
  'p4-post-changelist',
  'p4-pre-submit',
  'post-index-change',
]

// The hooks the pane runs, in the order a commit and a push meet them (FR-HOOK-3).
export const RUN_EVENTS = ['pre-commit', 'commit-msg', 'pre-push'] as const
export type RunEvent = (typeof RUN_EVENTS)[number]

export function isRunEvent(event: string): event is RunEvent {
  return (RUN_EVENTS as readonly string[]).includes(event)
}

// The event a file in a hooks folder stands for, or null: its name, or on Windows its name with `.exe`.
export function hookEventOf(name: string, isWindows: boolean): string | null {
  const event = isWindows && /\.exe$/i.test(name) ? name.slice(0, -4) : name

  return HOOK_EVENTS.includes(event) ? event : null
}

// Lines of a hook file that only load Husky: `. "$(dirname -- "$0")/_/husky.sh"` (Husky 5 to 8) and
// `. "$(dirname "$0")/h"` (Husky 9's wrapper).
const HUSKY_BOILERPLATE = /^\.\s.*(husky\.sh|\/h)"?\s*$/

// What a hook file runs, as the tab lists it: its lines without the `#!` line, comments, blank lines and
// Husky's loading lines (FR-HOOK-2).
export function hookCommands(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#') && !HUSKY_BOILERPLATE.test(line))
    .slice(0, 20)
    .map(printable)
}

export function usesLintStaged(commands: readonly string[]): boolean {
  return commands.some(command => /\blint-staged\b/.test(command))
}

// lint-staged's rules from a JSON config, one line per glob: `*.ts → eslint --fix, prettier --write`.
export function lintStagedRules(config: unknown): string[] {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) return []

  return Object.entries(config as Record<string, unknown>)
    .map(([glob, value]) => {
      const commands = (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string')
      return commands.length > 0 ? printable(`${glob} → ${commands.join(', ')}`) : null
    })
    .filter((rule): rule is string => rule !== null)
    .slice(0, 10)
}

// Git for Windows' `bin` folder, which holds its `sh.exe` and `bash.exe`, from `git --exec-path`
// (`C:/Program Files/Git/mingw64/libexec/git-core`); null where git is not Git for Windows.
export function gitBinFrom(execPath: string): string | null {
  const match = /^(.*)\/(mingw64|mingw32|clangarm64|ucrt64)\/libexec\/git-core\/?$/i.exec(execPath.trim().replace(/\\/g, '/'))

  return match ? `${match[1]}/bin` : null
}

export type Launch = { argv: string[] } | { problem: string }

// How git would start a hook file, or why it cannot (FR-HOOK-4). macOS and Linux: an executable file starts
// itself and the system follows its `#!` line; one that is not executable is skipped. Windows has no executable
// bit: Git for Windows starts any hook file with the program its `#!` line names (sh and bash its own), and a
// `.exe` directly; a file with neither cannot start.
export function hookLaunch(
  file: string,
  firstLine: string,
  platform: { isWindows: boolean; isExecutable: boolean; gitBin: string | null },
): Launch {
  if (!platform.isWindows) return platform.isExecutable ? { argv: [file] } : { problem: 'Not executable: git would skip it' }
  if (/\.exe$/i.test(file)) return { argv: [file] }

  const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(firstLine)
  if (!shebang) return { problem: "No #! line: git can't start it" }

  const named = (shebang[1] ?? '').split('/').pop() ?? ''
  const isEnv = named === 'env'
  const program = (isEnv ? (shebang[2] ?? '') : named).replace(/\.exe$/i, '')
  if (!program) return { problem: "No program on the #! line: git can't start it" }
  const option = !isEnv && shebang[2] ? [shebang[2]] : []
  const path = (program === 'sh' || program === 'bash') && platform.gitBin ? `${platform.gitBin}/${program}.exe` : program

  return { argv: [path, ...option, file] }
}

export const ZERO_SHA = '0000000000000000000000000000000000000000'

// The line git writes to a pre-push hook's input for one ref: `<local ref> <local sha> <remote ref> <remote sha>`.
export function prePushLine(branch: string, localSha: string, remoteRef: string, remoteSha: string | null): string {
  return `refs/heads/${branch} ${localSha} ${remoteRef} ${remoteSha ?? ZERO_SHA}\n`
}

// What a run printed, as the tab keeps it: colours stripped, a line redrawn in place (`\r`) kept as it ended, no
// control characters (NFR-2), at most `count` lines from the end.
export function outputLines(stdout: string, stderr: string, count: number): string[] {
  const lines = `${stdout}\n${stderr}`
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .split(/\r?\n/)
    .map(line => printable(line.split('\r').pop() ?? '').trimEnd())
  while (lines.length > 0 && !lines[0]) lines.shift()
  while (lines.length > 0 && !lines[lines.length - 1]) lines.pop()

  return lines.slice(-count)
}

// A path as the tab shows it: relative to the root when it is under it.
export function relativeTo(root: string, path: string): string {
  const base = root.replace(/[\\/]+$/, '')

  return path === base ? '.' : path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path
}

// A path from git or sc-pane.json against the root: absolute stays, relative joins the root.
export function resolveFrom(root: string, path: string): string {
  const clean = path.replace(/\\/g, '/').replace(/\/+$/, '')
  if (/^([a-zA-Z]:)?\//.test(clean)) return clean

  return `${root.replace(/[\\/]+$/, '')}/${clean.replace(/^\.\//, '')}`
}

// The hooks that run for an event, in folder order: active, not blocked, and, for the repository file's folders,
// allowed (FR-HOOK-3, FR-HOOK-6).
export function runnableHooks(hooks: readonly GitHook[], event: string, trust: 'allowed' | 'denied' | null): GitHook[] {
  return hooks.filter(
    hook => hook.event === event && hook.state === 'active' && hook.argv !== null && (!hook.fromRepoFile || trust === 'allowed'),
  )
}

// An age from a time in milliseconds: `just now`, `2m ago`, `3h ago`, `2d ago`.
export function ageFrom(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`

  return `${Math.floor(hours / 24)}d ago`
}

// Errors the hook runner throws: a hook that failed (the status line offers Details) and folders the repository's
// sc-pane.json names that the person has not answered for yet (the question card asks).
export function hookFailure(text: string): Error {
  return Object.assign(new Error(text), { name: 'HookFailed', link: 'hooks' as const })
}

export function trustNeeded(folders: readonly string[]): Error {
  return Object.assign(new Error(`This repository's sc-pane.json asks to run hooks from ${folders.join(', ')}.`), {
    name: 'HooksNeedTrust',
  })
}

export function isTrustNeeded(error: unknown): boolean {
  return error instanceof Error && error.name === 'HooksNeedTrust'
}

// Whether a commit or a push from the pane would run any hook now, for the one-off "without hooks" items
// (FR-HOOK-5). Folders still waiting for the person's answer count: the pane will ask.
export function hooksWouldRun(
  hooks: readonly GitHook[],
  trust: 'allowed' | 'denied' | null,
  settings: HookSettings,
): { commit: boolean; push: boolean } {
  const runs = (event: RunEvent) =>
    settings.enabled &&
    !settings.skip.includes(event) &&
    hooks.some(hook => hook.event === event && hook.state === 'active' && hook.argv !== null && (!hook.fromRepoFile || trust !== 'denied'))

  return { commit: runs('pre-commit') || runs('commit-msg'), push: runs('pre-push') }
}

// The once-per-repository question about the folders the repository's sc-pane.json names (FR-HOOK-6).
export function trustQuestion(folders: readonly string[]): string {
  return `Run the hooks in ${folders.join(', ')}, which this repository's sc-pane.json names, when you commit and push from the pane?`
}
