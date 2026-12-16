export type FileChange = {
  path: string
  code: string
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
}

// The message box's text: `subject` is its first line, `body` everything from the first line break on, that
// break included, so the box's text reads back exactly as typed. A body without a leading break (a generated
// message, or one saved by an earlier version) is drawn under a blank line.
export type Draft = { subject: string; body: string }

export type Notice = { kind: 'ok' | 'error'; text: string }

// The ⋯ menu: its main list, or the branch commands under Branches….
export type MoreMenu = 'main' | 'branch'

// An inline form under the menu: what it is for, the text typed, and the stash mode or branch picked.
export type Prompt = {
  kind: 'stash' | 'create' | 'createFrom' | 'rename' | 'delete' | 'forceDelete' | 'merge'
  text: string
  choice: string
}

// What the pane shows: its tab, the file list as a list or a tree, collapsed sections and folders, the open
// dropdown (the commit menu, or Pull only / Push only beside Sync), a question waiting for its confirmation, the
// branch search's text while it is open, the ⋯ menu and its form.
export type PaneUi = {
  tab: 'changes' | 'graph'
  view: 'list' | 'tree'
  collapsed: string[]
  menu: 'commit' | 'remote' | null
  confirm: string | null
  branchFilter: string | null
  more: MoreMenu | null
  prompt: Prompt | null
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
}

// The last resolve of the sc-pane.json files: the settings, the problems found in them, the stamps of the files
// read (re-read only when one changes), and whether the repository holds its own file.
export type ConfigState = {
  settings: Settings | null
  problems: string[]
  stamps: string
  hasRepoFile: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'sc-pane': {
      repo: Repo | null
      draft: Draft
      busy: string | null
      notice: Notice | null
      ui: PaneUi
      graph: GraphState
      config: ConfigState
    }
  }
}
