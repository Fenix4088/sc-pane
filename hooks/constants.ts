import type {
  CheckpointsState,
  ConfigState,
  ConflictsState,
  GitHooksState,
  GraphState,
  HarnessState,
  PaneUi,
  Prompt,
  PullsState,
  TurnsState,
} from '../types'
import type { StashMode } from './types'

export const PANE = 'sc-pane'
export const TITLE = 'Source Control'
export const GRAPH_PAGE = 50

// No terminal prompts (they would hang the call) and no editor for merge commits.
export const GIT_ENV = { GIT_TERMINAL_PROMPT: '0', GIT_MERGE_AUTOEDIT: 'no' }
export const NETWORK_TIMEOUT = 120_000
// A hook may run as long as the engine lets a command run (FR-HOOK-3): a test suite in pre-push takes minutes.
export const HOOK_TIMEOUT = 600_000
// The lines of a hook's output the Git hooks tab keeps for its last run (FR-HOOK-7).
export const HOOK_OUTPUT_LINES = 40
// A host's command-line tool has this long to answer (NFR-18): it makes a network call or two.
export const HOST_TIMEOUT = 30_000
// `ssh` reads its settings and prints them (FR-PR-2), which takes no time unless a setting of the person's own waits.
export const SSH_SETTINGS_TIMEOUT = 5_000
export const REFRESH_INTERVAL = 5_000
export const DIFF_BUDGET = 40_000
export const UNTRACKED_FILE_BUDGET = 4_000
// The characters of one file's diff the diff view draws (FR-DIFF-2): the engine draws 100,000 in all per drawing,
// and a hunk cut anywhere but at a line no longer parses, so the hunks are cut to this at a line and renumbered.
export const DIFF_VIEW_BUDGET = 60_000
export const LIST_LIMIT = 50
// The branches kept of each kind, the most recent: what the branch list searches (FR-READ-4, FR-BR-3).
export const BRANCH_LIMIT = 1_000
// The rows the branch list shows at first, and how many more each Show more adds (FR-BR-3).
export const BRANCH_ROWS = 10
export const BRANCH_ROWS_MORE = 20
export const COMMIT_LIMIT = 20
// A Select takes 1 to 64 options, and a tree holding more is refused whole: the pane then draws nothing.
export const SELECT_LIMIT = 64

// Fields split by unit separators, records by record separators, so subjects can hold anything.
export const COMMIT_FORMAT = '%h%x1f%s%x1f%an%x1f%ae%x1f%cr%x1e'
export const STASH_FORMAT = '%gd%x1f%gs%x1f%cr%x1e'
// After git's own lane drawing, so a line holding a commit carries a record after its first unit separator.
export const GRAPH_FORMAT = '%x1f%h%x1f%p%x1f%D%x1f%s%x1f%an%x1f%ae%x1f%cr'

export const COMMITLINT_CONFIGS = [
  'commitlint.config.ts',
  'commitlint.config.js',
  'commitlint.config.cjs',
  'commitlint.config.mjs',
  '.commitlintrc',
  '.commitlintrc.json',
  '.commitlintrc.yml',
  '.commitlintrc.yaml',
  '.commitlintrc.js',
  '.commitlintrc.cjs',
]

// Fixed tones for the SVG icons (an image cannot follow the theme); each reads on light and dark grounds.
export const TONE = { muted: '#8A8A8A', green: '#3FA866', blue: '#5AA2FF' }
// A dimmed Button's icon, faded as the design draws a dimmed button: `dimColor` does not reach an image.
export const DIM_OPACITY = 0.45

// Lucide 1.96.0's icons (https://lucide.dev/icons/), the shapes inside each `<svg>` as published, drawn by `svg()`
// where the surface has Svg. A key is Lucide's name in camelCase. The rules and what each icon is for are in
// .claude/ICONS.md, the licence in THIRD_PARTY_NOTICES.md.
export const ICON = {
  gitBranch: '<path d="M15 6a9 9 0 0 0-9 9V3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  fileText: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  rotateCw: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  refreshCw:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  cloudUpload: '<path d="M12 13v8"/><path d="M5 16.75A7 7 0 1 1 15.71 9h1.79a4.5 4.5 0 0 1 1.5 8.742"/><path d="m9 16 3-3 3 3"/>',
  arrowDownToLine: '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  arrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  sparkles:
    '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  undo2: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  trash2:
    '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
}

// An icon-only button's icon (`IconButton`): the app's own text colours. An SVG drawn as an image follows the app's
// theme through a media query, which nothing else in a mod can (NFR-15).
export type Ink = { onDark: string; onLight: string }
export const INK: Ink = { onDark: '#F0F0F0', onLight: '#191919' }
// Its icon in pixels and its area in lines and digit widths, on a desktop: 28 px high like the native buttons, or one
// line in a file's or folder's row.
export const ICON_BUTTON = { alone: { size: 16, width: 3.4, height: 1.4 }, inRow: { size: 14, width: 3, height: 1 } }
// What an icon does under the pointer. The app shows one SVG image wherever its source is the same and never plays it
// again from the start, so a motion that ran once would show on the first hover alone: each repeats while the pointer
// stays, starts and ends at rest, and moves little.
function move(frames: string, seconds: number, shape = 'g'): string {
  return `@keyframes m{${frames}}${shape}{animation:m ${seconds}s ease-in-out infinite}`
}

function nudge(axis: 'X' | 'Y', by: number): string {
  return move(`0%,70%,100%{transform:translate${axis}(0)}35%{transform:translate${axis}(${by}px)}`, 1.1)
}

const SPIN = move('0%{transform:rotate(0deg)}80%,100%{transform:rotate(360deg)}', 1.4)
// Not a turn for + and ✕: halfway round, each reads as the other.
const POP = move('0%,70%,100%{transform:scale(1)}35%{transform:scale(1.25)}', 1.2)
const ROCK = move('0%,80%,100%{transform:rotate(0deg)}20%{transform:rotate(-14deg)}55%{transform:rotate(10deg)}', 1.2)
// The three dots hop left to right; Lucide draws the middle one first and the left one last.
const WAVE = `${move('0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-4px)}', 1.2, 'circle')}circle:nth-of-type(1){animation-delay:.12s}circle:nth-of-type(2){animation-delay:.24s}`

// The icons a Button can hold: `glyph` is what the terminal and VS Code draw in its place, `move` what it does under
// the pointer on a desktop when it stands alone. The one place either is written: a call names its icon (NFR-15).
export const BUTTON_ICON = {
  rotateCw: { glyph: '↻', move: SPIN },
  refreshCw: { glyph: '↻', move: SPIN },
  cloudUpload: { glyph: '↑', move: nudge('Y', -3) },
  arrowDownToLine: { glyph: '⤓', move: nudge('Y', 3) },
  arrowDown: { glyph: '↓', move: nudge('Y', 3) },
  arrowUp: { glyph: '↑', move: nudge('Y', -3) },
  arrowLeft: { glyph: '‹', move: nudge('X', -3) },
  ellipsis: { glyph: '⋯', move: WAVE },
  sparkles: { glyph: '✦', move: POP },
  plus: { glyph: '+', move: POP },
  minus: { glyph: '−', move: POP },
  undo2: { glyph: '↺', move: ROCK },
  trash2: { glyph: '↺', move: ROCK },
  chevronDown: { glyph: '▾', move: nudge('Y', 3) },
  chevronRight: { glyph: '▸', move: nudge('X', 3) },
  chevronLeft: { glyph: '‹', move: nudge('X', -3) },
  x: { glyph: '✕', move: POP },
  // No symbol stands for these on its own, so the button's name is drawn in its place.
  fileText: { glyph: null, move: POP },
  copy: { glyph: null, move: POP },
  check: { glyph: null, move: POP },
} satisfies { [Name in keyof typeof ICON]?: { glyph: string | null; move: string } }

export type ButtonIcon = keyof typeof BUTTON_ICON

// Grounds for count pills, hash chips, the open commit and the current tab, desktop only: translucent, so they
// sit on light and dark themes alike. The terminal draws those parts without a ground.
// `hover` is the app's own highlight under the pointer, #FFFFFF13 on the dark theme and #0000000D on the light one, as
// one grey that comes out the same on both: the current tab's ground, and a row's while the pointer is on its actions.
export const TINT = { neutral: '#8A8A8A33', selected: '#5AA2FF1F', hover: '#9C9C9C21' }

// A ground with the corners the desktop gives a Button that holds a card, so that the ground and the app's own
// highlight on such a Button have one shape. The border is there for its corners alone.
export const ROUNDED = { borderStyle: 'round', borderColor: '#00000000' } as const
// The ground of a grey button that holds an icon (`IconButton`), which draws its own (NFR-15): the one grey that comes
// out as the desktop's native button does on the dark pane (#3A3A3A on #181818) and on a white one (#F2F2F2). Its
// height is the native button's 28 px in lines of 20, and its border is there for the native corners alone.
export const BUTTON = { ground: '#BFBFBF34', border: '#00000000', height: 1.4 }
// The ground of the desktop's own Select, as one grey that comes out the same on both themes (#242424 on the dark pane,
// #F2F2F2 on a white one), for the button that opens a list the pane draws itself (`PickerButton`).
export const FIELD_GROUND = '#8585851B'
// A list's row on a desktop is as high as a button, 28 px, as the boards draw one.
export const ROW_HEIGHT = BUTTON.height
// The room between a tab's parts on a desktop, as the boards space them: its areas 16 px apart, its sections 12, a
// heading and its list 8, the lines of one block 4. A step name is the app's own scale there (xs 8, sm 12, md 16 px,
// lg 28) and cells elsewhere, where xs and sm are no row at all and md is one. A number counts half lines down.
export const GAP = { area: 'md', section: 'sm', list: 'xs', tight: 0.4 } as const
// The same for the main button (`isPrimary`), whose fill turns with the theme: `text` and `inverseText` come out as the
// desktop's own primary fill and its text, and `ink` is that text for an icon. `shade`, laid over the fill, makes the
// native button's hover on either theme: #D7D7D7 on the light fill, #3C3C3C on the dark one.
export const PRIMARY: { ground: string; text: string; shade: string; ink: Ink } = {
  ground: 'text',
  text: 'inverseText',
  shade: '#98989846',
  ink: { onDark: '#191919', onLight: '#FFFFFF' },
}
// The frame of every dropdown that floats over the content, on a desktop: the menus and the branch list. Its solid ground
// is the theme's text on a main button, near black on the dark theme and white on the light one, so it reads on both.
// That is about the pane's own ground, so its edge is a clear one.
export const DROPDOWN = {
  borderStyle: 'round',
  borderColor: 'promptBorder',
  backgroundColor: 'inverseText',
  paddingX: 'xs',
  paddingY: 'xs',
} as const
// Where a dropdown starts, 4 px under the button that opens it, in lines. A list whose button is the first thing in its
// Box counts from that Box's top.
export const LIST_TOP = 1.6
// A menu whose button has more of the tab under it is drawn in the Box that holds the rest, so that it is painted over
// it, and counts from that Box's top: up, by the step (`GAP`) between the button and that Box, less the 4 px.
export const MENU_TOP = { xs: -0.2, md: -0.6 } as const
// The least width of a menu under a row of buttons, in cells, so that it reaches the one that opens it.
export const MENU_CELLS = 30
// Divides the groups of a menu on desktop, repeated past the card's width and cut at its edge (a Box has no
// one-sided border).
export const RULE = '─'
// The text on a filled ref pill, dark on every lane tone.
export const ON_TONE = '#141414'

export const MAX_LANES = 24
// Text colours set by value: each reads on light and dark grounds, and eight stay apart where the theme has fewer.
// The first two are the design's blue and orange.
export const LANE_TONES = ['#5AA2FF', '#F0A04B', '#3FB27F', '#D9608A', '#9B7BE0', '#2FB5C4', '#E07A4B', '#8AA0B4']

// The box-drawing glyph for a lane by which of its sides carry a line through the row's middle.
export const GLYPHS: Record<string, string> = {
  '': ' ',
  u: '│',
  d: '│',
  ud: '│',
  l: '─',
  r: '─',
  lr: '─',
  ul: '╯',
  ur: '╰',
  dl: '╮',
  dr: '╭',
  udl: '┤',
  udr: '├',
  ulr: '┴',
  dlr: '┬',
  udlr: '┼',
}

// Commit subjects are cut to this many characters at most so the lanes keep their room; the open commit shows it all.
export const SUBJECT_CHARS = 60
// The subject length the message box counts towards, as git's own tools suggest.
export const SUBJECT_LIMIT = 72

// The message box's placeholder and the commit section's label, as the design words them.
export const MESSAGE_PLACEHOLDER = 'Describe your changes'
export const CLEAN_TITLE = 'Working tree clean'
export const CLEAN_TEXT = 'Nothing to commit. Edits you make will show up here.'

// The busy label of Generate, drawn under the message box instead of in the status line.
export const GENERATING = 'Writing a message from your diff…'

// Defaults merged under saved state, so a value saved by an earlier version still reads whole.
export const PANE_UI_START: PaneUi = {
  tab: 'changes',
  view: 'list',
  collapsed: [],
  menu: null,
  confirm: null,
  branchList: null,
  more: null,
  prompt: null,
}

export const GRAPH_START: GraphState = {
  scope: 'auto',
  pageSize: GRAPH_PAGE,
  rows: [],
  hasMore: false,
  selected: null,
  files: null,
  naming: null,
  confirm: null,
  copied: null,
}

export const PROMPT_TITLE: Record<Prompt['kind'], string> = {
  stash: 'Stash',
  create: 'New branch from the current commit',
  createFrom: 'New branch from…',
  rename: 'Rename branch',
  delete: 'Delete branch',
  forceDelete: 'Delete branch',
  merge: 'Merge into the current branch',
}

export const PROMPT_GO: Record<Prompt['kind'], string> = {
  stash: 'Stash',
  create: 'Create',
  createFrom: 'Create',
  rename: 'Rename',
  delete: 'Delete',
  forceDelete: 'Delete anyway',
  merge: 'Merge',
}

export const STASH_LABEL: Record<StashMode, string> = {
  tracked: 'Stash tracked changes',
  untracked: 'Stash all changes',
  staged: 'Stash staged only',
}

export const GRAPH_CONFIRM_LABEL: Record<NonNullable<GraphState['confirm']>, string> = {
  'cherry-pick': 'Cherry-pick',
  revert: 'Revert',
  checkout: 'Check out',
}

// A pull or a merge that brought nothing in, in git's own words.
export const UP_TO_DATE = 'Already up to date.'
export const NO_BRANCH_TO_PUSH = 'No branch is checked out to push.'
export const NOTHING_TO_COMMIT = 'Nothing to commit: the working tree is clean.'

// sc-pane.json (FR-CFG-*): the repository's file under its root, and the schema editors complete it from.
export const REPO_CONFIG = '.claude/sc-pane.json'
export const USER_CONFIG = 'sc-pane.json'
export const SCHEMA_URL = 'https://raw.githubusercontent.com/Fenix4088/sc-pane/main/schema/sc-pane.schema.json'
// What Create config file writes: no values, so the repository's file overrides nobody's own choices.
export const CONFIG_STARTER = `${JSON.stringify({ $schema: SCHEMA_URL, generate: {}, message: {} }, null, 2)}\n`

export const CONFIG_START: ConfigState = { settings: null, problems: [], stamps: '', hasRepoFile: false }

export const GIT_HOOKS_START: GitHooksState = {
  root: null,
  gitFolder: null,
  manager: null,
  hooks: [],
  tools: [],
  looked: [],
  problems: [],
  repoFolders: [],
  trust: null,
  runs: {},
}

// The prefix of the `$.store` key that keeps, per repository, the answer to running the folders its sc-pane.json
// names (FR-HOOK-6).
export const TRUST_KEY = 'hooks-trust:'

export const HARNESS_START: HarnessState = {
  root: null,
  isRepo: false,
  hasBreakdown: false,
  items: [],
  hooks: [],
  plugins: [],
  servers: [],
  listing: null,
  problems: [],
  stamps: '',
  open: null,
  copied: null,
  skillPaths: {},
  linked: [],
}

// The Harness tab's sections, in order (FR-HARN-4). Each starts closed: an id in `ui.collapsed` means opened.
export const HARNESS_SECTIONS = [
  { id: 'harness-instructions', title: 'Instructions' },
  { id: 'harness-skills', title: 'Skills' },
  { id: 'harness-commands', title: 'Commands' },
  { id: 'harness-agents', title: 'Agents' },
  { id: 'harness-hooks', title: 'Claude Code hooks' },
  { id: 'harness-plugins', title: 'Plugins' },
  { id: 'harness-servers', title: 'MCP servers' },
] as const

// The characters of a file View file draws (FR-HARN-6), within the 100,000 the engine draws in all.
export const HARNESS_FILE_BUDGET = 60_000
// The bytes of a skill, command or agent file read for its frontmatter.
export const FRONTMATTER_BYTES = 8_192

export const NOT_LOADED_AGENTS_SKILL = "Not loaded: it's only in .agents/skills, and Claude Code reads skills from .claude/skills."
export const NOT_LOADED_AGENTS_MD = 'Not loaded: nothing imports AGENTS.md, and Claude Code reads CLAUDE.md.'
export const NOT_LOADED_UNLISTED = "Not loaded: Claude Code didn't list it. Check the file's frontmatter, then start a new session."
export const LOADS_NEXT_SESSION = 'Loads next session: Claude Code reads skills when a session starts.'
export const PLUGIN_PATH_UNKNOWN = "Claude Code doesn't tell the pane where a plugin's files are."
export const PLUGIN_HOOKS_NOTE = "Hooks that plugins add aren't shown: Claude Code doesn't tell the pane about them."

export const PULLS_START: PullsState = {
  root: null,
  remotes: [],
  remote: null,
  rows: null,
  hasMore: false,
  note: null,
  setup: null,
  problem: null,
  reading: null,
}

// The open pull requests a list call asks for (FR-PR-4): the most one page of any of the four hosts gives.
export const PULL_LIMIT = 100
// The characters of a description the tab keeps, and what of a long one shows before Show all (FR-PR-7).
export const PULL_BODY_BUDGET = 20_000
export const PULL_BODY_LINES = 8
export const PULL_BODY_CHARS = 600

// Checkpoints (FR-CKP-*): where git keeps them, and how many automatic ones stay unless a sc-pane.json says otherwise.
export const CHECKPOINT_REFS = 'refs/sc-pane'
export const CHECKPOINTS_KEPT = 20
// A save as a prompt is sent may hold it up this long at most (FR-CKP-18); any other call for one gets the second.
export const PROMPT_SAVE_TIMEOUT = 10_000
export const CHECKPOINT_TIMEOUT = 120_000
// A new file over this many bytes is left out of a checkpoint and named in it (FR-CKP-3). The folders that hold new files are
// listed for their sizes, this many at most.
export const LEFT_OUT_BYTES = 50 * 1024 * 1024
export const SIZED_FOLDERS = 200
// The characters of a prompt's first line in an automatic name, and of a name the person gives.
export const PROMPT_NAME_CHARS = 60
export const CHECKPOINT_NAME_CHARS = 120
// The files the note to Claude names after a restore (FR-CKP-15).
export const RESTORED_FILES_NAMED = 50
// The busy label of a restore: a prompt sent meanwhile waits for it to end.
export const RESTORING = 'Restoring…'
export const SAVING_CHECKPOINT = 'Saving a checkpoint…'
// Who a checkpoint's commit says made it, so that saving needs no name or email in the person's git settings.
export const CHECKPOINT_IDENTITY = {
  GIT_AUTHOR_NAME: 'sc-pane',
  GIT_AUTHOR_EMAIL: 'sc-pane@localhost',
  GIT_COMMITTER_NAME: 'sc-pane',
  GIT_COMMITTER_EMAIL: 'sc-pane@localhost',
}

export const CHECKPOINTS_START: CheckpointsState = {
  root: null,
  rows: null,
  changed: {},
  missing: [],
  note: null,
  saveProblem: null,
  text: '',
  reading: null,
}

export const TURNS_START: TurnsState = { running: [], savedFor: null, restores: [] }

// Conflicts (FR-RES-*). The characters of one file's conflicts Claude is sent at most, and of all the files' in one request:
// the answer can be as long, and a reply has room for about twice that beside the thinking.
export const CONFLICT_CHARS = 30_000
// The characters of a file around its conflicts, of one side's changes to it, and of a whole request.
export const CONFLICT_FILE_CHARS = 60_000
export const CONFLICT_DIFF_CHARS = 8_000
export const CONFLICT_REQUEST_CHARS = 240_000
// The lines kept on each side of a conflict when a file is too long to send whole.
export const CONFLICT_CONTEXT_LINES = 60
// A file over this many bytes is not read: its conflicts are for the person.
export const CONFLICT_FILE_BYTES = 2 * 1024 * 1024
export const CONFLICT_COMMITS = 30
export const CONFLICT_TOKENS = 32_000
export const CONFLICT_TIMEOUT = 300_000
// The characters of an open file's conflicts the tab draws (FR-RES-3).
export const CONFLICT_VIEW_BUDGET = 60_000
export const CONFLICT_OPTIONS = 3
// Files a package manager writes: a mix of two is broken however careful, so they are for the person (FR-RES-2).
export const LOCK_FILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'deno.lock',
  'composer.lock',
  'gemfile.lock',
  'cargo.lock',
  'poetry.lock',
  'pdm.lock',
  'uv.lock',
  'pipfile.lock',
  'packages.lock.json',
  'go.sum',
  'mix.lock',
  'pubspec.lock',
  'podfile.lock',
  'package.resolved',
  'flake.lock',
  'gradle.lockfile',
  '.terraform.lock.hcl',
]

export const CONFLICTS_START: ConflictsState = {
  root: null,
  key: '',
  files: [],
  seen: [],
  stamps: '',
  text: '',
  working: null,
  questions: [],
  answer: '',
  drafts: [],
  resolved: [],
  left: {},
}

export const PULL_FORK_NOTE = "The source is a fork: its files can't be read here. Open in browser shows them."
