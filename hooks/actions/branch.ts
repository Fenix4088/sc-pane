import type { EngineInterface } from 'claude-code'

import type { OpenBranchList, Repo } from '../../types'
import { BRANCH_ROWS, BRANCH_ROWS_MORE, PANE, UP_TO_DATE } from '../constants'
import { broughtIn, failure, git, gitOrThrow } from '../git'
import { matchingBranches } from '../helpers/branches'
import { editBranchList, editPrompt, refresh, requireRepo, setNotice, setUi } from '../store'
import type { BranchListActions, BranchOption } from '../types'
import { stoppedOrFailed } from './operation'

// Picker values are `local:<name>` or `remote:<remote>/<name>`; git wants the bare name.
function refOf(value: string): string {
  return value.replace(/^(local|remote):/, '')
}

async function validBranchName($: EngineInterface, repo: Repo, name: string): Promise<string> {
  const wanted = name.trim()
  if (!wanted) throw new Error('Type a branch name first.')

  const checked = await git($, ['check-ref-format', '--branch', wanted], { cwd: repo.root })
  if (checked.exitCode !== 0) throw new Error(`“${wanted}” is not a valid branch name.`)
  if (repo.branches.local.includes(wanted)) throw new Error(`A branch named ${wanted} already exists.`)

  return wanted
}

// `base` is a picker value (`local:<name>`, `remote:<ref>`) or a commit hash; absent, the current HEAD.
export async function createBranch($: EngineInterface, name: string, base?: string) {
  const repo = await requireRepo($)
  const branch = await validBranchName($, repo, name)
  const start = base === undefined ? undefined : refOf(base)

  await gitOrThrow($, ['switch', '-c', branch, ...(start ? [start] : [])], { cwd: repo.root })

  await setNotice($, 'ok', `Created ${branch}${start ? ` from ${start}` : ''}, and switched to it.`)
  await refresh($)
}

export async function renameBranch($: EngineInterface, name: string) {
  const repo = await requireRepo($)
  if (repo.branch === 'detached HEAD') throw new Error('No branch is checked out to rename.')
  const branch = await validBranchName($, repo, name)

  await gitOrThrow($, ['branch', '-m', branch], { cwd: repo.root })

  await setNotice($, 'ok', `Renamed ${repo.branch} to ${branch}.${repo.upstream ? ' Its upstream is unchanged.' : ''}`)
  await refresh($)
}

// `-d` first; when git says the branch is not merged, the pane asks again before `-D`.
export async function deleteBranch($: EngineInterface, name: string, force: boolean) {
  const repo = await requireRepo($)
  const deleted = await git($, ['branch', force ? '-D' : '-d', name], { cwd: repo.root })
  if (deleted.exitCode !== 0) {
    if (!force && /not fully merged/.test(deleted.stderr)) {
      await setUi($, { more: null, prompt: { kind: 'forceDelete', text: '', choice: name } })
      return
    }
    throw new Error(failure(deleted))
  }

  await setNotice($, 'ok', `Deleted ${name}.`)
  await refresh($)
}

export async function mergeBranch($: EngineInterface, value: string) {
  const name = refOf(value)
  const repo = await requireRepo($)
  const merged = await git($, ['merge', '--no-edit', name], { cwd: repo.root })
  if (merged.exitCode !== 0) throw await stoppedOrFailed($, repo, merged, `Merging ${name}`)

  await setNotice($, 'ok', (await broughtIn($, repo, name)) === 0 ? UP_TO_DATE : `Merged ${name} into ${repo.branch}.`)
  await refresh($)
}

// Moves the cursor to a field. Each also has `autoFocus`, for a surface that refuses the move, so a refusal is no error.
async function focusField($: EngineInterface, key: string) {
  await $.ui.focus({ requestId: PANE, key }).catch(() => undefined)
}

// Opens the branch list under a button and puts the cursor in its search field (FR-BR-3). The branch button's puts away
// what else is open; a form's belongs to the form.
export async function openBranchList($: EngineInterface, place: OpenBranchList['place']) {
  const branchList = { place, filter: '', rows: BRANCH_ROWS }
  await setUi($, place === 'switch' ? { branchList, menu: null, more: null, prompt: null, confirm: null } : { branchList })
  await focusField($, 'branch-filter')
}

// What the list does over these options; `pick` gets the value picked, and closes the list.
export function branchListActions($: EngineInterface, options: BranchOption[], pick: (value: string) => void): BranchListActions {
  return {
    // What is typed starts the list again from its first rows.
    search: filter => void editBranchList($, () => ({ filter, rows: BRANCH_ROWS })),
    pickFirst: text => {
      const first = text.trim() ? matchingBranches(options, text)[0] : undefined
      if (first) pick(first.value)
    },
    pick: value => () => pick(value),
    showMore: () => void editBranchList($, list => ({ rows: list.rows + BRANCH_ROWS_MORE })),
  }
}

// A form's branch, picked: the list closes, and New branch from… goes on to the name.
export async function pickFormBranch($: EngineInterface, choice: string, hasName: boolean) {
  await editPrompt($, { choice })
  await setUi($, { branchList: null })
  if (hasName) await focusField($, 'prompt-text')
}

// Values of the branch list: `local:<name>`, `remote:<remote>/<name>`, or `detached`.
export async function switchBranch($: EngineInterface, value: string) {
  const repo = await requireRepo($)

  let args: string[]
  let done: string
  if (value.startsWith('local:')) {
    const name = value.slice('local:'.length)
    if (name === repo.branch) return
    args = ['switch', name]
    done = `Switched to ${name}.`
  } else if (value.startsWith('remote:')) {
    const ref = value.slice('remote:'.length)
    const name = ref.slice(ref.indexOf('/') + 1)
    // Picking a remote branch makes a local branch of the same name that tracks it, as VS Code does.
    args = repo.branches.local.includes(name) ? ['switch', name] : ['switch', '--track', ref]
    done = args.includes('--track') ? `Created ${name} tracking ${ref}, and switched to it.` : `Switched to ${name}.`
  } else {
    return
  }

  // Uncommitted changes come along; git refuses the switch when they would be overwritten.
  await gitOrThrow($, args, { cwd: repo.root })

  await setNotice($, 'ok', done)
  await refresh($)
}
