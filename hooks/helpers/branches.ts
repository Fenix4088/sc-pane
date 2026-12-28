// Branch lists for the pickers and refs for the graph. Pure: a Repo in, options or arguments out.
import type { Prompt, Repo } from '../../types'
import { BRANCH_LIMIT, GRAPH_FORMAT } from '../constants'
import type { BranchOption, RefPill } from '../types'

// Every branch the branch list can hold: the checked-out one first, then local, then remote, most recent first.
export function branchOptions(repo: Repo): BranchOption[] {
  return [
    ...(repo.branch === 'detached HEAD' ? [{ value: 'detached', label: 'detached HEAD' }] : []),
    ...repo.branches.local.map(name => ({ value: `local:${name}`, label: name })),
    ...repo.branches.remote.map(ref => ({ value: `remote:${ref}`, label: ref })),
  ]
}

// The checked-out branch's own option.
export function currentOption(repo: Repo): string {
  return repo.branch === 'detached HEAD' ? 'detached' : `local:${repo.branch}`
}

// An option as it reads, in the list and on the button that opens it.
export function optionText(option: BranchOption): string {
  return `${option.prefix ?? ''}${option.label}`
}

// The branches whose name holds every word typed, in any case; all of them when nothing is typed. The name typed
// whole comes first, then the ones that start with it, then the rest, each in the order given (FR-BR-3).
export function matchingBranches(all: BranchOption[], filter: string): BranchOption[] {
  const typed = filter.trim().toLowerCase()
  if (!typed) return all

  const words = typed.split(/\s+/)
  const rank = (option: BranchOption) => {
    const name = option.label.toLowerCase()
    const names = option.value.startsWith('remote:') ? [name, name.slice(name.indexOf('/') + 1)] : [name]
    if (names.includes(typed)) return 0

    return names.some(one => one.startsWith(typed)) ? 1 : 2
  }

  return all
    .filter(option => option.value !== 'detached' && words.every(word => option.label.toLowerCase().includes(word)))
    .map(option => ({ option, rank: rank(option) }))
    .sort((one, other) => one.rank - other.rank)
    .map(one => one.option)
}

// Git holds more branches than the pane keeps, so a search can miss one (FR-READ-4).
export function isBranchListCut(repo: Repo, isLocalOnly = false): boolean {
  return repo.branches.local.length >= BRANCH_LIMIT || (!isLocalOnly && repo.branches.remote.length >= BRANCH_LIMIT)
}

// What the list says when nothing matches, and that older branches were not searched when there are any.
export function noMatchText(filter: string, isCut: boolean): string {
  return `No branch matches “${filter.trim()}”.${isCut ? ` Only the ${BRANCH_LIMIT} most recent are searched.` : ''}`
}

// The branches a ⋯ form offers: Delete the other local ones, Merge every other one, New branch from… all of them.
export function formOptions(repo: Repo, kind: Prompt['kind'] | undefined): BranchOption[] {
  const all = branchOptions(repo).filter(option => option.value !== 'detached')
  if (kind !== 'delete' && kind !== 'merge') return all

  const others = all.filter(option => option.value !== `local:${repo.branch}`)

  return kind === 'merge' ? others : others.filter(option => option.value.startsWith('local:'))
}

// Where Create from and Merge start: the default branch, local if it exists, else its remote, else the current one.
export function defaultBase(repo: Repo, all: BranchOption[]): string {
  if (repo.defaultBranch && all.some(option => option.value === `local:${repo.defaultBranch}`)) {
    return `local:${repo.defaultBranch}`
  }
  if (repo.defaultBranch && all.some(option => option.value === `remote:origin/${repo.defaultBranch}`)) {
    return `remote:origin/${repo.defaultBranch}`
  }

  return `local:${repo.branch}`
}

// Two fixed scopes, then every branch, each to add to the automatic set.
export function graphScopeOptions(repo: Repo): BranchOption[] {
  return [
    { value: 'auto', label: 'Current, upstream & default' },
    { value: 'all', label: 'All branches' },
    ...branchOptions(repo)
      .filter(option => option.value !== 'detached')
      .map(option => ({ ...option, prefix: '+ ' })),
  ]
}

// The remotes a graph ref may start with: origin, and the upstream's remote when it has another name.
export function remoteNames(repo: Repo): string[] {
  const upstream = repo.upstream?.split('/')[0]

  return upstream && upstream !== 'origin' ? ['origin', upstream] : ['origin']
}

// A commit's refs as the graph row labels them: a local branch and the remotes holding the same name share one
// label (`main ⇄ origin`), the checked-out branch first; then remote branches alone, then tags.
export function refPills(refs: string[], remotes: string[]): RefPill[] {
  const head = refs.find(ref => ref.startsWith('HEAD → '))?.slice('HEAD → '.length) ?? null
  const isRemote = (ref: string) => remotes.some(remote => ref.startsWith(`${remote}/`))
  const locals = refs.filter(ref => ref !== 'HEAD' && !ref.startsWith('HEAD → ') && !ref.startsWith('tag: ') && !isRemote(ref))
  const names = head ? [head, ...locals.filter(name => name !== head)] : locals
  const paired = new Set<string>()

  const pills = names.map(name => {
    const holders = remotes.filter(remote => refs.includes(`${remote}/${name}`))
    holders.forEach(remote => paired.add(`${remote}/${name}`))

    return { text: holders.length > 0 ? `${name} ⇄ ${holders.join(', ')}` : name, isHead: name === head }
  })

  return [
    ...(refs.includes('HEAD') ? [{ text: 'HEAD', isHead: true }] : []),
    ...pills,
    ...refs.filter(ref => isRemote(ref) && !paired.has(ref)).map(ref => ({ text: ref, isHead: false })),
    ...refs.filter(ref => ref.startsWith('tag: ')).map(ref => ({ text: ref, isHead: false })),
  ]
}

// The refs the graph walks: HEAD, its upstream and the default branch, or every branch, or auto plus one picked.
export function graphArgs(repo: Repo, scope: string, pageSize: number): string[] {
  const auto = ['HEAD']
  if (repo.upstream) auto.push(repo.upstream)
  if (repo.defaultBranch) {
    auto.push(repo.branches.local.includes(repo.defaultBranch) ? repo.defaultBranch : `origin/${repo.defaultBranch}`)
  }
  const picked = /^(local|remote):/.test(scope) ? [scope.replace(/^(local|remote):/, '')] : []
  const refs = scope === 'all' ? ['--branches', '--remotes'] : [...new Set([...auto, ...picked])]

  return ['log', '--graph', '--date-order', '--color=never', `--format=${GRAPH_FORMAT}`, '-n', String(pageSize), ...refs, '--']
}
