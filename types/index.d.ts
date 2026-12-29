export type FileChange = {
  path: string
  code: string
  // The old path of a renamed or copied file, where the read gives it (`git diff --name-status`).
  from?: string
  // Line counts from `git diff --numstat`; absent for untracked and binary files.
  added?: number
  removed?: number
}

// Remote branches that already have a local branch of the same name are left out of `remote`.
export type Branches = { local: string[]; remote: string[] }

export type Commit = { hash: string; subject: string; author: string; when: string }

// `ref` is git's own name for it (`stash@{0}`); `branch` is where it was made.
export type Stash = { index: number; ref: string; message: string; branch: string; when: string }

// `isPushed` guards amend and undo: true when a remote branch already holds HEAD, or when that is unknown.
export type LastCommit = { hash: string; subject: string; isPushed: boolean }

export type Repo = {
  root: string
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  staged: FileChange[]
  unstaged: FileChange[]
  conflicts: number
  branches: Branches
  incoming: Commit[]
  outgoing: Commit[]
  stashes: Stash[]
  defaultBranch: string | null
  lastCommit: LastCommit | null
  // The remote Publish pushes to (origin, else the first), read only while the branch has no upstream; may be
  // missing from a value saved by an earlier version.
  remote?: string | null
  // The operation git has open (FR-OP-1), or null; may be missing from a value saved by an earlier version.
  operation?: Operation | null
  // Whether a stash left the files with conflicts, which git itself does not remember (FR-OP-6); read only while there are
  // conflicts and no operation, so it may be missing.
  isStashConflict?: boolean
}

// A merge, cherry-pick, revert or rebase that git started and has not finished. `name` is the branch merged or rebased,
// or the short hash of the commit picked or reverted; null when git does not say. `step` is how far a rebase got.
// `series` marks several commits picked or reverted at once: `rewinds` when an abort goes back to before the first,
// `stays` when the person committed meanwhile and git would undo nothing.
export type Operation = {
  kind: 'merge' | 'cherry-pick' | 'revert' | 'rebase'
  name: string | null
  step: { at: number; of: number } | null
  series: 'rewinds' | 'stays' | null
}

// The message box's text: `subject` is its first line, `body` everything from the first line break on, that
// break included, so the box's text reads back exactly as typed. A body without a leading break (a generated
// message, or one saved by an earlier version) is drawn under a blank line.
export type Draft = { subject: string; body: string }

// `link: 'hooks'` marks a hook's failure: the status line then offers Details, which opens the Git hooks tab.
export type Notice = { kind: 'ok' | 'error'; text: string; link?: 'hooks' }

// The ⋯ menu: its main list, or the branch commands under Branches….
export type MoreMenu = 'main' | 'branch'

// An inline form under the menu: what it is for, the text typed, and the stash mode or branch picked.
export type Prompt = {
  kind: 'stash' | 'create' | 'createFrom' | 'rename' | 'delete' | 'forceDelete' | 'merge'
  text: string
  choice: string
}

// The branch list while it is open (FR-BR-3): whose it is (the branch button's, a ⋯ form's, or the Graph scope's), what
// is typed in its search field, and how many rows it shows. One is open at a time.
export type OpenBranchList = { place: 'switch' | 'form' | 'scope'; filter: string; rows: number }

// What the pane shows: its tab, the file list as a list or a tree, collapsed sections and folders, the open
// dropdown (the commit menu, or Pull only / Push only beside Sync), a question waiting for its confirmation, the
// open branch list, the ⋯ menu and its form.
export type PaneUi = {
  tab: 'changes' | 'checkpoints' | 'graph' | 'conflicts' | 'hooks' | 'harness' | 'prs'
  view: 'list' | 'tree'
  collapsed: string[]
  menu: 'commit' | 'remote' | null
  confirm: string | null
  branchList: OpenBranchList | null
  more: MoreMenu | null
  prompt: Prompt | null
}

// The file the Source Control tab shows as a diff in place of its lists (FR-DIFF-*): its path, which side
// (`staged`: the index against HEAD; `changes`: the working tree against the index, or a whole untracked file),
// and what was read. `text` holds unified-diff hunks for the Code element, null while reading; `note` says why
// there are none to draw (a binary file, a mode change, conflicts); `isCut` marks hunks cut to fit the pane, with
// `lines` the diff lines kept.
export type FileDiff = {
  path: string
  side: 'staged' | 'changes'
  text: string | null
  note: string | null
  isCut: boolean
  lines: number
}

export type GraphCommit = {
  hash: string
  parents: string[]
  refs: string[]
  subject: string
  author: string
  when: string
}

// One line of `git log --graph`: the lane drawing, and the commit when the line holds one.
export type GraphRow = { prefix: string; commit?: GraphCommit }

// `scope`: `auto` (current, upstream and default branch), `all`, or a branch picker value added to auto.
export type GraphState = {
  scope: string
  pageSize: number
  rows: GraphRow[]
  hasMore: boolean
  selected: string | null
  files: FileChange[] | null
  naming: string | null
  confirm: 'cherry-pick' | 'revert' | 'checkout' | null
  // The selected commit's hash once Copy put it on the clipboard, so its button reads Copied.
  copied: string | null
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

// What Generate and the message box follow: the `/config` options and the sc-pane.json files, resolved over the
// built-in defaults (FR-CFG-*). `subject` null means no template: the model writes the whole message, as before
// the file existed. `body` false means a subject alone.
export type Settings = {
  model: string
  effort: Effort
  instructions: string
  exclude: string[]
  subject: string | null
  body: string[] | false
  types: string[] | null
  scopes: string[] | null
  subjectMaxLength: number
  ticketPattern: string | null
  hooks: HookSettings
  // sc-pane.json's `pullRequests.hosts`, from the user's own file alone (FR-PR-3): a server's name to what runs on it.
  pullHosts: Record<string, OwnHost>
  checkpoints: CheckpointSettings
  conflicts: ConflictSettings
}

// Which sc-pane.json file set a value: the user's own or the repository's.
export type ConfigSource = 'user' | 'repo'

// sc-pane.json's `hooks` section (FR-HOOK-*): on unless a file turns it off, events to skip, and the folders to
// take hooks from in place of the one git uses. `…From` names the file that set the value, for the tab's words
// and the once-per-repository question (FR-HOOK-6).
export type HookSettings = {
  enabled: boolean
  enabledFrom: ConfigSource | null
  skip: string[]
  paths: string[] | null
  pathsFrom: ConfigSource | null
}

// sc-pane.json's `checkpoints` section (FR-CKP-16): whether each prompt saves one, with the file that said so, and how many
// of those stay.
export type CheckpointSettings = { auto: boolean; autoFrom: ConfigSource | null; keep: number }

// sc-pane.json's `conflicts` section (FR-RES-15): the model that resolves conflicts, how hard it thinks, and what it is
// always told besides.
export type ConflictSettings = { model: string; effort: Effort; instructions: string }

// The last resolve of the sc-pane.json files: the settings, the problems found in them, the stamps of the files
// read (re-read only when one changes), and whether the repository holds its own file.
export type ConfigState = {
  settings: Settings | null
  problems: string[]
  stamps: string
  hasRepoFile: boolean
}

// One hook file found (FR-HOOK-2). `file` is what runs (Husky 9: its wrapper in .husky/_), `source` the file shown
// and read for commands (Husky 9: .husky/<event>); both relative to the root where they are under it.
// `state`: `active` runs; `inactive` sits in a folder git does not use; `blocked` cannot start, `problem` says why.
// `argv` starts it, `fromRepoFile` marks a folder the repository's sc-pane.json named.
export type GitHook = {
  event: string
  file: string
  source: string
  folder: string
  commands: string[]
  rules: string[]
  state: 'active' | 'inactive' | 'blocked'
  problem: string | null
  argv: string[] | null
  fromRepoFile: boolean
}

// The last run of an event's hooks: when it ended, whether every hook passed, and the last lines they printed.
export type HookRun = { isOk: boolean; at: number; lines: string[] }

// The last read of the repository's hooks (FR-HOOK-2), and each event's last run. `gitFolder` is where git takes
// hooks from; `manager` names the tool that set them up (Husky); `looked` lists the folders read, for the empty
// state; `trust` is the answer to the once-per-repository question for the repository file's folders.
export type GitHooksState = {
  root: string | null
  gitFolder: string | null
  manager: string | null
  hooks: GitHook[]
  tools: string[]
  looked: string[]
  problems: string[]
  repoFolders: string[]
  trust: 'allowed' | 'denied' | null
  runs: Record<string, HookRun>
}

// What the Harness tab lists (FR-HARN-4). `source` says where an item comes from: `account` is a skill synced
// from claude.ai, `auto` an auto-memory file, `mcp` an MCP server's prompt or skill; `plugin` names the plugin or
// server. `isLoaded` is null when the session gave no breakdown to tell (FR-HARN-2); `reason` says why an item on
// disk is not loaded; `isLinkable` marks a skill that is only in .agents/skills (FR-HARN-8). `path` is absolute.
export type HarnessKind = 'instruction' | 'skill' | 'command' | 'agent'
export type HarnessSource = 'project' | 'local' | 'user' | 'account' | 'plugin' | 'mcp' | 'managed' | 'auto'
export type HarnessItem = {
  id: string
  kind: HarnessKind
  name: string
  source: HarnessSource
  plugin: string | null
  tokens: number | null
  description: string
  path: string | null
  shownPath: string | null
  isLoaded: boolean | null
  reason: string | null
  isLinkable: boolean
}

// A Claude Code hook from one settings file (FR-HARN-4): the event, its matcher, what it runs, its timeout.
export type HarnessHook = {
  id: string
  event: string
  matcher: string
  command: string
  timeout: number | null
  source: 'user' | 'project' | 'local' | 'policy'
  file: string
}

export type HarnessPlugin = { name: string; scope: string; state: string; skills: number; commands: number; agents: number; tokens: number }

export type HarnessTool = { name: string; tokens: number; isLoaded: boolean }

export type HarnessServer = { name: string; scope: string; state: string; tools: HarnessTool[]; tokens: number }

// The last read of the session's harness (FR-HARN-2). `root` is the folder scanned, `isRepo` whether it is a git
// repository's root; `listing` the skill listing's counts; `problems` the sources that could not be read;
// `stamps` the scanned folders' times, so the 5 s tick reads again only after a change. The rest is kept across
// reads: the open row, the item whose path Copy path copied, skill paths learnt from `skill.prompt`, and skills
// linked this session that the session's own list does not have yet.
export type HarnessState = {
  root: string | null
  isRepo: boolean
  hasBreakdown: boolean
  items: HarnessItem[]
  hooks: HarnessHook[]
  plugins: HarnessPlugin[]
  servers: HarnessServer[]
  listing: { included: number; total: number } | null
  problems: string[]
  stamps: string
  open: string | null
  copied: string | null
  skillPaths: Record<string, string>
  linked: string[]
}

// The file View file shows in place of the Harness tab's lists (FR-HARN-6): the item it belongs to and what was
// read (`text` null while reading; `note` when there is nothing to draw), cut to fit like the diff view.
export type HarnessFile = {
  id: string
  name: string
  label: string
  tokens: number | null
  path: string
  shownPath: string
  description: string
  text: string | null
  note: string | null
  isCut: boolean
  lines: number
}

// The hosts the Pull requests tab reads (FR-PR-2), and the two a person may run on a server of their own (FR-PR-3).
export type PullHost = 'github' | 'azure' | 'gitlab' | 'bitbucket'
export type OwnHost = 'github' | 'gitlab'

// A remote of the repository: its name in git, the server and repository path from its address (never a name or
// password in it), and what runs there; `host` null when that is not known.
export type PullRemote = { name: string; server: string; path: string; host: PullHost | null }

// One open pull request in one shape, whichever host it is on (FR-PR-4). `fork` is null when its source branch is in
// the repository, else the fork's owner, empty when the host does not say. `createdAt` is in milliseconds, 0 when
// unknown; `url` is empty unless it is an `https:` address.
export type PullRequest = {
  id: number
  title: string
  author: string
  isMine: boolean
  isWaiting: boolean
  source: string
  target: string
  fork: string | null
  isDraft: boolean
  createdAt: number
  url: string
}

// A line about an open pull request: its reviews, or its checks.
export type PullSignal = { text: string; tone: 'success' | 'warning' | 'dim' }

// Why there is no list to show and what the person can do about it (FR-PR-5). `refusedToken` names the environment
// variable whose token the host refused.
export type PullSetup = {
  kind: 'noRemote' | 'unknownHost' | 'noCli' | 'noExtension' | 'signedOut'
  refusedToken: string | null
}

// The last read of the pull requests (FR-PR-4). `remotes` are the different repositories to choose from, `remote` the
// name of the one read; `rows` is null until a read succeeds; `hasMore` says the host may hold more than were read;
// `note` is a part that could not be read, `problem` why the whole could not.
export type PullsState = {
  root: string | null
  remotes: PullRemote[]
  remote: string | null
  rows: PullRequest[] | null
  hasMore: boolean
  note: string | null
  setup: PullSetup | null
  problem: string | null
  // The label of the read that is running, null when none is (FR-PR-10).
  reading: string | null
}

// The file of an open pull request whose diff shows in its place (FR-PR-9), as `FileDiff` holds one.
export type PullFileDiff = Omit<FileDiff, 'side'>

// The pull request open in place of the list (FR-PR-7). `body`, `review`, `checks` and `files` are null while they are
// read; `detailsNote` and `filesNote` say why a part could not be. `base` and `head` are the commits compared.
export type PullView = {
  remote: string
  pull: PullRequest
  body: string | null
  isWhole: boolean
  review: PullSignal | null
  checks: PullSignal | null
  detailsNote: string | null
  base: string | null
  head: string | null
  files: FileChange[] | null
  filesNote: string | null
  diff: PullFileDiff | null
}

// One checkpoint (FR-CKP-2): a commit the pane keeps under a ref of its own, holding the working tree as it was. `id` is the
// end of that ref; `isNamed` marks one the person saved, which stays until it is deleted; `branch` is null when none was
// checked out; `leftOut` names the new files too large to save; `at` is in milliseconds.
export type Checkpoint = {
  id: string
  commit: string
  tree: string
  name: string
  isNamed: boolean
  branch: string | null
  leftOut: string[]
  at: number
}

// The last read of the checkpoints (FR-CKP-7), newest first; `rows` is null until a read succeeds. `changed` holds, by id,
// how many files differ now, where that was counted; `missing` the branches they name that no longer exist; `note` a part
// that could not be read. `saveProblem` is why the last automatic save failed. `text` is what the name field holds, and
// `reading` the label of the read that is running.
export type CheckpointsState = {
  root: string | null
  rows: Checkpoint[] | null
  changed: Record<string, number>
  missing: string[]
  note: string | null
  saveProblem: string | null
  text: string
  reading: string | null
}

// The checkpoint open in place of the list (FR-CKP-8), and what changed since: from it to `now`, a tree of the files as they
// were when read. `files` is null while they are read, `filesNote` says why they could not be; `diff` is the one of them
// whose diff shows in turn (FR-CKP-9).
export type CheckpointView = {
  checkpoint: Checkpoint
  now: string | null
  files: FileChange[] | null
  filesNote: string | null
  diff: Omit<FileDiff, 'side'> | null
}

// One side of a conflict as the Conflicts tab draws it (FR-RES-3): the branch or commit it comes from, what that is to the
// person, and its lines with the number of the first one in the file as it stands, markers included.
export type ConflictSide = { name: string; role: string; line: number; text: string }

// A conflict of a file: the line of its first marker, then both sides.
export type ConflictSpot = { line: number; sides: ConflictSide[] }

// A file with conflicts (FR-RES-2). `count` is how many it holds; `reason` says why it is for the person to resolve, null
// when Claude can.
export type ConflictFile = { path: string; count: number; reason: string | null }

// What one conflict becomes (FR-RES-6): side A (git's first, the checked-out one) or B, both in either order, or lines
// written for it.
export type ConflictAnswer = { use: 'A' | 'B' | 'AB' | 'BA' | 'lines'; lines: string[] }

// Something Claude asks about one conflict (FR-RES-8). `conflict` is its place in the file, from 0; `said` is the answer the
// person typed, null when they pressed a ready one or have not answered.
export type ConflictQuestion = {
  path: string
  conflict: number
  line: number
  text: string
  options: (ConflictAnswer & { label: string })[]
  sides: ConflictSide[]
  isAnswered: boolean
  said: string | null
}

// A file held back until its questions are answered (FR-RES-7): what git had for it when it was read (`blob`, its text as a
// git object, and `stages`, its entries in the index), the answers so far by conflict, and Claude's note on it.
export type ConflictDraft = { path: string; blob: string; stages: string[]; answers: (ConflictAnswer | null)[]; note: string }

// A file Claude resolved, and what Undo needs to put its conflicts back (FR-RES-11).
export type ResolvedConflict = { path: string; blob: string; stages: string[]; hasBom: boolean; note: string }

// The Conflicts tab (FR-RES-*). `key` names the operation and commit it belongs to, so that an abort, a commit or a
// rebase's next step clears it; `seen` is every file that had conflicts under that key, and `stamps` their times at the last
// read. `text` is what the field for Claude holds, `working` the request that runs, `answer` the answer being typed, and
// `left` why a file Claude tried, or the person kept, is for them (`isMine`).
export type ConflictsState = {
  root: string | null
  key: string
  files: ConflictFile[]
  seen: string[]
  stamps: string
  text: string
  working: { count: number; text: string } | null
  questions: ConflictQuestion[]
  answer: string
  drafts: ConflictDraft[]
  resolved: ResolvedConflict[]
  left: Record<string, { reason: string; isMine: boolean }>
}

// The file open in place of the Conflicts tab's lists (FR-RES-3, FR-RES-10): its conflicts, or, once Claude resolved it, its
// diff. Both are null while they are read; `note` says why there is nothing to draw, `hidden` how many conflicts were left
// out for want of room.
export type ConflictView = {
  path: string
  isResolved: boolean
  spots: ConflictSpot[] | null
  hidden: number
  note: string | null
  diff: Omit<FileDiff, 'side' | 'path'> | null
}

// What the pane follows of Claude's turns: the loops running now (the main one is `main`, a subagent its id), the automatic
// name of the prompt that last saved as it was sent (FR-CKP-4), and the restores Claude has not been told of (FR-CKP-15).
export type RestoreNote = { name: string; files: string[]; count: number }
export type TurnsState = { running: string[]; savedFor: string | null; restores: RestoreNote[] }

declare module 'claude-code' {
  interface PluginState {
    'sc-pane': {
      repo: Repo | null
      draft: Draft
      busy: string | null
      notice: Notice | null
      ui: PaneUi
      diff: FileDiff | null
      graph: GraphState
      config: ConfigState
      gitHooks: GitHooksState
      harness: HarnessState
      harnessFile: HarnessFile | null
      pulls: PullsState
      pullView: PullView | null
      checkpoints: CheckpointsState
      checkpointView: CheckpointView | null
      conflicts: ConflictsState
      conflictView: ConflictView | null
      turns: TurnsState
    }
  }
}
