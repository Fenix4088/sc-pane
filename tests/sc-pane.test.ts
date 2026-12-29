import { expect, mock, test } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'

import { BUTTON, BUTTON_ICON, ICON, INK, PRIMARY, ROUNDED, TINT } from '../hooks/constants'
import { isBranchListCut, matchingBranches, noMatchText, refPills } from '../hooks/helpers/branches'
import {
  checkpointMessage,
  checkpointsLine,
  chosenName,
  expired,
  leftOutText,
  linkedIds,
  parseChangeCounts,
  parseCheckpoints,
  promptName,
  refusal,
  restoredFileText,
  restoredText,
  restoreFileQuestion,
  restoreNote,
  restoreNoteText,
  restoreQuestion,
  savedText,
  sinceText,
} from '../hooks/helpers/checkpoints'
import { DEFAULT_SETTINGS, parseConfig, resolveSettings } from '../hooks/helpers/config'
import { diffArgs, diffBody, diffOrder, diffSideNow } from '../hooks/helpers/diff'
import { gitBinFrom, hookCommands, hookLaunch, lintStagedRules, outputLines, prePushLine } from '../hooks/helpers/gitHooks'
import { buildHarness, fileBody, foldersOf, formatTokens, frontmatterOf, harnessSummary, hooksFromSettings, type HarnessInput, itemPlace, placeOf } from '../hooks/helpers/harness'
import { continuingCells, laneCells, lanesBelow, layoutLanes } from '../hooks/helpers/lanes'
import {
  abortedText,
  abortQuestion,
  mergedName,
  operationLine,
  rebasedBranch,
  refusedAbort,
  seriesKind,
  shortHash,
  stepOf,
  stopText,
} from '../hooks/helpers/operation'
import { parseGraph } from '../hooks/helpers/parse'
import { detailCalls, listCalls, pullRefs, pullRemotes, refusedTokenIn, setupProblem, setupWords, sshNicknames, sshServerIn } from '../hooks/helpers/pullHosts'
import {
  bodyStart,
  branchNames,
  checksLine,
  groupPulls,
  markOwn,
  parseDetails,
  parsePulls,
  pullAge,
  pullBody,
  pullIds,
  pullPathspecs,
  remoteTips,
  reviewLine,
  signedInAs,
  sourceLabel,
} from '../hooks/helpers/pullRequests'
import {
  excludePathspecs,
  fillBody,
  fillSubject,
  isExcluded,
  modelPartsOf,
  parseParts,
  ticketFrom,
} from '../hooks/helpers/template'
import { draftOf, messageText, middleCut, shortAge, shortDir, shortSubject, wrapText } from '../hooks/helpers/text'
import { fileTree } from '../hooks/helpers/tree'
import { liveSvg } from '../hooks/helpers/view'
import type { Checkpoint, Operation, PullHost, PullRemote, PullRequest } from '../types'

const PANE = {
  plugin: 'sc-pane',
  component: 'Pane',
  requestId: 'sc-pane',
  props: {
    title: 'Source Control',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const SURFACES = ['desktop', 'terminal'] as const

type DrawnNode = {
  type?: string
  hover?: Record<string, unknown>
  props?: {
    key?: string
    label?: string
    source?: string
    alt?: string
    plain?: true
    variant?: string
    width?: number
    height?: number
    gap?: string | number
    size?: string
    weight?: string
    mono?: boolean
    color?: string
    backgroundColor?: string
    display?: string
    wrap?: string
  }
  children?: unknown[]
}

// Every element of a drawn tree, parents first.
function nodesOf(tree: unknown): DrawnNode[] {
  if (typeof tree !== 'object' || tree === null) return []
  const node = tree as DrawnNode

  return [node, ...(node.children ?? []).flatMap(nodesOf)]
}

// The names of the Lucide icons drawn in a tree, or in the icon button with a key, each once (NFR-15). The empty
// drawing that an icon-only button holds is not an icon.
function iconsIn(tree: unknown, key?: string): (string | undefined)[] {
  const within = key === undefined ? tree : nodesOf(tree).find(node => node.props?.key === `icon:${key}`)
  const shapes = nodesOf(within)
    .filter(node => node.type === 'Svg')
    .map(node => node.props?.source?.replace(/^<svg[^>]*>|<style>.*<\/style>|<\/?g>|<\/svg>$/g, ''))
    .filter(shape => shape !== '')

  return [...new Set(shapes.map(shape => Object.entries(ICON).find(([, known]) => known === shape)?.[0]))]
}

// How a Button is drawn on a desktop: `live`, an icon alone with no ground, moving under the pointer; else `grey` or
// `bare`. A grey one with an icon draws its own ground at the native button's height, since a desktop pads its own
// around a card and makes it 10 px taller (NFR-15).
function chromeOf(tree: unknown, key: string): 'live' | 'grey' | 'bare' {
  const button = nodesOf(tree).find(node => node.type === 'Button' && node.props?.key === key)
  const live = nodesOf(tree).find(node => node.type === 'Box' && node.props?.key === `icon:${key}`)
  if (live && nodesOf(live).includes(button as DrawnNode)) {
    expect([key, button?.props?.plain, nodesOf(live).some(node => node.props?.backgroundColor)]).toEqual([key, true, false])

    return 'live'
  }
  const card = nodesOf(button).find(node => node.type === 'Box')
  if (!card) return button?.props?.plain ? 'bare' : 'grey'

  expect([key, button?.props?.plain]).toEqual([key, true])
  const isGrey = card.props?.backgroundColor === BUTTON.ground
  expect([key, card.props?.height]).toEqual([key, isGrey ? 1.4 : 1])

  return isGrey ? 'grey' : 'bare'
}

// What an icon button shows: its label (words on desktop, the text glyph elsewhere) and its icons (NFR-15).
function faceOf(tree: unknown, key: string): { label?: string; icons: (string | undefined)[] } {
  return { label: nodesOf(tree).find(node => node.type === 'Button' && node.props?.key === key)?.props?.label, icons: iconsIn(tree, key) }
}

function status(ab: string, entries: string[], head = 'feature/scm'): string {
  return [
    '# branch.oid 1111111111111111111111111111111111111111',
    `# branch.head ${head}`,
    '# branch.upstream origin/feature/scm',
    `# branch.ab ${ab}`,
    ...entries,
    '',
  ].join('\0')
}

const CHANGED = [
  '1 M. N... 100644 100644 100644 aaa bbb src/Button.tsx',
  '1 .M N... 100644 100644 100644 aaa bbb README.md',
  '? notes/new file.md',
]

const STATUS = status('+2 -3', CHANGED)

const REFS = [
  'refs/heads/feature/scm',
  'refs/heads/main',
  'refs/remotes/origin/HEAD',
  'refs/remotes/origin/main',
  'refs/remotes/origin/feature/scm',
  'refs/remotes/origin/release/2.3',
  '',
].join('\n')

const LOG_IN = 'aaa1111\x1fUpdate en strings\x1fSam\x1fsam@example.com\x1f2 hours ago\x1e'
const LOG_OUT =
  'bbb2222\x1fWire ga locale\x1fMe\x1fme@example.com\x1f12 minutes ago\x1e' +
  'ccc3333\x1fAdd ga strings\x1fMe\x1fme@example.com\x1f40 minutes ago\x1e'

function ok(stdout = ''): { value: ProcessRunResult } {
  return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
}

function fail(stderr: string): { value: ProcessRunResult } {
  return { value: { exitCode: 1, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false } }
}

type Call = { argv: readonly string[]; stdin?: string }

// What git prints for one file in the diff view: a one-line change for src/Button.tsx, two lines for any other.
function fileDiff(path: string): string {
  const body = path === 'src/Button.tsx' ? ['@@ -1 +1 @@', '-old', '+new'] : ['@@ -1,2 +1,2 @@', ' # Title', '-old line', '+new line']

  return [`diff --git a/${path} b/${path}`, 'index 1111111..2222222 100644', `--- a/${path}`, `+++ b/${path}`, ...body, ''].join('\n')
}

const UNTRACKED_DIFF =
  'diff --git a/notes/new file.md b/notes/new file.md\nnew file mode 100644\nindex 0000000..3333333\n' +
  '--- /dev/null\n+++ b/notes/new file.md\n@@ -0,0 +1,2 @@\n+# Notes\n+hello\r\n'

// `hooksPath` answers core.hooksPath; `failing` makes the hook of an event fail with that output; `notExecutable`
// says no hook file is executable; `onHook` runs when a hook runs, so a commit-msg hook can change the message.
type Fake = {
  stashes?: string
  isPushed?: boolean
  hooksPath?: string
  failing?: Record<string, string>
  notExecutable?: boolean
  onHook?: (event: string) => void
}

const HOOK_FILE = /(^|\/)(pre-commit|commit-msg|pre-push|post-merge)$/

// A fake git: answers what the pane reads, and records every call. It also answers the executable check on hook
// files and runs hooks (FR-HOOK-*): any command that is not git.
function fakeGit(calls: Call[], statusText: () => string, fake: Fake = {}) {
  return async (_$: unknown, e: { argv: readonly string[]; init?: { stdin?: string } }) => {
    calls.push({ argv: e.argv, stdin: e.init?.stdin })
    if (e.argv[0] === 'sh' && e.argv[1] === '-c') return ok(fake.notExecutable ? '' : e.argv.slice(4).join('\n'))
    if (e.argv[0] !== 'git') {
      const event = e.argv.find(arg => HOOK_FILE.test(arg))?.split('/').pop() ?? ''
      fake.onHook?.(event)
      const output = fake.failing?.[event]
      return output === undefined
        ? ok('')
        : { value: { exitCode: 1, stdout: output, stderr: `husky - ${event} script failed (code 1)`, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const [, command, ...rest] = e.argv
    if (command === '--exec-path') return ok('C:/Program Files/Git/mingw64/libexec/git-core\n')
    if (command === 'config' && rest.includes('core.hooksPath')) return fake.hooksPath ? ok(`${fake.hooksPath}\n`) : fail('')
    if (command === 'config' && rest[1]?.endsWith('.remote')) return ok('origin\n')
    if (command === 'config' && rest[1]?.endsWith('.merge')) return ok('refs/heads/feature/scm\n')
    if (command === 'rev-parse' && (rest[0] === '--git-common-dir' || rest[0] === '--git-dir')) return ok('.git\n')
    if (command === 'remote' && rest[0] === 'get-url') return ok('git@example.com:me/app.git\n')
    if (command === 'stash' && rest[0] === 'list') return ok(fake.stashes ?? '')
    if (command === 'symbolic-ref') return ok('origin/main\n')
    // No file with conflicts holds a stash's marker (FR-OP-6).
    if (command === 'grep') return fail('')
    if (command === 'branch' && rest[0] === '-r') return ok(fake.isPushed ? '  origin/feature/scm\n' : '')
    if (command === 'check-ref-format') return /\s|\.\./.test(rest[1] ?? '') ? fail('fatal: not a valid branch name') : ok(rest[1])
    if (command === 'log' && rest.includes('-1')) return ok('abc1234\x1fAdd ga strings\n')
    if (command === 'rev-parse' && rest[0] === '--show-toplevel') return ok('C:/repo\n')
    if (command === 'rev-parse') return ok('abc1234\n')
    if (command === 'status') return ok(statusText())
    if (command === 'for-each-ref') return ok(REFS)
    if (command === 'config') return ok('me@example.com\n')
    if (command === 'diff' && rest.includes('--numstat')) {
      return ok(rest.includes('--cached') ? '3\t1\tsrc/Button.tsx\0' : '12\t4\tREADME.md\0')
    }
    if (command === 'diff' && rest.includes('--stat')) return ok(' src/Button.tsx | 4 ++--\n')
    // The diff view's reads (FR-DIFF-2): an untracked file against nothing exits 1, as git does when they differ.
    if (command === 'diff' && rest.includes('--no-index')) {
      return { value: { exitCode: 1, stdout: UNTRACKED_DIFF, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (command === 'diff' && rest.includes('--no-color')) return ok(fileDiff(rest.at(-1) ?? ''))
    if (command === 'diff') return ok('diff --git a/src/Button.tsx b/src/Button.tsx\n-old\n+new\n')
    if (command === 'log' && rest.includes('HEAD..@{u}')) return ok(LOG_IN)
    if (command === 'log' && rest.includes('@{u}..HEAD')) return ok(LOG_OUT)
    if (command === 'log') return ok('feat(i18n): add Irish\nfix(ci): untrack file\n')

    return ok()
  }
}

// sc-pane.json files by path. Every engine test hides the developer's own files this way, so a real
// `~/.claude/sc-pane.json` cannot change what a test sees; `fs.exists` answers false for anything else.
const HOME = '/home/me'
const USER_FILE = '/home/me/.claude/sc-pane.json'
const REPO_FILE = 'C:/repo/.claude/sc-pane.json'

// The fake root `C:/repo` is relative off Windows, so the engine hands hooks it under the working directory.
function isPath(path: string, file: string): boolean {
  return path === file || path.endsWith(`/${file}`)
}

// The folders and files under a path, from the files given, so hook folders list and exist (FR-HOOK-2).
function childrenOf(files: Record<string, string>, path: string): Map<string, 'file' | 'dir'> {
  const names = new Map<string, 'file' | 'dir'>()
  for (const file of Object.keys(files)) {
    const parts = file.split('/')
    for (let at = 1; at < parts.length; at += 1) {
      if (isPath(path, parts.slice(0, at).join('/'))) names.set(parts[at] ?? '', at === parts.length - 1 ? 'file' : 'dir')
    }
  }

  return names
}

// `files` stays live: a test's own `fs.write` hook may add to it, and later reads see the change. `isWindows`
// answers `session.machine` as a Windows host.
function configFiles(on: On, files: Record<string, string> = {}, host: { isWindows?: boolean } = {}) {
  const textOf = (path: string) => Object.entries(files).find(([file]) => isPath(path, file))?.[1]

  on('fs.list', async (_$, e) => ({
    value: [...childrenOf(files, e.path ?? '')].map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: 1, isLink: false })),
  }))
  on('session.machine', async () => ({
    value: { sysname: host.isWindows ? 'Windows_NT' : 'Darwin', release: '', machine: 'arm64', packageManagers: [], runtimes: [] },
  }))

  on('env.get', async (_$, e, next) => {
    if (e.name === 'HOME') return { value: HOME }
    if (e.name === 'CLAUDE_CONFIG_DIR') return { value: undefined }

    return next(e)
  })
  on('fs.exists', async (_$, e) => ({ value: textOf(e.path) !== undefined || childrenOf(files, e.path).size > 0 }))
  on('fs.stat', async (_$, e, next) => {
    const text = textOf(e.path)

    return text === undefined ? next(e) : { value: { kind: 'file' as const, size: text.length, mtimeMs: 1, isLink: false } }
  })
  on('fs.read', async (_$, e, next) => {
    const text = textOf(e.path)

    return text === undefined ? next(e) : { value: text }
  })
}

const USAGE = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

function answer(text: string) {
  return { value: { isAnswered: true as const, text, usage: USAGE } }
}

// What the pane asked git to do, leaving out the reads it makes on every refresh.
const READS = new Set(['list', '-r'])

function ran(calls: Call[], command: string) {
  return calls
    .filter(call => call.argv[1] === command && !READS.has(call.argv[2] ?? ''))
    .map(call => call.argv.slice(2))
}

type Presser = { press: (target: { key: string }) => Promise<unknown> }

async function openBranchCommands(ui: Presser) {
  await ui.press({ key: 'more' })
  await ui.press({ key: 'more-branch' })
}

const STASHES = 'stash@{0}\x1fOn feature/scm: wip login\x1f2 hours ago\x1e'

// What `git log --graph --format=GRAPH_FORMAT` prints for a merge of one side branch.
const GRAPH = [
  '* \x1faaa1111\x1fbbb2222\x1fHEAD -> feature/scm, origin/feature/scm\x1fAdd pane\x1fMe\x1fme@example.com\x1f1 hour ago',
  '*   \x1fbbb2222\x1fccc3333 ddd4444\x1forigin/main, main, origin/HEAD\x1fMerge pull request #2 from acme/feature/a-very-long-branch-name-that-keeps-going\x1fSam\x1fsam@example.com\x1f2 days ago',
  '|\\  ',
  '| * \x1fddd4444\x1fccc3333\x1f\x1fFix button\x1fSam\x1fsam@example.com\x1f3 days ago',
  '|/  ',
  '* \x1fccc3333\x1f\x1ftag: v1.0\x1fFirst commit\x1fMe\x1fme@example.com\x1f4 days ago',
  '',
].join('\n')

test('FR-GR-2 NFR-2 parseGraph keeps git lanes and reads each commit record', () => {
  const rows = parseGraph(GRAPH, 'me@example.com')

  expect(rows.map(row => row.prefix)).toEqual(['*', '*', '|\\', '| *', '|/', '*'])
  expect(rows.filter(row => row.commit).map(row => row.commit?.hash)).toEqual(['aaa1111', 'bbb2222', 'ddd4444', 'ccc3333'])
  expect(rows[0]?.commit).toEqual({
    hash: 'aaa1111',
    parents: ['bbb2222'],
    refs: ['HEAD → feature/scm', 'origin/feature/scm'],
    subject: 'Add pane',
    author: 'you',
    when: '1 hour ago',
  })
  expect(rows[1]?.commit?.parents).toEqual(['ccc3333', 'ddd4444'])
  expect(rows[1]?.commit?.refs).toEqual(['origin/main', 'main'])
  expect(rows[5]?.commit?.parents).toEqual([])

  // A control character in a subject would get the whole pane refused.
  const [tabbed] = parseGraph('* \x1feee5555\x1f\x1f\x1fFix\tthe\u0085thing\x1fSam\x1fs@x\x1fnow', '')
  expect(tabbed?.commit?.subject).toBe('Fix the thing')
})

test('FR-GR-3 layoutLanes gives a side branch its own lane and joins it back at the merge', () => {
  const commits = parseGraph(GRAPH, '').flatMap(row => (row.commit ? [row.commit] : []))
  const rows = layoutLanes(commits)

  expect(rows.map(row => [row.hash, row.col])).toEqual([
    ['aaa1111', 0],
    ['bbb2222', 0],
    ['ddd4444', 1],
    ['ccc3333', 0],
  ])
  // The merge opens lane 1 for its second parent.
  expect(rows[1]?.isMerge).toBe(true)
  expect(rows[1]?.segments).toContainEqual({ from: 0, to: 1, half: 'bottom', lane: 1 })
  // Lane 0 runs straight past the side commit.
  expect(rows[2]?.segments).toContainEqual({ from: 0, to: 0, half: 'full', lane: 0 })
  // Both lanes end in the shared parent.
  expect(rows[3]?.segments).toContainEqual({ from: 1, to: 0, half: 'top', lane: 1 })
  expect(rows[3]?.segments).toContainEqual({ from: 0, to: 0, half: 'top', lane: 0 })
  expect(rows[3]?.segments.some(segment => segment.half === 'bottom')).toBe(false)

  // Drawn as text: the checked-out commit is hollow, the side branch leaves the merge to the right and comes back
  // into the shared parent.
  const text = rows.map(row => laneCells(row, 2).map(cell => cell.glyph + cell.joint).join(''))
  expect(text).toEqual(['○   ', '●─╮ ', '│ ● ', '●─╯ '])

  // An open commit's panel carries on the lanes that leave its row downwards.
  expect(rows.map(lanesBelow)).toEqual([[0], [0, 1], [0, 1], []])
  expect(continuingCells(rows[2]!, 2).map(cell => cell.glyph).join('')).toBe('││')

  expect(shortSubject('short')).toBe('short')
  const long = shortSubject('x'.repeat(80))
  expect(long).toHaveLength(60)
  expect(long.endsWith('…')).toBe(true)
  expect(shortSubject('x'.repeat(80), 20)).toHaveLength(20)
})

test('FR-GR-5 graph rows label refs and ages the way the design reads them', () => {
  expect(refPills(['HEAD → feature/scm', 'origin/feature/scm'], ['origin'])).toEqual([
    { text: 'feature/scm ⇄ origin', isHead: true },
  ])
  expect(refPills(['origin/main', 'main', 'origin/release/2.3', 'tag: v1.0'], ['origin'])).toEqual([
    { text: 'main ⇄ origin', isHead: false },
    { text: 'origin/release/2.3', isHead: false },
    { text: 'tag: v1.0', isHead: false },
  ])
  expect(refPills(['HEAD'], ['origin'])).toEqual([{ text: 'HEAD', isHead: true }])

  expect(['12 minutes ago', '3 hours ago', '2 days ago', '5 weeks ago', '4 months ago', '1 year, 2 months ago'].map(shortAge)).toEqual([
    '12m',
    '3h',
    '2d',
    '5w',
    '4mo',
    '1y',
  ])
  expect(wrapText('Merge pull request #2 from acme/feature', 20)).toEqual(['Merge pull request', '#2 from acme/feature'])
  expect(middleCut('feature/a-very-long-name', 12)).toBe('featur…-name')
})

test('FR-MSG-1 the message box reads back exactly what was typed', () => {
  for (const typed of ['fix: a', 'fix: a\n', 'fix: a\n\n- one\n- two', '']) {
    expect(messageText(draftOf(typed))).toBe(typed)
  }
  // A generated message, or one saved by an earlier version, keeps its body under a blank line.
  expect(messageText({ subject: 'fix: a', body: '- one' })).toBe('fix: a\n\n- one')
})

test('FR-CHG-7 the tree view nests folders that hold changes and lists root files last', () => {
  const files = [
    { path: 'README.md', code: 'M' },
    { path: 'skills/react/SKILL.md', code: 'U' },
    { path: 'skills/react/rules/a.md', code: 'U' },
    { path: 'src/ui/Button.tsx', code: 'M' },
  ]
  const rows = fileTree(files, dir => dir !== 'src/ui')

  expect(rows.map(row => (row.kind === 'folder' ? `${row.depth}:${row.label}/ ${row.count}` : `${row.depth}:${row.file.path}`))).toEqual([
    '0:skills/react/ 2',
    '1:rules/ 1',
    '2:skills/react/rules/a.md',
    '1:skills/react/SKILL.md',
    '0:src/ui/ 1',
    '0:README.md',
  ])
  expect(shortDir('a/b/c/d')).toBe('…/c/d')
  expect(shortDir('a/b')).toBe('a/b')
})

test('FR-GR-1 to 9 the Graph tab walks the chosen refs and acts on a commit opened under its row after asking', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const copied: string[] = []
  on('process.run', async (_$, e) => {
    const [, command, ...rest] = e.argv
    if (command === 'log' && rest.includes('--graph')) {
      calls.push({ argv: e.argv })
      return ok(GRAPH)
    }
    if (command === 'diff' && rest.includes('--name-status')) {
      calls.push({ argv: e.argv })
      return ok('M\0src/a.ts\0A\0src/b.ts\0')
    }
    if (command === 'diff' && rest.includes('ddd4444')) return ok('5\t2\tsrc/a.ts\0')

    return fakeGit(calls, () => STATUS)(_$, e)
  })
  on('ui.copy', async (_$, e) => {
    copied.push(e.text)
    return { value: { isCopied: true as const } }
  })

  // The refs after `-n <count>`.
  const graphLogs = () =>
    calls.filter(call => call.argv.includes('--graph')).map(call => call.argv.slice(call.argv.indexOf('-n') + 2))

  for (const surface of SURFACES) {
    calls.length = 0
    copied.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-graph' })
    expect(await ui.find({ key: 'tab-changes' })).toBeDefined()
    await ui.press({ key: 'graph-refresh' })

    expect(graphLogs().at(-1)).toEqual(['HEAD', 'origin/feature/scm', 'main', '--'])
    expect(await ui.find({ key: 'commit:aaa1111' })).toBeDefined()
    expect(await ui.find({ text: /Add pane/ })).toBeDefined()
    expect(await ui.find({ text: '4 commits' })).toBeDefined()
    // A local branch and its remote share one label; the checked-out one is filled.
    expect(await ui.find({ text: / feature\/scm ⇄ origin / })).toBeDefined()
    expect(await ui.find({ text: 'main ⇄ origin' })).toBeDefined()
    expect(await ui.find({ text: '2d' })).toBeDefined()
    // Lanes are text on every surface: the hollow HEAD dot and the side branch's curve are drawn.
    expect(await ui.find({ text: '○' })).toBeDefined()
    expect(await ui.find({ text: '╮' })).toBeDefined()
    // A long subject is cut to keep the row on one line; the open commit shows all of it.
    const cut = String((await ui.find({ key: 'commit:bbb2222' }))?.props.label ?? '')
    expect(cut.startsWith('Merge pull request #2')).toBe(true)
    expect(cut.endsWith('…')).toBe(true)

    await ui.press({ key: 'commit:ddd4444' })
    expect(ran(calls, 'diff').at(-1)).toEqual(['--name-status', '-z', 'ccc3333', 'ddd4444'])
    expect((await ui.find({ key: 'file:src/a.ts' }))?.text).toContain('+5')
    expect(await ui.find({ key: 'file:src/b.ts' })).toBeDefined()
    expect(await ui.find({ text: 'Sam · 3 days ago' })).toBeDefined()

    await ui.press({ key: 'graph-cherry-pick' })
    expect(ran(calls, 'cherry-pick')).toEqual([])
    expect(await ui.find({ text: 'Apply ddd4444 “Fix button” on top of feature/scm?' })).toBeDefined()
    await ui.press({ key: 'graph-confirm' })
    expect(ran(calls, 'cherry-pick')).toEqual([['ddd4444']])

    await ui.press({ key: 'graph-branch' })
    await ui.input({ key: 'graph-branch-name', text: 'hotfix/button', kind: 'submit' })
    expect(ran(calls, 'switch')).toEqual([['-c', 'hotfix/button', 'ddd4444']])

    await ui.press({ key: 'graph-copy' })
    expect(copied).toEqual(['abc1234'])
    expect((await ui.find({ key: 'graph-copy' }))?.text).toBe('Copied')

    // A merge is reverted against its first parent; its whole subject shows once it is open.
    await ui.press({ key: 'commit:bbb2222' })
    expect(await ui.find({ text: /a-very-long-branch-name-that-keeps-going/ })).toBeDefined()
    await ui.press({ key: 'graph-revert' })
    await ui.press({ key: 'graph-confirm' })
    expect(ran(calls, 'revert')).toEqual([['--no-edit', '-m', '1', 'bbb2222']])

    await ui.press({ key: 'graph-checkout' })
    expect(await ui.find({ text: /Check out bbb2222 with no branch\?/ })).toBeDefined()
    await ui.press({ key: 'graph-cancel' })
    expect(ran(calls, 'switch')).toEqual([['-c', 'hotfix/button', 'ddd4444']])

    await pickFrom(ui, 'graph-scope', 'all')
    expect(graphLogs().at(-1)).toEqual(['--branches', '--remotes', '--'])
    await pickFrom(ui, 'graph-scope', 'remote:origin/release/2.3')
    expect(graphLogs().at(-1)).toEqual(['HEAD', 'origin/feature/scm', 'main', 'origin/release/2.3', '--'])

    // The scope and tab are session state and outlive this drawing: put them back for the next surface.
    await pickFrom(ui, 'graph-scope', 'auto')
    await ui.press({ key: 'tab-changes' })
    expect(await ui.find({ key: 'commit' })).toBeDefined()
    await ui.unmount()
  }
})

test('FR-STA-1 FR-MENU-1 the ⋯ menu floats over the content on desktop and stashes, with or without new files, and a message', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    await ui.press({ key: 'more' })
    expect((await ui.find({ key: 'stash-untracked' }))?.props.label).toBe('Stash all changes')
    // Desktop: the card leaves the flow, on a solid ground, and comes after the content it covers. Terminal: in
    // the flow, above the branch picker.
    const card = await ui.find({ key: 'floating-menu' })
    const drawn = JSON.stringify(await ui.drawn())
    if (surface === 'desktop') {
      expect(card?.props.position).toBe('absolute')
      expect(card?.props.top).toBe(0)
      expect(card?.props.right).toBe(0)
      expect(card?.props.backgroundColor).toBe('inverseText')
      expect(drawn.indexOf('"key":"stash-untracked"')).toBeGreaterThan(drawn.indexOf('"key":"toggle:changes"'))
      // A set width and a rule between each of the four groups; each command is a row lit whole, its words under its Button.
      expect(typeof card?.props.width).toBe('number')
      expect(drawn.match(/"─+"/g)?.length).toBe(3)
      expect((await ui.find({ key: 'stash-untracked' }))?.text).toBe('Stash all changes')
    } else {
      expect(card).toBeUndefined()
      expect(drawn.indexOf('"key":"stash-untracked"')).toBeLessThan(drawn.indexOf('"key":"branch"'))
      expect(drawn.includes('─────')).toBe(false)
      expect((await ui.find({ key: 'stash-untracked' }))?.text).toBe('Stash all changes')
    }
    await ui.press({ key: 'stash-push' })
    // A form stays in the flow on every surface.
    expect(await ui.find({ key: 'floating-menu' })).toBeUndefined()
    await ui.input({ key: 'prompt-text', text: 'wip login', kind: 'change' })
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'stash')).toEqual([['push', '-m', 'wip login']])
    expect(await ui.find({ key: 'prompt-text' })).toBeUndefined()

    await ui.press({ key: 'more' })
    await ui.press({ key: 'stash-untracked' })
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'stash').at(-1)).toEqual(['push', '--include-untracked'])

    await ui.unmount()
  }
})

test('FR-STA-1 a staged stash that git could not finish leaves nothing in the list, and the refusals name what to press', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const MIXED = status('+0 -0', ['1 MM N... 100644 100644 100644 aaa bbb src/app.js', '1 M. N... 100644 100644 100644 aaa bbb README.md'])
  let statusText = MIXED
  // The commit refs/stash points at before and after the push, the tree that commit holds, and git's own words.
  let entry = { before: 'old1111', after: 'new2222', tree: 'tree333' }
  let stderr = ''
  on('process.run', async (_$, e) => {
    const [, command, ...rest] = e.argv
    const hasPushed = ran(calls, 'stash').some(args => args[0] === 'push')
    if (command === 'rev-parse' && rest.includes('refs/stash')) return ok(`${hasPushed ? entry.after : entry.before}\n`)
    if (command === 'rev-parse' && rest[0]?.endsWith('^{tree}')) return ok(`${entry.tree}\n`)
    if (command === 'write-tree') return ok('tree333\n')
    if (command === 'stash' && rest[0] === 'push') {
      calls.push({ argv: e.argv })
      return fail(stderr)
    }

    return fakeGit(calls, () => statusText)(_$, e)
  })

  const OVERLAP = 'error: patch failed: src/app.js:7\nerror: src/app.js: patch does not apply\nCannot remove worktree changes'
  const SAID = "Git can't stash only what is staged: src/app.js also has unstaged changes too close to the staged ones. Stage or discard those first."
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const stashStaged = async () => {
      calls.length = 0
      await ui.press({ key: 'refresh' })
      await ui.press({ key: 'more' })
      await ui.press({ key: 'stash-staged' })
      await ui.press({ key: 'prompt-go' })

      return ran(calls, 'stash').filter(args => args[0] === 'drop')
    }

    statusText = MIXED
    stderr = OVERLAP
    entry = { before: 'old1111', after: 'new2222', tree: 'tree333' }
    expect(await stashStaged()).toEqual([['drop', 'stash@{0}']])
    expect(await ui.find({ text: SAID })).toBeDefined()

    // The first stash of all: there was no entry before.
    entry = { before: '', after: 'new2222', tree: 'tree333' }
    expect(await stashStaged()).toEqual([['drop', 'stash@{0}']])

    // Nothing new, or an entry that holds something else, is not the pane's to drop.
    entry = { before: 'old1111', after: 'old1111', tree: 'tree333' }
    expect(await stashStaged()).toEqual([])
    entry = { before: 'old1111', after: 'new2222', tree: 'tree999' }
    expect(await stashStaged()).toEqual([])

    // Any other failure keeps git's words.
    stderr = 'fatal: unable to write new index file'
    expect(await stashStaged()).toEqual([])
    expect(await ui.find({ text: 'fatal: unable to write new index file' })).toBeDefined()

    statusText = status('+0 -0', ['? notes/new file.md'])
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'more' })
    await ui.press({ key: 'stash-push' })
    await ui.press({ key: 'prompt-go' })
    expect(await ui.find({ text: 'Only new files changed: use Stash all changes.' })).toBeDefined()

    await ui.unmount()
  }
})

test('FR-STA-3 the Stashes section applies, pops, and drops only after confirming', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS, { stashes: STASHES }))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    expect(await ui.find({ text: 'wip login' })).toBeDefined()
    // Two lines: the message, then the ref and age.
    expect(await ui.find({ text: /stash@\{0\} · 2 hours ago/ })).toBeDefined()
    expect(await ui.find({ text: /on feature\/scm/ })).toBeUndefined()

    await ui.press({ key: 'stash-apply:0' })
    await ui.press({ key: 'stash-pop:0' })
    expect(ran(calls, 'stash')).toEqual([
      ['apply', 'stash@{0}'],
      ['pop', 'stash@{0}'],
    ])

    await ui.press({ key: 'stash-drop:0' })
    expect(await ui.find({ text: 'Drop stash@{0} “wip login”? This cannot be undone.' })).toBeDefined()
    await ui.press({ key: 'stash-cancel:0' })
    expect(ran(calls, 'stash').some(args => args[0] === 'drop')).toBe(false)

    await ui.press({ key: 'stash-drop:0' })
    await ui.press({ key: 'stash-confirm:0' })
    expect(ran(calls, 'stash').at(-1)).toEqual(['drop', 'stash@{0}'])

    await ui.unmount()
  }
})

test('FR-BOP-1 to 6 branch commands: create from a base, rename, merge, and delete with a second ask when unmerged', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  let isMerged = true
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'branch' && e.argv[2] === '-d' && !isMerged) {
      calls.push({ argv: e.argv })
      return fail("error: the branch 'main' is not fully merged.")
    }

    return fakeGit(calls, () => STATUS)(_$, e)
  })

  for (const surface of SURFACES) {
    calls.length = 0
    isMerged = true
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    await openBranchCommands(ui)
    await ui.press({ key: 'branch-create-from' })
    // The default branch (origin/HEAD → main) is the starting base.
    expect(faceOf(await ui.drawn(), 'prompt-choice').label).toBe(surface === 'desktop' ? 'Branch: main' : 'main ▾')
    await pickFrom(ui, 'prompt-choice', 'remote:origin/release/2.3')
    await ui.input({ key: 'prompt-text', text: 'bad name', kind: 'change' })
    await ui.press({ key: 'prompt-go' })
    expect(await ui.find({ text: '“bad name” is not a valid branch name.' })).toBeDefined()
    expect(ran(calls, 'switch')).toEqual([])

    await openBranchCommands(ui)
    await ui.press({ key: 'branch-create-from' })
    await pickFrom(ui, 'prompt-choice', 'remote:origin/release/2.3')
    await ui.input({ key: 'prompt-text', text: 'feature/x', kind: 'submit' })
    expect(ran(calls, 'switch')).toEqual([['-c', 'feature/x', 'origin/release/2.3']])

    await openBranchCommands(ui)
    await ui.press({ key: 'branch-rename' })
    expect((await ui.find({ key: 'prompt-text' }))?.props.value).toBe('feature/scm')
    await ui.input({ key: 'prompt-text', text: 'feature/scm-v2', kind: 'submit' })
    expect(ran(calls, 'branch')).toEqual([['-m', 'feature/scm-v2']])

    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'merge')).toEqual([['--no-edit', 'main']])

    await openBranchCommands(ui)
    await ui.press({ key: 'branch-delete' })
    await ui.press({ key: 'prompt-choice' })
    expect(listedBranches(await ui.drawn())).toEqual(['local:main'])
    await ui.press({ key: 'branch-pick:local:main' })
    isMerged = false
    await ui.press({ key: 'prompt-go' })
    expect(await ui.find({ text: /has commits no other branch holds/ })).toBeDefined()
    expect((await ui.find({ key: 'prompt-go' }))?.text).toBe('Delete anyway')
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'branch').slice(-2)).toEqual([
      ['-d', 'main'],
      ['-D', 'main'],
    ])

    await ui.unmount()
  }
})

test('FR-COM-5 amend and undo refuse a pushed commit and work on an unpushed one', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  let isPushed = true
  on('process.run', async (_$, e) => fakeGit(calls, () => STATUS, { isPushed })(_$, e))

  for (const surface of SURFACES) {
    calls.length = 0
    isPushed = true
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    await ui.press({ key: 'commit-menu' })
    await ui.press({ key: 'commit-amend' })
    expect(await ui.find({ text: /abc1234 is already pushed/ })).toBeDefined()
    expect(ran(calls, 'commit')).toEqual([])

    isPushed = false
    await ui.press({ key: 'refresh' })
    await ui.input({ key: 'message', text: 'fix(button): better focus', kind: 'change' })
    await ui.press({ key: 'commit-menu' })
    await ui.press({ key: 'commit-amend' })
    const amended = calls.find(call => call.argv[1] === 'commit')
    expect(amended?.argv).toEqual(['git', 'commit', '--amend', '-F', '-'])
    expect(amended?.stdin).toBe('fix(button): better focus\n')

    await ui.press({ key: 'commit-menu' })
    await ui.press({ key: 'commit-undo' })
    expect(ran(calls, 'reset')).toEqual([])
    await ui.press({ key: 'undo-confirm' })
    expect(ran(calls, 'reset')).toEqual([['--soft', 'HEAD~1']])
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('Add ga strings')

    await ui.unmount()
  }
})

test('FR-CHG-1 FR-CHG-2 FR-MSG-2 shows changes and commits a generated message', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  on('model.complete', async (_$, e) => {
    expect(e.prompt).toContain('Changes to describe (staged)')
    expect(e.prompt).toContain('feat(i18n): add Irish')

    return {
      value: {
        isAnswered: true as const,
        text: '```\nfix(button): keep focus ring on press\n\n- restore outline\n```',
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.press({ key: 'refresh' })
    // Ahead and behind: the state line, Sync with its counts, and what Sync will do.
    expect(await ui.find({ text: '● Diverged from' })).toBeDefined()
    expect(await ui.find({ text: 'origin/feature/scm' })).toBeDefined()
    expect((await ui.find({ key: 'sync' }))?.props.label).toBe(surface === 'desktop' ? 'Sync: pull 3, push 2' : '↻ Sync ↓3 ↑2')
    expect(await ui.find({ text: 'Sync pulls 3 commits, then pushes your 2.' })).toBeDefined()
    expect(await ui.find({ text: 'COMMIT MESSAGE' })).toBeDefined()
    // ✦ Generate sits on the COMMIT MESSAGE row, above the box.
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn.indexOf('"key":"generate"') > 0 && drawn.indexOf('"key":"generate"') < drawn.indexOf('"key":"message"')).toBe(true)
    expect((await ui.find({ key: 'message' }))?.props.placeholder).toBe('Describe your changes')
    expect((await ui.find({ key: 'message' }))?.props.rows).toBe(6)
    expect((await ui.find({ key: 'message' }))?.props.submitLabel).toBe('↵')
    expect((await ui.find({ key: 'commit' }))?.text).toBe('Commit 1 staged')
    expect((await ui.find({ key: 'commit' }))?.props.variant).toBe('primary')
    expect(await ui.find({ key: 'toggle:staged' })).toBeDefined()
    // An open section reads as a plain heading; pressing it collapses the section, and a chevron (▸) marks it closed.
    expect(faceOf(await ui.drawn(), 'toggle:changes')).toEqual({ label: 'CHANGES', icons: [] })
    await ui.press({ key: 'toggle:changes' })
    expect(faceOf(await ui.drawn(), 'toggle:changes')).toEqual(
      surface === 'desktop' ? { label: 'CHANGES, closed', icons: ['chevronRight'] } : { label: '▸ CHANGES', icons: [] },
    )
    expect(await ui.find({ key: 'stage:notes/new file.md' })).toBeUndefined()
    await ui.press({ key: 'toggle:changes' })
    expect(await ui.find({ key: 'unstage:src/Button.tsx' })).toBeDefined()
    expect(await ui.find({ key: 'stage:notes/new file.md' })).toBeDefined()
    // A row's and a section's actions are icons alone on a desktop, and bare glyphs on the terminal.
    for (const key of ['unstage:src/Button.tsx', 'discard:README.md', 'stage:notes/new file.md']) {
      expect(chromeOf(await ui.drawn(), key)).toBe(surface === 'desktop' ? 'live' : 'bare')
    }
    for (const key of ['unstage-all', 'discard-all', 'stage-all']) {
      expect(chromeOf(await ui.drawn(), key)).toBe(surface === 'desktop' ? 'live' : 'bare')
    }
    // A row leads with its status letter, then the name and its folder dimmed; tracked files end with line counts.
    expect((await ui.find({ key: 'changes:notes/new file.md' }))?.text).toMatch(/^U.*new file\.md.*notes/)
    expect((await ui.find({ key: 'staged:src/Button.tsx' }))?.text).toMatch(/^M.*Button\.tsx.*\+3.*−1$/)
    expect((await ui.find({ key: 'changes:README.md' }))?.text).toMatch(/\+12.*−4$/)
    // Incoming and outgoing commits: the subject, then hash, author and age.
    expect(await ui.find({ text: 'Update en strings' })).toBeDefined()
    expect(await ui.find({ text: /you · 12m ago/ })).toBeDefined()
    // The subject's length shows only once it passes 72.
    expect(await ui.find({ text: /\/72/ })).toBeUndefined()
    await ui.input({ key: 'message', text: 'x'.repeat(80), kind: 'change' })
    expect(await ui.find({ text: 'Subject 80/72' })).toBeDefined()

    await ui.press({ key: 'generate' })
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('fix(button): keep focus ring on press\n\n- restore outline')
    expect(await ui.find({ text: /\/72/ })).toBeUndefined()

    await ui.press({ key: 'commit' })
    const commit = calls.find(call => call.argv[1] === 'commit')
    expect(commit?.argv).toEqual(['git', 'commit', '-F', '-'])
    expect(commit?.stdin).toBe('fix(button): keep focus ring on press\n\n- restore outline\n')
    // Something was staged, so the pane must not stage the rest.
    expect(ran(calls, 'add')).toEqual([])
    expect(await ui.find({ text: /Committed abc1234/ })).toBeDefined()
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('')

    await ui.unmount()
  }
})

test('FR-PANE-1 FR-PANE-2 /sc-pane opens the pane on Source Control, /sc-pane-graph on Graph, /sc-pane-hooks on Git hooks and /sc-pane-prs on Pull requests', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const opened: string[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  on('ui.open', async (_$, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true as const } }
  })

  for (const [command, shownKey] of [
    ['sc-pane-graph', 'graph-refresh'],
    ['sc-pane-hooks', 'hooks-refresh'],
    ['sc-pane-prs', 'prs-refresh'],
    ['sc-pane', 'commit'],
  ] as const) {
    opened.length = 0
    await $.command.run({
      command,
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 80 },
    })
    expect(opened).toEqual(['sc-pane'])

    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await ui.find({ key: shownKey })).toBeDefined()
    await ui.unmount()
  }
})

test('FR-COM-2 refuses to commit without a message', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'commit' })

  expect(await ui.find({ text: /Write a message/ })).toBeDefined()
  expect(ran(calls, 'commit')).toEqual([])
  await ui.unmount()
})

test('FR-CHG-4 discards only after the question card is confirmed', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    await ui.press({ key: 'discard:README.md' })
    expect(ran(calls, 'restore')).toEqual([])
    expect(await ui.find({ text: 'Discard changes to README.md? This cannot be undone.' })).toBeDefined()
    await ui.press({ key: 'cancel:README.md' })
    expect(await ui.find({ key: 'confirm:README.md' })).toBeUndefined()

    await ui.press({ key: 'discard:README.md' })
    await ui.press({ key: 'confirm:README.md' })
    expect(ran(calls, 'restore')).toEqual([['--worktree', '--', 'README.md']])

    await ui.press({ key: 'discard:notes/new file.md' })
    expect((await ui.find({ key: 'confirm:notes/new file.md' }))?.text).toBe('Delete')
    await ui.press({ key: 'confirm:notes/new file.md' })
    expect(ran(calls, 'clean')).toEqual([['-f', '--', 'notes/new file.md']])

    await ui.press({ key: 'discard-all' })
    expect(await ui.find({ text: /1 untracked file will be deleted/ })).toBeDefined()
    await ui.press({ key: 'confirm-all' })
    expect(ran(calls, 'restore').at(-1)).toEqual(['--worktree', '--', '.'])
    expect(ran(calls, 'clean').at(-1)).toEqual(['-fd'])

    await ui.unmount()
  }
})

test('NFR-15 a desktop draws Lucide icons, in Buttons too; VS Code keeps glyphs in Buttons and the terminal everywhere', async ($, on) => {
  configFiles(on)
  on('process.run', fakeGit([], () => STATUS))
  // key: the icon a desktop draws, the words it reads out, and the label with its glyph everywhere else.
  const faces: Record<string, [icon: string, name: string, glyph: string]> = {
    refresh: ['rotateCw', 'Refresh', '↻'],
    more: ['ellipsis', 'More actions', '⋯'],
    fetch: ['arrowDownToLine', 'Fetch', '⤓'],
    'remote-menu': ['ellipsis', 'More sync actions', '⋯'],
    generate: ['sparkles', 'Generate', '✦ Generate'],
    'commit-menu': ['chevronDown', 'More commit options', '▾'],
    'unstage-all': ['minus', 'Unstage all', '−'],
    'discard-all': ['undo2', 'Discard all changes', '↺'],
    'stage-all': ['plus', 'Stage all', '+'],
    'unstage:src/Button.tsx': ['minus', 'Unstage', '−'],
    'discard:README.md': ['undo2', 'Discard', '↺'],
    // An untracked file is deleted, so its icon says so.
    'discard:notes/new file.md': ['trash2', 'Delete', '↺'],
    'stage:README.md': ['plus', 'Stage', '+'],
  }

  for (const surface of ['desktop', 'vscode', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    const drawn = await ui.drawn()

    for (const [key, [icon, name, glyph]] of Object.entries(faces)) {
      expect([key, faceOf(drawn, key)]).toEqual([
        key,
        surface === 'desktop' ? { label: name, icons: [icon] } : { label: glyph, icons: [] },
      ])
    }
    // Sync's counts have icons too.
    expect(faceOf(drawn, 'sync')).toEqual(
      surface === 'desktop'
        ? { label: 'Sync: pull 3, push 2', icons: ['refreshCw', 'arrowDown', 'arrowUp'] }
        : { label: '↻ Sync ↓3 ↑2', icons: [] },
    )
    // On their own, icons draw wherever there is SVG; each is a known Lucide icon and says what it means (OPEN-1).
    const alone = iconsIn(drawn).filter(icon => icon === 'gitBranch' || icon === 'arrowDown' || icon === 'arrowUp')
    expect(new Set(alone)).toEqual(new Set(surface === 'terminal' ? [] : ['gitBranch', 'arrowDown', 'arrowUp']))
    expect(iconsIn(drawn)).not.toContain(undefined)
    for (const glyph of [/^⎇$/, /^↓$/, /^↑$/]) expect((await ui.find({ text: glyph })) !== undefined).toBe(surface === 'terminal')
    expect(nodesOf(drawn).filter(node => node.type === 'Svg' && !node.props?.alt)).toEqual([])

    // The branch menu's Back is the one command with an icon, in its row on a desktop.
    await ui.press({ key: 'more' })
    await ui.press({ key: 'more-branch' })
    expect(faceOf(await ui.drawn(), 'more-back').label).toBe(surface === 'desktop' ? 'Back' : '‹ Back')
    const back = nodesOf(await ui.drawn()).find(node => node.props?.key === 'menu-line:more-back')
    expect(iconsIn(back)).toEqual(surface === 'desktop' ? ['arrowLeft'] : [])
    await ui.press({ key: 'more' })
    await ui.unmount()
  }
})

test('NFR-15 an icon-only button is white or dark with the theme, moves under the pointer, and stays still when it cannot act', async ($, on) => {
  configFiles(on)
  on('process.run', fakeGit([], () => STATUS))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })

  const partsOf = async (key: string) => {
    const box = nodesOf(await ui.drawn()).find(node => node.props?.key === `icon:${key}`)

    return (box?.children ?? []).map(child => {
      const layer = child as DrawnNode
      const source = nodesOf(layer).find(node => node.type === 'Svg')?.props?.source ?? ''

      return { display: layer.props?.display, hover: layer.hover, moves: source.includes('@keyframes'), isInked: source.includes(INK.onDark) && source.includes(INK.onLight) }
    })
  }
  // The still icon leaves the clipped Box as the moving one shows; the Button lies over both.
  const still = { display: undefined, hover: { top: 3, bottom: -3 }, moves: false, isInked: true }
  const moving = { display: 'none', hover: { display: 'flex' }, moves: true, isInked: true }
  const press = { display: undefined, hover: undefined, moves: false, isInked: false }
  for (const key of ['refresh', 'more', 'commit-menu', 'stage-all', 'stage:README.md']) {
    expect([key, await partsOf(key)]).toEqual([key, [still, moving, press]])
  }
  // Previous at the first file can't act: faded, with nothing under the pointer.
  await ui.press({ key: 'diff:staged:src/Button.tsx' })
  expect(await partsOf('diff-prev')).toEqual([{ ...still, hover: undefined }, press])
  expect(await partsOf('diff-next')).toEqual([still, moving, press])
  await ui.press({ key: 'diff-back' })
  await ui.unmount()

  // Every icon's motion rests for a person who asked for less, and names nothing outside the drawing.
  for (const { move } of Object.values(BUTTON_ICON)) {
    const source = liveSvg(ICON.plus, 16, { move })
    expect(source).toContain('@keyframes')
    expect(source).toContain('@media (prefers-reduced-motion:reduce){*{animation:none!important}}')
    expect(source).not.toMatch(/url\(|@import|\\/)
  }
})

test('NFR-15 Sync and Publish draw the native primary button, their icons turning with its fill', async ($, on) => {
  configFiles(on)
  const unpublished = ['# branch.oid 1111111111111111111111111111111111111111', '# branch.head feature/scm', ''].join('\0')
  let statusText = STATUS
  on('process.run', async (_$, e) => (e.argv[1] === 'remote' ? ok('origin\n') : fakeGit([], () => statusText)(_$, e)))

  for (const surface of ['desktop', 'vscode', 'terminal'] as const) {
    for (const [key, text, glyph, words, icons] of [
      ['sync', STATUS, '↻ Sync ↓3 ↑2', ['Sync', '3', '2'], 3],
      ['publish', unpublished, '↑ Publish', ['Publish'], 1],
    ] as const) {
      statusText = text
      const ui = await $.ui.mount({ ...PANE, surface })
      await ui.press({ key: 'refresh' })
      const button = nodesOf(await ui.drawn()).find(node => node.type === 'Button' && node.props?.key === key)
      expect([key, button?.props?.variant]).toEqual([key, 'primary'])
      if (surface === 'desktop') {
        const [fill, room] = nodesOf(button).filter(node => node.type === 'Box')
        expect([fill?.props?.height, fill?.props?.backgroundColor, fill?.hover]).toEqual([1.4, PRIMARY.ground, { borderColor: PRIMARY.shade }])
        expect(room?.hover).toEqual({ backgroundColor: PRIMARY.shade })
        const sources = nodesOf(button).filter(node => node.type === 'Svg').map(node => node.props?.source ?? '')
        expect(sources.map(source => source.includes(PRIMARY.ink.onDark) && source.includes(PRIMARY.ink.onLight))).toEqual(Array(icons).fill(true))
        const texts = nodesOf(button).filter(node => node.type === 'Text')
        expect(texts.map(node => [node.props?.color, node.children?.join('')])).toEqual(words.map(word => [PRIMARY.text, word]))
      } else expect(button?.props?.label).toBe(glyph)
      await ui.unmount()
    }
  }
})

test('NFR-16 on a desktop a row lights once, by the Button over it, and the current tab has the shape of a lit one', async ($, on) => {
  configFiles(on)
  on('process.run', fakeGit([], () => STATUS))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  const drawn = nodesOf(await ui.drawn())
  const boxOf = (key: string) => drawn.find(node => node.type === 'Box' && node.props?.key === key)

  const rows = drawn.filter(node => node.type === 'Box' && /^(staged|changes):/.test(node.props?.key ?? ''))
  expect(rows.length).toBeGreaterThan(1)
  const groups = rows.map(row => {
    // The row has no ground of its own, and its words are under the Button, not in it.
    expect(row.hover).toBeUndefined()
    const button = nodesOf(row).find(node => node.type === 'Button' && node.props?.key === `diff:${row.props?.key}`)
    expect(nodesOf(button).filter(node => node.type === 'Text')).toEqual([])
    // Its actions light the ground that stands in for the Button's while the pointer is on them.
    const lit = nodesOf(row).flatMap(node => (node.hover?.scope === undefined ? [] : [node.hover]))
    expect(lit.map(hover => hover.backgroundColor)).toEqual([TINT.hover, ROUNDED.borderColor])
    expect(new Set(lit.map(hover => hover.scope)).size).toBe(1)

    return String(lit[0]?.scope)
  })
  // One group a row: a shared one would light two rows.
  expect(new Set(groups).size).toBe(rows.length)
  expect(groups.every(group => group.length <= 64)).toBe(true)

  // The current tab and another are the same Box; only the current one has the ground, the colour of the app's light.
  const { backgroundColor, key: _current, ...current } = boxOf('tab-face:changes')?.props ?? {}
  const { key: _other, ...other } = boxOf('tab-face:graph')?.props ?? {}
  expect(backgroundColor).toBe(TINT.hover)
  expect(current).toEqual(other)
  expect(current).toMatchObject(ROUNDED)
  await ui.unmount()
})

test('NFR-16 FR-GR-5 FR-GR-7 on a desktop a commit row lights as one, and the open commit stands on one rounded ground', async ($, on) => {
  configFiles(on)
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'log' && e.argv.includes('--graph')) return ok(GRAPH)
    if (e.argv[1] === 'diff' && e.argv.includes('--name-status')) return ok('M\0src/a.ts\0')

    return fakeGit([], () => STATUS)(_$, e)
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-graph' })
    await ui.press({ key: 'graph-refresh' })
    const boxOf = async (key: string) => nodesOf(await ui.drawn()).find(node => node.type === 'Box' && node.props?.key === key)
    const buttonsIn = (tree: unknown) => nodesOf(tree).filter(node => node.type === 'Button')
    const isGround = (node: DrawnNode) => node.props?.backgroundColor === TINT.selected

    // One Button a row. On a desktop it holds no words: the lanes, labels, subject and age are drawn under it.
    const row = await boxOf('graph:ddd4444')
    expect(buttonsIn(row).map(node => node.props?.key)).toEqual(['commit:ddd4444'])
    expect(buttonsIn(row)[0]?.props?.label).toBe('Fix button')
    const words = nodesOf(row).filter(node => node.type === 'Text').map(node => (node.children ?? []).join(''))
    expect(words.includes('Fix button')).toBe(surface === 'desktop')
    expect(await boxOf('open:ddd4444')).toBeUndefined()

    // Open, the row and the panel share one ground, a layer drawn before them; the terminal has none.
    await ui.press({ key: 'commit:ddd4444' })
    const open = await boxOf('open:ddd4444')
    const keys = buttonsIn(open).map(node => node.props?.key)
    expect(keys).toContain('commit:ddd4444')
    expect(keys).toContain('graph-revert')
    const [first] = (open?.children ?? []) as DrawnNode[]
    expect(nodesOf(open).filter(isGround)).toHaveLength(surface === 'desktop' ? 1 : 0)
    if (surface === 'desktop') expect(first?.props).toMatchObject({ ...ROUNDED, position: 'absolute', backgroundColor: TINT.selected })

    await ui.press({ key: 'commit:ddd4444' })
    expect(await boxOf('open:ddd4444')).toBeUndefined()
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('NFR-16 FR-HARN-4 FR-HARN-5 a hook, plugin or server row lights as one, and opens with its second line in full', async ($, on) => {
  harnessEngine(on, { copied: [], copies: [], runs: [] })
  await openHarness($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-harness' })

    for (const [section, id, button, name, detail] of [
      ['hooks', 'hook:project:PreToolUse:0:0', 'harness-hook:project:PreToolUse:0:0', 'PreToolUse', /^\.\/guard\.sh$/],
      ['plugins', 'plugin:0', 'harness-plugin:0', undefined, / · /],
      ['servers', 'server:0', 'harness-server:0', undefined, / · /],
    ] as const) {
      await ui.press({ key: `toggle:harness-${section}` })
      if (section !== 'hooks') await ui.press({ key: `toggle:harness-${section}:user` })
      const boxOf = async (key: string) => nodesOf(await ui.drawn()).find(node => node.type === 'Box' && node.props?.key === `${key}:${id}`)
      const textsIn = (tree: unknown) => nodesOf(tree).filter(node => node.type === 'Text')
      const isDetail = (node: DrawnNode) => detail.test((node.children ?? []).join(''))

      const row = await boxOf('harness-row')
      const face = nodesOf(row).find(node => node.type === 'Button' && node.props?.key === button)
      expect(textsIn(row).filter(isDetail).map(node => node.props?.wrap)).toEqual(['truncate-end'])
      if (surface === 'desktop') {
        // One Button, two lines tall, over words it does not hold.
        const line = await boxOf('harness-line')
        expect(nodesOf(line).filter(node => node.type === 'Button')).toHaveLength(1)
        expect(textsIn(face)).toEqual([])
        expect(textsIn(line).some(isDetail)).toBe(true)
        expect(nodesOf(face).find(node => node.type === 'Box')?.props?.height).toBe(2)
        if (name) expect(face?.props?.label).toBe(name)
      } else {
        expect(textsIn(face).length).toBeGreaterThan(0)
      }

      await ui.press({ key: button })
      const open = await boxOf('harness-row')
      expect(textsIn(open).filter(isDetail).map(node => node.props?.wrap)).toEqual([undefined])
      if (surface === 'desktop') expect(open?.props).toMatchObject({ ...ROUNDED, backgroundColor: TINT.selected })
      await ui.press({ key: button })
      if (section !== 'hooks') await ui.press({ key: `toggle:harness-${section}:user` })
      await ui.press({ key: `toggle:harness-${section}` })
    }

    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('NFR-17 every tab spaces, heads and counts its parts one way, and a list row is as high as a button', async ($, on) => {
  configFiles(on)
  on('process.run', async (_$, e) => (e.argv[1] === 'log' && e.argv.includes('--graph') ? ok(GRAPH) : fakeGit([], () => STATUS)(_$, e)))
  const wordsOf = (node: DrawnNode) => (node.children ?? []).filter(child => typeof child === 'string').join('')
  const boxesOf = (tree: unknown) => nodesOf(tree).filter(node => node.type === 'Box')

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    const drawn = nodesOf(await ui.drawn())
    const title = drawn.find(node => node.type === 'Button' && node.props?.key === 'toggle:changes')
    const row = drawn.find(node => node.type === 'Box' && node.props?.key === 'changes:README.md')
    const press = nodesOf(row).find(node => node.type === 'Button' && node.props?.key === 'diff:changes:README.md')

    if (surface === 'desktop') {
      // One Button holds the title, a caption, and its count in a pill with round ends.
      const words = nodesOf(title).filter(node => node.type === 'Text')
      expect(words.map(node => [wordsOf(node), node.props?.size, node.props?.weight])).toEqual([
        ['CHANGES', 'caption', 'semibold'],
        ['2', 'caption', 'semibold'],
      ])
      expect(boxesOf(title).find(node => node.props?.backgroundColor === TINT.neutral)?.props).toMatchObject(ROUNDED)
      // A row of one line is as high as a button, and so is the Button over it.
      expect([row?.props?.height, boxesOf(press)[0]?.props?.height]).toEqual([BUTTON.height, BUTTON.height])
    } else {
      expect(title?.props?.label).toBe('CHANGES')
      expect(drawn.some(node => node.props?.backgroundColor === TINT.neutral)).toBe(false)
      expect(row?.props?.height).toBeUndefined()
    }

    // Every tab keeps its areas one step apart, and mono text is small outside the graph, whose lanes are mono.
    for (const next of ['tab-hooks', 'tab-graph', 'tab-changes']) {
      const shown = await ui.drawn()
      const gaps = boxesOf(shown).map(node => node.props?.gap)
      expect(gaps[0]).toBe('md')
      expect(gaps).not.toContain('lg')
      if (next !== 'tab-changes') {
        const mono = nodesOf(shown).filter(node => node.type === 'Text' && node.props?.mono)
        expect(mono.length).toBeGreaterThan(0)
        expect(mono.filter(node => node.props?.size !== 'caption').map(wordsOf)).toEqual([])
      }
      await ui.press({ key: next })
      if (next === 'tab-graph') await ui.press({ key: 'graph-refresh' })
    }
    await ui.unmount()
  }
})

test('BR-5 NFR-15 the longest lists a pane draws, every row with its icons, are accepted', async ($, on) => {
  configFiles(on)
  const many = Array.from({ length: 60 }, (_, i) => [
    `1 M. N... 100644 100644 100644 aaa bbb src/some/deep/folder/Staged${i}.tsx`,
    `? src/some/deep/folder/Untracked${i}.tsx`,
  ]).flat()
  on('process.run', fakeGit([], () => status('+2 -3', many)))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  expect(faceOf(await ui.drawn(), 'unstage:src/some/deep/folder/Staged49.tsx').icons).toEqual(['minus'])
  expect(faceOf(await ui.drawn(), 'discard:src/some/deep/folder/Untracked49.tsx').icons).toEqual(['trash2'])
  expect(await ui.find({ text: '…and 10 more' })).toBeDefined()
  await ui.unmount()
})

test('FR-REM-4 sync pulls first, then pushes what is still ahead', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  let pulled = false
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'pull') pulled = true

    return fakeGit(calls, () => status(pulled ? '+2 -0' : '+2 -3', []))(_$, e)
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  // A clean tree beside incoming and outgoing commits: the CHANGES heading and one row, no note.
  expect(await ui.find({ text: 'CHANGES' })).toBeDefined()
  expect(await ui.find({ text: 'Working tree clean' })).toBeDefined()
  expect(await ui.find({ text: 'Nothing to commit. Edits you make will show up here.' })).toBeUndefined()

  await ui.press({ key: 'sync' })
  const network = calls.map(call => call.argv[1]).filter(command => command === 'pull' || command === 'push')
  expect(network).toEqual(['pull', 'push'])
  expect(await ui.find({ text: 'Synced: pulled 3 commits, then pushed 2.' })).toBeDefined()
  // A result is a green tick and the message, with a ✕.
  expect(nodesOf(await ui.drawn()).filter(node => node.type === 'Svg' && node.props?.alt === 'Done')).toHaveLength(1)
  expect(chromeOf(await ui.drawn(), 'dismiss')).toBe('live')

  // Pull and Push on their own: ⋯ beside Sync, and the ⋯ menu.
  expect(await ui.find({ text: 'Sync pushes your 2 commits.' })).toBeDefined()
  await ui.press({ key: 'remote-menu' })
  expect(await ui.find({ key: 'remote-pull' })).toBeDefined()
  await ui.press({ key: 'remote-push' })
  expect(calls.filter(call => call.argv[1] === 'push')).toHaveLength(2)
  expect(await ui.find({ key: 'remote-pull' })).toBeUndefined()
  await ui.press({ key: 'more' })
  expect(await ui.find({ key: 'menu-pull' })).toBeDefined()
  await ui.press({ key: 'menu-push' })
  expect(calls.filter(call => call.argv[1] === 'push')).toHaveLength(3)

  // ✕ dismisses the result.
  await ui.press({ key: 'dismiss' })
  expect(await ui.find({ text: /^Pushed / })).toBeUndefined()
  await ui.unmount()
})

test('FR-REM-5 FR-BOP-6 a pull and a merge say what they brought in, not the last line git printed', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  let ab = '+0 -3'
  let count = '3'
  on('process.run', async (_$, e) => {
    const [, command] = e.argv
    if (command === 'pull' || command === 'merge') {
      calls.push({ argv: e.argv })
      return ok('Updating 03d7707..d0b5063\nFast-forward\n docs/print.md | 1 +\n create mode 100644 docs/print.md\n')
    }
    if (command === 'rev-list') {
      calls.push({ argv: e.argv })
      return count ? ok(`${count}\n`) : fail('fatal: bad revision')
    }

    return fakeGit(calls, () => status(ab, []))(_$, e)
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const says = async (key: string, found: string, text: string, sync = '+0 -3') => {
      ab = sync
      count = found
      calls.length = 0
      await ui.press({ key: 'refresh' })
      if (key === 'branch-merge') {
        await openBranchCommands(ui)
        await ui.press({ key })
        await ui.press({ key: 'prompt-go' })
      } else {
        await ui.press({ key: 'more' })
        await ui.press({ key })
      }
      expect(await ui.find({ text })).toBeDefined()
      expect(await ui.find({ text: /create mode/ })).toBeUndefined()
    }

    await says('menu-pull', '3', 'Pulled 3 commits.')
    expect(ran(calls, 'rev-list')).toEqual([['--count', 'abc1234..@{u}']])
    await says('menu-pull', '1', 'Pulled 1 commit.')
    await says('menu-pull', '0', 'Already up to date.')
    await says('menu-pull', '', 'Pulled.')
    await says('remote-pull-rebase', '3', 'Pulled 3 commits and rebased.', '+2 -3')
    // Nothing of your own, so nothing was rebased.
    await says('remote-pull-rebase', '3', 'Pulled 3 commits.')

    await says('branch-merge', '2', 'Merged main into feature/scm.')
    expect(ran(calls, 'rev-list')).toEqual([['--count', 'abc1234..main']])
    await says('branch-merge', '0', 'Already up to date.')
    await says('branch-merge', '', 'Merged main into feature/scm.')

    await ui.unmount()
  }
})

test('FR-REM-6 FR-MENU-3 with no branch checked out nothing is pushed, and nothing is committed to be pushed', async ($, on) => {
  configFiles(on, { ...HUSKY })
  const calls: Call[] = []
  const DETACHED = ['# branch.oid 1111111111111111111111111111111111111111', '# branch.head (detached)', ...CHANGED, ''].join('\0')
  on('process.run', fakeGit(calls, () => DETACHED, { hooksPath: '.husky/_' }))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    // A dimmed command says why and leaves the menu open.
    await ui.press({ key: 'more' })
    for (const key of ['menu-push', 'menu-push-no-hooks']) {
      expect([key, (await ui.find({ key }))?.props.dimColor]).toEqual([key, true])
      await ui.press({ key })
      expect(await ui.find({ text: 'No branch is checked out to push.' })).toBeDefined()
      await ui.press({ key: 'dismiss' })
    }

    await ui.input({ key: 'message', text: 'docs: add a note', kind: 'change' })
    await ui.press({ key: 'commit-menu' })
    await ui.press({ key: 'commit-push' })
    expect(await ui.find({ text: 'No branch is checked out to push.' })).toBeDefined()
    expect(ran(calls, 'commit')).toEqual([])
    expect(ran(calls, 'push')).toEqual([])
    expect(hookCalls(calls)).toEqual([])

    await ui.unmount()
  }
})

test('FR-CHG-5 FR-BR-4 a clean, synced tree shows the empty state, Fetch, Pull and Push, and dims commit', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => status('+0 -0', [])))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    expect(await ui.find({ text: 'Up to date with' })).toBeDefined()
    expect(await ui.find({ text: 'origin/feature/scm' })).toBeDefined()
    const isDesktop = surface === 'desktop'
    expect(faceOf(await ui.drawn(), 'pull')).toEqual(isDesktop ? { label: 'Pull 0', icons: ['arrowDown'] } : { label: '↓ Pull 0', icons: [] })
    expect(faceOf(await ui.drawn(), 'push')).toEqual(isDesktop ? { label: 'Push 0', icons: ['arrowUp'] } : { label: '↑ Push 0', icons: [] })
    expect((await ui.find({ key: 'pull' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ key: 'push' }))?.props.dimColor).toBe(true)
    // Secondary buttons are the desktop's grey button, the bare label on the terminal.
    expect(chromeOf(await ui.drawn(), 'refresh')).toBe(isDesktop ? 'live' : 'bare')
    expect(chromeOf(await ui.drawn(), 'fetch')).toBe('grey')
    expect(await ui.find({ key: 'sync' })).toBeUndefined()
    // Hotkeys draw as key caps on desktop, which the design keeps for Commit alone; the terminal keeps them all.
    expect((await ui.find({ key: 'fetch' }))?.props.hotkey).toBe(surface === 'desktop' ? undefined : 'f')
    expect((await ui.find({ key: 'refresh' }))?.props.hotkey).toBe(surface === 'desktop' ? undefined : 'r')
    expect((await ui.find({ key: 'commit' }))?.props.hotkey).toBe('c')
    // A clean tree reads no line counts.
    expect(calls.filter(call => call.argv.includes('--numstat'))).toEqual([])

    expect(await ui.find({ text: 'Working tree clean' })).toBeDefined()
    expect(await ui.find({ text: 'Nothing to commit. Edits you make will show up here.' })).toBeDefined()
    expect((await ui.find({ key: 'commit' }))?.text).toBe('Commit all')
    expect((await ui.find({ key: 'commit' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ key: 'commit' }))?.props.variant).toBe('primary')
    expect((await ui.find({ key: 'commit-menu' }))?.props.variant).toBeUndefined()

    await ui.press({ key: 'commit' })
    expect(await ui.find({ text: /Nothing to commit: the working tree is clean/ })).toBeDefined()
    expect(ran(calls, 'commit')).toEqual([])

    await ui.press({ key: 'pull' })
    expect(ran(calls, 'pull')).toEqual([[]])
    await ui.unmount()
  }
})

test('FR-BR-4 FR-REM-1 FR-READ-9 a branch with no upstream reads Not published, says where Publish pushes, and publishes', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'remote') return ok('origin\n')

    return fakeGit(calls, () => ['# branch.oid 1111111111111111111111111111111111111111', '# branch.head feature/scm', ''].join('\0'))(_$, e)
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ text: 'Not published' })).toBeDefined()
  expect((await ui.find({ key: 'publish' }))?.props.variant).toBe('primary')
  expect(await ui.find({ key: 'pull' })).toBeUndefined()
  expect(await ui.find({ key: 'fetch' })).toBeUndefined()
  expect(await ui.find({ text: 'Publish pushes feature/scm to origin and tracks it from now on.' })).toBeDefined()

  await ui.press({ key: 'publish' })
  expect(ran(calls, 'push')).toEqual([['-u', 'origin', 'HEAD']])
  await ui.unmount()
})

test('FR-COM-1 FR-COM-4 Enter in the message box commits, and the commit menu lists its four items and commits all', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // A body typed under the subject goes to git as typed.
    await ui.input({ key: 'message', text: 'fix: focus ring\n\n- keep outline', kind: 'submit' })
    const first = calls.find(call => call.argv[1] === 'commit')
    expect(first?.stdin).toBe('fix: focus ring\n\n- keep outline\n')
    expect(ran(calls, 'add')).toEqual([])

    // Commit all stages the unstaged files too, although something is staged.
    await ui.input({ key: 'message', text: 'chore: everything', kind: 'change' })
    await ui.press({ key: 'commit-menu' })
    expect((await ui.find({ key: 'commit-all' }))?.props.label).toBe('Commit all 3 changes')
    expect((await ui.find({ key: 'commit-push' }))?.props.label).toBe('Commit and push')
    expect(await ui.find({ key: 'commit-undo' })).toBeDefined()
    expect(await ui.find({ key: 'commit-staged' })).toBeUndefined()
    expect(await ui.find({ key: 'commit-sync' })).toBeUndefined()
    await ui.press({ key: 'commit-all' })
    expect(ran(calls, 'add')).toEqual([['-A']])
    expect(calls.filter(call => call.argv[1] === 'commit').at(-1)?.stdin).toBe('chore: everything\n')

    await ui.unmount()
  }
})

test('FR-CHG-7 the tree view groups changes by folder and stages a folder at once', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // List or tree is chosen in the ⋯ menu.
    await ui.press({ key: 'more' })
    expect((await ui.find({ key: 'view' }))?.props.label).toBe('View as tree')
    await ui.press({ key: 'view' })
    expect(await ui.find({ key: 'view' })).toBeUndefined()
    expect(await ui.find({ key: 'toggle:changes:dir:notes' })).toBeDefined()
    expect(await ui.find({ key: 'toggle:staged:dir:src' })).toBeDefined()
    expect((await ui.find({ key: 'stage-dir:notes' }))?.props.plain).toBe(true)
    await ui.press({ key: 'stage-dir:notes' })
    expect(ran(calls, 'add')).toEqual([['--', 'notes']])

    await ui.press({ key: 'toggle:changes:dir:notes' })
    expect(await ui.find({ key: 'stage:notes/new file.md' })).toBeUndefined()
    await ui.press({ key: 'toggle:changes:dir:notes' })
    expect(await ui.find({ key: 'stage:notes/new file.md' })).toBeDefined()

    // The view is session state: put the list back for the next surface.
    await ui.press({ key: 'more' })
    expect((await ui.find({ key: 'view' }))?.props.label).toBe('View as list')
    await ui.press({ key: 'view' })
    expect(await ui.find({ key: 'toggle:changes:dir:notes' })).toBeUndefined()
    await ui.unmount()
  }
})

// Picks a branch as a person does: the button that opens the list, then its row.
async function pickFrom(ui: Presser, button: string, value: string) {
  await ui.press({ key: button })
  await ui.press({ key: `branch-pick:${value}` })
}

// The branches the open list shows, top to bottom, by the key of the Button that picks each.
function listedBranches(tree: unknown): string[] {
  const keys = nodesOf(tree).map(node => node.props?.key ?? '')

  return keys.filter(key => key.startsWith('branch-pick:')).map(key => key.slice('branch-pick:'.length))
}

test('FR-BR-3 a search takes every word typed, and puts the name typed whole first, then the ones that start with it', () => {
  const all = [
    { value: 'detached', label: 'detached HEAD' },
    { value: 'local:feature/main-menu', label: 'feature/main-menu' },
    { value: 'local:maintenance', label: 'maintenance' },
    { value: 'local:main', label: 'main' },
    { value: 'remote:origin/feature/SBX-123-add-login', label: 'origin/feature/SBX-123-add-login', prefix: '+ ' },
    { value: 'remote:upstream/main', label: 'upstream/main' },
  ]
  const found = (text: string) => matchingBranches(all, text).map(option => option.value)

  expect(found('')).toEqual(all.map(option => option.value))
  expect(found('  ')).toHaveLength(6)
  expect(found('main')).toEqual(['local:main', 'remote:upstream/main', 'local:maintenance', 'local:feature/main-menu'])
  expect(found('sbx login')).toEqual(['remote:origin/feature/SBX-123-add-login'])
  // What the Graph puts before a name is not part of it.
  expect(found('+')).toEqual([])
  expect(found('detached')).toEqual([])

  const repo = (count: number) =>
    ({ branches: { local: ['main'], remote: Array.from({ length: count }, (_, i) => `origin/b${i}`) } }) as Parameters<typeof isBranchListCut>[0]
  expect([isBranchListCut(repo(3)), isBranchListCut(repo(1000))]).toEqual([false, true])
  // Delete offers local branches alone, and none of those were left out.
  expect(isBranchListCut(repo(1000), true)).toBe(false)
  expect(noMatchText(' x ', false)).toBe('No branch matches “x”.')
  expect(noMatchText('x', true)).toBe('No branch matches “x”. Only the 1000 most recent are searched.')
})

test('FR-BR-3 NFR-1 the branch list opens on its search field, filters as you type, and Enter picks the first match', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const focused: (string | undefined)[] = []
  const many = Array.from({ length: 90 }, (_, i) => `refs/remotes/origin/bugfix/TICKET-${100 + i}`)
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'for-each-ref') {
      calls.push({ argv: e.argv })
      return ok(['refs/heads/feature/scm', ...many, ''].join('\n'))
    }

    return fakeGit(calls, () => STATUS)(_$, e)
  })
  on('ui.focus', { plugin: '*' }, async (_$, e) => {
    focused.push(e.element)

    return {}
  })

  for (const surface of [...SURFACES, 'vscode'] as const) {
    calls.length = 0
    focused.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    expect(await ui.find({ key: 'branch-filter' })).toBeUndefined()

    // One press, nothing to scroll: the field is the list's first element and has the cursor.
    await ui.press({ key: 'branch' })
    const list = nodesOf(await ui.drawn()).find(node => node.props?.key === 'branch-list')
    expect(nodesOf(list)[1]?.props?.key).toBe('branch-filter')
    expect((await ui.find({ key: 'branch-filter' }))?.props.autoFocus).toBe(true)
    expect(focused).toEqual(['branch-filter'])
    expect(listedBranches(await ui.drawn())).toEqual([
      'local:feature/scm',
      ...Array.from({ length: 9 }, (_, i) => `remote:origin/bugfix/TICKET-${100 + i}`),
    ])

    // The rest is a press away, and typing starts again from the first rows.
    expect(faceOf(await ui.drawn(), 'branch-more').label).toBe('Show more (81)')
    await ui.press({ key: 'branch-more' })
    expect(listedBranches(await ui.drawn())).toHaveLength(30)
    await ui.input({ key: 'branch-filter', text: 'TICKET-1', kind: 'change' })
    expect(listedBranches(await ui.drawn())).toHaveLength(10)

    await ui.input({ key: 'branch-filter', text: 'ticket-18', kind: 'change' })
    expect(listedBranches(await ui.drawn())).toEqual(Array.from({ length: 10 }, (_, i) => `remote:origin/bugfix/TICKET-${180 + i}`))
    expect(await ui.find({ key: 'branch-more' })).toBeUndefined()
    expect(await ui.find({ text: /^↵$/ })).toBeDefined()

    await ui.input({ key: 'branch-filter', text: 'nothing like it', kind: 'change' })
    expect(await ui.find({ text: 'No branch matches “nothing like it”.' })).toBeDefined()
    // Enter with no match, or with nothing typed, picks nothing.
    await ui.input({ key: 'branch-filter', text: 'nothing like it', kind: 'submit' })
    await ui.input({ key: 'branch-filter', text: '', kind: 'submit' })
    expect(ran(calls, 'switch')).toEqual([])

    await ui.input({ key: 'branch-filter', text: 'TICKET-185', kind: 'submit' })
    expect(ran(calls, 'switch')).toEqual([['--track', 'origin/bugfix/TICKET-185']])
    expect(await ui.find({ key: 'branch-list' })).toBeUndefined()

    await ui.unmount()
  }
})

test('FR-BR-1 FR-BR-2 lists local and remote branches and switches between them', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    expect(faceOf(await ui.drawn(), 'branch')).toEqual(
      surface === 'desktop' ? { label: 'Branch: feature/scm', icons: ['chevronDown'] } : { label: 'feature/scm ▾', icons: [] },
    )
    await ui.press({ key: 'branch' })
    // origin/main and origin/feature/scm have local branches, so only origin/release/2.3 is listed as remote.
    expect(listedBranches(await ui.drawn())).toEqual(['local:feature/scm', 'local:main', 'remote:origin/release/2.3'])

    // The one checked out has the tick, and picking it only closes the list.
    if (surface === 'desktop') expect(faceOf(await ui.drawn(), 'branch-pick:local:feature/scm').label).toBe('feature/scm, checked out')
    else expect(await ui.find({ text: /^✓$/ })).toBeDefined()
    await ui.press({ key: 'branch-pick:local:feature/scm' })
    expect(ran(calls, 'switch')).toEqual([])
    expect(await ui.find({ key: 'branch-list' })).toBeUndefined()

    await ui.press({ key: 'branch' })
    await ui.press({ key: 'branch-pick:local:main' })
    await ui.press({ key: 'branch' })
    await ui.press({ key: 'branch-pick:remote:origin/release/2.3' })
    expect(ran(calls, 'switch')).toEqual([['main'], ['--track', 'origin/release/2.3']])
    expect(await ui.find({ text: /Created release\/2\.3 tracking origin\/release\/2\.3/ })).toBeDefined()

    await ui.unmount()
  }
})

test('FR-BR-3 NFR-16 the branch list floats on a desktop, lights a row at a time, and is the only menu open', async ($, on) => {
  configFiles(on)
  on('process.run', fakeGit([], () => STATUS))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    const isListOpen = async () => (await ui.find({ key: 'branch-list' })) !== undefined

    // Its button opens and closes it.
    await ui.press({ key: 'branch' })
    expect(await isListOpen()).toBe(true)
    const list = (await ui.find({ key: 'branch-list' }))?.props
    expect(list?.position).toBe(surface === 'desktop' ? 'absolute' : undefined)
    // A ground that turns with the theme, so the list reads on both.
    expect(list?.backgroundColor).toBe(surface === 'desktop' ? 'inverseText' : undefined)
    if (surface === 'desktop') {
      // Painted over the rest, so it comes last.
      const keys = nodesOf(await ui.drawn()).map(node => node.props?.key ?? '')
      expect(keys.indexOf('branch-list')).toBeGreaterThan(keys.indexOf('message'))
      // The app cuts the pane where its flow ends, so the tab keeps room for the list: three rows here.
      expect(Number((await ui.find({ key: 'content' }))?.props.minHeight).toFixed(1)).toBe('10.2')
      // A row's words are under its Button, not in it, so the app's light is the row's only one.
      const button = nodesOf(await ui.drawn()).find(node => node.type === 'Button' && node.props?.key === 'branch-pick:local:main')
      expect(button?.props?.label).toBe('main')
      expect(nodesOf(button).filter(node => node.type === 'Text')).toEqual([])
    }
    await ui.press({ key: 'branch' })
    expect(await isListOpen()).toBe(false)
    expect((await ui.find({ key: 'content' }))?.props.minHeight).toBeUndefined()

    // Another menu, a question or an action puts it away, and it puts away the ⋯ menu.
    for (const key of ['more', 'commit-menu', 'remote-menu', 'discard-all', 'fetch']) {
      await ui.press({ key: 'branch' })
      expect([key, await isListOpen()]).toEqual([key, true])
      expect(await ui.find({ key: 'more-branch' })).toBeUndefined()
      await ui.press({ key })
      expect([key, await isListOpen()]).toEqual([key, false])
    }
    await ui.unmount()
  }
})

test('FR-MENU-1 FR-COM-4 FR-REM-3 NFR-16 every dropdown floats under its button in one frame, painted over the rest', async ($, on) => {
  configFiles(on)
  let text = STATUS
  on('process.run', async (_$, e) => fakeGit([], () => text)(_$, e))
  // The button, a command of its menu, the Box it is the last child of, and where it starts in that Box.
  const menus = [
    { button: 'commit-menu', command: 'commit-amend', within: 'below-commit', top: -0.6 },
    { button: 'remote-menu', command: 'remote-pull', within: 'below-remote', top: -0.2 },
    { button: 'more', command: 'menu-fetch', within: 'content', top: 0 },
    { button: 'branch', command: 'branch-pick:local:main', within: 'content', top: 1.6 },
  ]
  const frameOf = ({ borderStyle, borderColor, backgroundColor, paddingX, paddingY }: Record<string, unknown>) => [
    borderStyle,
    borderColor,
    backgroundColor,
    paddingX,
    paddingY,
  ]

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    text = STATUS
    await ui.press({ key: 'refresh' })
    const keysOf = async () => nodesOf(await ui.drawn()).map(node => node.props?.key ?? '')
    const closed = await keysOf()

    for (const { button, command, within, top } of menus) {
      await ui.press({ key: button })
      const id = button === 'branch' ? 'branch-list' : 'floating-menu'
      const drawn = nodesOf(await ui.drawn())
      if (surface === 'desktop') {
        const card = (await ui.find({ key: id }))?.props ?? {}
        expect([button, card.position, card.top]).toEqual([button, 'absolute', top])
        expect(frameOf(card)).toEqual(['round', 'promptBorder', 'inverseText', 'xs', 'xs'])
        // The app paints what floats over what comes before it alone, so nothing of the Box it is in comes after it.
        const last = drawn.find(node => node.props?.key === within)?.children?.at(-1) as DrawnNode
        expect([button, last.props?.key]).toEqual([button, id])
        // It pushes nothing down: the rest is drawn as it was.
        const mine = new Set(nodesOf(last))
        expect(drawn.filter(node => !mine.has(node)).map(node => node.props?.key ?? '')).toEqual(closed)
        // Each command is a row, its words under its Button.
        const row = drawn.find(node => node.type === 'Button' && node.props?.key === command)
        expect(nodesOf(row).filter(node => node.type === 'Text')).toEqual([])
      } else {
        expect(await ui.find({ key: 'floating-menu' })).toBeUndefined()
        expect(drawn.some(node => (node.props as Record<string, unknown> | undefined)?.position === 'absolute')).toBe(false)
      }
      await ui.press({ key: button })
    }

    // In the flow, a menu stands right under the row of its button.
    if (surface === 'terminal') {
      await ui.press({ key: 'commit-menu' })
      const keys = (await keysOf()).filter(key => key !== '')
      expect(keys.indexOf('commit-all')).toBe(keys.indexOf('commit-menu') + 1)
      await ui.press({ key: 'remote-menu' })
      const beside = await keysOf()
      expect(beside.indexOf('remote-pull')).toBeGreaterThan(beside.indexOf('remote-menu'))
      expect(beside.indexOf('remote-pull')).toBeLessThan(beside.indexOf('message'))
      await ui.press({ key: 'remote-menu' })
    }

    // A clean tree is short, and the app cuts a pane where its flow ends: there is room for the four commands.
    text = status('+0 -0', [])
    await ui.press({ key: 'refresh' })
    const room = async (key: string) => Number((await ui.find({ key }))?.props.minHeight).toFixed(1)
    expect(await room('below-commit')).toBe('NaN')
    await ui.press({ key: 'commit-menu' })
    expect(await room('below-commit')).toBe(surface === 'desktop' ? '5.8' : 'NaN')
    // Those that can't run are dimmed, and say why when pressed.
    expect((await ui.find({ key: 'commit-push' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'commit-push' })
    expect(await ui.find({ text: /Nothing to commit|nothing to commit/ })).toBeDefined()
    // Fourteen commands and three rules.
    await ui.press({ key: 'more' })
    expect(await room('content')).toBe(surface === 'desktop' ? '24.6' : 'NaN')
    await ui.press({ key: 'more' })
    await ui.unmount()
  }
})

test('FR-BR-3 FR-BOP-2 FR-BOP-5 FR-BOP-6 FR-BOP-7 a form finds any branch by search, and acts only on the one in view', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const focused: (string | undefined)[] = []
  const numbered = (ref: string) => Array.from({ length: 80 }, (_, i) => `${ref}/old-${i}`)
  on('process.run', async (_$, e) =>
    e.argv[1] === 'for-each-ref'
      ? ok(['refs/heads/feature/scm', 'refs/heads/main', ...numbered('refs/heads'), ...numbered('refs/remotes/origin/far'), ''].join('\n'))
      : fakeGit(calls, () => STATUS)(_$, e),
  )
  on('ui.focus', { plugin: '*' }, async (_$, e) => {
    focused.push(e.element)

    return {}
  })

  for (const surface of [...SURFACES, 'vscode'] as const) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    const shows = async (key: string) => (await ui.find({ key })) !== undefined

    // The list opens in the form, in the flow. While it is open there is no way to run the form on the branch picked before.
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-delete' })
    expect(await shows('prompt-go')).toBe(true)
    focused.length = 0
    await ui.press({ key: 'prompt-choice' })
    expect(focused).toEqual(['branch-filter'])
    expect((await ui.find({ key: 'branch-list' }))?.props.position).toBeUndefined()
    expect([await shows('prompt-go'), await shows('prompt-cancel')]).toEqual([false, true])
    // Delete offers local branches, but not the one checked out.
    expect(faceOf(await ui.drawn(), 'branch-more').label).toBe('Show more (71)')
    await ui.input({ key: 'branch-filter', text: 'far', kind: 'change' })
    expect(listedBranches(await ui.drawn())).toEqual([])
    await ui.input({ key: 'branch-filter', text: 'scm', kind: 'change' })
    expect(listedBranches(await ui.drawn())).toEqual([])
    await ui.input({ key: 'branch-filter', text: 'old-79', kind: 'submit' })
    expect([await shows('branch-list'), await shows('prompt-go')]).toEqual([false, true])
    expect(ran(calls, 'branch')).toEqual([])
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'branch')).toEqual([['-d', 'old-79']])

    // Merge offers remote ones too, and says which it will merge.
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    await ui.press({ key: 'prompt-choice' })
    await ui.input({ key: 'branch-filter', text: 'far 79', kind: 'submit' })
    expect(await ui.find({ text: /^Merges origin\/far\/old-79 into feature\/scm\./ })).toBeDefined()
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'merge')).toEqual([['--no-edit', 'origin/far/old-79']])

    // New branch from… keeps the name typed and goes on to it once the base is picked.
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-create-from' })
    await ui.input({ key: 'prompt-text', text: 'feature/x', kind: 'change' })
    await ui.press({ key: 'prompt-choice' })
    expect(await shows('prompt-text')).toBe(false)
    focused.length = 0
    await ui.input({ key: 'branch-filter', text: 'old-78', kind: 'submit' })
    expect(focused).toEqual(['prompt-text'])
    expect((await ui.find({ key: 'prompt-text' }))?.props.value).toBe('feature/x')
    await ui.press({ key: 'prompt-go' })
    expect(ran(calls, 'switch')).toEqual([['-c', 'feature/x', 'old-78']])

    // Cancel closes the list with the form, so the next form starts closed; the branch button's list puts the form away.
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    await ui.press({ key: 'prompt-choice' })
    await ui.press({ key: 'prompt-cancel' })
    expect([await shows('prompt-cancel'), await shows('branch-list')]).toEqual([false, false])
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    expect(await shows('branch-list')).toBe(false)
    await ui.press({ key: 'prompt-choice' })
    await ui.press({ key: 'branch' })
    expect([await shows('prompt-cancel'), await shows('branch-list')]).toEqual([false, true])
    await ui.press({ key: 'branch' })
    await ui.unmount()
  }
})

test('FR-GR-1 FR-BR-3 the Graph scope is searched the same way, and reads the history once for a pick', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  const many = Array.from({ length: 90 }, (_, i) => `refs/remotes/origin/bugfix/TICKET-${100 + i}`)
  on('process.run', async (_$, e) => {
    if (e.argv[1] === 'for-each-ref') return ok(['refs/heads/feature/scm', 'refs/heads/main', ...many, ''].join('\n'))
    if (e.argv[1] !== 'log' || !e.argv.includes('--graph')) return fakeGit(calls, () => STATUS)(_$, e)
    calls.push({ argv: e.argv })

    return ok(GRAPH)
  })
  const logs = () => calls.filter(call => call.argv.includes('--graph')).map(call => call.argv.slice(call.argv.indexOf('-n') + 2))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-graph' })
    await ui.press({ key: 'graph-refresh' })
    const scope = async () => faceOf(await ui.drawn(), 'graph-scope').label
    const isListOpen = async () => (await ui.find({ key: 'branch-list' })) !== undefined
    const named = (text: string) => (surface === 'desktop' ? `Show: ${text}` : `${text} ▾`)
    expect(await scope()).toBe(named('Current, upstream & default'))

    // The two fixed scopes come first, then the branches, each marked as one to add.
    await ui.press({ key: 'graph-scope' })
    expect(listedBranches(await ui.drawn()).slice(0, 4)).toEqual(['auto', 'all', 'local:feature/scm', 'local:main'])
    expect(await ui.find({ text: '+ main' })).toBeDefined()
    const list = (await ui.find({ key: 'branch-list' }))?.props
    expect(list?.position).toBe(surface === 'desktop' ? 'absolute' : undefined)
    // A short history keeps room for the ten rows; what floats is painted last.
    expect(Number((await ui.find({ key: 'content' }))?.props.minHeight).toFixed(1)).toBe(surface === 'desktop' ? '20.0' : 'NaN')
    const keys = nodesOf(await ui.drawn()).map(node => node.props?.key ?? '')
    expect(keys.indexOf('branch-list') > keys.indexOf('commit:ddd4444')).toBe(surface === 'desktop')

    // Past the 62 a Select could hold.
    calls.length = 0
    await ui.input({ key: 'branch-filter', text: 'ticket-189', kind: 'submit' })
    expect(await scope()).toBe(named('+ origin/bugfix/TICKET-189'))
    expect(await isListOpen()).toBe(false)
    expect(logs()).toEqual([['HEAD', 'origin/feature/scm', 'main', 'origin/bugfix/TICKET-189', '--']])

    // Picking the scope that shows only closes the list; opening a commit closes it too.
    await ui.press({ key: 'graph-scope' })
    await ui.input({ key: 'branch-filter', text: 'ticket-189', kind: 'submit' })
    expect([await isListOpen(), logs().length]).toEqual([false, 1])
    await ui.press({ key: 'graph-scope' })
    await ui.press({ key: 'commit:ddd4444' })
    expect(await isListOpen()).toBe(false)
    await ui.press({ key: 'commit:ddd4444' })

    // It is the Graph's own: the Source Control tab shows none.
    await ui.press({ key: 'graph-scope' })
    await ui.press({ key: 'tab-changes' })
    expect(await isListOpen()).toBe(false)
    await ui.press({ key: 'tab-graph' })
    await ui.press({ key: 'graph-refresh' })
    await pickFrom(ui, 'graph-scope', 'auto')
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('BR-5 NFR-1 thousands of branches with long names are accepted, and mobile shows the branch alone', async ($, on) => {
  configFiles(on)
  const long = 'x'.repeat(120)
  const refs = Array.from({ length: 1500 }, (_, i) => [`refs/heads/feature/${i}-${long}`, `refs/remotes/origin/bugfix/${i}-${long}`]).flat()
  on('process.run', async (_$, e) =>
    e.argv[1] === 'for-each-ref' ? ok(['refs/heads/feature/scm', ...refs, ''].join('\n')) : fakeGit([], () => STATUS)(_$, e),
  )

  for (const surface of ['desktop', 'terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'branch' })
    for (let press = 0; press < 6; press++) await ui.press({ key: 'branch-more' })
    expect(listedBranches(await ui.drawn())).toHaveLength(130)
    // Of 1,500 of each kind, the 1,000 most recent are kept.
    await ui.input({ key: 'branch-filter', text: 'bugfix/999-', kind: 'change' })
    expect(listedBranches(await ui.drawn())).toHaveLength(1)
    await ui.input({ key: 'branch-filter', text: 'bugfix/1000-', kind: 'change' })
    expect(await ui.find({ text: /Only the 1000 most recent are searched\.$/ })).toBeDefined()
    await ui.press({ key: 'branch' })
    // In a form and on the Graph too.
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    await ui.press({ key: 'prompt-choice' })
    await ui.press({ key: 'branch-more' })
    expect(listedBranches(await ui.drawn())).toHaveLength(30)
    await ui.press({ key: 'prompt-cancel' })
    await ui.press({ key: 'tab-graph' })
    await ui.press({ key: 'graph-scope' })
    await ui.press({ key: 'branch-more' })
    expect(listedBranches(await ui.drawn())).toHaveLength(30)
    await ui.press({ key: 'graph-scope' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
  expect(await ui.find({ key: 'branch' })).toBeUndefined()
  expect(await ui.find({ text: 'feature/scm' })).toBeDefined()
  await ui.unmount()
})

test('FR-CFG-1 parseConfig keeps the settings that pass and reports the rest', () => {
  expect(parseConfig('{ "generate": ').problems[0]).toMatch(/^is not valid JSON/)
  expect(parseConfig('[]').problems).toEqual(['must hold a JSON object'])

  const parsed = parseConfig(
    JSON.stringify({
      $schema: 'https://example.com/schema.json',
      generate: { model: 'sonnet', effort: 'huge', exclude: 'dist' },
      message: {
        preset: 'conventional',
        subject: '{type}: {summery}',
        body: ['{details}', '{author}'],
        types: [],
        ticket: { fromBranch: '[' },
        subjectMaxLength: 100,
      },
      pane: { view: 'tree' },
      colour: 'blue',
    }),
  )
  expect(parsed.layer).toEqual({ generate: { model: 'sonnet' }, message: { preset: 'conventional', subjectMaxLength: 100 } })
  expect(parsed.problems).toEqual([
    'generate.effort must be one of low, medium, high, xhigh, max',
    'generate.exclude must be a list of text',
    'message.subject must hold {summary}',
    'message.body uses {author}, which is not a placeholder',
    'message.types must list at least one value',
    'message.ticket.fromBranch is not a valid regular expression',
    'pane is not supported in this version yet',
    'colour is not a setting',
  ])
  expect(parseConfig('{ "message": { "subject": "{summary} {details}" } }').problems).toEqual([
    'message.subject cannot use {details}: put it in message.body',
  ])
})

test('FR-CFG-2 settings apply in order: defaults, /config, your file, then the repository file', () => {
  const options = { model: 'haiku', includeBody: true }
  expect(resolveSettings(options, [])).toEqual(DEFAULT_SETTINGS)
  expect(resolveSettings({ model: 'opus', includeBody: false }, [])).toMatchObject({ model: 'opus', body: false })

  const user = parseConfig(JSON.stringify({ generate: { model: 'sonnet', exclude: ['a'] }, message: { scopes: ['ui'] } })).layer
  const repo = parseConfig(JSON.stringify({ generate: { exclude: ['b'] }, message: { preset: 'jira', body: false } })).layer
  const settings = resolveSettings(options, [user, repo])
  // Sections merge key by key, so your model stays; a list replaces the earlier one whole.
  expect(settings.model).toBe('sonnet')
  expect(settings.exclude).toEqual(['b'])
  expect(settings.scopes).toEqual(['ui'])
  // The preset fills what the files leave unset; a key the file sets wins over it.
  expect(settings.subject).toBe('{ticket} {summary}')
  expect(settings.ticketPattern).toBe('[A-Z][A-Z0-9]+-\\d+')
  expect(settings.body).toBe(false)
  expect(resolveSettings(options, [parseConfig('{ "message": { "preset": "conventional", "types": ["feat"] } }').layer]).types).toEqual([
    'feat',
  ])
})

test('FR-CFG-3 templates drop empty placeholders with their brackets and lines', () => {
  const parts = { type: 'fix', scope: '', summary: 'handle an empty stash list', details: '', ticket: '', branch: 'main' }
  expect(fillSubject('{type}({scope}): {summary}', parts)).toBe('fix: handle an empty stash list')
  expect(fillSubject('{type}({scope}): {summary}', { ...parts, scope: 'git' })).toBe('fix(git): handle an empty stash list')
  expect(fillSubject('[{ticket}] {summary}', parts)).toBe('handle an empty stash list')
  expect(fillSubject('[{ticket}] {summary}', { ...parts, ticket: 'SC-1' })).toBe('[SC-1] handle an empty stash list')
  expect(fillSubject('{ticket} {summary}', { ...parts, summary: 'two\nlines' })).toBe('two lines')

  expect(fillBody(['{details}', '', 'Refs: {ticket}'], parts)).toBe('')
  expect(fillBody(['{details}', '', '', 'Refs: {ticket}'], { ...parts, details: '- one\n- two\n', ticket: 'SC-1' })).toBe(
    '- one\n- two\n\nRefs: SC-1',
  )
  expect(fillBody(['On {branch}.', '{details}'], parts)).toBe('On main.')

  expect(ticketFrom('feature/SC-142-tree-view', '[A-Z][A-Z0-9]+-\\d+')).toBe('SC-142')
  expect(ticketFrom('feature/tree-view', '[A-Z][A-Z0-9]+-\\d+')).toBe('')
  expect(ticketFrom('feature/tree', '^feature/([a-z]+)$')).toBe('tree')

  expect(modelPartsOf('{ticket} {summary}', ['{details}'])).toEqual(['summary', 'details'])
  expect(modelPartsOf('{type}({scope}): {summary}', false)).toEqual(['type', 'scope', 'summary'])
  expect(parseParts('Here it is: {"summary": "add x", "details": ""}', ['summary', 'details'])).toEqual({
    summary: 'add x',
    details: '',
  })
  expect(parseParts('{"summary": 1}', ['summary'])).toBeNull()
  expect(parseParts('add x', ['summary'])).toBeNull()
})

test('FR-CFG-4 exclude patterns follow .gitignore rules for git and for untracked files', () => {
  expect(excludePathspecs(['package-lock.json', 'dist/**', 'build/', '/root.txt', '', '# note'])).toEqual([
    ':(exclude,glob)**/package-lock.json',
    ':(exclude,glob)**/package-lock.json/**',
    ':(exclude,glob)dist/**',
    ':(exclude,glob)**/build/**',
    ':(exclude,glob)root.txt',
    ':(exclude,glob)root.txt/**',
  ])

  const patterns = ['package-lock.json', 'dist/**', '*.min.js', 'build/', 'gen', 'docs/*.md']
  const cases: [string, boolean][] = [
    ['package-lock.json', true],
    ['web/package-lock.json', true],
    ['dist/a.js', true],
    ['app/dist/a.js', false],
    ['web/y.min.js', true],
    ['build/out.js', true],
    ['build', false],
    ['src/gen/a.ts', true],
    ['src/generated.ts', false],
    ['docs/intro.md', true],
    ['docs/deep/intro.md', false],
    ['src/app.ts', false],
  ]
  for (const [path, isLeftOut] of cases) expect([path, isExcluded(path, patterns)]).toEqual([path, isLeftOut])
})

test("FR-MSG-6 FR-CFG-2 Generate fills the repository's template from the model's parts", async ($, on) => {
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => status('+2 -3', CHANGED, 'feature/SC-142-tree-view')))
  configFiles(on, {
    [USER_FILE]: JSON.stringify({ generate: { model: 'sonnet', effort: 'medium' } }),
    [REPO_FILE]: JSON.stringify({
      generate: { exclude: ['src/'], instructions: 'Write in UK English.' },
      message: {
        preset: 'conventional',
        scopes: ['ui', 'git'],
        body: ['{details}', '', 'Refs: {ticket}'],
        subjectMaxLength: 60,
        ticket: { fromBranch: '[A-Z][A-Z0-9]+-\\d+' },
      },
    }),
  })
  const asked: { model: string; effort?: string; system?: string; prompt: string; schema?: Record<string, unknown> }[] = []
  on('model.complete', async (_$, e) => {
    asked.push(e)

    return answer(
      JSON.stringify({ type: 'feat', scope: 'ui', summary: 'show changes as a folder tree', details: 'Group changed files by folder.' }),
    )
  })

  for (const surface of SURFACES) {
    calls.length = 0
    asked.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'generate' })

    expect((await ui.find({ key: 'message' }))?.props.value).toBe(
      'feat(ui): show changes as a folder tree\n\nGroup changed files by folder.\n\nRefs: SC-142',
    )
    const request = asked[0]
    // Your file's model and effort, the repository's instructions; the answer held to the template's parts.
    expect(request?.model).toBe('sonnet')
    expect(request?.effort).toBe('medium')
    expect(request?.system).toContain('Write in UK English.')
    // 60 minus `refactor(git): `, the longest type and scope the subject can take.
    expect(request?.system).toContain('at most 45 characters')
    expect(request?.schema?.required).toEqual(['type', 'scope', 'summary', 'details'])
    const properties = request?.schema?.properties as Record<string, { enum?: string[] }>
    expect(properties.type?.enum).toContain('refactor')
    expect(properties.scope?.enum).toEqual(['ui', 'git', ''])
    // The excluded folder's file is named but its content stays out of the diff.
    expect(request?.prompt).toContain('Content left out on purpose (named here only):\nsrc/Button.tsx')
    const diff = calls.find(call => call.argv[1] === 'diff' && call.argv.includes('-U3'))
    expect(diff?.argv.slice(-3)).toEqual(['--', '.', ':(exclude,glob)**/src/**'])
    expect(await ui.find({ text: /Message written from the staged changes/ })).toBeDefined()

    // The subject warning follows message.subjectMaxLength.
    await ui.input({ key: 'message', text: 'x'.repeat(61), kind: 'change' })
    expect(await ui.find({ text: 'Subject 61/60' })).toBeDefined()

    await ui.unmount()
  }
})

test('FR-MSG-7 Generate refuses an answer outside the allowed types or not in the expected shape', async ($, on) => {
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  configFiles(on, { [REPO_FILE]: '{ "message": { "preset": "conventional" } }' })
  const replies = [
    JSON.stringify({ type: 'feature', scope: '', summary: 'add x', details: '' }),
    'feat: add x',
    JSON.stringify({ type: 'fix', scope: '', summary: 'keep focus ring on press', details: '' }),
  ]
  let next = 0
  on('model.complete', async () => answer(replies[next++ % replies.length] ?? ''))

  for (const surface of SURFACES) {
    next = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.input({ key: 'message', text: '', kind: 'change' })

    await ui.press({ key: 'generate' })
    expect(await ui.find({ text: /chose the type "feature", which is not in message.types/ })).toBeDefined()
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('')
    await ui.press({ key: 'generate' })
    expect(await ui.find({ text: /did not answer in the expected shape/ })).toBeDefined()
    // No scope: the brackets go with it, and the default body has nothing to hold.
    await ui.press({ key: 'generate' })
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('fix: keep focus ring on press')

    await ui.unmount()
  }
})

test('FR-CFG-5 a broken file is reported once and Generate works as it does without one', async ($, on) => {
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  configFiles(on, { [REPO_FILE]: '{ "message": ' })
  const asked: { schema?: unknown }[] = []
  on('model.complete', async (_$, e) => {
    asked.push(e)

    return answer('fix(button): keep focus ring on press')
  })

  for (const surface of SURFACES) {
    asked.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })

    // The first read reports the problem; state outlives the mount, so the terminal pass finds it known already.
    await ui.press({ key: 'refresh' })
    const reported = await ui.find({ text: /This repository's sc-pane.json: is not valid JSON/ })
    if (surface === 'desktop') expect(reported).toBeDefined()
    else expect(reported).toBeUndefined()

    // Reported once: Generate shows its own result, with no template.
    await ui.press({ key: 'generate' })
    expect((await ui.find({ key: 'message' }))?.props.value).toBe('fix(button): keep focus ring on press')
    expect(asked[0]?.schema).toBeUndefined()
    expect(await ui.find({ text: /not valid JSON/ })).toBeUndefined()
    expect(await ui.find({ text: /Message written from the staged changes/ })).toBeDefined()

    await ui.unmount()
  }
})

test('FR-CFG-6 FR-MENU-1 Create config file writes the starter once', async ($, on) => {
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  configFiles(on)
  const writes: { path: string; text: string; ifVersion?: number }[] = []
  on('fs.write', async (_$, e) => {
    writes.push(e)

    return { value: { isSet: writes.length === 1, version: 1 } }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'more' })
  expect((await ui.find({ key: 'more-config' }))?.props.label).toBe('Create config file')
  await ui.press({ key: 'more-config' })
  expect(isPath(writes[0]?.path ?? '', REPO_FILE)).toBe(true)
  expect(writes[0]?.ifVersion).toBe(0)
  expect(JSON.parse(writes[0]?.text ?? '')).toEqual({
    $schema: 'https://raw.githubusercontent.com/Fenix4088/sc-pane/main/schema/sc-pane.schema.json',
    generate: {},
    message: {},
  })
  expect(await ui.find({ text: /Created .claude\/sc-pane.json/ })).toBeDefined()

  // A file already there is never replaced.
  await ui.press({ key: 'more' })
  await ui.press({ key: 'more-config' })
  expect(await ui.find({ text: /already exists in this repository/ })).toBeDefined()
  await ui.unmount()
})

test('FR-CFG-6 Create config file is dimmed once the repository has the file', async ($, on) => {
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  configFiles(on, { [REPO_FILE]: '{}' })
  const writes: unknown[] = []
  on('fs.write', async (_$, e) => {
    writes.push(e)

    return { value: { isSet: false, version: 1 } }
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'more' })
    expect((await ui.find({ key: 'more-config' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'more-config' })
    expect(await ui.find({ text: /already exists in this repository/ })).toBeDefined()
    expect(writes).toEqual([])
    await ui.unmount()
  }
})

// A repository set up by Husky 9 (FR-HOOK-2): git uses .husky/_, whose wrappers run the person's .husky/<event>.
const WRAPPER = '#!/usr/bin/env sh\n. "$(dirname "$0")/h"\n'
const HUSKY: Record<string, string> = {
  'C:/repo/.husky/_/h': '#!/usr/bin/env sh\n',
  'C:/repo/.husky/_/pre-commit': WRAPPER,
  'C:/repo/.husky/_/commit-msg': WRAPPER,
  'C:/repo/.husky/_/pre-push': WRAPPER,
  'C:/repo/.husky/_/post-merge': WRAPPER,
  'C:/repo/.husky/pre-commit': 'npx lint-staged\n',
  'C:/repo/.husky/commit-msg': 'npx --no -- commitlint --edit "$1"\n',
  'C:/repo/.husky/pre-push': 'npm test\n',
  'C:/repo/.husky/post-merge': 'npm install\n',
  'C:/repo/package.json': JSON.stringify({ 'lint-staged': { '*.ts': ['eslint --fix', 'prettier --write'] } }),
}
const COMMITLINT_CLI = 'C:/repo/node_modules/@commitlint/cli/cli.js'

function hookCalls(calls: Call[]) {
  return calls.filter(call => call.argv.some(arg => HOOK_FILE.test(arg)) && call.argv[1] !== '-c')
}

// Keeps what the pane writes to a file (the commit message git hands commit-msg) where later reads find it.
function keepWrites(on: On, files: Record<string, string>): { last: string } {
  const written = { last: '' }
  on('fs.write', async (_$, e) => {
    written.last = e.path
    files[e.path] = e.text

    return { value: { isSet: true, version: 1 } }
  })

  return written
}

test('FR-HOOK-2 FR-HOOK-4 hook files are read and started the way git reads and starts them', () => {
  expect(hookCommands('#!/usr/bin/env sh\n. "$(dirname -- "$0")/_/husky.sh"\n\n# lint first\nnpx lint-staged\nnpm test\n')).toEqual([
    'npx lint-staged',
    'npm test',
  ])
  expect(hookCommands(WRAPPER)).toEqual([])
  expect(lintStagedRules({ '*.ts': ['eslint --fix', 'prettier --write'], '*.md': 'prettier --write', odd: 3 })).toEqual([
    '*.ts → eslint --fix, prettier --write',
    '*.md → prettier --write',
  ])
  // Colours stripped, a line redrawn in place kept as it ended, blank edges dropped.
  expect(outputLines('\x1b[31m✖ eslint\x1b[39m\nworking…\rdone\n', 'husky - pre-commit script failed (code 1)\n', 40)).toEqual([
    '✖ eslint',
    'done',
    '',
    'husky - pre-commit script failed (code 1)',
  ])
  expect(outputLines('a\nb\nc\n', '', 2)).toEqual(['b', 'c'])

  // macOS and Linux: an executable file starts itself; one that is not executable is skipped, as git skips it.
  const unix = { isWindows: false, isExecutable: true, gitBin: null }
  expect(hookLaunch('.husky/_/pre-commit', '', unix)).toEqual({ argv: ['.husky/_/pre-commit'] })
  expect(hookLaunch('.git/hooks/pre-push', '', { ...unix, isExecutable: false })).toEqual({ problem: 'Not executable: git would skip it' })

  // Windows: the program on the #! line, sh and bash from Git for Windows, a .exe directly, none without a #! line.
  const gitBin = gitBinFrom('C:\\Program Files\\Git\\mingw64\\libexec\\git-core')
  expect(gitBin).toBe('C:/Program Files/Git/bin')
  expect(gitBinFrom('/usr/lib/git-core')).toBeNull()
  const windows = { isWindows: true, isExecutable: false, gitBin }
  expect(hookLaunch('.husky/_/pre-commit', '#!/usr/bin/env sh', windows)).toEqual({
    argv: ['C:/Program Files/Git/bin/sh.exe', '.husky/_/pre-commit'],
  })
  expect(hookLaunch('.git/hooks/pre-push', '#!/bin/bash -e', windows)).toEqual({
    argv: ['C:/Program Files/Git/bin/bash.exe', '-e', '.git/hooks/pre-push'],
  })
  expect(hookLaunch('.git/hooks/pre-push', '#!/usr/bin/env node', windows)).toEqual({ argv: ['node', '.git/hooks/pre-push'] })
  expect(hookLaunch('.git/hooks/pre-commit.exe', '', windows)).toEqual({ argv: ['.git/hooks/pre-commit.exe'] })
  expect(hookLaunch('.git/hooks/pre-commit', 'npm test', windows)).toEqual({ problem: "No #! line: git can't start it" })

  expect(prePushLine('feature/scm', 'abc1234', 'refs/heads/feature/scm', null)).toBe(
    'refs/heads/feature/scm abc1234 refs/heads/feature/scm 0000000000000000000000000000000000000000\n',
  )
})

test('FR-HOOK-1 the hooks section turns hooks off, skips events and names folders, keeping the file that set each', () => {
  const parsed = parseConfig(JSON.stringify({ hooks: { enabled: 'no', skip: ['pre-push', 'post-merge'], paths: [], colour: 1 } }))
  expect(parsed.problems).toEqual([
    'hooks.enabled must be true or false',
    'hooks.skip lists post-merge: the pane runs only pre-commit, commit-msg, pre-push',
    'hooks.paths must list at least one value',
    'hooks.colour is not a setting',
  ])
  expect(parsed.layer).toEqual({ hooks: {} })

  const options = { model: 'haiku', includeBody: true }
  expect(resolveSettings(options, []).hooks).toEqual({ enabled: true, enabledFrom: null, skip: [], paths: null, pathsFrom: null })
  const user = { ...parseConfig('{ "hooks": { "enabled": false, "paths": ["tools/hooks"] } }').layer, source: 'user' as const }
  const repo = { ...parseConfig('{ "hooks": { "skip": ["pre-push"], "paths": [".githooks"] } }').layer, source: 'repo' as const }
  expect(resolveSettings(options, [user, repo]).hooks).toEqual({
    enabled: false,
    enabledFrom: 'user',
    skip: ['pre-push'],
    paths: ['.githooks'],
    pathsFrom: 'repo',
  })
})

test('FR-HOOK-2 FR-PANE-2 the Git hooks tab lists what runs, what does not, and lint-staged rules', async ($, on) => {
  configFiles(on, { ...HUSKY })
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS, { hooksPath: '.husky/_' }))
  on('ui.open', async () => ({ value: { isPlaced: true as const } }))
  await $.command.run({
    command: 'sc-pane-hooks',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ key: 'hooks-refresh' })).toBeDefined()
    expect(await ui.find({ text: /● Running from/ })).toBeDefined()
    expect(await ui.find({ text: /^\.husky \(Husky\)$/ })).toBeDefined()
    expect((await ui.find({ key: 'toggle:hooks-run' }))?.props.label).toBe('RUN BY THE PANE')
    expect(await ui.find({ text: /^npx lint-staged$/ })).toBeDefined()
    expect(await ui.find({ text: /^\*\.ts → eslint --fix, prettier --write$/ })).toBeDefined()
    expect(await ui.find({ text: /^\.husky\/commit-msg$/ })).toBeDefined()
    expect(await ui.find({ text: /^Not run yet$/ })).toBeDefined()
    expect((await ui.find({ key: 'toggle:hooks-not-run' }))?.props.label).toBe('NOT RUN BY THE PANE')
    expect(await ui.find({ text: /^Runs from the terminal only$/ })).toBeDefined()
    // Husky's wrapper folder holds its own files too: `h` is no hook.
    expect(await ui.find({ text: /\.husky\/_\/h/ })).toBeUndefined()
    // Reading hooks never runs one.
    expect(hookCalls(calls)).toEqual([])
    await ui.unmount()
  }
})

test('FR-HOOK-3 FR-HOOK-7 Commit runs pre-commit, then commit-msg on the message file, and commits what it left; a failure stops it', async ($, on) => {
  const files: Record<string, string> = { ...HUSKY, [COMMITLINT_CLI]: '' }
  configFiles(on, files)
  const written = keepWrites(on, files)
  const calls: Call[] = []
  const fake: Fake = {
    hooksPath: '.husky/_',
    onHook: event => {
      if (event === 'commit-msg') files[written.last] = `${files[written.last]}\nRefs: SCM-1\n`
    },
  }
  on('process.run', fakeGit(calls, () => STATUS, fake))

  for (const surface of SURFACES) {
    calls.length = 0
    fake.failing = undefined
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.input({ key: 'message', text: 'fix: focus ring', kind: 'change' })
    await ui.press({ key: 'commit' })

    const preCommit = calls.findIndex(call => call.argv[0] === '.husky/_/pre-commit')
    const commitMsg = calls.findIndex(call => call.argv[0] === '.husky/_/commit-msg')
    const committed = calls.findIndex(call => call.argv[1] === 'commit')
    expect(preCommit).toBeGreaterThan(-1)
    expect(commitMsg).toBeGreaterThan(preCommit)
    expect(committed).toBeGreaterThan(commitMsg)
    expect(calls[commitMsg]?.argv).toEqual(['.husky/_/commit-msg', '.git/COMMIT_EDITMSG'])
    expect(calls[committed]?.stdin).toBe('fix: focus ring\n\nRefs: SCM-1\n')
    // The commit-msg hook stands in for the built-in commitlint check, and a commit runs no pre-push.
    expect(calls.some(call => call.argv[0] === 'node')).toBe(false)
    expect(calls.some(call => call.argv[0] === '.husky/_/pre-push')).toBe(false)
    expect(await ui.find({ text: /Committed abc1234/ })).toBeDefined()

    // A failing pre-commit stops the commit before commit-msg; Details opens the tab with its output.
    calls.length = 0
    fake.failing = { 'pre-commit': '✖ eslint --fix:\nsrc/Button.tsx\n  12:7  error  Unexpected console statement' }
    await ui.input({ key: 'message', text: 'fix: focus ring', kind: 'change' })
    await ui.press({ key: 'commit' })
    expect(ran(calls, 'commit')).toEqual([])
    expect(calls.some(call => call.argv[0] === '.husky/_/commit-msg')).toBe(false)
    expect(await ui.find({ text: /^pre-commit failed: commit stopped\.$/ })).toBeDefined()
    await ui.press({ key: 'notice-details' })
    expect(await ui.find({ text: /^Failed / })).toBeDefined()
    expect(faceOf(await ui.drawn(), 'hooks-output:hooks-run-0')).toEqual(
      surface === 'desktop'
        ? { label: 'Output of the last run, open', icons: ['chevronDown'] }
        : { label: '▾ Output of the last run', icons: [] },
    )
    expect(await ui.find({ text: /Unexpected console statement/ })).toBeDefined()
    expect(await ui.find({ text: /husky - pre-commit script failed/ })).toBeDefined()
    // On the Git hooks tab the failure line has no Details: the output is already there.
    expect(await ui.find({ text: /^pre-commit failed: commit stopped\.$/ })).toBeDefined()
    expect(await ui.find({ key: 'notice-details' })).toBeUndefined()
    await ui.press({ key: 'hooks-output:hooks-run-0' })
    expect(await ui.find({ text: /Unexpected console statement/ })).toBeUndefined()
    await ui.press({ key: 'hooks-output:hooks-run-0' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('FR-HOOK-1 FR-HOOK-5 hooks off keep the built-in commitlint check, skip leaves an event out, and Commit without hooks runs neither', async ($, on) => {
  const files: Record<string, string> = { ...HUSKY, [COMMITLINT_CLI]: '' }
  configFiles(on, files)
  keepWrites(on, files)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS, { hooksPath: '.husky/_' }))

  for (const surface of SURFACES) {
    delete files[USER_FILE]
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // Commit without hooks: no hook and no built-in check.
    await ui.input({ key: 'message', text: 'chore: wip', kind: 'change' })
    await ui.press({ key: 'commit-menu' })
    expect((await ui.find({ key: 'commit-no-hooks' }))?.props.label).toBe('Commit without hooks')
    await ui.press({ key: 'commit-no-hooks' })
    expect(hookCalls(calls)).toEqual([])
    expect(calls.some(call => call.argv[0] === 'node')).toBe(false)
    expect(ran(calls, 'commit')).toHaveLength(1)

    // Turned off in your file: no hook, the built-in check runs, the menu has no one-off item, the tab says why.
    files[USER_FILE] = '{ "hooks": { "enabled": false } }'
    await ui.press({ key: 'refresh' })
    calls.length = 0
    await ui.input({ key: 'message', text: 'chore: wip', kind: 'change' })
    await ui.press({ key: 'commit' })
    expect(hookCalls(calls)).toEqual([])
    expect(calls.some(call => call.argv[0] === 'node')).toBe(true)
    expect(ran(calls, 'commit')).toHaveLength(1)
    await ui.press({ key: 'commit-menu' })
    expect(await ui.find({ key: 'commit-no-hooks' })).toBeUndefined()
    await ui.press({ key: 'commit-menu' })
    await ui.press({ key: 'tab-hooks' })
    expect(await ui.find({ text: /^● Turned off in$/ })).toBeDefined()
    expect(await ui.find({ text: /^~\/\.claude\/sc-pane\.json$/ })).toBeDefined()
    expect(await ui.find({ text: /^Off$/ })).toBeDefined()
    await ui.press({ key: 'tab-changes' })

    // Skipping pre-commit leaves commit-msg running.
    files[USER_FILE] = '{ "hooks": { "skip": ["pre-commit"] } }'
    await ui.press({ key: 'refresh' })
    calls.length = 0
    await ui.input({ key: 'message', text: 'chore: wip', kind: 'change' })
    await ui.press({ key: 'commit' })
    expect(hookCalls(calls).map(call => call.argv[0])).toEqual(['.husky/_/commit-msg'])
    await ui.unmount()
  }
  delete files[USER_FILE]
})

test('FR-HOOK-3 FR-HOOK-5 Sync, Push and Publish run pre-push with the remote, its URL and the ref line; Push without hooks skips it', async ($, on) => {
  configFiles(on, { ...HUSKY })
  const calls: Call[] = []
  let statusText = STATUS
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'git' && e.argv[1] === 'remote' && e.argv.length === 2) return ok('origin\n')

    return fakeGit(calls, () => statusText, { hooksPath: '.husky/_' })(_$, e)
  })

  for (const surface of SURFACES) {
    statusText = STATUS
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    await ui.press({ key: 'sync' })
    const prePush = calls.findIndex(call => call.argv[0] === '.husky/_/pre-push')
    expect(calls[prePush]?.argv).toEqual(['.husky/_/pre-push', 'origin', 'git@example.com:me/app.git'])
    expect(calls[prePush]?.stdin).toBe('refs/heads/feature/scm abc1234 refs/heads/feature/scm abc1234\n')
    expect(calls.findIndex(call => call.argv[1] === 'push')).toBeGreaterThan(prePush)

    // Push without hooks, beside Sync and in the ⋯ menu.
    calls.length = 0
    await ui.press({ key: 'remote-menu' })
    await ui.press({ key: 'remote-push-no-hooks' })
    expect(hookCalls(calls)).toEqual([])
    expect(ran(calls, 'push')).toEqual([[]])
    await ui.press({ key: 'more' })
    expect((await ui.find({ key: 'menu-push-no-hooks' }))?.props.label).toBe('Push without hooks')
    await ui.press({ key: 'more' })

    // Publishing a new branch: the remote ref is the branch's own, and the remote holds no commit for it yet.
    statusText = ['# branch.oid 1111111111111111111111111111111111111111', '# branch.head feature/scm', ''].join('\0')
    await ui.press({ key: 'refresh' })
    calls.length = 0
    await ui.press({ key: 'publish' })
    const published = calls.find(call => call.argv[0] === '.husky/_/pre-push')
    expect(published?.stdin).toBe('refs/heads/feature/scm abc1234 refs/heads/feature/scm 0000000000000000000000000000000000000000\n')
    expect(ran(calls, 'push')).toEqual([['-u', 'origin', 'HEAD']])
    await ui.unmount()
  }
})

test("FR-HOOK-6 folders the repository's sc-pane.json names run only after a yes, asked once; your own file's never ask", async ($, on) => {
  const files: Record<string, string> = { 'C:/repo/tools/git-hooks/pre-commit': '#!/bin/sh\n./scripts/check-format.sh\n' }
  configFiles(on, files)
  const store = new Map<string, unknown>()
  on('store.get', async (_$, e) => ({ value: store.get(e.key) }))
  on('store.set', async (_$, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS))
  const ranHook = () => calls.some(call => call.argv[0] === 'tools/git-hooks/pre-commit')
  const commitNow = async (ui: { input: (input: { key: string; text: string; kind: 'change' }) => Promise<unknown> } & Presser) => {
    calls.length = 0
    await ui.input({ key: 'message', text: 'fix: focus ring', kind: 'change' })
    await ui.press({ key: 'commit' })
  }

  for (const surface of SURFACES) {
    store.clear()
    delete files[USER_FILE]
    files[REPO_FILE] = JSON.stringify({ hooks: { paths: ['tools/git-hooks'] } })
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // The first commit stops before anything changes and asks.
    await commitNow(ui)
    expect(ranHook()).toBe(false)
    expect(ran(calls, 'commit')).toEqual([])
    expect(await ui.find({ text: /^Run the hooks in tools\/git-hooks, which this repository's sc-pane\.json names/ })).toBeDefined()
    expect((await ui.find({ key: 'hooks-deny' }))?.props.label).toBe("Don't run")
    await ui.press({ key: 'hooks-allow' })
    expect(ranHook()).toBe(true)
    expect(ran(calls, 'commit')).toHaveLength(1)

    // Asked once: the next commit runs it without asking.
    await commitNow(ui)
    expect(await ui.find({ key: 'hooks-allow' })).toBeUndefined()
    expect(ranHook()).toBe(true)

    // The Git hooks tab can ask again; a no goes on without those hooks.
    await ui.press({ key: 'tab-hooks' })
    expect(await ui.find({ text: /You allowed the folders this repository's sc-pane\.json names/ })).toBeDefined()
    await ui.press({ key: 'hooks-trust-reset' })
    expect(await ui.find({ key: 'hooks-allow' })).toBeDefined()
    await ui.press({ key: 'hooks-deny' })
    expect(await ui.find({ text: /^Not run: you said no$/ })).toBeDefined()
    await ui.press({ key: 'tab-changes' })
    await commitNow(ui)
    expect(ranHook()).toBe(false)
    expect(ran(calls, 'commit')).toHaveLength(1)

    // The same folder named in your own file runs without a question.
    delete files[REPO_FILE]
    files[USER_FILE] = JSON.stringify({ hooks: { paths: ['tools/git-hooks'] } })
    store.clear()
    await ui.press({ key: 'refresh' })
    await commitNow(ui)
    expect(await ui.find({ key: 'hooks-allow' })).toBeUndefined()
    expect(ranHook()).toBe(true)
    await ui.unmount()
  }
  delete files[USER_FILE]
})

test('FR-HOOK-2 FR-HOOK-4 the tab shows Husky not set up, a hook git would skip, and nothing found', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  const fake: Fake = {}
  on('process.run', fakeGit(calls, () => STATUS, fake))

  for (const surface of SURFACES) {
    // A fresh clone before npm install: Husky's hooks are there, git does not use them.
    for (const key of Object.keys(files)) delete files[key]
    files['C:/repo/.husky/pre-commit'] = 'npx lint-staged\n'
    fake.notExecutable = false
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-hooks' })
    expect(await ui.find({ text: /^● Not set up in this clone$/ })).toBeDefined()
    expect(await ui.find({ text: /Run npm install to set Husky up/ })).toBeDefined()
    expect((await ui.find({ key: 'toggle:hooks-inactive' }))?.props.label).toBe('INACTIVE')
    expect(await ui.find({ text: /^Inactive$/ })).toBeDefined()

    // A hook in the folder git uses that is not executable: git would skip it, and so does the pane.
    files['C:/repo/.git/hooks/pre-push'] = '#!/bin/sh\nnpm test\n'
    fake.notExecutable = true
    await ui.press({ key: 'hooks-refresh' })
    expect(await ui.find({ text: /^Not executable: git would skip it$/ })).toBeDefined()
    await ui.press({ key: 'tab-changes' })
    calls.length = 0
    await ui.press({ key: 'sync' })
    expect(hookCalls(calls)).toEqual([])

    // No hooks anywhere: where the pane looked, and how to name another folder.
    for (const key of Object.keys(files)) delete files[key]
    await ui.press({ key: 'tab-hooks' })
    await ui.press({ key: 'hooks-refresh' })
    expect(await ui.find({ text: /^No git hooks found$/ })).toBeDefined()
    expect(await ui.find({ text: /^Looked in \.git\/hooks, the folder git uses here/ })).toBeDefined()
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test("FR-HOOK-4 on Windows hooks start through the program on their #! line, sh from Git for Windows", async ($, on) => {
  const files: Record<string, string> = { ...HUSKY }
  configFiles(on, files, { isWindows: true })
  keepWrites(on, files)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => STATUS, { hooksPath: '.husky/_' }))

  for (const surface of SURFACES) {
    files['C:/repo/.husky/_/pre-push'] = WRAPPER
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.input({ key: 'message', text: 'fix: focus ring', kind: 'change' })
    await ui.press({ key: 'commit' })
    expect(hookCalls(calls).map(call => call.argv)).toEqual([
      ['C:/Program Files/Git/bin/sh.exe', '.husky/_/pre-commit'],
      ['C:/Program Files/Git/bin/sh.exe', '.husky/_/commit-msg', '.git/COMMIT_EDITMSG'],
    ])
    // Windows has no executable bit to check.
    expect(calls.some(call => call.argv[1] === '-c')).toBe(false)

    // A hook written for node starts with node; one with no #! line cannot start, as with git.
    files['C:/repo/.husky/_/pre-push'] = '#!/usr/bin/env node\nrequire("./check")\n'
    calls.length = 0
    await ui.press({ key: 'sync' })
    expect(hookCalls(calls).map(call => call.argv[0])).toEqual(['node'])
    files['C:/repo/.husky/_/pre-push'] = 'npm test\n'
    await ui.press({ key: 'tab-hooks' })
    await ui.press({ key: 'hooks-refresh' })
    expect(await ui.find({ text: /^No #! line: git can't start it$/ })).toBeDefined()
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('FR-DIFF-2 NFR-2 diffBody keeps the hunks alone, cuts them at a line and renumbers them, and says why there are none', () => {
  const raw = [
    'diff --git a/a.ts b/a.ts',
    'index 1111111..2222222 100644',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,3 +1,3 @@ function a()',
    ' one',
    '-two\r',
    '+t\u0007wo\r',
    ' three',
    '@@ -10,2 +10,3 @@',
    ' ten',
    '+eleven',
    ' twelve',
    '',
  ].join('\n')
  const first = ['@@ -1,3 +1,3 @@ function a()', ' one', '-two', '+t wo', ' three']

  // The header goes, \r and other control characters with it; the hunks stay as git wrote them.
  expect(diffBody(raw)).toEqual({
    text: [...first, '@@ -10,2 +10,3 @@', ' ten', '+eleven', ' twelve'].join('\n'),
    note: null,
    isCut: false,
    lines: 7,
  })
  // Over the budget: cut at a line, the cut hunk counted again so it still parses.
  expect(diffBody(raw, 75)).toEqual({ text: [...first, '@@ -10,1 +10,1 @@', ' ten'].join('\n'), note: null, isCut: true, lines: 5 })
  // A first line longer than the budget is cut itself rather than lost.
  const long = diffBody(`@@ -1 +1 @@\n+${'x'.repeat(100)}\n`, 50)
  expect(long.text).toBe(`@@ -1,0 +1,1 @@\n+${'x'.repeat(36)}`)
  expect(long.isCut).toBe(true)
  // Output the engine cut short: the last hunk is counted from what arrived.
  expect(diffBody('@@ -1,5 +1,5 @@\n a\n-b', 60_000, true)).toEqual({ text: '@@ -1,2 +1,1 @@\n a\n-b', note: null, isCut: true, lines: 2 })

  // No hunks: the view says why.
  expect(diffBody('diff --git a/logo.png b/logo.png\nindex 1..2 100644\nBinary files a/logo.png and b/logo.png differ\n')).toEqual({
    text: '',
    note: 'Binary file: there are no lines to compare.',
    isCut: false,
    lines: 0,
  })
  expect(diffBody('diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n').note).toBe('Only its mode changed, from 100644 to 100755.')
  expect(diffBody('').note).toBe('No line changes to show.')

  // Staged against HEAD, not staged against the index, untracked against nothing; never colours or a diff tool.
  expect(diffArgs({ path: 'a b.ts', code: 'M' }, 'staged')).toEqual(['diff', '--cached', '--no-color', '--no-ext-diff', '--', 'a b.ts'])
  expect(diffArgs({ path: 'a b.ts', code: 'M' }, 'changes')).toEqual(['diff', '--no-color', '--no-ext-diff', '--', 'a b.ts'])
  expect(diffArgs({ path: 'new.md', code: 'U' }, 'changes')).toEqual(['diff', '--no-index', '--no-color', '--no-ext-diff', '--', '/dev/null', 'new.md'])
})

test('FR-DIFF-3 Previous and Next follow the lists, and the view follows a file to its other side', () => {
  const files = [{ path: 'z.md', code: 'M' }, { path: 'src/b.ts', code: 'M' }, { path: 'src/a/c.ts', code: 'U' }]
  const staged = [{ path: 'README.md', code: 'A' }]

  expect(diffOrder(staged, files, false).map(one => `${one.side}:${one.path}`)).toEqual([
    'staged:README.md',
    'changes:z.md',
    'changes:src/b.ts',
    'changes:src/a/c.ts',
  ])
  // The tree view lists folders first, nested, and root files last.
  expect(diffOrder(staged, files, true).map(one => one.path)).toEqual(['README.md', 'src/a/c.ts', 'src/b.ts', 'z.md'])

  expect(diffSideNow(staged, files, { side: 'staged', path: 'README.md' })).toBe('staged')
  expect(diffSideNow(staged, files, { side: 'changes', path: 'README.md' })).toBe('staged')
  expect(diffSideNow(staged, files, { side: 'staged', path: 'z.md' })).toBe('changes')
  expect(diffSideNow(staged, files, { side: 'changes', path: 'gone.ts' })).toBe(null)
})

test('FR-DIFF-1 FR-DIFF-4 a file opens its diff in place of the lists, steps through the files and follows a stage', async ($, on) => {
  configFiles(on)
  const calls: Call[] = []
  let entries = CHANGED
  on('process.run', fakeGit(calls, () => status('+2 -3', entries)))
  // The last diff the view read: its calls carry --no-color, the refresh's --numstat reads do not.
  const viewed = () => ran(calls, 'diff').filter(args => args.includes('--no-color')).at(-1)
  const STAGED_DIFF = ['--cached', '--no-color', '--no-ext-diff', '--']

  for (const surface of SURFACES) {
    calls.length = 0
    entries = CHANGED
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // A row is one press target, named by the file's path on a desktop, where the row's words lie under it: pressing it
    // shows the file's staged diff instead of the lists.
    expect((await ui.find({ key: 'diff:staged:src/Button.tsx' }))?.type).toBe('Button')
    const pressed = (await ui.find({ key: 'diff:changes:notes/new file.md' }))?.text
    if (surface === 'desktop') expect(pressed).toBe('notes/new file.md')
    else expect(pressed).toMatch(/^U.*new file\.md.*notes/)
    await ui.press({ key: 'diff:staged:src/Button.tsx' })
    expect(viewed()).toEqual([...STAGED_DIFF, 'src/Button.tsx'])
    expect(await ui.find({ key: 'commit' })).toBeUndefined()
    expect(await ui.find({ key: 'refresh' })).toBeDefined()
    expect((await ui.find({ key: 'diff-file' }))?.text).toMatch(/^M.*Button\.tsx.*src.*\+3.*−1$/)
    expect(await ui.find({ text: 'Staged: the index against the last commit' })).toBeDefined()
    expect(await ui.find({ text: '1 of 3' })).toBeDefined()
    const code = await ui.find({ type: 'Code' })
    expect(code?.props.format).toBe('diff')
    expect(code?.props.source).toBe('@@ -1,1 +1,1 @@\n-old\n+new')
    expect(faceOf(await ui.drawn(), 'diff-unstage')).toEqual(
      surface === 'desktop' ? { label: 'Unstage', icons: ['minus'] } : { label: '− Unstage', icons: [] },
    )
    expect(chromeOf(await ui.drawn(), 'diff-back')).toBe(surface === 'desktop' ? 'grey' : 'bare')
    // Previous is dimmed at the first file and says why.
    expect((await ui.find({ key: 'diff-prev' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'diff-prev' })
    expect(await ui.find({ text: 'This is the first changed file.' })).toBeDefined()

    // Next: README.md against the index, then the untracked file against nothing, its \r gone.
    await ui.press({ key: 'diff-next' })
    expect(viewed()).toEqual(['--no-color', '--no-ext-diff', '--', 'README.md'])
    expect(await ui.find({ text: 'Not staged: the working tree against the index' })).toBeDefined()
    expect(await ui.find({ text: '2 of 3' })).toBeDefined()
    await ui.press({ key: 'diff-next' })
    expect(viewed()).toEqual(['--no-index', '--no-color', '--no-ext-diff', '--', '/dev/null', 'notes/new file.md'])
    expect((await ui.find({ type: 'Code' }))?.props.source).toBe('@@ -0,0 +1,2 @@\n+# Notes\n+hello')
    expect(faceOf(await ui.drawn(), 'diff-discard')).toEqual(
      surface === 'desktop' ? { label: 'Delete', icons: ['trash2'] } : { label: '↺ Delete', icons: [] },
    )
    expect((await ui.find({ key: 'diff-next' }))?.props.dimColor).toBe(true)

    // Staged from its diff, README.md moves to the staged side, and the view follows it there.
    await ui.press({ key: 'diff-prev' })
    entries = [CHANGED[0] ?? '', '1 M. N... 100644 100644 100644 aaa bbb README.md', CHANGED[2] ?? '']
    await ui.press({ key: 'diff-stage' })
    expect(ran(calls, 'add').at(-1)).toEqual(['--', 'README.md'])
    expect(viewed()).toEqual([...STAGED_DIFF, 'README.md'])
    expect(await ui.find({ text: 'Staged: the index against the last commit' })).toBeDefined()
    expect(await ui.find({ text: '2 of 3' })).toBeDefined()

    // Deleting the untracked file asks first; once the file has no changes left, the lists show again.
    await ui.press({ key: 'diff-next' })
    await ui.press({ key: 'diff-discard' })
    expect(ran(calls, 'clean')).toEqual([])
    expect(await ui.find({ text: 'Delete new file.md? It is not tracked, so this cannot be undone.' })).toBeDefined()
    expect(await ui.find({ type: 'Code' })).toBeDefined()
    entries = entries.slice(0, 2)
    await ui.press({ key: 'confirm:notes/new file.md' })
    expect(ran(calls, 'clean')).toEqual([['-f', '--', 'notes/new file.md']])
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    expect(await ui.find({ key: 'commit' })).toBeDefined()
    expect(await ui.find({ text: 'Deleted notes/new file.md.' })).toBeDefined()

    // ‹ Back returns to the lists as well.
    await ui.press({ key: 'diff:staged:README.md' })
    expect(await ui.find({ type: 'Code' })).toBeDefined()
    await ui.press({ key: 'diff-back' })
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    expect(await ui.find({ key: 'commit' })).toBeDefined()

    await ui.unmount()
  }
})

// The Harness tab (FR-HARN-*). A folder outside any git repository holding a skill that only .agents/skills has,
// as this repository does; the session loaded one plugin skill and an account skill.
const WORK = '/work/app'
const AGENTS_SKILL = `${WORK}/.agents/skills/vercel-react-best-practices/SKILL.md`
const AGENTS_SKILL_TEXT =
  '---\nname: vercel-react-best-practices\ndescription: React and Next.js performance guidelines.\n---\n\n# React best practices\n\nKeep bundles small.\n'
const HARNESS_FILES: Record<string, string> = {
  [AGENTS_SKILL]: AGENTS_SKILL_TEXT,
  [`${WORK}/.claude/commands/ship.md`]: '---\ndescription: Ship the branch\n---\nRun the checks, then push.\n',
}

function harnessInput(change: Partial<HarnessInput> = {}): HarnessInput {
  return {
    root: WORK,
    home: HOME,
    breakdown: {
      skills: [
        { name: 'grilling', source: 'syncedSkills', tokens: 210 },
        { name: 'opensky-core:uncanny', source: 'plugin', pluginName: 'opensky-core', tokens: 320 },
        { name: 'update-config', source: 'built-in', tokens: 90 },
      ],
      agents: [{ agentType: 'reviewer', source: 'projectSettings', tokens: 150 }],
      memoryFiles: [
        { path: `${WORK}/CLAUDE.md`, type: 'Project', tokens: 1100 },
        { path: `${HOME}/.claude/projects/app/memory/MEMORY.md`, type: 'AutoMem', tokens: 40 },
      ],
      mcpTools: [{ name: 'notion-search', serverName: 'notion', tokens: 400, isLoaded: true }],
      listing: { included: 3, total: 3 },
    },
    commands: [
      { name: 'ship', description: 'Ship the branch', source: 'user' },
      { name: 'sc-pane', description: 'Open the pane', source: 'plugin', plugin: 'sc-pane' },
      { name: 'grilling', description: 'Grill a plan', source: 'user' },
      { name: 'help', description: 'Help', source: 'builtin' },
    ],
    disk: [
      { kind: 'skill', scope: 'agents', name: 'vercel-react-best-practices', path: AGENTS_SKILL, description: 'React and Next.js performance guidelines.' },
      { kind: 'command', scope: 'project', name: 'ship', path: `${WORK}/.claude/commands/ship.md`, description: 'Ship the branch' },
      { kind: 'agent', scope: 'project', name: 'reviewer', path: `${WORK}/.claude/agents/reviewer.md`, description: 'Reviews a diff' },
      { kind: 'agent', scope: 'user', name: 'old-helper', path: `${HOME}/.claude/agents/old-helper.md`, description: '' },
    ],
    agentsMd: `${WORK}/AGENTS.md`,
    plugins: [{ name: 'opensky-core', scope: 'user', state: 'enabled' }],
    servers: [
      { name: 'notion', scope: 'user', state: 'connected' },
      { name: 'telegram', scope: 'user', state: 'failed' },
    ],
    hooks: [],
    skillPaths: {},
    linked: [],
    ...change,
  }
}

test('FR-HARN-2 FR-HARN-4 the harness matches what the session loaded to the files on disk', () => {
  expect(frontmatterOf(AGENTS_SKILL_TEXT).fields).toEqual({ name: 'vercel-react-best-practices', description: 'React and Next.js performance guidelines.' })
  expect(frontmatterOf('---\ndescription: >\n  Two\n  lines\n---\nBody').fields.description).toBe('Two lines')
  expect(frontmatterOf('# No frontmatter').body).toBe('# No frontmatter')
  expect([formatTokens(40), formatTokens(210), formatTokens(14_600)]).toEqual(['40', '0.2k', '14.6k'])

  const harness = buildHarness(harnessInput())
  const names = (kind: string) => harness.items.filter(one => one.kind === kind).map(one => `${one.name} ${one.source}${one.isLoaded === false ? ' not loaded' : ''}`)
  // Built-in skills and commands are left out; a skill shows only under Skills; loaded items come before the rest.
  expect(names('skill')).toEqual(['grilling account', 'uncanny plugin', 'vercel-react-best-practices project not loaded'])
  expect(names('command')).toEqual(['/ship project', '/sc-pane plugin'])
  expect(names('agent')).toEqual(['reviewer project', 'old-helper user not loaded'])
  expect(names('instruction')).toEqual(['CLAUDE.md project', '~/.claude/projects/app/memory/MEMORY.md auto', 'AGENTS.md project not loaded'])

  const agentsSkill = harness.items.find(one => one.name === 'vercel-react-best-practices')
  expect(agentsSkill?.reason).toBe("Not loaded: it's only in .agents/skills, and Claude Code reads skills from .claude/skills.")
  expect(agentsSkill?.isLinkable).toBe(true)
  expect(agentsSkill?.shownPath).toBe('.agents/skills/vercel-react-best-practices/SKILL.md')
  expect(harness.items.find(one => one.name === 'AGENTS.md')?.reason).toBe('Not loaded: nothing imports AGENTS.md, and Claude Code reads CLAUDE.md.')
  // A plugin's skill has no path until `skill.prompt` gives one (FR-HARN-7).
  expect(harness.items.find(one => one.name === 'uncanny')?.path).toBeNull()
  expect(buildHarness(harnessInput({ skillPaths: { 'opensky-core:uncanny': '/plugins/uncanny/SKILL.md' } })).items.find(one => one.name === 'uncanny')?.path).toBe('/plugins/uncanny/SKILL.md')
  expect(harness.plugins).toEqual([{ name: 'opensky-core', scope: 'user', state: 'enabled', skills: 1, commands: 0, agents: 0, tokens: 320 }])
  expect(harness.servers[0]?.tools).toEqual([{ name: 'notion-search', tokens: 400, isLoaded: true }])

  // Linked this session: no longer linkable, and it says when it loads (FR-HARN-9).
  const linked = buildHarness(harnessInput({ linked: ['vercel-react-best-practices'] })).items.find(one => one.name === 'vercel-react-best-practices')
  expect(linked?.isLinkable).toBe(false)
  expect(linked?.reason).toMatch(/^Loads next session/)
  // With no breakdown the tab cannot tell what is loaded, so files found are not marked either way.
  const unknown = buildHarness(harnessInput({ breakdown: null, commands: null }))
  expect(unknown.hasBreakdown).toBe(false)
  expect(unknown.items.find(one => one.name === '/ship')?.isLoaded).toBeNull()

  // Element keys come from ids, so a repeated id is made unique (NFR-4).
  const twice = buildHarness(harnessInput({ commands: [{ name: 'x', description: '', source: 'plugin', plugin: 'p' }, { name: 'x', description: '', source: 'plugin', plugin: 'p' }] }))
  const ids = twice.items.map(one => one.id)
  expect(new Set(ids).size).toBe(ids.length)

  // View file leaves the frontmatter out and cuts at a line (FR-HARN-6).
  expect(fileBody(AGENTS_SKILL_TEXT, 1000)).toEqual({ text: '# React best practices\n\nKeep bundles small.', lines: 3, isCut: false })
  expect(fileBody('one\ntwo\nthree\n', 9)).toEqual({ text: 'one\ntwo', lines: 2, isCut: true })
})

test('FR-HARN-2 a command that the session lists as a skill shows once, under Commands, as loaded', () => {
  // Claude Code 2.1.358 lists a project's own commands as skills of the project's (seen with /context, 28 December 2026).
  const command = (name: string, scope: 'project' | 'user' = 'project') =>
    ({ kind: 'command', scope, name, path: `${scope === 'project' ? WORK : HOME}/.claude/commands/${name.replace(':', '/')}.md`, description: `About ${name}` }) as const
  const skill = (name: string, source: string, tokens: number) => ({ name, source, tokens })
  const change: Partial<HarnessInput> = {
    breakdown: {
      ...harnessInput().breakdown!,
      skills: [skill('docs:check', 'projectSettings', 18), skill('tidy', 'userSettings', 12), skill('both', 'projectSettings', 30), skill('run', 'built-in', 120)],
    },
    commands: ['docs:check', 'tidy', 'both', 'run'].map(name => ({ name, description: '', source: 'user' })),
    disk: [
      command('docs:check'),
      command('tidy', 'user'),
      // A skill and a command of one name: the skill is the one listed.
      { kind: 'skill', scope: 'project', name: 'both', path: `${WORK}/.claude/skills/both/SKILL.md`, description: '' },
      command('both'),
      // Claude Code's own skill of that name says nothing about the project's file.
      command('run'),
      command('unlisted'),
    ],
    agentsMd: null,
  }
  const shown = (input: HarnessInput, kind: string) =>
    buildHarness(input).items.filter(one => one.kind === kind).map(one => `${one.name} ${one.source} ${one.isLoaded ? one.tokens : 'not loaded'}`)
  expect(shown(harnessInput(change), 'skill')).toEqual(['both project 30'])
  expect(shown(harnessInput(change), 'command')).toEqual(['/docs:check project 18', '/tidy user 12', '/both project not loaded', '/run project not loaded', '/unlisted project not loaded'])

  const check = buildHarness(harnessInput(change)).items.find(one => one.name === '/docs:check')
  expect(check).toMatchObject({ id: 'command:project::docs:check', path: `${WORK}/.claude/commands/docs/check.md`, description: 'About docs:check', reason: null })
  expect(harnessSummary(buildHarness(harnessInput(change))).summary).toMatch(/^● 1 skill · 2 commands · /)
  // With no command list these two still count as loaded, and the other files are marked neither way.
  const unread = buildHarness(harnessInput({ ...change, commands: null })).items.filter(one => one.kind === 'command')
  expect(unread.map(one => [one.name, one.isLoaded])).toEqual([['/both', null], ['/docs:check', true], ['/run', null], ['/unlisted', null], ['/tidy', true]])
})

test('FR-HARN-12 a section is split by where its items come from, this project first and each plugin apart', () => {
  const skill = (name: string, source: string, pluginName?: string) => ({ name, source, pluginName, tokens: 100 })
  const { items } = buildHarness(
    harnessInput({
      breakdown: {
        ...harnessInput().breakdown!,
        skills: [
          skill('opensky-core:uncanny', 'plugin', 'opensky-core'),
          skill('anthropic-skills:pdf', 'plugin', 'anthropic-skills'),
          skill('house-rules', 'policySettings'),
          skill('grilling', 'syncedSkills'),
          skill('find-skills', 'userSettings'),
          skill('release-notes', 'projectSettings'),
          skill('opensky-core:drawio', 'plugin', 'opensky-core'),
        ],
      },
    }),
  )
  const shape = (kind: string) => foldersOf(items.filter(one => one.kind === kind), itemPlace).map(folder => [folder.id, folder.title, folder.entries.map(one => one.name).join(' ')])
  expect(shape('skill')).toEqual([
    // A skill of the project's that is not loaded stands with the project's others, after them.
    ['project', 'This project', 'release-notes vercel-react-best-practices'],
    ['user', 'All your projects', 'find-skills'],
    ['account', 'From claude.ai', 'grilling'],
    ['managed', 'Managed by your organisation', 'house-rules'],
    ['plugin:anthropic-skills', 'Plugin: anthropic-skills', 'pdf'],
    ['plugin:opensky-core', 'Plugin: opensky-core', 'drawio uncanny'],
  ])
  expect(shape('agent').map(([id]) => id)).toEqual(['project', 'user'])
  // Claude's memory of the project applies to it alone.
  expect(shape('instruction')).toEqual([['project', 'This project', 'CLAUDE.md ~/.claude/projects/app/memory/MEMORY.md AGENTS.md']])

  // Hooks by settings file, plugins and MCP servers by the engine's own scope words.
  const titles = (words: string[]) => words.map(word => placeOf(word).title)
  expect(titles(['project', 'local', 'user', 'policy'])).toEqual(['This project', 'This project', 'All your projects', 'Managed by your organisation'])
  expect(titles(['synced', 'managed', 'builtin', 'session'])).toEqual(['From claude.ai', 'Managed by your organisation', 'Built into Claude Code', 'This session only'])
  expect(titles(['claudeai', 'enterprise', 'dynamic', 'plugin'])).toEqual(['From claude.ai', 'Managed by your organisation', 'This session only', 'From plugins'])
  // A word the engine adds later keeps a folder of its own, after the known ones.
  expect(foldersOf(['planet', 'user', 'project', 'constructor'], placeOf).map(folder => folder.title)).toEqual(['This project', 'All your projects', 'constructor', 'planet'])
  expect(foldersOf([], placeOf)).toEqual([])
})

test('FR-HARN-3 FR-HARN-4 the summary leaves out zero counts and warns; hooks come from each settings file', () => {
  const hooks = hooksFromSettings(
    { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './guard.sh', timeout: 30 }] }], Stop: [{ hooks: [{ type: 'prompt' }] }] } },
    'project',
    `${WORK}/.claude/settings.json`,
  )
  expect(hooks).toEqual([
    { id: 'project:PreToolUse:0:0', event: 'PreToolUse', matcher: 'Bash', command: './guard.sh', timeout: 30, source: 'project', file: `${WORK}/.claude/settings.json` },
  ])
  expect(hooksFromSettings({ hooks: 'nonsense' }, 'user', 'x')).toEqual([])

  const harness = buildHarness(harnessInput({ hooks }))
  const summary = harnessSummary(harness)
  // 2 loaded skills, 2 commands, 1 agent; tokens of the loaded items and MCP tools.
  expect(summary.summary).toBe('● 2 skills · 2 commands · 1 agent · 1 hook · 2.2k tokens')
  expect(summary.warnings).toEqual(['1 skill on disk is not loaded.', '1 MCP server failed.'])
  expect(summary.note).toBeNull()

  const budget = harnessSummary({ ...harness, listing: { included: 1, total: 3 } })
  expect(budget.warnings).toContain("2 skills are over the listing budget: Claude doesn't see their descriptions.")
  const nothingOwn = buildHarness(harnessInput({ disk: [], agentsMd: null, commands: [], hooks: [], breakdown: { ...harnessInput().breakdown!, agents: [], memoryFiles: [] } }))
  expect(harnessSummary(nothingOwn).note).toBe('This folder has nothing of its own for Claude Code. Everything here comes from you and your plugins.')
  expect(harnessSummary({ ...nothingOwn, hasBreakdown: false }).note).toMatch(/^Claude Code didn't say what it loaded/)
})

type HarnessFake = { refuseLink?: boolean; copied: string[]; copies: [string, string][]; runs: string[][]; input?: Partial<HarnessInput> }

// The engine calls the Harness tab reads (FR-HARN-2), answered as a session outside any git repository would.
function harnessEngine(on: On, fake: HarnessFake) {
  configFiles(on, HARNESS_FILES)
  const input = harnessInput(fake.input)
  on('session.cwd', async () => ({ value: WORK }))
  on('session.usage', async () => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: {
        window: 200_000,
        breakdown: {
          memoryFiles: [{ path: `${WORK}/CLAUDE.md`, type: 'Project', tokens: 1100 }],
          agents: [],
          mcpTools: input.breakdown?.mcpTools ?? [],
          skills: { totalSkills: 2, includedSkills: 2, tokens: 530, skillFrontmatter: input.breakdown?.skills ?? [] },
        },
      },
    } as never,
  }))
  on('command.list', async () => ({ value: [...(input.commands ?? [])] as never }))
  on('settings.read', async (_$, e) => ({
    value: (e.source === 'project'
      ? { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './guard.sh' }] }] } }
      : {}) as never,
  }))
  on('state.get', async (_$, e, next) => {
    const ref = e as { plugin?: string; key?: string }
    if (ref.plugin === 'engine' && ref.key === 'plugins') return { value: { value: input.plugins, version: 1 } as never }
    if (ref.plugin === 'engine' && ref.key === 'servers') return { value: { value: input.servers, version: 1 } as never }

    return next(e)
  })
  on('ui.copy', async (_$, e) => {
    fake.copied.push(e.text)
    return { value: { isCopied: true } as never }
  })
  on('fs.copy', async (_$, e) => {
    fake.copies.push([e.from, e.to])
    return { value: undefined }
  })
  // No git repository here; `mkdir` and `ln` answer as the system would, `ln` refused when asked.
  on('process.run', async (_$, e) => {
    fake.runs.push([...e.argv])
    if (e.argv[0] === 'git') return fail('fatal: not a git repository')
    if (e.argv[0] === 'ln' && fake.refuseLink) return fail('ln: Operation not permitted')

    return ok('')
  })
  on('ui.open', async () => ({ value: { isPlaced: true as const } }))
}

async function openHarness($: { command: { run: (args: never) => Promise<unknown> } }) {
  await $.command.run({ command: 'sc-pane', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as never)
}

test('FR-HARN-1 FR-HARN-5 FR-HARN-8 FR-HARN-9 outside a git repo the Harness tab lists the session, and Link makes the relative link', async ($, on) => {
  const fake: HarnessFake = { copied: [], copies: [], runs: [] }
  harnessEngine(on, fake)
  await openHarness($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    // The other tabs need a repository; the tabs stay, and Harness works here (FR-PANE-3).
    expect(await ui.find({ text: /This folder is not a git repository/ })).toBeDefined()
    await ui.press({ key: 'tab-harness' })
    expect(await ui.find({ key: 'harness-refresh' })).toBeDefined()
    expect(await ui.find({ text: /^● 2 skills · 2 commands · 1 hook · / })).toBeDefined()
    expect(await ui.find({ text: /^1 skill on disk is not loaded\.$/ })).toBeDefined()
    expect(await ui.find({ text: /^1 MCP server failed\.$/ })).toBeDefined()
    // Every section starts closed.
    const closed = (title: string) => (surface === 'desktop' ? `${title}, closed` : `▸ ${title}`)
    expect((await ui.find({ key: 'toggle:harness-skills' }))?.props.label).toBe(closed('SKILLS'))
    expect((await ui.find({ key: 'toggle:harness-hooks' }))?.props.label).toBe(closed('CLAUDE CODE HOOKS'))
    expect(await ui.find({ key: 'harness-item:skill:account::grilling' })).toBeUndefined()

    await ui.press({ key: 'toggle:harness-skills' })
    expect((await ui.find({ key: 'toggle:harness-skills' }))?.props.label).toBe('SKILLS')
    // This project's folder is open, the others closed (FR-HARN-12).
    expect(await ui.find({ key: 'harness-item:skill:project::vercel-react-best-practices' })).toBeDefined()
    expect(await ui.find({ key: 'harness-item:skill:account::grilling' })).toBeUndefined()
    await ui.press({ key: 'toggle:harness-skills:account' })
    expect(await ui.find({ key: 'harness-item:skill:account::grilling' })).toBeDefined()
    expect(await ui.find({ text: /^Not loaded$/ })).toBeDefined()
    // On a desktop the tokens have a column of their own, kept, empty, by a row with none; a label is never broken.
    const lines = nodesOf(await ui.drawn()).filter(node => node.type === 'Box' && /^harness-line:skill:/.test(node.props?.key ?? ''))
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      expect(nodesOf(line).filter(node => node.type === 'Box' && node.props?.width === 4.5)).toHaveLength(surface === 'desktop' ? 1 : 0)
    }
    const labels = lines.flatMap(nodesOf).filter(node => node.type === 'Text' && (node.children ?? []).join('') === 'Not loaded')
    expect(labels.map(node => node.props?.wrap)).toEqual(['truncate-end'])

    await ui.press({ key: 'harness-item:skill:project::vercel-react-best-practices' })
    expect(await ui.find({ text: /^Not loaded: it's only in \.agents\/skills/ })).toBeDefined()
    expect(await ui.find({ text: /^\.agents\/skills\/vercel-react-best-practices\/SKILL\.md$/ })).toBeDefined()
    expect((await ui.find({ key: 'harness-link' }))?.props.label).toBe('Link into .claude/skills')
    // Pressing the row again closes it.
    await ui.press({ key: 'harness-item:skill:project::vercel-react-best-practices' })
    expect(await ui.find({ key: 'harness-link' })).toBeUndefined()
    await ui.press({ key: 'toggle:harness-skills:account' })
    await ui.press({ key: 'toggle:harness-skills' })
    // Pane state outlives a mount: the next surface starts on Source Control again.
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }

  // Link: .claude/skills made, then the relative link, from the folder scanned.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab-harness' })
  await ui.press({ key: 'toggle:harness-skills' })
  await ui.press({ key: 'harness-item:skill:project::vercel-react-best-practices' })
  await ui.press({ key: 'harness-link' })
  expect(fake.runs.filter(argv => argv[0] !== 'git')).toEqual([
    ['mkdir', '-p', '.claude/skills'],
    ['ln', '-s', '../../.agents/skills/vercel-react-best-practices', '.claude/skills/vercel-react-best-practices'],
  ])
  // No /reload-skills in this session: it loads in the next one, and the row says so.
  expect(await ui.find({ text: /^Linked vercel-react-best-practices\. It loads in your next session\.$/ })).toBeDefined()
  expect(await ui.find({ text: /^Loads next session$/ })).toBeDefined()
  expect(await ui.find({ text: /^1 skill on disk is not loaded\.$/ })).toBeUndefined()
  await ui.unmount()
})

test('FR-HARN-12 NFR-16 every Harness section opens to folders: this project open, the rest closed, each lit as one row', async ($, on) => {
  const skills = [
    { name: 'release-notes', source: 'projectSettings', tokens: 30 },
    { name: 'find-skills', source: 'userSettings', tokens: 70 },
    { name: 'opensky-core:uncanny', source: 'plugin', pluginName: 'opensky-core', tokens: 320 },
  ]
  harnessEngine(on, {
    copied: [],
    copies: [],
    runs: [],
    input: {
      breakdown: { ...harnessInput().breakdown!, skills },
      plugins: [
        { name: 'opensky-core', scope: 'synced', state: 'enabled' },
        { name: 'team-tools', scope: 'project', state: 'enabled' },
      ],
    },
  })
  await openHarness($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-harness' })
    const nodes = async (type: string) => nodesOf(await ui.drawn()).filter(node => node.type === type)
    const wordsIn = (tree: unknown) => nodesOf(tree).filter(node => node.type === 'Text').map(node => (node.children ?? []).join(''))
    const foldersIn = async (section: string) =>
      (await nodes('Box'))
        .filter(node => (node.props?.key ?? '').startsWith(`harness-folder-line:${section}:`))
        .map(node => wordsIn(node).filter(word => word !== '▸' && word !== '▾').join(' '))

    await ui.press({ key: 'toggle:harness-skills' })
    expect(await foldersIn('harness-skills')).toEqual(['This project 2', 'All your projects 1', 'Plugin: opensky-core 1'])
    expect(await ui.find({ key: 'harness-item:skill:project::release-notes' })).toBeDefined()
    expect(await ui.find({ key: 'harness-item:skill:user::find-skills' })).toBeUndefined()
    // The folder says where its rows come from, so they don't.
    expect(await ui.find({ text: /^Project$/ })).toBeUndefined()

    const line = (await nodes('Box')).find(node => node.props?.key === 'harness-folder-line:harness-skills:user')
    expect(nodesOf(line).filter(node => node.type === 'Button').map(node => node.props?.key)).toEqual(['toggle:harness-skills:user'])
    if (surface === 'desktop') {
      expect(line?.props?.height).toBe(1.4)
      expect((await ui.find({ key: 'toggle:harness-skills:user' }))?.props.label).toBe('All your projects, closed')
    } else {
      expect(wordsIn(line)[0]).toBe('▸')
    }

    // Each folder turns on its own, and stays as it was left while its section is closed.
    await ui.press({ key: 'toggle:harness-skills:user' })
    await ui.press({ key: 'toggle:harness-skills:project' })
    await ui.press({ key: 'toggle:harness-skills' })
    expect(await foldersIn('harness-skills')).toEqual([])
    await ui.press({ key: 'toggle:harness-skills' })
    expect(await ui.find({ key: 'harness-item:skill:user::find-skills' })).toBeDefined()
    expect(await ui.find({ key: 'harness-item:skill:project::release-notes' })).toBeUndefined()
    await ui.press({ key: 'toggle:harness-skills:user' })
    await ui.press({ key: 'toggle:harness-skills:project' })
    await ui.press({ key: 'toggle:harness-skills' })

    // Hooks, plugins and servers too. A plugin keeps the key of its place in the whole list.
    await ui.press({ key: 'toggle:harness-hooks' })
    expect(await foldersIn('harness-hooks')).toEqual(['This project 1'])
    await ui.press({ key: 'toggle:harness-hooks' })
    await ui.press({ key: 'toggle:harness-plugins' })
    expect(await foldersIn('harness-plugins')).toEqual(['This project 1', 'From claude.ai 1'])
    expect(await ui.find({ key: 'harness-plugin:1' })).toBeDefined()
    expect(await ui.find({ key: 'harness-plugin:0' })).toBeUndefined()
    await ui.press({ key: 'toggle:harness-plugins' })

    // Nothing of the project's own is said in the folder's place, and an empty section is None.
    await ui.press({ key: 'toggle:harness-servers' })
    expect(await foldersIn('harness-servers')).toEqual(['All your projects 2'])
    expect(await ui.find({ text: 'None from this project.' })).toBeDefined()
    await ui.press({ key: 'toggle:harness-servers' })
    await ui.press({ key: 'toggle:harness-agents' })
    expect(await ui.find({ text: 'None.' })).toBeDefined()
    expect(await ui.find({ text: 'None from this project.' })).toBeUndefined()
    await ui.press({ key: 'toggle:harness-agents' })

    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('BR-5 NFR-2 NFR-4 many plugins with long names and every folder open are accepted', async ($, on) => {
  // 600 rows: the engine draws 100,000 characters of a pane, which about 800 rows reach.
  const names = Array.from({ length: 12 }, (_, i) => `plugin-${i}${i === 3 ? `\u0007${'long-'.repeat(30)}` : ''}`)
  const skills = names.flatMap(plugin => Array.from({ length: 60 }, (_, i) => ({ name: `${plugin}:skill-${i}`, source: 'plugin', pluginName: plugin, tokens: 100 })))
  harnessEngine(on, { copied: [], copies: [], runs: [], input: { breakdown: { ...harnessInput().breakdown!, skills } } })
  await openHarness($)

  // Pane state outlives a mount, so the folders the first surface opens are open on the others.
  for (const [index, surface] of (['desktop', 'terminal', 'vscode', 'mobile'] as const).entries()) {
    const ui = await $.ui.mount({ ...PANE, surface })
    if (index === 0) {
      await ui.press({ key: 'tab-harness' })
      await ui.press({ key: 'toggle:harness-skills' })
      for (const name of names) await ui.press({ key: `toggle:harness-skills:plugin:${name}` })
    }
    const buttons = nodesOf(await ui.drawn()).filter(node => node.type === 'Button')
    expect(buttons.filter(node => /^harness-item:skill:plugin:/.test(node.props?.key ?? ''))).toHaveLength(600)
    expect(new Set(buttons.map(node => node.props?.key)).size).toBe(buttons.length)
    // The last section is still drawn under them.
    expect(await ui.find({ key: 'toggle:harness-servers' })).toBeDefined()
    await ui.unmount()
  }
})

test('FR-HARN-8 a refused link offers a copy, which copies the skill file by file after the question', async ($, on) => {
  const fake: HarnessFake = { refuseLink: true, copied: [], copies: [], runs: [] }
  harnessEngine(on, fake)
  await openHarness($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-harness' })
  await ui.press({ key: 'toggle:harness-skills' })
  await ui.press({ key: 'harness-item:skill:project::vercel-react-best-practices' })
  await ui.press({ key: 'harness-link' })
  expect(await ui.find({ text: /^Copy vercel-react-best-practices into \.claude\/skills instead\? The copy won't follow updates/ })).toBeDefined()
  expect(fake.copies).toEqual([])
  await ui.press({ key: 'harness-link-copy' })
  expect(fake.copies).toEqual([[AGENTS_SKILL, `${WORK}/.claude/skills/vercel-react-best-practices/SKILL.md`]])
  expect(await ui.find({ text: /^Copied vercel-react-best-practices\. It loads in your next session\.$/ })).toBeDefined()
  await ui.unmount()
})

test('FR-HARN-6 FR-HARN-7 FR-HARN-11 View file draws the file, Copy path copies, plugin items say why they cannot, and reading runs no hook', async ($, on) => {
  const fake: HarnessFake = { copied: [], copies: [], runs: [] }
  harnessEngine(on, fake)
  await openHarness($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-harness' })
    await ui.press({ key: 'toggle:harness-commands' })
    await ui.press({ key: 'harness-item:command:project::ship' })
    expect(await ui.find({ text: /^Ship the branch$/ })).toBeDefined()
    // Icons alone on a desktop; no symbol stands for them, so the terminal keeps the words.
    expect((await ui.find({ key: 'harness-view' }))?.props.label).toBe('View file')
    expect((await ui.find({ key: 'harness-copy' }))?.props.label).toBe('Copy path')
    if (surface === 'desktop') {
      expect(iconsIn(await ui.drawn(), 'harness-view')).toEqual(['fileText'])
      expect(iconsIn(await ui.drawn(), 'harness-copy')).toEqual(['copy'])
    }
    await ui.press({ key: 'harness-copy' })
    if (surface === 'desktop') expect(iconsIn(await ui.drawn(), 'harness-copy')).toEqual(['check'])
    expect(fake.copied.at(-1)).toBe(`${WORK}/.claude/commands/ship.md`)
    expect((await ui.find({ key: 'harness-copy' }))?.props.label).toBe('Copied')

    await ui.press({ key: 'harness-view' })
    expect((await ui.find({ key: 'harness-file-text' }))?.props.text).toBe('Run the checks, then push.')
    expect(await ui.find({ text: /^Read-only here: ask Claude to change it\.$/ })).toBeDefined()
    expect(await ui.find({ key: 'toggle:harness-commands' })).toBeUndefined()
    await ui.press({ key: 'harness-back' })
    expect(await ui.find({ key: 'harness-file-text' })).toBeUndefined()

    // A plugin's command: no path, so both buttons are dimmed and say why.
    await ui.press({ key: 'toggle:harness-commands:plugin:sc-pane' })
    await ui.press({ key: 'harness-item:command:plugin:sc-pane:sc-pane' })
    expect((await ui.find({ key: 'harness-view' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'harness-view' })
    expect(await ui.find({ text: /^Claude Code doesn't tell the pane where a plugin's files are\.$/ })).toBeDefined()
    await ui.press({ key: 'dismiss' })
    await ui.press({ key: 'harness-item:command:plugin:sc-pane:sc-pane' })
    await ui.press({ key: 'toggle:harness-commands:plugin:sc-pane' })
    await ui.press({ key: 'toggle:harness-commands' })

    // Hooks by settings file, with the note on plugin hooks; listing them runs none.
    await ui.press({ key: 'toggle:harness-hooks' })
    expect(await ui.find({ key: 'harness-hook:project:PreToolUse:0:0' })).toBeDefined()
    expect(await ui.find({ text: /^\.\/guard\.sh$/ })).toBeDefined()
    expect(await ui.find({ text: /^Hooks that plugins add aren't shown/ })).toBeDefined()
    await ui.press({ key: 'toggle:harness-hooks' })

    await ui.press({ key: 'toggle:harness-servers' })
    await ui.press({ key: 'toggle:harness-servers:user' })
    expect(await ui.find({ text: /^Failed$/ })).toBeDefined()
    await ui.press({ key: 'toggle:harness-servers:user' })
    await ui.press({ key: 'toggle:harness-servers' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
  expect(fake.runs.filter(argv => argv[0] !== 'git')).toEqual([])
})

// Pull requests (FR-PR-*). Each host's answers have the shape its tool documents or its source shows; none was recorded
// from a live repository yet (OPEN-34).
const NOW = Date.parse('2026-12-23T12:00:00Z')

function remoteOn(host: PullHost | null, path: string, server = ''): PullRemote {
  const known = { github: 'github.com', azure: 'dev.azure.com', gitlab: 'gitlab.com', bitbucket: 'bitbucket.org' }

  return { name: 'origin', server: server || (host ? known[host] : 'git.example.ie'), path, host }
}

function pullOf(id: number, change: Partial<PullRequest> = {}): PullRequest {
  return {
    id,
    title: `Pull ${id}`,
    author: 'mkelly',
    isMine: false,
    isWaiting: false,
    source: `feature/${id}`,
    target: 'main',
    fork: null,
    isDraft: false,
    createdAt: NOW - id * 3_600_000,
    url: `https://github.com/example/portal/pull/${id}`,
    ...change,
  }
}

const GH_LIST = [
  {
    number: 128,
    title: 'Add Irish\tlocale strings',
    author: { login: 'me', is_bot: false },
    headRefName: 'feature/scm',
    baseRefName: 'main',
    isDraft: false,
    createdAt: '2026-12-23T10:00:00Z',
    url: 'https://github.com/example/portal/pull/128',
    isCrossRepository: false,
    headRepositoryOwner: { login: 'example' },
  },
  {
    number: 127,
    title: 'Retry failed document uploads',
    author: { login: 'mkelly' },
    headRefName: 'fix/upload-retry',
    baseRefName: 'main',
    isDraft: false,
    createdAt: '2026-12-23T07:00:00Z',
    url: 'https://github.com/example/portal/pull/127',
    isCrossRepository: true,
    headRepositoryOwner: { login: 'mkelly' },
  },
  {
    number: 121,
    title: 'Split the settings page into tabs',
    author: { login: 'me' },
    headRefName: 'feature/settings-tabs',
    baseRefName: 'main',
    isDraft: true,
    createdAt: '2026-12-21T07:00:00Z',
    url: 'https://github.com/example/portal/pull/121',
    isCrossRepository: false,
    headRepositoryOwner: { login: 'example' },
  },
  {
    number: 126,
    title: 'Bump the build image to Node 22',
    author: { login: 'app/renovate', is_bot: true },
    headRefName: 'renovate/node-22',
    baseRefName: 'main',
    isDraft: false,
    createdAt: '2026-12-23T03:00:00Z',
    url: 'http://github.com/example/portal/pull/126',
    isCrossRepository: false,
    headRepositoryOwner: { login: 'example' },
  },
]

const LONG_BODY = ['<!-- template\nnotes -->', 'Adds the Irish strings.\r', '', ...Array.from({ length: 12 }, (_, i) => `- point ${i + 1}`)].join('\n')

const GH_VIEW = {
  body: LONG_BODY,
  reviewDecision: 'REVIEW_REQUIRED',
  reviewRequests: [{ __typename: 'User', login: 'aobrien' }],
  reviews: [],
}

// `gh pr checks`, one entry a check whatever started it.
const GH_CHECKS = [
  { bucket: 'fail', name: 'unit-tests' },
  { bucket: 'pass', name: 'lint' },
  { bucket: 'pending', name: 'e2e' },
  { bucket: 'pass', name: 'deploy/preview' },
  { bucket: 'skipping', name: 'triage' },
]

const AZ_LIST = [
  {
    pullRequestId: 412,
    title: 'Fix the date format in exports',
    description: 'Exports now use the ISO format.',
    isDraft: false,
    creationDate: '2026-12-22T12:00:00.123456+00:00',
    createdBy: { displayName: 'Sample Author', uniqueName: 'Sample@Example.com', id: 'a' },
    sourceRefName: 'refs/heads/fix/export-dates',
    targetRefName: 'refs/heads/main',
    forkSource: { name: 'refs/heads/fix/export-dates', repository: { name: 'portal-fork' } },
    reviewers: [{ displayName: 'Me', uniqueName: 'Me@Example.com', vote: 0 }],
  },
  {
    pullRequestId: 411,
    title: 'Move the case search',
    isDraft: true,
    creationDate: '2026-12-20T12:00:00+00:00',
    createdBy: { displayName: 'Me', uniqueName: 'Me@Example.com', id: 'b' },
    sourceRefName: 'refs/heads/feature/case-search',
    targetRefName: 'refs/heads/release/2.0',
    forkSource: null,
    reviewers: [{ displayName: 'Sample Reviewer', uniqueName: 'other@example.com', vote: 10 }],
  },
  {
    pullRequestId: 410,
    title: 'Already reviewed',
    isDraft: false,
    creationDate: '2026-12-19T12:00:00+00:00',
    createdBy: { displayName: 'Sample Author', uniqueName: 'sample@example.com', id: 'a' },
    sourceRefName: 'refs/heads/feature/reviewed',
    targetRefName: 'refs/heads/main',
    forkSource: null,
    reviewers: [{ displayName: 'Me', uniqueName: 'me@example.com', vote: 10 }],
  },
]

const GL_LIST = [
  {
    iid: 12,
    title: 'Correct the plural rules',
    author: { username: 'aobrien' },
    source_branch: 'fix/ga-plurals',
    target_branch: 'main',
    draft: false,
    created_at: '2026-12-23T11:40:00.000Z',
    web_url: 'https://gitlab.com/example/apps/portal/-/merge_requests/12',
    source_project_id: 7,
    target_project_id: 5,
    reviewers: [{ username: 'me' }],
  },
]

const BB_ITEM = {
  id: 7,
  title: 'Log the correlation id',
  draft: false,
  author: { display_name: 'Sample Author', nickname: 'sauthor' },
  created_on: '2026-12-19T12:00:00.000000+00:00',
  links: { html: { href: 'https://bitbucket.org/example/portal/pull-requests/7' } },
  source: { branch: { name: 'feature/correlation-id' }, repository: { full_name: 'example/portal' } },
  destination: { branch: { name: 'main' } },
}

test('FR-PR-2 FR-PR-3 a remote is matched to its host by its address, and only the names a repository can have pass', () => {
  const read = (url: string, own = {}) => pullRemotes(`origin\t${url} (fetch)\norigin\t${url} (push)\n`, own).map(one => [one.host, one.server, one.path])

  for (const url of ['https://github.com/example/portal.git', 'git@github.com:example/portal.git', 'ssh://git@ssh.github.com:443/example/portal.git', 'https://GitHub.com/example/portal/']) {
    expect([url, read(url)]).toEqual([url, [['github', 'github.com', 'example/portal']]])
  }
  for (const url of [
    'https://org@dev.azure.com/org/My%20Project/_git/portal',
    'git@ssh.dev.azure.com:v3/org/My%20Project/portal',
    'https://org.visualstudio.com/DefaultCollection/My%20Project/_git/portal',
    'org@vs-ssh.visualstudio.com:v3/org/My%20Project/portal',
    'https://dev.azure.com/org/My%20Project/_git/_full/portal',
  ]) {
    expect([url, read(url)]).toEqual([url, [['azure', 'dev.azure.com', 'org/My Project/portal']]])
  }
  // A repository named like its project may leave the project out.
  expect(read('https://dev.azure.com/org/_git/portal')).toEqual([['azure', 'dev.azure.com', 'org/portal/portal']])
  expect(read('git@gitlab.com:example/apps/portal.git')).toEqual([['gitlab', 'gitlab.com', 'example/apps/portal']])
  expect(read('https://user:secret@bitbucket.org/example/portal.git')).toEqual([['bitbucket', 'bitbucket.org', 'example/portal']])

  // A server of the person's own is known only when their file names it.
  expect(read('git@git.example.ie:team/portal.git')).toEqual([[null, 'git.example.ie', 'team/portal']])
  expect(read('git@git.example.ie:team/portal.git', { 'git.example.ie': 'gitlab' })).toEqual([['gitlab', 'git.example.ie', 'team/portal']])

  // Folders, Windows drives, and names a command line could read as more than a name.
  for (const url of ['/srv/git/portal.git', '../portal', 'C:/repos/portal', 'C:\\repos\\portal', 'https://github.com/example', 'https://dev.azure.com/org/a&calc/_git/portal', 'https://dev.azure.com/org/%22x%22/_git/portal', 'https://github.com/--flag/portal', 'https://github.com/../portal^']) {
    expect([url, read(url)]).toEqual([url, []])
  }

  // One remote per repository, origin first.
  const listed = [
    'fork\thttps://github.com/me/portal.git (fetch)',
    'same\tgit@github.com:example/portal.git (fetch) [blob:none]',
    'origin\thttps://github.com/example/portal.git (fetch)',
    '-x\thttps://github.com/bad/name.git (fetch)',
  ]
  expect(pullRemotes(listed.join('\n'), {}).map(one => [one.name, one.path])).toEqual([
    ['origin', 'example/portal'],
    ['fork', 'me/portal'],
  ])
})

test('FR-PR-2 an SSH nickname is read as the server it stands for, and only names ssh takes as a server are asked about', () => {
  const listed = (...urls: string[]) => urls.map((url, at) => `r${at}\t${url} (fetch)\nr${at}\t${url} (push)\n`).join('')
  // Asked once a name, as it is written; never for a host already known, another kind of address, or an option.
  const urls = ['git@Github-Work:team/app.git', 'ssh://git@Github-Work/team/api.git', 'git@github.com:a/b.git', 'https://git.example.ie/a/b.git', 'git@-oProxyCommand=x:a/b.git', 'git@a;b:a/b.git', '/srv/git/portal.git', 'C:/repos/portal']
  expect(sshNicknames(listed(...urls), {})).toEqual(['Github-Work'])
  expect(sshNicknames(listed('git@git.example.ie:a/b.git'), {})).toEqual(['git.example.ie'])
  expect(sshNicknames(listed('git@git.example.ie:a/b.git'), { 'git.example.ie': 'gitlab' })).toEqual([])

  expect(sshServerIn('user git\r\nhostname GitHub.com\r\nport 22\r\n')).toBe('github.com')
  expect(sshServerIn('canonicalizehostname false\nport 22\n')).toBeNull()

  const read = (url: string, server: string, own = {}) =>
    pullRemotes(listed(url), own, new Map(sshNicknames(listed(url), own).map(name => [name, server]))).map(one => [one.host, one.server, one.path])
  expect(read('git@Github-Work:team/app.git', 'github.com')).toEqual([['github', 'github.com', 'team/app']])
  expect(read('git@github.com-work:team/app.git', 'ssh.github.com')).toEqual([['github', 'github.com', 'team/app']])
  expect(read('git@azure-work:v3/org/My%20Project/portal', 'ssh.dev.azure.com')).toEqual([['azure', 'dev.azure.com', 'org/My Project/portal']])
  expect(read('git@bb:example/portal.git', 'altssh.bitbucket.org')).toEqual([['bitbucket', 'bitbucket.org', 'example/portal']])
  expect(read('git@work:team/portal.git', 'git.example.ie', { 'git.example.ie': 'gitlab' })).toEqual([['gitlab', 'git.example.ie', 'team/portal']])
  // A nickname for a server nobody named asks about the server, which is the name the setting takes.
  expect(read('git@work:team/portal.git', 'git.example.ie')).toEqual([[null, 'git.example.ie', 'team/portal']])
  // A server's own name keeps standing for it, whatever address its SSH settings lead to.
  expect(read('git@git.example.ie:team/portal.git', '10.0.0.5')).toEqual([[null, 'git.example.ie', 'team/portal']])
  expect(read('git@git.example.ie:team/portal.git', '10.0.0.5', { 'git.example.ie': 'gitlab' })).toEqual([['gitlab', 'git.example.ie', 'team/portal']])

  // The same repository under a nickname and its own name is one.
  const both = 'work\tgit@github-work:team/app.git (fetch)\norigin\thttps://github.com/team/app.git (fetch)\n'
  expect(pullRemotes(both, {}, new Map([['github-work', 'github.com']])).map(one => one.name)).toEqual(['origin'])
})

test('FR-PR-3 FR-CFG-1 pullRequests.hosts works in your own file only', () => {
  const file = JSON.stringify({ pullRequests: { hosts: { 'Git.Example.ie': 'gitlab' } } })
  const mine = parseConfig(file, 'user')
  expect(mine.problems).toEqual([])
  expect(resolveSettings({ model: 'haiku', includeBody: true }, [{ ...mine.layer, source: 'user' }]).pullHosts).toEqual({ 'git.example.ie': 'gitlab' })

  const theirs = parseConfig(file, 'repo')
  expect(theirs.problems).toEqual(['pullRequests works in your own sc-pane.json only'])
  expect(theirs.layer.pullRequests).toBeUndefined()
  // Even a layer that somehow held one is not read from the repository's file.
  expect(resolveSettings({ model: 'haiku', includeBody: true }, [{ ...mine.layer, source: 'repo' }]).pullHosts).toEqual({})

  expect(parseConfig('{"pullRequests":{"hosts":{"git.example.ie":"bitbucket"}}}').problems).toHaveLength(1)
  expect(parseConfig('{"pullRequests":{"hosts":{"https://git.example.ie":"gitlab"}}}').problems).toHaveLength(1)
  expect(parseConfig('{"pullRequests":{"token":"x"}}').problems).toHaveLength(1)
})

test('FR-PR-4 NFR-2 each host\'s list reads into one shape, and an answer in another shape is a failure', () => {
  const github = parsePulls(remoteOn('github', 'example/portal'), GH_LIST)
  expect(github.map(one => one.id)).toEqual([128, 127, 126, 121])
  expect(github[0]).toMatchObject({ title: 'Add Irish locale strings', author: 'me', source: 'feature/scm', target: 'main', fork: null, createdAt: Date.parse('2026-12-23T10:00:00Z') })
  expect(github[1]?.fork).toBe('mkelly')
  // An app's own name, and a page that is not https left out.
  expect([github[2]?.author, github[2]?.url]).toEqual(['renovate', ''])
  const marked = markOwn(github, { mine: pullIds([{ number: 128 }, { number: 121 }]), waiting: pullIds([{ number: 127 }, { number: 121 }]) })
  expect(marked.map(one => [one.id, one.isMine, one.isWaiting])).toEqual([[128, true, false], [127, false, true], [126, false, false], [121, true, false]])
  expect('authorId' in (marked[0] ?? {})).toBe(false)

  const azureRemote = remoteOn('azure', 'org/My Project/portal')
  const azure = parsePulls(azureRemote, AZ_LIST)
  expect(azure[0]).toMatchObject({ id: 412, source: 'fix/export-dates', target: 'main', fork: '', url: 'https://dev.azure.com/org/My%20Project/_git/portal/pullrequest/412' })
  expect(azure[1]).toMatchObject({ id: 411, isDraft: true, target: 'release/2.0', fork: null })
  // A review already given does not wait, whatever `--reviewer me` lists.
  const me = signedInAs('azure', { user: { name: 'ME@example.com' } })
  const azureMarked = markOwn(azure, { mine: new Set([411]), waiting: new Set([412, 410]), me })
  expect(azureMarked.map(one => [one.id, one.isMine, one.isWaiting])).toEqual([[412, false, true], [411, true, false], [410, false, false]])

  const gitlab = markOwn(parsePulls(remoteOn('gitlab', 'example/apps/portal'), GL_LIST), { me: signedInAs('gitlab', { username: 'me' }) })
  expect(gitlab[0]).toMatchObject({ id: 12, isWaiting: true, isMine: false, fork: '' })

  // Bitbucket's tool documents no shape, so a list is found bare or wrapped, and with either way of naming things.
  const flat = { id: 8, title: 'Flat', author: 'Someone', createdAt: '2026-12-20T12:00:00Z', sourceBranch: 'a', destinationBranch: 'main', url: 'https://bitbucket.org/example/portal/pull-requests/8' }
  const bitbucket = remoteOn('bitbucket', 'example/portal')
  for (const wrap of [(items: unknown[]) => items, (items: unknown[]) => ({ ok: true, data: { items } }), (items: unknown[]) => ({ data: items }), (items: unknown[]) => ({ values: items })]) {
    const read = parsePulls(bitbucket, wrap([BB_ITEM, flat]))
    expect(read.map(one => [one.id, one.source, one.target, one.fork])).toEqual([[8, 'a', 'main', null], [7, 'feature/correlation-id', 'main', null]])
  }
  expect(parsePulls(bitbucket, [{ ...BB_ITEM, source: { ...BB_ITEM.source, repository: { full_name: 'someone/portal' } } }])[0]?.fork).toBe('someone')

  // Nothing open is an empty list; anything else unreadable must not look like one.
  expect(parsePulls(bitbucket, { data: { items: [] } })).toEqual([])
  for (const answer of [{ ok: true }, null, 'text', [{ unknown: 1 }]]) expect(() => parsePulls(bitbucket, answer)).toThrow(/shape the pane does not know/)
})

test('FR-PR-6 each pull request stands in the first section that fits, newest first', () => {
  const pulls = [
    pullOf(1, { source: 'feature/scm', isMine: true }),
    pullOf(2, { source: 'feature/scm', fork: 'someone' }),
    pullOf(3, { isWaiting: true }),
    pullOf(4, { isMine: true, isDraft: true }),
    pullOf(5, { source: 'main' }),
  ]
  const sections = groupPulls(pulls, ['feature/scm'])
  expect(sections.map(section => [section.title, section.pulls.map(one => one.id)])).toEqual([
    ['This branch', [1]],
    ['Waiting for your review', [3]],
    ['Yours', [4]],
    ['Other open', [2, 5]],
  ])
  expect(groupPulls([pullOf(9)], ['main']).map(section => section.id)).toEqual(['prs-other'])

  // The branch goes by its upstream's name too, unless that is the branch new work starts from.
  expect(branchNames({ branch: 'mine', upstream: 'origin/feature/theirs', defaultBranch: 'main' })).toEqual(['mine', 'feature/theirs'])
  expect(branchNames({ branch: 'mine', upstream: 'origin/main', defaultBranch: 'main' })).toEqual(['mine'])

  const minute = 60_000
  expect([0.5, 20, 5 * 60, 3 * 24 * 60, 21 * 24 * 60, 130 * 24 * 60, 800 * 24 * 60].map(ago => pullAge(NOW - ago * minute, NOW))).toEqual(['now', '20m', '5h', '3d', '3w', '4mo', '2y'])
  expect(pullAge(0, NOW)).toBe('')
  expect([null, 'mkelly', ''].map(fork => sourceLabel(pullOf(1, { fork })))).toEqual(['feature/1', 'mkelly:feature/1', 'fork: feature/1'])
})

test('FR-PR-7 the review and checks lines say what stops a merge first', () => {
  const none = { approved: 0, refusedBy: [], waiting: 0, needsMore: false }
  expect(reviewLine({ ...none, waiting: 1 })).toEqual({ text: '● Review: waiting for 1 reviewer', tone: 'dim' })
  expect(reviewLine({ ...none, approved: 1 })).toEqual({ text: '● Review: approved by 1', tone: 'success' })
  expect(reviewLine({ ...none, approved: 1, waiting: 2 })).toEqual({ text: '● Review: approved by 1, waiting for 2', tone: 'dim' })
  expect(reviewLine({ ...none, approved: 3, refusedBy: ['mkelly', 'aobrien'] })).toEqual({ text: '● Review: changes requested by mkelly and 1 more', tone: 'warning' })
  const check = (state: 'passed' | 'failed' | 'running' | 'skipped', name: string = state) => ({ name, state })
  expect(checksLine([])).toEqual({ text: '● No checks', tone: 'dim' })
  expect(checksLine([check('passed'), check('passed'), check('passed')])).toEqual({ text: '● Checks: 3 passed', tone: 'success' })
  expect(checksLine([check('failed', 'unit-tests'), check('running'), check('passed')])).toEqual({ text: '● Checks: 1 of 3 failed (unit-tests)', tone: 'warning' })
  expect(checksLine([check('failed', 'a'), check('failed', 'b'), check('failed', 'c')]).text).toBe('● Checks: 3 of 3 failed (a, b, …)')
  expect(checksLine([check('running', 'pipeline')])).toEqual({ text: '● Checks: still running (pipeline)', tone: 'dim' })

  // A skipped check is counted apart, and is not one of those that ran.
  expect(checksLine([check('passed'), check('passed'), check('skipped')])).toEqual({ text: '● Checks: 2 passed, 1 skipped', tone: 'success' })
  expect(checksLine([check('failed', 'lint'), check('passed'), check('skipped')]).text).toBe('● Checks: 1 of 2 failed (lint)')
  expect(checksLine([check('skipped'), check('skipped')])).toEqual({ text: '● Checks: 2 skipped', tone: 'dim' })

  const github = parseDetails('github', [GH_VIEW, GH_CHECKS])
  expect(github.review?.text).toBe('● Review: waiting for 1 reviewer')
  expect(github.checks?.text).toBe('● Checks: 1 of 4 failed (unit-tests)')
  expect(github.body.startsWith('Adds the Irish strings.\n')).toBe(true)
  expect(parseDetails('github', [GH_VIEW, []]).checks?.text).toBe('● No checks')
  expect(parseDetails('github', [GH_VIEW, undefined]).checks).toBeNull()

  // Each person's last word counts: past a comment, and past being asked again, which leaves changes asked for standing.
  const review = (login: string, state: string, day: number) => ({ author: { login }, state, submittedAt: `2026-12-0${day}T10:00:00Z` })
  const reviewed = (reviews: unknown[], more: object = {}) => parseDetails('github', [{ ...GH_VIEW, reviewRequests: [], reviews, ...more }, []]).review?.text
  const askedAgain = { reviewRequests: [{ login: 'mkelly' }], reviewDecision: 'CHANGES_REQUESTED' }
  expect(reviewed([review('mkelly', 'CHANGES_REQUESTED', 1), review('mkelly', 'COMMENTED', 2)], askedAgain)).toBe('● Review: changes requested by mkelly')
  expect(reviewed([review('mkelly', 'APPROVED', 3), review('mkelly', 'CHANGES_REQUESTED', 1)], { reviewDecision: 'APPROVED' })).toBe('● Review: approved by 1')
  expect(reviewed([review('mkelly', 'APPROVED', 1)], { reviewRequests: [{ login: 'mkelly' }] })).toBe('● Review: waiting for 1 reviewer')
  expect(reviewed([review('mkelly', 'DISMISSED', 1)])).toBe('● Review: needed, nobody asked yet')
  expect(reviewed([], { reviewDecision: 'CHANGES_REQUESTED' })).toBe('● Review: changes requested')

  const policies = [
    { status: 'rejected', configuration: { type: { displayName: 'Build' }, settings: { displayName: 'PR build' } } },
    { status: 'approved', configuration: { type: { displayName: 'Work item linking' }, settings: {} } },
    { status: 'queued', configuration: { type: { displayName: 'Minimum number of reviewers' }, settings: {} } },
  ]
  const azure = parseDetails('azure', [{ ...AZ_LIST[1], description: 'Moves it.' }, policies])
  expect([azure.body, azure.review?.text, azure.checks?.text]).toEqual(['Moves it.', '● Review: approved by 1', '● Checks: 1 of 2 failed (PR build)'])
  // A call that failed leaves its line out rather than saying there is nothing.
  expect(parseDetails('azure', [AZ_LIST[1], undefined]).checks).toBeNull()

  const gitlab = parseDetails('gitlab', [
    { description: 'Plurals.', head_pipeline: { status: 'running' }, reviewers: [{ username: 'me' }, { username: 'x' }] },
    { approvals_left: 1, approved_by: [{ user: { username: 'x' } }] },
  ])
  expect([gitlab.body, gitlab.review?.text, gitlab.checks?.text]).toEqual(['Plurals.', '● Review: approved by 1, waiting for 1', '● Checks: still running (pipeline)'])

  const bitbucket = parseDetails('bitbucket', [
    { data: { ...BB_ITEM, description: 'Logs it.', participants: [{ role: 'REVIEWER', approved: true, user: { display_name: 'A' } }, { role: 'PARTICIPANT', approved: false }], statuses: [{ name: 'build', state: 'SUCCESSFUL' }] } },
  ])
  expect([bitbucket.body, bitbucket.review?.text, bitbucket.checks?.text]).toEqual(['Logs it.', '● Review: approved by 1', '● Checks: passed (build)'])

  // A description: comments out, cut for the start, and nothing lost when it is short.
  expect(pullBody('a\u0007b<!-- x\ny -->\r\n\n\n\nc')).toBe('a b\n\nc')
  expect(pullBody('x'.repeat(30_000))).toHaveLength(20_001)
  expect(bodyStart('short\ntext')).toBe('short\ntext')
  expect(bodyStart(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n')).split('\n')).toHaveLength(8)
  expect(bodyStart('word '.repeat(300)).length).toBeLessThan(605)
})

test('FR-PR-5 a failed call is told apart: not signed in, an extension missing, or a plain failure', () => {
  const failed = (exitCode: number, stderr: string, stdout = '') => ({ exitCode, stdout, stderr })
  const cases: [PullHost, ReturnType<typeof failed>, string | null][] = [
    ['github', failed(4, 'To get started with GitHub CLI, please run:  gh auth login'), 'signedOut'],
    ['github', failed(1, 'HTTP 401: Bad credentials (https://api.github.com/graphql)'), 'signedOut'],
    ['github', failed(1, 'error connecting to github.com\ncheck your internet connection'), null],
    ['azure', failed(2, "ERROR: 'repos' is misspelled or not recognized by the system."), 'noExtension'],
    ['azure', failed(1, 'ERROR: Before you can run Azure DevOps commands, you need to run the login command(az login if using AAD/MSA identity else az devops login if using PAT token) to setup credentials.'), 'signedOut'],
    ['azure', failed(1, 'ERROR: TF401019: The Git repository does not exist'), null],
    ['gitlab', failed(1, 'ERROR: 401 Unauthorized'), 'signedOut'],
    ['bitbucket', failed(77, '', '{"ok":false,"error":{"code":"AUTH_INVALID"}}'), 'signedOut'],
    ['bitbucket', failed(1, 'connect ETIMEDOUT'), null],
  ]
  for (const [host, answer, kind] of cases) expect([host, answer.stderr, setupProblem(host, answer)]).toEqual([host, answer.stderr, kind])
  expect(refusedTokenIn('  X Failed to log in to github.com using token (GITHUB_TOKEN)\n  - The token in GITHUB_TOKEN is invalid.')).toBe('GITHUB_TOKEN')
  expect(refusedTokenIn('  - The token in default is invalid.')).toBeNull()

  const words = (kind: 'noCli' | 'signedOut' | 'noExtension' | 'unknownHost', remote: PullRemote) => setupWords({ kind, refusedToken: null }, remote)
  expect(words('noCli', remoteOn('bitbucket', 'a/b'))).toMatchObject({ title: 'Teamwork Graph CLI not found', command: 'twg login\ntwg setup bitbucket' })
  expect(words('noCli', remoteOn('azure', 'a/b/c')).command).toBe('az extension add --name azure-devops\naz login')
  expect(words('signedOut', remoteOn('github', 'a/b', 'git.example.ie')).command).toBe('gh auth login --hostname git.example.ie')
  expect(words('unknownHost', remoteOn(null, 'a/b')).title).toBe('Which host is git.example.ie?')
})

test('FR-PR-4 FR-PR-8 FR-PR-11 the calls only read, and a branch name reaches git as a ref alone', () => {
  const remotes = [
    remoteOn('github', 'example/portal'),
    remoteOn('github', 'example/portal', 'git.example.ie'),
    remoteOn('azure', 'org/My Project/portal'),
    remoteOn('gitlab', 'example/apps/portal'),
    remoteOn('bitbucket', 'example/portal'),
  ]
  for (const remote of remotes) {
    const { list, own } = listCalls(remote)
    for (const call of [list, ...Object.values(own), ...detailCalls(remote, 7)]) {
      // The commands that only list or show, and for glab's plain requests, no option that makes one a write.
      expect(call.join(' ')).toMatch(/^(gh pr (list|view|checks)|az (repos pr (list|show|policy list)|account show)|glab api|twg bitbucket pull-requests (query|get))\b/)
      expect(call.filter(arg => /^(-X|--method|-f|-F|--field|--raw-field|--input|--web|--open)$/.test(arg))).toEqual([])
    }
  }
  expect(listCalls(remotes[1]!).list.slice(3, 5)).toEqual(['-R', 'git.example.ie/example/portal'])
  expect(listCalls(remotes[2]!).list).toContain('My Project')
  expect(listCalls(remotes[3]!).list.at(-1)).toBe('projects/example%2Fapps%2Fportal/merge_requests?state=opened&per_page=100')

  expect(pullRefs('github', pullOf(7, { fork: 'x' }))).toEqual({ base: 'refs/heads/main', head: 'refs/pull/7/head' })
  expect(pullRefs('gitlab', pullOf(7))).toEqual({ base: 'refs/heads/main', head: 'refs/merge-requests/7/head' })
  expect(pullRefs('azure', pullOf(7))).toEqual({ base: 'refs/heads/main', head: 'refs/heads/feature/7' })
  expect(pullRefs('bitbucket', pullOf(7, { fork: 'x' })).head).toBeNull()
  for (const source of ['a:refs/heads/main', 'a b', '*', 'a\nb']) expect(() => pullRefs('azure', pullOf(7, { source }))).toThrow(/cannot read/)

  const sha = (digit: string) => digit.repeat(40)
  expect([...remoteTips(`${sha('a')}\trefs/heads/main\n${sha('b')}\trefs/pull/7/head\nwarning: x\n`)]).toEqual([
    ['refs/heads/main', sha('a')],
    ['refs/pull/7/head', sha('b')],
  ])
  expect(pullPathspecs({ path: 'src/[id].tsx' })).toEqual([':(top,literal)src/[id].tsx'])
  expect(pullPathspecs({ path: 'b.ts', from: 'a.ts' })).toEqual([':(top,literal)a.ts', ':(top,literal)b.ts'])
})

const BASE_SHA = 'a'.repeat(40)
const HEAD_SHA = 'b'.repeat(40)

type HostReply = { value: ProcessRunResult } | { deny: string }

// A host beside the fake git: `host` answers its tool (`deny` rejects, as a tool the engine cannot start does), `remotes`
// is `git remote -v`, `hasCommits` says whether the commits compared are here already, `ssh` is the server the person's
// SSH settings give each nickname (without it `ssh` cannot start).
type HostFake = {
  ssh?: Record<string, string>
  remotes?: string
  hasCommits?: boolean
  names?: string
  host: (argv: readonly string[]) => HostReply | Promise<HostReply>
}

const GITHUB_REMOTE = 'origin\tgit@github.com:example/portal.git (fetch)\norigin\tgit@github.com:example/portal.git (push)\n'

function fakeHost(calls: Call[], fake: HostFake, statusText: () => string = () => STATUS) {
  const git = fakeGit(calls, statusText)

  return async (_$: unknown, e: { argv: readonly string[]; init?: { stdin?: string; env?: Record<string, string> } }) => {
    const [program, command, ...rest] = e.argv
    if (['gh', 'az', 'glab', 'twg', 'cmd', 'where'].includes(program ?? '')) {
      calls.push({ argv: e.argv })
      return fake.host(e.argv)
    }
    if (program === 'ssh') {
      calls.push({ argv: e.argv })
      const name = rest[0] ?? ''

      return fake.ssh ? ok(`user git\nhostname ${fake.ssh[name] ?? name}\nport 22\n`) : { deny: 'spawn ssh ENOENT' }
    }
    const isPullDiff = command === 'diff' && rest.some(arg => arg.includes('...'))
    if (command === 'remote' && rest[0] === '-v') return ok(fake.remotes ?? GITHUB_REMOTE)
    if (command === 'ls-remote' || command === 'cat-file' || command === 'fetch' || isPullDiff) calls.push({ argv: e.argv })
    if (command === 'ls-remote') return ok(rest.slice(1).map((ref, at) => `${at === 0 ? BASE_SHA : HEAD_SHA}\t${ref}\n`).join(''))
    if (command === 'cat-file') return fake.hasCommits ? ok() : fail('fatal: Not a valid object name')
    if (command === 'fetch') return ok()
    if (isPullDiff && rest.includes('--name-status')) return ok(fake.names ?? 'A\0locales/ga/common.json\0M\0src/i18n/config.ts\0R090\0old/legacy.ts\0src/[id].tsx\0')
    if (isPullDiff && rest.includes('--numstat')) return ok('142\t0\tlocales/ga/common.json\0' + '3\t1\tsrc/i18n/config.ts\0' + '8\t2\t\0old/legacy.ts\0src/[id].tsx\0')
    if (isPullDiff) return ok(fileDiff((rest.at(-1) ?? '').replace(':(top,literal)', '')))

    return git(_$, e)
  }
}

// GitHub's answers by what is asked.
function githubHost(argv: readonly string[]) {
  if (argv[2] === 'view') return ok(JSON.stringify(GH_VIEW))
  if (argv[2] === 'checks') return ok(JSON.stringify(GH_CHECKS))
  if (argv.includes('--author')) return ok('[{"number":128},{"number":121}]')
  if (argv.includes('--search')) return ok('[{"number":127}]')

  return ok(JSON.stringify(GH_LIST))
}

const isHostCall = (call: Call) => call.argv[0] !== 'git'

test('FR-PR-1 FR-PR-6 FR-PR-7 FR-PR-8 FR-PR-9 the tab lists pull requests, opens one, and steps through its files\' diffs', async ($, on) => {
  configFiles(on)
  mock.clock(on, { now: NOW })
  const calls: Call[] = []
  on('process.run', fakeHost(calls, { host: githubHost }))

  for (const surface of SURFACES) {
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    // The Source Control tab never calls a host.
    expect(calls.filter(isHostCall)).toEqual([])
    await ui.press({ key: 'tab-prs' })

    expect(await ui.find({ text: '● 4 open on GitHub' })).toBeDefined()
    expect(await ui.find({ text: 'example/portal' })).toBeDefined()
    for (const title of ['THIS BRANCH', 'WAITING FOR YOUR REVIEW', 'YOURS', 'OTHER OPEN']) expect(await ui.find({ text: title })).toBeDefined()
    const rowOf = async (id: number) => nodesOf(await ui.drawn()).find(node => node.type === 'Box' && node.props?.key === `pull-row:${id}`)
    const wordsIn = (tree: unknown) => nodesOf(tree).flatMap(node => (node.type === 'Text' ? (node.children ?? []).filter(child => typeof child === 'string') : []))
    expect(wordsIn(await rowOf(121))).toContain('Draft')
    expect(wordsIn(await rowOf(121))).toContain('2d')
    expect(await ui.find({ text: 'mkelly:fix/upload-retry → main' })).toBeDefined()
    if (surface === 'desktop') {
      // One Button over the row's two lines (NFR-16).
      const buttons = nodesOf(await rowOf(128)).filter(node => node.type === 'Button')
      expect(buttons.map(node => [node.props?.key, node.props?.label])).toEqual([['pull:128', 'Add Irish locale strings']])
      expect(nodesOf(buttons[0]).find(node => node.type === 'Box')?.props?.height).toBe(2)
    }
    await ui.press({ key: 'toggle:prs-other' })
    expect(await ui.find({ key: 'pull:126' })).toBeUndefined()
    await ui.press({ key: 'toggle:prs-other' })

    // One open, in place of the list.
    await ui.press({ key: 'pull:128' })
    expect(await ui.find({ key: 'pull:127' })).toBeUndefined()
    expect(await ui.find({ text: '#128 · you · opened 2h ago' })).toBeDefined()
    expect(await ui.find({ text: 'feature/scm → main' })).toBeDefined()
    expect(await ui.find({ text: '● Review: waiting for 1 reviewer' })).toBeDefined()
    expect(await ui.find({ text: '● Checks: 1 of 4 failed (unit-tests)' })).toBeDefined()
    const links = nodesOf(await ui.drawn()).filter(node => node.type === 'Link') as { props?: { href?: string; label?: string } }[]
    expect(links.map(link => [link.props?.href, link.props?.label])).toEqual([['https://github.com/example/portal/pull/128', 'Open in browser']])
    const bodyText = async () => (nodesOf(await ui.drawn()).find(node => node.type === 'Markdown')?.props as { text?: string } | undefined)?.text ?? ''
    expect(await bodyText()).not.toContain('point 12')
    await ui.press({ key: 'pull-whole' })
    expect(await bodyText()).toContain('point 12')
    expect(await ui.find({ text: '+153' })).toBeDefined()
    expect(await ui.find({ text: '−3' })).toBeDefined()

    // Spaced and set as the other tabs are (NFR-17).
    const shown = nodesOf(await ui.drawn())
    const gaps = shown.filter(node => node.type === 'Box').map(node => node.props?.gap)
    expect(gaps[0]).toBe('md')
    expect(gaps).not.toContain('lg')
    expect(shown.filter(node => node.type === 'Text' && node.props?.mono && node.props.size !== 'caption')).toEqual([])

    // The commits come by name of their refs alone: no destination, so no branch moves.
    const refs = ['refs/heads/main', 'refs/pull/128/head']
    expect(calls.filter(call => call.argv[1] === 'ls-remote').map(call => call.argv.slice(2))).toEqual([['origin', ...refs]])
    expect(calls.filter(call => call.argv[1] === 'fetch').map(call => call.argv.slice(2))).toEqual([
      ['--no-tags', '--no-recurse-submodules', '--refmap=', 'origin', ...refs],
    ])

    // A file's diff, stepped through, and back twice.
    await ui.press({ key: 'pull-file:src/i18n/config.ts' })
    expect(await ui.find({ text: '2 of 3' })).toBeDefined()
    expect(await ui.find({ text: '#128: feature/scm against main' })).toBeDefined()
    expect(await ui.find({ key: 'diff-stage' })).toBeUndefined()
    const range = `${BASE_SHA}...${HEAD_SHA}`
    expect(calls.at(-1)?.argv.slice(1)).toEqual(['diff', '--no-color', '--no-ext-diff', range, '--', ':(top,literal)src/i18n/config.ts'])
    const source = () => ui.drawn().then(tree => nodesOf(tree).find(node => node.type === 'Code')?.props?.source)
    expect(await source()).toContain('+new line')
    await ui.press({ key: 'diff-next' })
    expect(await ui.find({ text: '3 of 3' })).toBeDefined()
    expect(calls.at(-1)?.argv.slice(-2)).toEqual([':(top,literal)old/legacy.ts', ':(top,literal)src/[id].tsx'])
    await ui.press({ key: 'diff-next' })
    expect(await ui.find({ text: 'This is the last changed file.' })).toBeDefined()
    await ui.press({ key: 'dismiss' })
    await ui.press({ key: 'diff-back' })
    expect(await ui.find({ key: 'pull-back' })).toBeDefined()
    await ui.press({ key: 'pull-back' })
    expect(await ui.find({ key: 'pull:127' })).toBeDefined()

    // Nothing was written: git only listed, fetched and compared.
    const wrote = calls.map(call => call.argv).filter(argv => argv[0] === 'git' && ['switch', 'checkout', 'merge', 'push', 'pull', 'commit', 'branch', 'update-ref'].includes(argv[1] ?? '') && !argv.includes('-r'))
    expect(wrote).toEqual([])
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('FR-PR-8 FR-PR-4 commits already here are not fetched, and a fork on Azure DevOps shows its details without files', async ($, on) => {
  configFiles(on, {}, { isWindows: true })
  mock.clock(on, { now: NOW })
  const calls: Call[] = []
  const host = (argv: readonly string[]) => {
    if (argv.includes('account')) return ok('{"user":{"name":"me@example.com"}}')
    if (argv.includes('policy')) return ok('[{"status":"approved","configuration":{"type":{"displayName":"Build"},"settings":{}}}]')
    if (argv.includes('show')) return ok(JSON.stringify({ ...AZ_LIST[argv.includes('412') ? 0 : 1] }))
    if (argv.includes('--creator')) return ok(JSON.stringify([AZ_LIST[1]]))
    if (argv.includes('--reviewer')) return ok(JSON.stringify([AZ_LIST[0], AZ_LIST[2]]))

    return ok(JSON.stringify(AZ_LIST))
  }
  on('process.run', fakeHost(calls, { host, hasCommits: true, remotes: 'origin\thttps://org@dev.azure.com/org/My%20Project/_git/portal (fetch)\n' }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'tab-prs' })
  expect(await ui.find({ text: '● 3 open on Azure DevOps' })).toBeDefined()
  // `az` is a script on Windows, so `cmd` starts it (NFR-18), and the list is asked for alone before the rest.
  const hostCalls = calls.filter(isHostCall).map(call => call.argv)
  expect(hostCalls.every(argv => argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'az')).toBe(true)
  expect(hostCalls[0]).not.toContain('--creator')
  expect(hostCalls).toHaveLength(4)

  await ui.press({ key: 'pull:411' })
  expect(await ui.find({ text: '● Review: approved by 1' })).toBeDefined()
  expect(await ui.find({ key: 'pull-file:src/i18n/config.ts' })).toBeDefined()
  expect(calls.filter(call => call.argv[1] === 'ls-remote').map(call => call.argv.slice(3))).toEqual([['refs/heads/release/2.0', 'refs/heads/feature/case-search']])
  expect(calls.filter(call => call.argv[1] === 'fetch')).toEqual([])
  await ui.press({ key: 'pull-back' })

  await ui.press({ key: 'pull:412' })
  expect(await ui.find({ text: 'fork: fix/export-dates → main' })).toBeDefined()
  expect(await ui.find({ text: /^The source is a fork: its files can't be read here/ })).toBeDefined()
  expect(await ui.find({ text: 'Exports now use the ISO format.' })).toBeDefined()
  expect(calls.filter(call => call.argv[1] === 'ls-remote')).toHaveLength(1)
  await ui.press({ key: 'pull-back' })
  await ui.press({ key: 'tab-changes' })
  await ui.unmount()
})

test('FR-PR-5 what is not set up shows in place of the list, and a failed refresh keeps the list', async ($, on) => {
  configFiles(on)
  mock.clock(on, { now: NOW })
  let host: HostFake['host'] = githubHost
  const fake: HostFake = { host: argv => host(argv) }
  on('process.run', fakeHost([], fake))
  const missing = () => ({ deny: 'Executable not found in $PATH: "gh"' })
  const refused = (argv: readonly string[]) => (argv[1] === 'auth' ? fail('- The token in GITHUB_TOKEN is invalid.') : fail('HTTP 401: Bad credentials'))

  for (const surface of SURFACES) {
    host = missing
    fake.remotes = undefined
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-prs' })
    expect(await ui.find({ text: 'GitHub CLI not found' })).toBeDefined()
    expect(await ui.find({ text: 'gh auth login' })).toBeDefined()

    host = refused
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Not signed in to GitHub' })).toBeDefined()
    expect(await ui.find({ text: "GitHub refused the token in GITHUB_TOKEN. While it is set, gh uses it and won't sign you in." })).toBeDefined()
    expect(await ui.find({ text: 'Remove GITHUB_TOKEN from your environment and restart Claude. Then run this in a terminal and press Refresh:' })).toBeDefined()

    host = () => fail('error connecting to github.com')
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Could not read the pull requests' })).toBeDefined()
    expect(await ui.find({ text: 'error connecting to github.com' })).toBeDefined()

    host = () => ok('[]')
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'No open pull requests' })).toBeDefined()
    expect(await ui.find({ text: '● 0 open on GitHub' })).toBeDefined()

    // Only the calls about the person fail: the list shows, with why.
    host = argv => (argv.includes('--search') ? fail('error connecting to github.com') : githubHost(argv))
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Could not tell which are yours or waiting for you: error connecting to github.com' })).toBeDefined()
    expect(await ui.find({ key: 'pull:128' })).toBeDefined()

    // `gh` fails on a pull request with no checks: an answer, so nothing is said to be missing.
    host = argv => (argv[2] === 'checks' ? fail("no checks reported on the 'feature/scm' branch") : githubHost(argv))
    await ui.press({ key: 'pull:128' })
    expect(await ui.find({ text: '● No checks' })).toBeDefined()
    expect(await ui.find({ text: /Could not read all of its reviews and checks/ })).toBeUndefined()
    await ui.press({ key: 'pull-back' })

    host = githubHost
    await ui.press({ key: 'prs-refresh' })
    host = () => fail('error connecting to github.com')
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Could not refresh the list: error connecting to github.com' })).toBeDefined()
    expect(await ui.find({ key: 'pull:128' })).toBeDefined()
    host = () => ok('<html>')
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Could not refresh the list: gh answered without JSON' })).toBeDefined()
    host = githubHost
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: /Could not refresh the list/ })).toBeUndefined()

    // A server nobody named, and no server at all: no tool is asked.
    let asked = 0
    host = () => {
      asked += 1
      return ok('[]')
    }
    fake.remotes = 'origin\tgit@git.example.ie:team/portal.git (fetch)\n'
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Which host is git.example.ie?' })).toBeDefined()
    fake.remotes = 'origin\t/srv/git/portal.git (fetch)\n'
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'No remote to read pull requests from' })).toBeDefined()
    expect(asked).toBe(0)

    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('FR-PR-2 FR-PR-3 two repositories make a picker, and your own file names a GitLab server', async ($, on) => {
  configFiles(on, { [USER_FILE]: '{"pullRequests":{"hosts":{"git.example.ie":"gitlab"}}}' })
  mock.clock(on, { now: NOW })
  const calls: Call[] = []
  const host = (argv: readonly string[]) => {
    if (argv[0] === 'gh') return githubHost(argv)
    const endpoint = argv.at(-1) ?? ''
    if (endpoint === 'user') return ok('{"username":"me"}')
    if (endpoint.endsWith('/approvals')) return ok('{"approvals_left":0,"approved_by":[]}')
    if (endpoint.endsWith('/12')) return ok('{"description":"","head_pipeline":null,"reviewers":[]}')

    return ok(JSON.stringify(GL_LIST))
  }
  on('process.run', fakeHost(calls, { host, hasCommits: true, remotes: `${GITHUB_REMOTE}work\tgit@git.example.ie:team/portal.git (fetch)\n` }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'tab-prs' })
  const picker = await ui.find({ key: 'prs-remote' })
  expect(picker?.props).toMatchObject({ value: 'origin', options: [{ value: 'origin', label: 'origin · example/portal' }, { value: 'work', label: 'work · team/portal' }] })
  await ui.press({ key: 'pull:128' })
  await ui.press({ key: 'pull-back' })

  await ui.select({ key: 'prs-remote', value: 'work' })
  expect(await ui.find({ text: '● 1 open on GitLab' })).toBeDefined()
  expect(await ui.find({ key: 'pull:128' })).toBeUndefined()
  expect(calls.filter(call => call.argv[0] === 'glab').every(call => call.argv.slice(1, 4).join(' ') === 'api --hostname git.example.ie')).toBe(true)
  // GitLab writes its numbers with !, and an empty description says so.
  expect(await ui.find({ text: '!12' })).toBeDefined()
  await ui.press({ key: 'pull:12' })
  expect(await ui.find({ text: '!12 · aobrien · opened 20m ago' })).toBeDefined()
  expect(await ui.find({ text: 'No description.' })).toBeDefined()
  expect(calls.filter(call => call.argv[1] === 'ls-remote').at(-1)?.argv.slice(2)).toEqual(['work', 'refs/heads/main', 'refs/merge-requests/12/head'])
  await ui.press({ key: 'tab-changes' })
  await ui.unmount()
})

test('FR-PR-2 a remote with an SSH nickname lists its pull requests, and asks which host it is when ssh cannot say', async ($, on) => {
  configFiles(on)
  mock.clock(on, { now: NOW })
  const calls: Call[] = []
  const fake: HostFake = { host: githubHost, remotes: 'origin\tgit@github-work:example/portal.git (fetch)\n', hasCommits: true }
  on('process.run', fakeHost(calls, fake))
  const asked = () => calls.filter(call => call.argv[0] === 'ssh').map(call => call.argv)

  for (const surface of SURFACES) {
    calls.length = 0
    fake.ssh = { 'github-work': 'github.com' }
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    expect(asked()).toEqual([])
    await ui.press({ key: 'tab-prs' })
    expect(await ui.find({ text: '● 4 open on GitHub' })).toBeDefined()
    expect(asked()).toEqual([['ssh', '-G', 'github-work']])
    expect(calls.find(call => call.argv[0] === 'gh')?.argv.slice(3, 5)).toEqual(['-R', 'example/portal'])
    // Git keeps using the remote itself, so the nickname's own key signs in.
    await ui.press({ key: 'pull:128' })
    expect(calls.find(call => call.argv[1] === 'ls-remote')?.argv[2]).toBe('origin')
    await ui.press({ key: 'pull-back' })

    fake.ssh = undefined
    calls.length = 0
    await ui.press({ key: 'prs-refresh' })
    expect(await ui.find({ text: 'Which host is github-work?' })).toBeDefined()
    expect(calls.filter(call => call.argv[0] === 'gh')).toEqual([])

    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

const TURN = { answer: 'Done.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

test('FR-PR-10 the host is asked on showing the tab, a refresh, a push and a turn, never on the timer; one merged meanwhile closes', async ($, on) => {
  configFiles(on)
  const clock = mock.clock(on, { now: NOW })
  const calls: Call[] = []
  let listed: unknown[] = GH_LIST
  let slow = 0
  const isWholeList = (argv: readonly string[]) => argv[0] === 'gh' && argv[2] === 'list' && !argv.includes('--author') && !argv.includes('--search')
  const host = async (argv: readonly string[]) => {
    if (slow > 0) await clock.sleep(slow)

    return isWholeList(argv) ? ok(JSON.stringify(listed)) : githubHost(argv)
  }
  on('process.run', fakeHost(calls, { host }))
  on('ui.open', async () => ({ value: { isPlaced: true as const } }))
  on('ui.panes', async () => ({ value: [{ id: 'sc-pane', title: 'Source Control', isShown: true }] as never }))
  const lists = () => calls.filter(call => isWholeList(call.argv)).length

  on('command.register', async (_$, e) => ({ value: { command: e.name } }))
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  on('turn.complete', async () => ({ text: '' }))
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(lists()).toBe(0)
  await ui.press({ key: 'tab-prs' })
  expect(lists()).toBe(1)
  await ui.press({ key: 'pull:128' })

  const reads = calls.filter(call => call.argv[1] === 'status').length
  const before = calls.filter(isHostCall).length
  await clock.advance(30_000)
  // The timer runs (git is read), and asks the host nothing.
  expect(calls.filter(call => call.argv[1] === 'status').length).toBeGreaterThan(reads)
  expect(calls.filter(isHostCall)).toHaveLength(before)

  await $.turn.complete(TURN)
  await clock.settle()
  expect(lists()).toBe(2)
  expect(await ui.find({ key: 'pull-back' })).toBeDefined()
  // A subagent's end is not the turn's.
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  await clock.settle()
  expect(lists()).toBe(2)

  // A turn ends without waiting for a slow host.
  slow = 20_000
  await $.turn.complete(TURN)
  expect(await ui.find({ text: 'Reading pull requests…' })).toBeDefined()
  await clock.advance(90_000)
  slow = 0
  await clock.settle()
  expect(await ui.find({ text: 'Reading pull requests…' })).toBeUndefined()

  // Merged on the host meanwhile: the list shows again and says so.
  listed = GH_LIST.slice(1)
  await ui.press({ key: 'prs-refresh' })
  expect(await ui.find({ text: '#128 is no longer open.' })).toBeDefined()
  expect(await ui.find({ key: 'pull:127' })).toBeDefined()

  // On another tab, neither a turn nor a push asks the host.
  await ui.press({ key: 'tab-changes' })
  const quiet = calls.filter(isHostCall).length
  await $.turn.complete(TURN)
  await ui.press({ key: 'sync' })
  await clock.settle()
  expect(calls.filter(isHostCall)).toHaveLength(quiet)
  await ui.unmount()
})

test('FR-PR-10 a read that lands after the person moved on is dropped, and a read holds up no action', async ($, on) => {
  configFiles(on)
  const clock = mock.clock(on, { now: NOW })
  const calls: Call[] = []
  let slow = 0
  const host = async (argv: readonly string[]) => {
    if (argv[2] === 'view' && slow > 0) await clock.sleep(slow)

    return githubHost(argv)
  }
  on('process.run', fakeHost(calls, { host, hasCommits: true }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'tab-prs' })
  slow = 5_000
  void ui.press({ key: 'pull:128' })
  await clock.settle()
  expect(await ui.find({ text: 'Fetching #128…' })).toBeDefined()
  void ui.press({ key: 'pull-back' })
  await clock.settle()
  void ui.press({ key: 'pull:127' })
  await clock.settle()
  expect(await ui.find({ text: 'Fetching #127…' })).toBeDefined()

  // Staging works while the host is still answering.
  void ui.press({ key: 'tab-changes' })
  await clock.settle()
  void ui.press({ key: 'stage:README.md' })
  await clock.settle()
  expect(ran(calls, 'add')).toEqual([['--', 'README.md']])
  void ui.press({ key: 'tab-prs' })
  await clock.advance(20_000)
  expect(await ui.find({ text: /^#127 · mkelly/ })).toBeDefined()
  expect(await ui.find({ text: /Fetching/ })).toBeUndefined()
  void ui.press({ key: 'pull-back' })
  void ui.press({ key: 'tab-changes' })
  await clock.settle()
  await ui.unmount()
})

test('BR-5 NFR-1 FR-PR-4 a hundred pull requests, many remotes and long names are accepted', async ($, on) => {
  configFiles(on)
  mock.clock(on, { now: NOW })
  const hundred = Array.from({ length: 100 }, (_, i) => ({
    ...GH_LIST[3],
    number: i + 1,
    title: i === 0 ? '' : `Title ${i} \u0007 ${'very long '.repeat(40)}`,
    headRefName: `feature/${'long-'.repeat(30)}${i}`,
  }))
  const remotes = Array.from({ length: 70 }, (_, i) => `r${i}\thttps://github.com/example/portal-${i}.git (fetch)`).join('\n')
  const names = Array.from({ length: 80 }, (_, i) => `M\0src/deep/folder/File${i}.tsx\0`).join('')
  on('process.run', fakeHost([], { host: argv => (argv[2] === 'list' && !argv.includes('--author') && !argv.includes('--search') ? ok(JSON.stringify(hundred)) : githubHost(argv)), remotes, names, hasCommits: true }))

  for (const surface of [...SURFACES, 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'tab-prs' })
    expect(await ui.find({ text: '● 100+ open on GitHub' })).toBeDefined()
    expect(await ui.find({ text: '…and 50 more' })).toBeDefined()
    if (surface !== 'mobile') {
      const { options } = (await ui.find({ key: 'prs-remote' }))?.props as unknown as { options: unknown[] }
      expect(options).toHaveLength(64)
    }
    await ui.press({ key: 'pull:100' })
    expect(await ui.find({ text: "…and 30 more: step through them with › in a file's diff." })).toBeDefined()
    await ui.press({ key: 'pull-back' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

// An operation git left open (FR-OP-*): the files it keeps in its folder, by the state they mark.
const GIT_DIR = 'C:/repo/.git'
const CONFLICTED = 'u UU N... 100644 100644 100644 100644 aaa bbb ccc src/Button.tsx'
const MERGING = { [`${GIT_DIR}/MERGE_HEAD`]: 'ddd4444ddd4444\n', [`${GIT_DIR}/MERGE_MSG`]: "Merge branch 'main' into feature/scm\n" }
const PICKING = { [`${GIT_DIR}/CHERRY_PICK_HEAD`]: '3f2a9c1d77\n' }
const REVERTING = { [`${GIT_DIR}/REVERT_HEAD`]: '3f2a9c1d77\n' }
const REBASING = {
  [`${GIT_DIR}/rebase-merge/head-name`]: 'refs/heads/feature/scm\n',
  [`${GIT_DIR}/rebase-merge/msgnum`]: '2\n',
  [`${GIT_DIR}/rebase-merge/end`]: '5\n',
}

// Puts git's folder in one state: the files of the state before go, the given ones come (`files` is live).
function setGitDir(files: Record<string, string>, next: Record<string, string>) {
  for (const path of Object.keys(files)) if (path.startsWith(GIT_DIR)) delete files[path]
  Object.assign(files, next)
}

const operationOf = (kind: Operation['kind'], change: Partial<Operation> = {}): Operation => ({ kind, name: 'main', step: null, series: null, ...change })

test('FR-OP-1 names, hashes, steps and series are read from what git writes', () => {
  expect(mergedName("Merge branch 'main' into feature/scm\n\n# Conflicts:\n#\ta.txt\n")).toBe('main')
  expect(mergedName("Merge remote-tracking branch 'origin/release/2.3'")).toBe('origin/release/2.3')
  expect(mergedName("Merge branch 'main' of github.com:acme/app into main")).toBe('main')
  expect(mergedName("Merge tag 'v1.0'")).toBe('v1.0')
  expect(mergedName('A message of my own')).toBe(null)
  expect(mergedName('')).toBe(null)

  expect(shortHash('3f2a9c1d77aa\n')).toBe('3f2a9c1')
  expect(shortHash('ref: refs/heads/main')).toBe(null)
  expect(rebasedBranch('refs/heads/feature/scm\n')).toBe('feature/scm')
  expect(rebasedBranch('detached HEAD\n')).toBe(null)
  // NFR-2: a control character would blank the pane.
  expect(rebasedBranch('refs/heads/a\u0007b')).toBe('a b')
  expect(stepOf('2\n', '5\n')).toEqual({ at: 2, of: 5 })
  expect(stepOf('', '')).toBe(null)
  expect([seriesKind('pick 0697d02 c2\npick 9f0a51d c3\n'), seriesKind('revert 0697d02 c2\n'), seriesKind('')]).toEqual(['cherry-pick', 'revert', null])
})

test('FR-OP-2 FR-OP-3 the block says what to do next and the question what is lost, for each state', () => {
  const file = { path: 'a.ts', code: 'M' }
  const clean = { staged: [], unstaged: [], conflicts: 0 }
  const ready = { staged: [file], unstaged: [], conflicts: 0 }
  const loose = { staged: [], unstaged: [file], conflicts: 0 }
  const stopped = { staged: [file], unstaged: [{ path: 'b.ts', code: '!' }], conflicts: 1 }
  const titles = (operation: Operation) => [stopped, ready, loose, clean].map(repo => operationLine(operation, repo).title)

  expect(titles(operationOf('merge'))).toEqual([
    'Merging main: 1 file with conflicts',
    'Merging main: ready to commit',
    'Merging main: nothing staged',
    'Merging main: nothing to commit',
  ])
  // A merge with nothing changed still has a commit to make, which the pane cannot; a pick has none.
  expect(operationLine(operationOf('merge'), clean).command).toBe('git commit')
  expect(operationLine(operationOf('cherry-pick'), clean)).toEqual({
    title: 'Cherry-picking main: nothing to commit',
    hint: 'It changes nothing here. Abort to close it.',
    command: null,
    after: null,
  })
  expect(operationLine(operationOf('rebase', { step: { at: 2, of: 5 } }), stopped)).toEqual({
    title: 'Rebasing main, step 2 of 5: 1 file with conflicts',
    hint: 'Let Claude resolve it, or resolve and stage it yourself. Then run this in a terminal:',
    command: 'git rebase --continue',
    after: 'Abort goes back to before the rebase.',
  })
  expect(operationLine(operationOf('rebase', { name: null }), clean).title).toBe('Rebasing: ready to continue')

  // Committed in the middle of a series: git would undo nothing, so neither the block nor the question says it would.
  const stays = operationOf('revert', { name: null, series: 'stays' })
  expect(operationLine(stays, clean)).toEqual({
    title: 'Reverting a series of commits: ready to continue',
    hint: 'Run this in a terminal:',
    command: 'git revert --continue',
    after: 'Abort closes the series and keeps the commits already made.',
  })
  expect(abortQuestion(stays, ready)).toBe('Abort the revert? The commits already made stay, and so do your changes. The rest of the series is dropped.')
  expect(abortedText(stays, 0)).toBe('Closed the revert series. The commits already made stay.')

  expect(abortQuestion(operationOf('merge'), ready)).toBe(
    'Abort the merge of main? Your conflict fixes and everything staged since are lost, and new files you staged are deleted. This cannot be undone.',
  )
  expect(abortQuestion(operationOf('merge'), loose)).toBe('Abort the merge of main? Nothing is staged, so your changes stay.')
  expect(abortQuestion(operationOf('cherry-pick'), clean)).toBe('Abort the cherry-pick of main? There are no changes to lose.')
  expect(abortQuestion(operationOf('cherry-pick', { series: 'rewinds' }), clean)).toMatch(/Commits already made in this series are undone too\. This cannot be undone\.$/)
  expect(abortQuestion(operationOf('rebase'), clean)).toMatch(/^Abort the rebase of main\? The branch goes back to where it was\./)

  expect(abortedText(operationOf('merge'), 0)).toBe('Aborted the merge of main.')
  expect(abortedText(operationOf('merge'), 1)).toBe('Aborted the merge of main. 1 file that was not staged is as it was.')
  expect(abortedText(operationOf('merge'), 2)).toBe('Aborted the merge of main. 2 files that were not staged are as they were.')
  expect(refusedAbort("error: Entry 'src/my file.ts' not uptodate. Cannot merge.\nfatal: Could not reset index file to revision 'HEAD'.")).toBe(
    "Git can't abort yet: src/my file.ts was staged, then changed again. Unstage it to keep your version, or stage it again to let Abort discard it.",
  )
  expect(refusedAbort('fatal: something else')).toBe('fatal: something else')

  // Only conflicts and an empty commit have words of the pane's own; for anything else git's say why.
  expect(stopText('Merging main', { ...stopped, operation: operationOf('merge') }, false)).toBe('Merging main stopped on conflicts.')
  expect(stopText('Cherry-picking 3f2a9c1', { ...clean, operation: operationOf('cherry-pick') }, true)).toBe(
    'Cherry-picking 3f2a9c1 changes nothing here. Abort it on the Source Control tab.',
  )
  expect(stopText('Cherry-picking 3f2a9c1', { ...ready, operation: operationOf('cherry-pick') }, true)).toBe(null)
  expect(stopText('Merging main', { ...clean, operation: null }, false)).toBe(null)
})

test('FR-OP-1 FR-OP-2 FR-OP-6 the block shows each operation while git has it open, and has no Abort for git am', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  on('process.run', fakeGit(calls, () => status('+0 -0', [CONFLICTED])))

  const states: [Record<string, string>, string, string | null][] = [
    [MERGING, '● Merging main: 1 file with conflicts', 'Abort merge'],
    [PICKING, '● Cherry-picking 3f2a9c1: 1 file with conflicts', 'Abort cherry-pick'],
    [REVERTING, '● Reverting 3f2a9c1: 1 file with conflicts', 'Abort revert'],
    [REBASING, '● Rebasing feature/scm, step 2 of 5: 1 file with conflicts', 'Abort rebase'],
    // A rebase that stops on a merge commit of its own has both; aborting the merge alone would leave the rebase.
    [{ ...MERGING, ...REBASING }, '● Rebasing feature/scm, step 2 of 5: 1 file with conflicts', 'Abort rebase'],
    [
      { [`${GIT_DIR}/rebase-apply/head-name`]: 'refs/heads/dev\n', [`${GIT_DIR}/rebase-apply/next`]: '1\n', [`${GIT_DIR}/rebase-apply/last`]: '3\n' },
      '● Rebasing dev, step 1 of 3: 1 file with conflicts',
      'Abort rebase',
    ],
    [{ [`${GIT_DIR}/rebase-apply/applying`]: '', [`${GIT_DIR}/rebase-apply/next`]: '1\n' }, '● 1 file with conflicts', null],
    [{ ...MERGING, [`${GIT_DIR}/MERGE_MSG`]: 'My own words\n' }, '● Merging ddd4444: 1 file with conflicts', 'Abort merge'],
    [{}, '● 1 file with conflicts', null],
  ]
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const [marks, title, label] of states) {
      setGitDir(files, marks)
      await ui.press({ key: 'refresh' })
      const tree = await ui.drawn()
      const drawn = JSON.stringify(tree)
      expect([title, (await ui.find({ text: title })) !== undefined]).toEqual([title, true])
      expect(faceOf(tree, 'operation-resolve').label).toBe('Resolve conflicts')
      expect([title, faceOf(tree, 'operation-abort')]).toEqual([
        title,
        !label ? { label: undefined, icons: [] } : surface === 'desktop' ? { label, icons: ['undo2'] } : { label: `↺ ${label}`, icons: [] },
      ])
      // Between the branch area and the message box.
      expect(drawn.indexOf('"key":"operation"')).toBeGreaterThan(drawn.indexOf('"key":"branch"'))
      expect(drawn.indexOf('"key":"operation"')).toBeLessThan(drawn.indexOf('"key":"message"'))
    }
    // Reading never aborts anything.
    expect(calls.some(call => call.argv.includes('--abort'))).toBe(false)
    await ui.unmount()
  }
})

test('FR-OP-1 a linked working tree and the reftable format keep the state elsewhere', async ($, on) => {
  const worktree = 'C:/main/.git/worktrees/repo'
  const files: Record<string, string> = { [`${worktree}/MERGE_HEAD`]: 'ddd4444ddd\n', [`${worktree}/MERGE_MSG`]: "Merge branch 'dev'\n" }
  configFiles(on, files)
  const calls: Call[] = []
  let gitDir = worktree
  on('process.run', async (_$, e) => {
    if (e.argv[2] === '--show-toplevel') return ok(`C:/repo\n${gitDir}\n`)
    if (e.argv.includes('--verify')) {
      calls.push({ argv: e.argv })
      return e.argv.at(-1) === 'REVERT_HEAD' ? ok('3f2a9c1d77\n') : fail('')
    }

    return fakeGit(calls, () => status('+0 -0', []))(_$, e)
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ text: '● Merging dev: nothing to commit' })).toBeDefined()
  expect(calls.some(call => call.argv.includes('--verify'))).toBe(false)

  gitDir = GIT_DIR
  setGitDir(files, { [`${GIT_DIR}/reftable/tables.list`]: '' })
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ text: '● Reverting 3f2a9c1: nothing to commit' })).toBeDefined()
  await ui.unmount()
})

test('FR-OP-3 Abort asks first, runs once confirmed, and says what git left alone', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  let entries: string[] = []
  let refusal: string | null = null
  on('process.run', async (_$, e) => {
    if (e.argv[2] !== '--abort') return fakeGit(calls, () => status('+0 -0', entries))(_$, e)
    calls.push({ argv: e.argv })
    if (refusal) return fail(refusal)
    setGitDir(files, {})
    entries = ['1 .M N... 100644 100644 100644 aaa bbb README.md']

    return ok()
  })

  for (const surface of SURFACES) {
    for (const [marks, command] of [
      [MERGING, 'merge'],
      [PICKING, 'cherry-pick'],
      [REVERTING, 'revert'],
      [REBASING, 'rebase'],
    ] as const) {
      calls.length = 0
      entries = [CONFLICTED]
      setGitDir(files, marks)
      const ui = await $.ui.mount({ ...PANE, surface })
      await ui.press({ key: 'refresh' })

      await ui.press({ key: 'operation-abort' })
      expect(await ui.find({ text: new RegExp(`^Abort the ${command} of .*This cannot be undone\\.$`) })).toBeDefined()
      expect((await ui.find({ key: 'abort-confirm' }))?.text).toBe(`Abort ${command}`)
      await ui.press({ key: 'abort-cancel' })
      expect(await ui.find({ key: 'abort-confirm' })).toBeUndefined()
      expect(ran(calls, command)).toEqual([])

      await ui.press({ key: 'operation-abort' })
      await ui.press({ key: 'abort-confirm' })
      expect(ran(calls, command)).toEqual([['--abort']])
      expect(await ui.find({ key: 'operation' })).toBeUndefined()
      expect(await ui.find({ text: /^Aborted the .* 1 file that was not staged is as it was\.$/ })).toBeDefined()
      await ui.unmount()
    }

    // Over in a terminal while the question was open: it says so and runs nothing.
    calls.length = 0
    entries = [CONFLICTED]
    setGitDir(files, MERGING)
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'operation-abort' })
    setGitDir(files, {})
    await ui.press({ key: 'abort-confirm' })
    expect(await ui.find({ text: 'The merge is already over: there is nothing to abort.' })).toBeDefined()
    expect(ran(calls, 'merge')).toEqual([])

    // Another merge open by then: nothing is aborted; read before the press, the question goes away by itself.
    setGitDir(files, MERGING)
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'operation-abort' })
    setGitDir(files, { ...MERGING, [`${GIT_DIR}/MERGE_MSG`]: "Merge branch 'dev'\n" })
    await ui.press({ key: 'abort-confirm' })
    expect(await ui.find({ text: /^Git has another merge open now, so nothing was aborted/ })).toBeDefined()
    expect(ran(calls, 'merge')).toEqual([])

    // git's refusal names the file and the two ways on, and the operation stays open.
    refusal = "error: Entry 'src/Button.tsx' not uptodate. Cannot merge.\nfatal: Could not reset index file to revision 'HEAD'."
    await ui.press({ key: 'operation-abort' })
    await ui.press({ key: 'abort-confirm' })
    expect(await ui.find({ text: /^Git can't abort yet: src\/Button\.tsx was staged, then changed again/ })).toBeDefined()
    expect(await ui.find({ key: 'operation-abort' })).toBeDefined()
    refusal = null
    await ui.unmount()
  }
})

test('FR-OP-4 a merge or pull that stops shows the block at once, with a short status line', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  let entries: string[] = []
  // git names the conflict on its output alone; its error output holds what the fetch said.
  const conflict = { value: { exitCode: 1, stdout: 'CONFLICT (content): Merge conflict in src/Button.tsx\n', stderr: 'From example.com:me/app\n', isStdoutTruncated: false, isStderrTruncated: false } }
  let answer: { value: ProcessRunResult } = conflict
  on('process.run', async (_$, e) => {
    const [, command, first] = e.argv
    if (command !== 'pull' && !(command === 'merge' && first === '--no-edit')) return fakeGit(calls, () => status('+2 -3', entries))(_$, e)
    calls.push({ argv: e.argv })
    if (answer === conflict) {
      entries = [CONFLICTED]
      setGitDir(files, first === '--rebase' ? REBASING : MERGING)
    }

    return answer
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const start = async () => {
      entries = []
      answer = conflict
      setGitDir(files, {})
      await ui.press({ key: 'refresh' })
      expect(await ui.find({ key: 'operation' })).toBeUndefined()
    }

    await start()
    await openBranchCommands(ui)
    await ui.press({ key: 'branch-merge' })
    await ui.press({ key: 'prompt-go' })
    expect(await ui.find({ text: 'Merging main stopped on conflicts.' })).toBeDefined()
    expect(await ui.find({ text: '● Merging main: 1 file with conflicts' })).toBeDefined()

    await start()
    await ui.press({ key: 'more' })
    await ui.press({ key: 'menu-pull' })
    expect(await ui.find({ text: 'Pulling stopped on conflicts.' })).toBeDefined()
    expect(await ui.find({ key: 'operation' })).toBeDefined()

    await start()
    calls.length = 0
    await ui.press({ key: 'sync' })
    expect(await ui.find({ text: 'Pulling stopped on conflicts.' })).toBeDefined()
    expect(await ui.find({ key: 'operation' })).toBeDefined()
    expect(ran(calls, 'push')).toEqual([])

    await start()
    await ui.press({ key: 'more' })
    await ui.press({ key: 'remote-pull-rebase' })
    expect(await ui.find({ text: 'Pulling with rebase stopped on conflicts.' })).toBeDefined()
    expect(await ui.find({ text: /^● Rebasing feature\/scm, step 2 of 5/ })).toBeDefined()

    // A pull git refuses opens nothing, and its own words show.
    await start()
    answer = fail('fatal: could not read from remote repository.')
    await ui.press({ key: 'more' })
    await ui.press({ key: 'menu-pull' })
    expect(await ui.find({ text: 'fatal: could not read from remote repository.' })).toBeDefined()
    expect(await ui.find({ key: 'operation' })).toBeUndefined()
    await ui.unmount()
  }
})

test('FR-OP-4 FR-GR-9 on Graph a pick or revert that stops points to the tab to go to and puts its question away', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  let entries: string[] = []
  let hasConflict = true
  on('process.run', async (_$, e) => {
    const [, command] = e.argv
    if (command === 'log' && e.argv.includes('--graph')) return ok(GRAPH)
    if (command !== 'cherry-pick' && command !== 'revert') return fakeGit(calls, () => status('+0 -0', entries))(_$, e)
    // A pick with nothing to commit stays open; a revert with nothing to commit does not.
    entries = hasConflict ? [CONFLICTED] : []
    setGitDir(files, hasConflict || command === 'cherry-pick' ? (command === 'revert' ? REVERTING : PICKING) : {})
    const stdout = hasConflict ? 'CONFLICT (content): Merge conflict in src/Button.tsx\n' : 'On branch feature/scm\nnothing to commit, working tree clean\n'

    return { value: { exitCode: 1, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-graph' })
    await ui.press({ key: 'commit:ddd4444' })
    for (const [key, isStopped, text] of [
      ['graph-cherry-pick', true, 'Cherry-picking ddd4444 stopped on conflicts. Resolve them on the Conflicts tab, or abort on Source Control.'],
      ['graph-revert', true, 'Reverting ddd4444 stopped on conflicts. Resolve them on the Conflicts tab, or abort on Source Control.'],
      ['graph-cherry-pick', false, 'Cherry-picking ddd4444 changes nothing here. Abort it on the Source Control tab.'],
      ['graph-revert', false, 'Reverting ddd4444 changes nothing here, so no commit was made.'],
    ] as const) {
      hasConflict = isStopped
      entries = []
      setGitDir(files, {})
      await ui.press({ key: 'graph-refresh' })
      await ui.press({ key })
      await ui.press({ key: 'graph-confirm' })
      expect([text, (await ui.find({ text })) !== undefined]).toEqual([text, true])
      expect(await ui.find({ key: 'graph-confirm' })).toBeUndefined()
    }
    await ui.press({ key: 'commit:ddd4444' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

test('FR-OP-5 FR-CHG-3 Unstage all keeps an open operation open, and the marks of files with conflicts', async ($, on) => {
  const files: Record<string, string> = {}
  configFiles(on, files)
  const calls: Call[] = []
  const staged = '1 A. N... 000000 100644 100644 000 bbb src/new.ts'
  on('process.run', fakeGit(calls, () => status('+0 -0', [staged, CONFLICTED])))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    calls.length = 0
    setGitDir(files, MERGING)
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'unstage-all' })
    expect(ran(calls, 'reset')).toEqual([['-q', '--', '.', ':(exclude,literal)src/Button.tsx']])

    calls.length = 0
    setGitDir(files, {})
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'unstage-all' })
    expect(ran(calls, 'reset')).toEqual([['-q']])
    await ui.unmount()
  }
})

// Checkpoints (FR-CKP-*). The save, compare and restore steps were checked against real git (section 7); here a stand-in
// keeps files, trees and refs in memory, so a test sees what the tab and the prompt do with them.
const CHECKPOINTS = 'refs/sc-pane/main'

type Files = Record<string, string>

function checkpointGit(calls: Call[], disk: Files, start: { branch?: string; saveFails?: string } = {}) {
  const trees: Files[] = []
  const commits = new Map<string, { tree: string; message: string }>()
  const refs = new Map<string, string>()
  const repo = { branch: 'feature/scm', branches: ['feature/scm', 'main'], saveFails: undefined as string | undefined, slow: 0, ...start }
  const idOf = (index: number) => String(index).padStart(40, '0')
  const treeOf = (id: string) => trees[Number(commits.get(id)?.tree ?? id)] ?? {}
  const differ = (from: string, to: string) => {
    const [a, b] = [treeOf(from), treeOf(to)]
    const paths = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter(path => a[path] !== b[path])

    return paths.map(path => ({ path, code: a[path] === undefined ? 'A' : b[path] === undefined ? 'D' : 'M' }))
  }
  const other = fakeGit([], () => status('+0 -0', CHANGED, repo.branch))
  const answerTo = (argv: readonly string[], stdin = '') => {
    const rest = argv.slice(1).filter((arg, at, all) => arg !== '-c' && all[at - 1] !== '-c' && arg !== '--literal-pathspecs')
    const [command = '', ...args] = rest
    const scope = args.includes('--') ? args.slice(args.indexOf('--') + 1).map(arg => arg.replace(':(top,literal)', '')) : null
    const pair = args.filter(arg => /^\d{40}$|^c\d+$/.test(arg)) as [string, string]
    if (command === 'write-tree') {
      if (repo.saveFails) return fail(repo.saveFails)
      const same = trees.findIndex(tree => JSON.stringify(tree) === JSON.stringify(disk))
      if (same < 0) trees.push({ ...disk })

      return ok(`${idOf(same < 0 ? trees.length - 1 : same)}\n`)
    }
    if (command === 'commit-tree') {
      const id = `c${commits.size + 1}`
      commits.set(id, { tree: args[0] ?? '', message: stdin })

      return ok(`${id}\n`)
    }
    if (command === 'update-ref' && args[0] === '--stdin') {
      for (const line of stdin.split('\n')) refs.delete(line.replace('delete ', ''))

      return ok()
    }
    if (command === 'update-ref') {
      refs.set(args[0] ?? '', args[1] ?? '')

      return ok()
    }
    if (command === 'for-each-ref' && args.at(-1) === CHECKPOINTS) {
      return ok([...refs].map(([ref, id]) => [ref, id, commits.get(id)?.tree, commits.get(id)?.message].join('\x1f') + '\x1e\n').join(''))
    }
    if (command === 'for-each-ref' && args[0] === '--format=%(refname)') return ok(repo.branches.map(name => `refs/heads/${name}\n`).join(''))
    if (command === 'symbolic-ref' && args.at(-1) === 'HEAD') return repo.branch ? ok(`${repo.branch}\n`) : fail('')
    if (command === 'switch') {
      repo.branch = args[0] ?? ''

      return ok()
    }
    if (command === 'diff-tree') {
      const lines = stdin.split('\n').filter(Boolean)

      return ok(lines.map(line => [line, ...differ(...(line.split(' ') as [string, string])).map(file => file.path), ''].join('\n')).join(''))
    }
    if (command === 'diff' && pair.length === 2) {
      const files = differ(...pair).filter(file => !scope || scope.includes(file.path))
      if (args.includes('--name-status')) return ok(files.map(file => `${file.code}\0${file.path}\0`).join(''))
      if (args.includes('--numstat')) return ok(files.map(file => `2\t1\t${file.path}\0`).join(''))

      return ok(fileDiff(scope?.[0] ?? ''))
    }
    if (command === 'restore' && stdin) {
      const source = treeOf(args.find(arg => arg.startsWith('--source='))?.slice(9) ?? '')
      for (const path of stdin.split('\0')) disk[path] = source[path] ?? ''

      return ok()
    }
    if (command === 'check-ignore' || command === 'add' || command === 'reset' || command === 'ls-files') return ok()

    return null
  }

  return {
    disk,
    repo,
    names: () => parseNames([...refs.values()].map(id => commits.get(id)?.message ?? '')),
    run: async (_$: unknown, e: { argv: readonly string[]; init?: { stdin?: string } }) => {
      calls.push({ argv: e.argv, stdin: e.init?.stdin })

      return answerTo(e.argv, e.init?.stdin) ?? other(_$, e)
    },
  }
}

function parseNames(messages: string[]): string[] {
  return messages.map(message => message.split('\n')[0] ?? '').reverse()
}

type Sent = { text: string; context?: readonly string[] }

// The engine's side of a session for the checkpoints: prompts that go through, turns, files removed from the fake disk.
function checkpointEngine(on: On, git: ReturnType<typeof checkpointGit>, files: Record<string, string> = {}) {
  const sent: Sent[] = []
  const session = { status: 'idle' as 'busy' | 'idle' }
  configFiles(on, files)
  on('process.run', git.run)
  on('fs.remove', async (_$, e) => {
    for (const path of Object.keys(git.disk)) if (isPath(e.path, `C:/repo/${path}`)) delete git.disk[path]

    return { value: undefined }
  })
  on('ui.open', async () => ({ value: { isPlaced: true as const } }))
  on('ui.panes', async () => ({ value: [{ id: 'sc-pane', title: 'Source Control', isShown: true }] as never }))
  on('command.register', async (_$, e) => ({ value: { command: e.name } }))
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  on('session.info', async () => ({ value: { state: { status: session.status } } as never }))
  on('turn.start', async (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', async () => ({ text: '' }))
  on('prompt.submit', async (_$, e) => {
    sent.push({ text: e.text, context: e.context })

    return e.text === 'refuse me' ? { drop: 'not now' } : { text: e.text }
  })

  return { sent, session }
}

const COMPOSER = { wait: false, origin: { kind: 'composer' } } as const

test('FR-CKP-2 FR-CKP-3 FR-CKP-6 NFR-2 checkpoints read back as they were written, newest first', () => {
  const written = { name: 'Login works', isNamed: true, branch: 'feature/scm', leftOut: ['media/a\nb.mp4', 'inner/'] }
  const message = checkpointMessage(written)
  expect(message).toBe('Login works\n\nkind: named\nbranch: feature/scm\nleft-out: ["media/a\\nb.mp4","inner/"]\n')
  const record = (ref: string, text: string) => `${ref}\x1fc1\x1ft1\x1f${text}\x1e\n`
  const auto = checkpointMessage({ name: 'Before: a\tb', isNamed: false, branch: null, leftOut: [] })
  const rows = parseCheckpoints(
    record(`${CHECKPOINTS}/1000-aaa`, message) +
      record(`${CHECKPOINTS}/2000-bbb`, auto) +
      // Refs that are not the pane's: another name, no kind.
      record(`${CHECKPOINTS}/mine`, message) +
      record(`${CHECKPOINTS}/3000-ccc`, 'Someone else\n'),
    CHECKPOINTS,
  )
  expect(rows).toEqual([
    { id: '2000-bbb', commit: 'c1', tree: 't1', name: 'Before: a b', isNamed: false, branch: null, leftOut: [], at: 2000 },
    { id: '1000-aaa', commit: 'c1', tree: 't1', ...written, at: 1000 },
  ])

  // Only automatic ones expire, the oldest first, and never the one open in the tab.
  const many = Array.from({ length: 6 }, (_, at) => ({ ...rows[0]!, id: `a${at}`, isNamed: at === 5 }))
  expect(expired(many, 2).map(row => row.id)).toEqual(['a2', 'a3', 'a4'])
  expect(expired(many, 2, 'a3').map(row => row.id)).toEqual(['a2', 'a4'])
  expect(linkedIds('refs/sc-pane/worktrees/side/1-a\nrefs/sc-pane/worktrees/side/2-b\nrefs/sc-pane/main/3-c\n', 'refs/sc-pane')).toEqual(['side'])

  const [a, b, now] = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)]
  const compared = `${a} ${now}\nx.ts\ny.ts\n${b} ${now}\n`
  expect([...parseChangeCounts(compared, false)]).toEqual([[a, 2], [b, 0]])
  // The last pair of an answer that was cut is not counted.
  expect([...parseChangeCounts(compared, true)]).toEqual([[a, 2]])
})

test('FR-CKP-4 FR-CKP-5 a checkpoint is named by the prompt, by hand, or by branch and time', () => {
  expect(promptName('\n  Add a login page\nwith tests')).toBe('Before: Add a login page')
  expect(promptName('x'.repeat(100))).toHaveLength('Before: '.length + 60)
  expect(promptName('Tidy\tup\u0007')).toBe('Before: Tidy up')
  expect(promptName('  ')).toBe('Before: a prompt with no text')
  expect(promptName('<task-notification>…', 'task-notification')).toBe('Before: a background task that finished')
  // The desktop app's own notes come ahead of what was typed; a prompt about the tag keeps its words.
  const note = '<system-reminder>\nAn MCP server did not start.\n</system-reminder>\n\n'
  expect(promptName(`${note}Fix them`)).toBe('Before: Fix them')
  expect(promptName(`${note}${note}\nFix them\nall`)).toBe('Before: Fix them')
  expect(promptName(note)).toBe('Before: a prompt with no text')
  expect(promptName('What is <system-reminder>x</system-reminder>?')).toBe('Before: What is <system-reminder>x</system-reminder>?')
  expect(promptName('<system-reminder> is what?')).toBe('Before: <system-reminder> is what?')
  expect(chosenName(' Login works ', 'main', 0)).toBe('Login works')
  const at = new Date(2026, 11, 27, 14, 5).getTime()
  expect(chosenName('', 'main', at)).toBe('main, 27 Dec 14:05')
  expect(chosenName('', null, at)).toBe('No branch, 27 Dec 14:05')
})

test('FR-CKP-7 FR-CKP-10 FR-CKP-11 FR-CKP-13 FR-CKP-15 the state line, the refusals, the questions and the note say what happens', () => {
  const settings = DEFAULT_SETTINGS.checkpoints
  expect(checkpointsLine(settings, null)).toMatchObject({ tone: 'success', hint: 'Keeps the last 20. Files git ignores are not saved.' })
  expect(checkpointsLine(settings, 'fatal: no space')).toMatchObject({ tone: 'warning', lead: '● The last automatic save failed', hint: 'fatal: no space' })
  expect(checkpointsLine({ ...settings, auto: false, autoFrom: 'repo' }, 'x')).toMatchObject({ tone: 'dim', file: '.claude/sc-pane.json' })
  expect(checkpointsLine({ ...settings, auto: false, autoFrom: 'user' }, null).file).toBe('~/.claude/sc-pane.json')

  const on = { branch: 'main' }
  const repo = { branch: 'main', operation: null }
  expect(refusal(on, repo, [], false)).toBe(null)
  expect(refusal(on, repo, [], true)?.text).toBe('Claude is still working. Stop it or wait, then restore.')
  expect(refusal(on, { ...repo, branch: 'feature/upload-retry' }, [], true)).toEqual({
    kind: 'branch',
    text: 'You are on feature/upload-retry. Switch to main to restore this checkpoint.',
  })
  expect(refusal(on, { ...repo, branch: 'detached HEAD' }, [], false)?.text).toBe('No branch is checked out. Switch to main to restore this checkpoint.')
  const merge: Operation = { kind: 'merge', name: 'dev', step: null, series: null }
  expect(refusal(on, { ...repo, operation: merge }, [], false)).toEqual({ kind: 'later', text: 'Finish or abort the merge on the Source Control tab first.' })
  expect(refusal(on, { ...repo, branch: 'dev' }, ['main'], false)?.kind).toBe('gone')
  // Before the first commit a branch is checked out that no ref names yet.
  expect(refusal(on, repo, ['main'], false)).toBe(null)
  expect(refusal({ branch: null }, repo, [], false)?.kind).toBe('gone')

  const files = [{ path: 'a.ts', code: 'M' }, { path: 'src/b.ts', code: 'D' }, { path: 'c.ts', code: 'A' }]
  expect(restoreQuestion('Login works', files, true)).toBe(
    'Restore “Login works”? 2 files go back to how they were and 1 added since is deleted. ' +
      'Your files as they are now are saved first, so you can undo this. Nothing stays staged.',
  )
  expect(restoreQuestion('X', files.slice(2), false)).toBe('Restore “X”? 1 file added since is deleted. Your files as they are now are saved first, so you can undo this.')
  expect(restoreFileQuestion('X', files[2]!)).toEqual({ text: 'Delete c.ts? It was not there at “X”. It is saved first.', label: 'Delete' })
  expect(restoreFileQuestion('X', files[1]!).text).toBe('Restore b.ts from “X”? The file as it is now is saved first, so you can undo this.')
  expect(restoredText('X', { files: ['a.ts'], kept: [] })).toBe('Restored “X”: 1 file')
  expect(restoredText('X', { files: [], kept: ['.env'] })).toBe('Restored “X”: 0 files. Left as they are, since git ignores them there: .env')
  expect(restoredFileText('X', 'src/b.ts', { files: ['src/b.ts'], deleted: [], kept: [] })).toBe('Restored b.ts from “X”.')
  expect(restoredFileText('X', 'c.ts', { files: ['c.ts'], deleted: ['c.ts'], kept: [] })).toBe('Deleted c.ts, which was not there at “X”.')
  expect(() => restoredFileText('X', 'build', { files: [], deleted: [], kept: ['build'] })).toThrow('build was left as it is')

  expect(sinceText(0)).toBe('No changes since')
  expect(sinceText(1)).toBe('1 file changed since')
  expect(sinceText(undefined)).toBe('')
  expect(leftOutText([])).toBe(null)
  expect(leftOutText(['demo.mp4', 'inner/'])).toBe('Not saved: demo.mp4 (over 50 MB), inner/ (a git repository of its own).')
  expect(savedText({ name: 'X', leftOut: ['demo.mp4'] })).toBe('Saved “X”. Not saved: demo.mp4 (over 50 MB).')

  const note = restoreNoteText([restoreNote('X', Array.from({ length: 60 }, (_, at) => `f${at}.ts`))])
  expect(note).toContain('checkpoint “X”')
  expect(note).toContain('60 files changed on disk')
  expect(note).toContain('- f49.ts\n- and 10 more\n')
  expect(note).not.toContain('- f50.ts')
})

test('FR-CKP-16 FR-CFG-1 FR-CFG-2 checkpoints.auto and checkpoints.keep work in either file', () => {
  const of = (checkpoints: unknown) => parseConfig(JSON.stringify({ checkpoints }))
  expect(of({ auto: false, keep: 5 })).toMatchObject({ layer: { checkpoints: { auto: false, keep: 5 } }, problems: [] })
  for (const bad of [{ keep: 0 }, { keep: 201 }, { keep: 1.5 }, { auto: 'no' }, { every: 3 }]) expect([bad, of(bad).problems.length]).toEqual([bad, 1])

  const options = { model: 'haiku', includeBody: true }
  const user = { ...of({ auto: false, keep: 5 }).layer, source: 'user' as const }
  const repo = { ...of({ keep: 50 }).layer, source: 'repo' as const }
  expect(resolveSettings(options, []).checkpoints).toEqual({ auto: true, autoFrom: null, keep: 20 })
  expect(resolveSettings(options, [user, repo]).checkpoints).toEqual({ auto: false, autoFrom: 'user', keep: 50 })
})

test('FR-CKP-4 FR-CKP-6 FR-CKP-16 FR-CKP-18 each prompt saves once before it goes on, and no failure stops it', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  const files: Record<string, string> = {}
  const { sent } = checkpointEngine(on, git, files)
  const clock = mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  const prompt = async (text: string, more: object = {}) => {
    await clock.advance(1000)
    await $.prompt.submit({ text, ...COMPOSER, ...more } as never)
    await clock.settle()
  }
  const turn = (text: string, agentId?: string) => $.turn.start({ text, turnId: 't1', agentId } as never)

  await prompt('Add a login page\nwith tests')
  await turn('Add a login page\nwith tests')
  expect(git.names()).toEqual(['Before: Add a login page'])
  expect(sent).toEqual([{ text: 'Add a login page\nwith tests', context: undefined }])
  // git worked on an index of its own, and no hook or commit of the branch ran.
  expect(ran(calls, 'commit')).toEqual([])

  // Nothing changed, a prompt typed while Claude works, a subagent: no save. The typed one saves as its own turn starts.
  await prompt('Go on')
  git.disk['a.ts'] = '2'
  await prompt('And a logout', { turnId: 't1' })
  await turn('Look around', 'agent-1')
  expect(git.names()).toHaveLength(1)
  await clock.advance(1000)
  await turn('And a logout')
  expect(git.names()[0]).toBe('Before: And a logout')

  // A failure lets the prompt through and shows on the tab; the next save clears it.
  git.disk['a.ts'] = '3'
  git.repo.saveFails = 'fatal: unable to write: No space left on device'
  await prompt('Third')
  expect(sent.at(-1)?.text).toBe('Third')
  expect(git.names()).toHaveLength(2)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab-checkpoints' })
  expect(await ui.find({ text: '● The last automatic save failed' })).toBeDefined()
  expect(await ui.find({ text: 'fatal: unable to write: No space left on device' })).toBeDefined()
  git.repo.saveFails = undefined
  await prompt('Fourth')
  expect(await ui.find({ text: '● Saving before each prompt' })).toBeDefined()

  // sc-pane.json says how many stay, and turns saving off.
  files[REPO_FILE] = '{ "checkpoints": { "keep": 2 } }'
  for (const n of ['5', '6', '7']) {
    git.disk['a.ts'] = n
    await prompt(`Prompt ${n}`)
  }
  expect(git.names()).toEqual(['Before: Prompt 7', 'Before: Prompt 6'])
  files[REPO_FILE] = '{ "checkpoints": { "auto": false, "keep": 2 } }'
  git.disk['a.ts'] = '8'
  await prompt('Unsaved')
  expect(git.names()).toHaveLength(2)
  expect(sent.at(-1)?.text).toBe('Unsaved')
  await ui.press({ key: 'checkpoints-refresh' })
  expect(await ui.find({ text: /Turned off in/ })).toBeDefined()
  await ui.press({ key: 'tab-changes' })
  await ui.unmount()
})

test('FR-CKP-5 FR-CKP-1 the field, the ⋯ menu and /sc-pane-checkpoint save one by hand', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  checkpointEngine(on, git)
  const clock = mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-checkpoints' })
    if (surface === 'desktop') {
      expect(await ui.find({ text: 'No checkpoints yet' })).toBeDefined()
      expect((await ui.find({ key: 'checkpoint-name' }))?.props.submitLabel).toBe('Checkpoint')
      expect(await ui.find({ key: 'checkpoint-save' })).toBeUndefined()
      await ui.input({ key: 'checkpoint-name', text: 'Login works', kind: 'change' })
      await ui.input({ key: 'checkpoint-name', text: 'Login works', kind: 'submit' })
      expect(await ui.find({ text: 'Saved “Login works”.' })).toBeDefined()
      expect((await ui.find({ key: 'checkpoint-name' }))?.props.value).toBe('')
    } else {
      await clock.advance(1000)
      await ui.input({ key: 'checkpoint-name', text: 'Tests pass', kind: 'change' })
      await ui.press({ key: 'checkpoint-save' })
      expect(await ui.find({ text: 'Saved “Tests pass”.' })).toBeDefined()
    }
    await ui.press({ key: 'tab-changes' })
    await clock.advance(1000)
    await ui.press({ key: 'more' })
    await ui.press({ key: 'more-checkpoint' })
    expect(git.names()[0]).toMatch(/^feature\/scm, \d+ Dec \d\d:\d\d$/)
    await ui.unmount()
  }

  // A command saves without opening the pane, also while Claude works, and with nothing changed.
  await clock.advance(1000)
  const told = await $.command.run({ command: 'sc-pane-checkpoint', args: ' Before the refactor ' } as never)
  expect(told).toMatchObject({ text: 'Saved “Before the refactor”.' })
  git.repo.saveFails = 'fatal: disk full'
  expect(await $.command.run({ command: 'sc-pane-checkpoint', args: '' } as never)).toMatchObject({ text: 'Could not save a checkpoint: fatal: disk full' })
  expect(git.names()).toEqual(['Before the refactor', expect.any(String), 'Tests pass', expect.any(String), 'Login works'])
})

test('FR-CKP-7 FR-CKP-8 FR-CKP-9 FR-CKP-11 FR-CKP-13 FR-CKP-15 one opens to its files and their diffs, restores after the question, and Claude is told once', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'src/a.ts': '1', 'b.ts': '1' })
  const { sent } = checkpointEngine(on, git)
  const clock = mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })

  for (const surface of SURFACES) {
    git.disk['src/a.ts'] = '1'
    delete git.disk['new.ts']
    await clock.advance(1000)
    await $.command.run({ command: 'sc-pane-checkpoint', args: 'Login works' } as never)
    Object.assign(git.disk, { 'src/a.ts': '2', 'new.ts': 'n' })
    await clock.advance(180_000)
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-checkpoints' })
    expect(await ui.find({ text: '2 files changed since' })).toBeDefined()
    const key = nodesOf(await ui.drawn()).find(node => node.type === 'Button' && node.props?.key?.startsWith('checkpoint:'))?.props?.key ?? ''
    await ui.press({ key })

    // Its files, letters read from the checkpoint to now, and one's diff.
    expect(await ui.find({ key: 'checkpoint-file:new.ts' })).toBeDefined()
    expect(await ui.find({ text: / · saved 3m ago/ })).toBeDefined()
    await ui.press({ key: 'checkpoint-file:src/a.ts' })
    expect(await ui.find({ text: '“Login works” against now' })).toBeDefined()
    expect(await ui.find({ type: 'Code' })).toBeDefined()
    await ui.press({ key: 'diff-prev' })
    // `new.ts` comes first in the list.
    expect(await ui.find({ text: '1 of 2' })).toBeDefined()
    await ui.press({ key: 'checkpoint-restore-file' })
    expect(await ui.find({ text: 'Delete new.ts? It was not there at “Login works”. It is saved first.' })).toBeDefined()
    expect(git.disk['new.ts']).toBe('n')
    await ui.press({ key: 'checkpoint-cancel' })
    expect(git.disk['new.ts']).toBe('n')
    await ui.press({ key: 'checkpoint-restore-file' })
    await ui.press({ key: 'checkpoint-confirm' })
    expect(git.disk).toEqual({ 'src/a.ts': '2', 'b.ts': '1' })
    expect(await ui.find({ text: 'Deleted new.ts, which was not there at “Login works”.' })).toBeDefined()

    // Everything else goes back, after the question; the files as they were are saved first, and nothing stays staged.
    expect(await ui.find({ key: 'checkpoint-file:new.ts' })).toBeUndefined()
    await ui.press({ key: 'checkpoint-restore' })
    expect(await ui.find({ text: /^Restore “Login works”\? 1 file goes back to how it was\./ })).toBeDefined()
    calls.length = 0
    await clock.advance(1000)
    await ui.press({ key: 'checkpoint-confirm' })
    expect(git.disk).toEqual({ 'src/a.ts': '1', 'b.ts': '1' })
    expect(git.names()[0]).toBe('Before restoring: Login works')
    expect(ran(calls, 'reset')).toEqual([['-q']])
    expect(await ui.find({ text: 'Restored “Login works”: 1 file' })).toBeDefined()
    expect(await ui.find({ key: 'checkpoint-back' })).toBeUndefined()

    // The next prompt that gets through tells Claude, and only that one.
    for (const text of ['refuse me', 'go on', 'and on']) {
      await clock.advance(1000)
      await $.prompt.submit({ text, ...COMPOSER, context: ['theirs'] } as never)
    }
    const [refused, told, after] = sent.slice(-3)
    expect(refused?.context).toHaveLength(2)
    expect(told?.context?.[0]).toBe('theirs')
    expect(told?.context?.[1]).toContain('- new.ts')
    expect(told?.context?.[1]).toContain('- src/a.ts')
    expect(after?.context).toEqual(['theirs'])

    // Delete asks too.
    const left = nodesOf(await ui.drawn()).find(node => node.props?.key === key)
    expect(left).toBeDefined()
    await ui.press({ key })
    await ui.press({ key: 'checkpoint-delete' })
    expect(await ui.find({ text: 'Delete the checkpoint “Login works”? This cannot be undone. Your files stay as they are.' })).toBeDefined()
    expect(git.names()).toContain('Login works')
    await ui.press({ key: 'checkpoint-confirm' })
    expect(git.names()).not.toContain('Login works')
    expect(await ui.find({ text: 'Deleted the checkpoint “Login works”.' })).toBeDefined()
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})

// Opens the newest checkpoint of the list.
async function openNewest(ui: Presser & { drawn: () => Promise<unknown> }): Promise<string> {
  const row = nodesOf(await ui.drawn()).find(node => node.type === 'Button' && node.props?.key?.startsWith('checkpoint:'))
  const key = row?.props?.key ?? ''
  await ui.press({ key })

  return key
}

test('FR-CKP-10 Restore waits for Claude and an open operation, asks for its own branch, and is not there once that is gone', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  const files: Record<string, string> = {}
  const { session } = checkpointEngine(on, git, files)
  mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'sc-pane-checkpoint', args: 'Login works' } as never)
  git.disk['a.ts'] = '2'

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-checkpoints' })
    await openNewest(ui)
    const restore = async () => (await ui.find({ key: 'checkpoint-restore' }))?.props.dimColor
    expect(await restore()).toBeFalsy()

    // Claude's own loop, then a subagent of it that goes on: Restore says why it waits.
    session.status = 'busy'
    await $.turn.start({ text: '', turnId: 't1' } as never)
    await $.turn.start({ text: 'look', turnId: 't2', agentId: 'a1' } as never)
    await $.turn.complete(TURN)
    expect(await restore()).toBe(true)
    expect(await ui.find({ text: 'Claude is still working. Stop it or wait, then restore.' })).toBeDefined()
    await ui.press({ key: 'checkpoint-restore' })
    expect(await ui.find({ key: 'checkpoint-confirm' })).toBeUndefined()
    await $.turn.complete({ ...TURN, agentId: 'a1' })
    expect(await restore()).toBeFalsy()

    // A question left open goes when Claude starts again, and pressing its answer late would change nothing.
    await ui.press({ key: 'checkpoint-restore' })
    expect(await ui.find({ key: 'checkpoint-confirm' })).toBeDefined()
    await $.turn.start({ text: '', turnId: 't3' } as never)
    expect(await ui.find({ key: 'checkpoint-confirm' })).toBeUndefined()
    // A turn whose end the pane never hears of holds nothing up once the session is idle.
    session.status = 'idle'
    await ui.press({ key: 'checkpoint-cancel' }).catch(() => undefined)
    await ui.press({ key: 'checkpoint-restore' })
    expect(await ui.find({ key: 'checkpoint-confirm' })).toBeDefined()
    await ui.press({ key: 'checkpoint-cancel' })

    // An operation git has open.
    setGitDir(files, MERGING)
    await ui.press({ key: 'checkpoints-refresh' })
    expect(await ui.find({ text: 'Finish or abort the merge on the Source Control tab first.' })).toBeDefined()
    expect(await restore()).toBe(true)
    setGitDir(files, {})

    // Another branch: Switch goes there, and Restore can run.
    git.repo.branch = 'main'
    await ui.press({ key: 'checkpoints-refresh' })
    expect(await ui.find({ text: 'You are on main. Switch to feature/scm to restore this checkpoint.' })).toBeDefined()
    expect(await restore()).toBe(true)
    await ui.press({ key: 'checkpoint-switch' })
    expect(git.repo.branch).toBe('feature/scm')
    expect(await ui.find({ key: 'checkpoint-switch' })).toBeUndefined()
    expect(await restore()).toBeFalsy()

    // The branch is gone: read-only.
    git.repo.branch = 'main'
    git.repo.branches = ['main']
    await ui.press({ key: 'checkpoints-refresh' })
    expect(await ui.find({ text: 'feature/scm no longer exists. You can read this checkpoint, not restore it.' })).toBeDefined()
    expect(await restore()).toBeUndefined()
    expect(await ui.find({ key: 'checkpoint-delete' })).toBeDefined()
    await ui.press({ key: 'checkpoint-file:a.ts' })
    expect(await ui.find({ type: 'Code' })).toBeDefined()
    expect(await ui.find({ key: 'checkpoint-restore-file' })).toBeUndefined()
    Object.assign(git.repo, { branch: 'feature/scm', branches: ['feature/scm', 'main'] })
    await ui.press({ key: 'diff-back' })
    await ui.press({ key: 'checkpoint-back' })
    await ui.press({ key: 'checkpoints-refresh' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
  // None of it restored anything.
  expect(ran(calls, 'restore').concat(ran(calls, '--literal-pathspecs'))).toEqual([])
  expect(git.disk).toEqual({ 'a.ts': '2' })
})

test('FR-CKP-11 when the files cannot be saved first, or changed meanwhile, nothing is restored', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  checkpointEngine(on, git)
  mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'sc-pane-checkpoint', args: 'Login works' } as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab-checkpoints' })
  expect(await ui.find({ text: 'No changes since' })).toBeDefined()
  await openNewest(ui)
  await ui.press({ key: 'checkpoint-restore' })
  expect(await ui.find({ text: 'Nothing changed since this checkpoint, so there is nothing to restore.' })).toBeDefined()

  git.disk['a.ts'] = '2'
  await ui.press({ key: 'checkpoints-refresh' })
  await ui.press({ key: 'checkpoint-restore' })
  git.repo.saveFails = 'fatal: disk full'
  await ui.press({ key: 'checkpoint-confirm' })
  expect(git.disk).toEqual({ 'a.ts': '2' })
  expect(await ui.find({ text: 'fatal: disk full' })).toBeDefined()
  git.repo.saveFails = undefined

  // Another branch was checked out in a terminal after the question was asked.
  await ui.press({ key: 'checkpoints-refresh' })
  await ui.press({ key: 'checkpoint-restore' })
  git.repo.branch = 'main'
  await ui.press({ key: 'checkpoint-confirm' })
  expect(git.disk).toEqual({ 'a.ts': '2' })
  expect(await ui.find({ text: 'You are on main. Switch to feature/scm to restore this checkpoint.' })).toBeDefined()
  await ui.press({ key: 'tab-changes' })
  await ui.unmount()
})

test('FR-CKP-17 the tab reads when it is shown, after a turn, and on the timer only when the repository changed', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  let entries = CHANGED
  checkpointEngine(on, { ...git, run: async (_$, e) => (e.argv[1] === 'status' ? ok(status('+0 -0', entries)) : git.run(_$, e)) })
  const clock = mock.clock(on, { now: NOW })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'sc-pane-checkpoint', args: 'One' } as never)
  await clock.settle()
  const reads = () => ran(calls, 'write-tree').length
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  let before = reads()

  // Nothing while another tab shows.
  await $.turn.complete(TURN)
  await clock.settle()
  expect(reads()).toBe(before)
  await ui.press({ key: 'tab-checkpoints' })
  expect(reads()).toBe(before + 1)

  before = reads()
  await clock.advance(30_000)
  expect(reads()).toBe(before)
  entries = CHANGED.slice(1)
  git.disk['a.ts'] = '2'
  await clock.advance(5000)
  await clock.settle()
  expect(reads()).toBe(before + 1)
  expect(await ui.find({ text: '1 file changed since' })).toBeDefined()

  before = reads()
  await $.turn.complete(TURN)
  await clock.settle()
  expect(reads()).toBe(before + 1)
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  await clock.settle()
  expect(reads()).toBe(before + 1)
  await ui.press({ key: 'tab-changes' })
  await ui.unmount()
})

test('BR-5 NFR-1 NFR-2 NFR-16 long lists and names are accepted on every surface, and a checkpoint lights as one row', async ($, on) => {
  const calls: Call[] = []
  const git = checkpointGit(calls, { 'a.ts': '1' })
  checkpointEngine(on, git, { [USER_FILE]: '{ "checkpoints": { "keep": 200 } }' })
  const clock = mock.clock(on, { now: NOW })
  const long = 'feature/a-very-long-branch-name-that-keeps-going-and-going-until-no-pane-could-ever-hold-it'
  Object.assign(git.repo, { branch: long, branches: [long] })
  await $.session.start({ cwd: 'C:/repo', surface: 'desktop', isInteractive: true })
  for (let at = 0; at < 60; at += 1) {
    await clock.advance(10)
    git.disk['a.ts'] = String(at)
    await $.command.run({ command: 'sc-pane-checkpoint', args: `${at} ${'long name '.repeat(30)}\u0007\t` } as never)
    git.disk['a.ts'] = `${at}!`
    await $.prompt.submit({ text: `\u0000${at} ${'word '.repeat(40)}`, ...COMPOSER } as never)
  }
  await clock.settle()
  for (let at = 0; at < 80; at += 1) git.disk[`src/${'deep/'.repeat(12)}[id] ${at}\n.tsx`] = 'x'

  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface } as never)
    await ui.press({ key: 'tab-checkpoints' })
    const list = nodesOf(await ui.drawn())
    const rows = list.filter(node => node.type === 'Button' && node.props?.key?.startsWith('checkpoint:'))
    expect(rows).toHaveLength(100)
    expect(list.filter(node => node.type === 'Text' && node.children?.includes('…and 10 more'))).toHaveLength(2)
    if (surface === 'desktop') {
      const id = rows[0]?.props?.key?.slice('checkpoint:'.length)
      const row = list.find(node => node.type === 'Box' && node.props?.key === `checkpoint-row:${id}`)
      expect(nodesOf(row).filter(node => node.type === 'Button')).toHaveLength(1)
    }
    await openNewest(ui)
    expect(await ui.findAll({ key: 'checkpoint-back' })).toHaveLength(1)
    expect(nodesOf(await ui.drawn()).filter(node => node.type === 'Button' && node.props?.key?.startsWith('checkpoint-file:'))).toHaveLength(50)
    await ui.press({ key: 'checkpoint-delete' })
    expect(await ui.find({ key: 'checkpoint-confirm' })).toBeDefined()
    await ui.press({ key: 'checkpoint-cancel' })
    await ui.press({ key: 'checkpoint-back' })
    await ui.press({ key: 'tab-changes' })
    await ui.unmount()
  }
})
