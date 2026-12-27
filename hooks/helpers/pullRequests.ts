// Pull requests as the tab draws them (FR-PR-4, FR-PR-6, FR-PR-7): each host's answer read into one shape, the list's
// sections, and the lines about reviews and checks. A host's answer is other people's text: every value is checked
// before it is used, and all of it passes through `printable()` (NFR-2). Pure, no `$`.
import type { PullHost, PullRemote, PullRequest, PullSignal } from '../../types'
import { PULL_BODY_BUDGET, PULL_BODY_CHARS, PULL_BODY_LINES } from '../constants'
import { codeSource } from './diff'
import { azureUrl, PULL_HOSTS } from './pullHosts'
import { plural, printable } from './text'

type Json = Record<string, unknown>

function record(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

// The value under a path of keys, undefined where the path ends early.
function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((held, key) => record(held)[key], value)
}

function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(record) : []
}

// The first of several paths that holds text: Bitbucket's tool documents no shape for its answers (OPEN-34).
function textAt(value: unknown, ...paths: string[]): string {
  for (const path of paths) {
    const found = at(value, path)
    if (typeof found === 'string' && found) return printable(found)
  }

  return ''
}

function time(value: string): number {
  const parsed = Date.parse(value)

  return Number.isFinite(parsed) ? parsed : 0
}

function webAddress(value: string): string {
  // The engine's `Link` takes 2,048 characters at most.
  return /^https:\/\/[^\s]{1,2000}$/i.test(value) ? value : ''
}

// One pull request of a list, with what tells whose it is: the author's name for signing in, and who was asked to
// review and has not answered yet.
export type ListedPull = PullRequest & { authorId: string; reviewers: { id: string; hasAnswered: boolean }[] }

function githubPull(item: Json): ListedPull {
  // An app's name comes as `app/renovate`.
  const author = textAt(item, 'author.login').replace(/^app\//, '')

  return {
    id: Number(item.number),
    title: textAt(item, 'title'),
    author,
    authorId: author,
    isMine: false,
    isWaiting: false,
    source: textAt(item, 'headRefName'),
    target: textAt(item, 'baseRefName'),
    fork: item.isCrossRepository === true ? textAt(item, 'headRepositoryOwner.login') : null,
    isDraft: item.isDraft === true,
    createdAt: time(textAt(item, 'createdAt')),
    url: webAddress(textAt(item, 'url')),
    reviewers: [],
  }
}

function azurePull(item: Json, remote: PullRemote): ListedPull {
  const branch = (key: string) => textAt(item, key).replace(/^refs\/heads\//, '')
  const id = Number(item.pullRequestId)

  return {
    id,
    title: textAt(item, 'title'),
    author: textAt(item, 'createdBy.displayName', 'createdBy.uniqueName'),
    authorId: textAt(item, 'createdBy.uniqueName').toLowerCase(),
    isMine: false,
    isWaiting: false,
    source: branch('sourceRefName'),
    target: branch('targetRefName'),
    fork: item.forkSource ? '' : null,
    isDraft: item.isDraft === true,
    createdAt: time(textAt(item, 'creationDate')),
    url: azureUrl(remote, id),
    reviewers: records(item.reviewers).map(one => ({ id: textAt(one, 'uniqueName').toLowerCase(), hasAnswered: Number(one.vote) !== 0 })),
  }
}

function gitlabPull(item: Json): ListedPull {
  const author = textAt(item, 'author.username')

  return {
    id: Number(item.iid),
    title: textAt(item, 'title'),
    author,
    authorId: author,
    isMine: false,
    isWaiting: false,
    source: textAt(item, 'source_branch'),
    target: textAt(item, 'target_branch'),
    fork: item.source_project_id !== item.target_project_id ? '' : null,
    isDraft: item.draft === true,
    createdAt: time(textAt(item, 'created_at')),
    url: webAddress(textAt(item, 'web_url')),
    // The list does not say who has approved, so someone asked counts as asked.
    reviewers: records(item.reviewers).map(one => ({ id: textAt(one, 'username'), hasAnswered: false })),
  }
}

function bitbucketPull(item: Json, remote: PullRemote): ListedPull {
  const id = Number(item.id)
  const from = textAt(item, 'source.repository.full_name', 'source.repository.fullName', 'sourceRepository')
  const isFork = from !== '' && from.toLowerCase() !== remote.path.toLowerCase()
  const author = textAt(item, 'author.nickname', 'author.display_name', 'author.displayName', 'author.name', 'author')

  return {
    id,
    title: textAt(item, 'title'),
    author,
    authorId: author,
    isMine: false,
    isWaiting: false,
    source: textAt(item, 'source.branch.name', 'source.branch', 'sourceBranch', 'source_branch', 'source'),
    target: textAt(item, 'destination.branch.name', 'destination.branch', 'destinationBranch', 'destination_branch', 'destination'),
    fork: isFork ? (from.split('/')[0] ?? '') : null,
    isDraft: item.draft === true || item.isDraft === true,
    createdAt: time(textAt(item, 'created_on', 'createdOn', 'createdAt', 'created')),
    url: webAddress(textAt(item, 'links.html.href', 'url', 'webUrl', 'link')) || `https://bitbucket.org/${remote.path}/pull-requests/${id}`,
    reviewers: [],
  }
}

const READERS: Record<PullHost, (item: Json, remote: PullRemote) => ListedPull> = {
  github: githubPull,
  azure: azurePull,
  gitlab: gitlabPull,
  bitbucket: bitbucketPull,
}

// The list inside an answer: the answer itself, or where Bitbucket's tool may wrap it.
function listIn(answer: unknown): Json[] | null {
  const paths = ['data', 'data.items', 'data.pullRequests', 'data.values', 'items', 'pullRequests', 'values']
  const found = [answer, ...paths.map(path => at(answer, path))].find(Array.isArray)

  return found ? records(found) : null
}

function isWhole(pull: ListedPull): boolean {
  return Number.isInteger(pull.id) && pull.id > 0 && pull.source !== '' && pull.target !== ''
}

// A host's list of pull requests in one shape, newest first. An answer that holds no list, or a list whose items it
// cannot read, throws: it must never look like a repository with nothing open.
export function parsePulls(remote: PullRemote, answer: unknown): ListedPull[] {
  const host = remote.host ?? 'github'
  const items = listIn(answer)
  const pulls = (items ?? []).map(item => READERS[host](item, remote)).filter(isWhole)
  if (!items || (items.length > 0 && pulls.length === 0)) throw new Error(`${PULL_HOSTS[host].cli} answered in a shape the pane does not know`)

  return pulls.sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
}

// The numbers in an answer that holds pull requests.
export function pullIds(answer: unknown): Set<number> {
  return new Set((listIn(answer) ?? []).map(item => Number(item.number ?? item.pullRequestId ?? item.iid ?? item.id)))
}

// Who is signed in, as the host's list names them; empty when the answer does not say.
export function signedInAs(host: PullHost, answer: unknown): string {
  return host === 'azure' ? textAt(answer, 'user.name').toLowerCase() : textAt(answer, 'username')
}

// Marks the person's own pull requests and the ones that wait for their review (FR-PR-6), from the host's own answers
// where it gave them, else by name. A review already given no longer waits.
export function markOwn(
  pulls: readonly ListedPull[],
  own: { mine?: Set<number>; waiting?: Set<number>; me?: string },
): PullRequest[] {
  return pulls.map(({ authorId, reviewers, ...pull }) => {
    const isMine = own.mine ? own.mine.has(pull.id) : Boolean(own.me) && authorId === own.me
    const asked = own.me ? reviewers.find(one => one.id === own.me) : undefined
    const isWaiting = !isMine && (own.waiting ? own.waiting.has(pull.id) : asked !== undefined) && !asked?.hasAnswered

    return { ...pull, isMine, isWaiting }
  })
}

export type PullSection = { id: string; title: string; pulls: PullRequest[] }

// The list's sections (FR-PR-6): each pull request in the first that fits, empty sections left out. `branches` are the
// checked-out branch's name and its upstream's; a fork's branch of the same name is this one only when it is the
// person's own.
export function groupPulls(pulls: readonly PullRequest[], branches: readonly string[]): PullSection[] {
  const isHere = (pull: PullRequest) => branches.includes(pull.source) && (pull.fork === null || pull.isMine)
  const kinds: { id: string; title: string; has: (pull: PullRequest) => boolean }[] = [
    { id: 'prs-branch', title: 'This branch', has: isHere },
    { id: 'prs-waiting', title: 'Waiting for your review', has: pull => pull.isWaiting },
    { id: 'prs-mine', title: 'Yours', has: pull => pull.isMine },
    { id: 'prs-other', title: 'Other open', has: () => true },
  ]
  const placed = pulls.map(pull => ({ pull, id: kinds.find(kind => kind.has(pull))?.id }))

  return kinds
    .map(({ id, title }) => ({ id, title, pulls: placed.filter(one => one.id === id).map(one => one.pull) }))
    .filter(section => section.pulls.length > 0)
}

// The names that count as the checked-out branch: its own, and its upstream's where the two differ, unless that is the
// branch new work starts from.
export function branchNames(repo: { branch: string; upstream: string | null; defaultBranch: string | null }): string[] {
  const upstream = repo.upstream?.slice(repo.upstream.indexOf('/') + 1)

  return upstream && upstream !== repo.defaultBranch ? [repo.branch, upstream] : [repo.branch]
}

export function pullNumber(host: PullHost | null, id: number): string {
  return `${host ? PULL_HOSTS[host].mark : '#'}${id}`
}

export function sourceLabel(pull: PullRequest): string {
  if (pull.fork === null) return pull.source

  return pull.fork ? `${pull.fork}:${pull.source}` : `fork: ${pull.source}`
}

const AGES: [number, string][] = [
  [365, 'y'],
  [30, 'mo'],
  [7, 'w'],
  [1, 'd'],
]

// An age as a row shows it: `now`, `20m`, `5h`, `3d`, `2w`, `4mo`, `1y`; empty when the time is unknown.
export function pullAge(at: number, now: number): string {
  if (!at || !now) return ''
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  const days = Math.floor(minutes / (24 * 60))
  const [length, unit] = AGES.find(([one]) => days >= one) ?? [1, 'd']

  return `${Math.floor(days / length)}${unit}`
}

type Reviews = { approved: number; refusedBy: string[]; waiting: number; needsMore: boolean }

// What the reviews come to: changes asked for first, since they stop a merge whatever else was said.
export function reviewLine(reviews: Reviews): PullSignal {
  const { approved, refusedBy, waiting, needsMore } = reviews
  if (refusedBy.length > 0) {
    const [name] = refusedBy
    const more = refusedBy.length > 1 ? ` and ${refusedBy.length - 1} more` : ''

    return { text: `● Review: changes requested${name ? ` by ${name}${more}` : ''}`, tone: 'warning' }
  }
  if (approved > 0) {
    const rest = waiting > 0 ? `, waiting for ${waiting}` : needsMore ? ', more needed' : ''

    return { text: `● Review: approved by ${approved}${rest}`, tone: rest ? 'dim' : 'success' }
  }
  if (waiting > 0) return { text: `● Review: waiting for ${plural(waiting, 'reviewer')}`, tone: 'dim' }

  return { text: needsMore ? '● Review: needed, nobody asked yet' : '● Review: nobody asked yet', tone: 'dim' }
}

type Check = { name: string; state: 'passed' | 'failed' | 'running' | 'skipped' }

// What the checks come to. A skipped one neither passed nor failed, so it is counted apart, after the rest have passed.
export function checksLine(all: readonly Check[]): PullSignal {
  if (all.length === 0) return { text: '● No checks', tone: 'dim' }
  const checks = all.filter(check => check.state !== 'skipped')
  const skipped = all.length - checks.length
  if (checks.length === 0) return { text: `● Checks: ${skipped === 1 ? 'skipped' : `${skipped} skipped`}`, tone: 'dim' }
  const failed = checks.filter(check => check.state === 'failed')
  const running = checks.filter(check => check.state === 'running')
  // One check needs no count: its name says more.
  const share = (count: number, word: string) => (checks.length === 1 ? word : `${count} of ${checks.length} ${word}`)
  const names = (some: readonly Check[]) => {
    const shown = some.slice(0, 2).map(check => check.name).filter(Boolean)

    return shown.length > 0 ? ` (${shown.join(', ')}${some.length > 2 ? ', …' : ''})` : ''
  }
  if (failed.length > 0) return { text: `● Checks: ${share(failed.length, 'failed')}${names(failed)}`, tone: 'warning' }
  if (running.length > 0) return { text: `● Checks: ${share(running.length, 'still running')}${names(running)}`, tone: 'dim' }

  const rest = skipped > 0 ? `, ${skipped} skipped` : ''

  return { text: `● Checks: ${all.length === 1 ? `passed${names(checks)}` : `${checks.length} passed${rest}`}`, tone: 'success' }
}

const FAILED = /^(?:fail|error|cancel|timed_out|action_required|startup_failure|stale|stopped|rejected|broken)/i
const PASSED = /^(?:success|pass|approved|manual)/i
const SKIPPED = /^(?:skip|neutral)/i

function checkState(word: string): Check['state'] {
  if (FAILED.test(word)) return 'failed'
  if (SKIPPED.test(word)) return 'skipped'

  return PASSED.test(word) ? 'passed' : 'running'
}

export type PullDetails = { body: string; review: PullSignal | null; checks: PullSignal | null }

// Each person's last word: a comment after an approval or a refusal leaves it standing. Read from every review, since
// GitHub's own `latestReviews` leaves out anyone who was asked again, and with them the changes they asked for.
function githubOpinions(answer: unknown): Map<string, string> {
  const opinions = new Map<string, string>()
  const inOrder = records(at(answer, 'reviews')).toSorted((a, b) => time(textAt(a, 'submittedAt')) - time(textAt(b, 'submittedAt')))
  for (const one of inOrder) {
    const state = textAt(one, 'state')
    if (/^(?:APPROVED|CHANGES_REQUESTED|DISMISSED)$/.test(state)) opinions.set(textAt(one, 'author.login'), state)
  }

  return opinions
}

function githubDetails(answer: unknown, checks: unknown): PullDetails {
  const opinions = [...githubOpinions(answer)]
  const asked = records(at(answer, 'reviewRequests')).map(one => textAt(one, 'login'))
  const refusedBy = opinions.filter(([, state]) => state === 'CHANGES_REQUESTED').map(([by]) => by)
  const isRefused = textAt(answer, 'reviewDecision') === 'CHANGES_REQUESTED'

  return {
    body: String(at(answer, 'body') ?? ''),
    review: reviewLine({
      // Someone who approved and was asked again has yet to answer.
      approved: opinions.filter(([by, state]) => state === 'APPROVED' && !asked.includes(by)).length,
      refusedBy: refusedBy.length === 0 && isRefused ? [''] : refusedBy,
      waiting: asked.length,
      needsMore: textAt(answer, 'reviewDecision') === 'REVIEW_REQUIRED',
    }),
    checks: Array.isArray(checks) ? checksLine(records(checks).map(one => ({ name: textAt(one, 'name'), state: checkState(textAt(one, 'bucket')) }))) : null,
  }
}

// Azure DevOps' votes: 10 approved, 5 approved with suggestions, 0 none, -5 waiting for the author, -10 rejected.
function azureDetails(answer: unknown, policies: unknown): PullDetails {
  const reviewers = records(at(answer, 'reviewers')).map(one => ({ by: textAt(one, 'displayName'), vote: Number(one.vote) }))
  const checks = records(policies)
    .map(one => ({
      name: textAt(one, 'configuration.settings.displayName', 'configuration.type.displayName'),
      kind: textAt(one, 'configuration.type.displayName'),
      status: textAt(one, 'status'),
    }))
    // Who must review is the review line's to say.
    .filter(one => one.status !== 'notApplicable' && !/reviewers/i.test(one.kind))
    .map(one => ({ name: one.name, state: checkState(one.status) }))

  return {
    body: String(at(answer, 'description') ?? ''),
    review: reviewLine({
      approved: reviewers.filter(one => one.vote > 0).length,
      refusedBy: reviewers.filter(one => one.vote < 0).map(one => one.by),
      waiting: reviewers.filter(one => one.vote === 0).length,
      needsMore: false,
    }),
    checks: Array.isArray(policies) ? checksLine(checks) : null,
  }
}

function gitlabDetails(answer: unknown, approvals: unknown): PullDetails {
  const by = records(at(approvals, 'approved_by')).map(one => textAt(one, 'user.username'))
  const status = textAt(answer, 'head_pipeline.status')

  return {
    body: String(at(answer, 'description') ?? ''),
    review: approvals
      ? reviewLine({
          approved: by.length,
          refusedBy: [],
          waiting: records(at(answer, 'reviewers')).filter(one => !by.includes(textAt(one, 'username'))).length,
          needsMore: Number(at(approvals, 'approvals_left')) > 0,
        })
      : null,
    checks: checksLine(status ? [{ name: 'pipeline', state: checkState(status) }] : []),
  }
}

function bitbucketDetails(answer: unknown): PullDetails {
  const item = [answer, at(answer, 'data'), listIn(answer)?.[0]].map(record).find(one => 'id' in one || 'title' in one) ?? {}
  const people = records(item.participants).length > 0 ? records(item.participants).filter(one => one.role !== 'PARTICIPANT') : records(item.reviewers)
  const reviewers = people.map(one => ({
    by: textAt(one, 'user.display_name', 'user.displayName', 'display_name', 'displayName', 'name'),
    state: textAt(one, 'state', 'status'),
    isApproved: one.approved === true,
  }))
  const refused = reviewers.filter(one => /changes_requested/i.test(one.state))
  const approved = reviewers.filter(one => one.isApproved || /^approved$/i.test(one.state))
  const statuses = item.statuses ?? at(item, 'statuses.items') ?? at(answer, 'data.statuses')

  return {
    body: textOf(at(item, 'summary.raw')) || textOf(item.description) || textOf(at(item, 'description.raw')),
    review: reviewLine({
      approved: approved.length,
      refusedBy: refused.map(one => one.by),
      waiting: reviewers.length - approved.length - refused.length,
      needsMore: false,
    }),
    checks: Array.isArray(statuses)
      ? checksLine(records(statuses).map(one => ({ name: textAt(one, 'name', 'key'), state: checkState(textAt(one, 'state', 'status')) })))
      : null,
  }
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

// One pull request's description, reviews and checks from the answers to `detailCalls`; an answer that failed is
// undefined, and the line it held is null.
export function parseDetails(host: PullHost, [first, second]: readonly unknown[]): PullDetails {
  const read =
    host === 'azure' ? azureDetails(first, second) : host === 'gitlab' ? gitlabDetails(first, second) : host === 'bitbucket' ? bitbucketDetails(first) : githubDetails(first, second)

  return { ...read, body: pullBody(read.body) }
}

// A description as `Markdown` draws it: control characters cleaned (NFR-2), HTML comments left out as the hosts leave
// them out (templates are full of them), and cut to what one drawing holds.
export function pullBody(text: string): string {
  const cleaned = codeSource(text)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return cleaned.length > PULL_BODY_BUDGET ? `${cleaned.slice(0, PULL_BODY_BUDGET).trimEnd()}…` : cleaned
}

// The start of a long description, cut at a line, or inside a first line longer than the room; the same text when it
// is short enough to show whole.
export function bodyStart(text: string): string {
  const lines = text.split('\n')
  let size = 0
  let kept = 0
  while (kept < lines.length && kept < PULL_BODY_LINES && size + (lines[kept]?.length ?? 0) <= PULL_BODY_CHARS) {
    size += (lines[kept]?.length ?? 0) + 1
    kept += 1
  }
  if (kept === lines.length) return text
  if (kept > 0) return lines.slice(0, kept).join('\n').trimEnd()

  return `${text.slice(0, PULL_BODY_CHARS).replace(/\s+\S*$/, '')}…`
}

// `git ls-remote` as the commit each ref is at.
export function remoteTips(output: string): Map<string, string> {
  return new Map(
    output
      .split(/\r?\n/)
      .map(line => /^([0-9a-f]{40,64})\t(\S+)$/.exec(line))
      .flatMap(match => (match ? [[match[2] ?? '', match[1] ?? ''] as const] : [])),
  )
}

// The files of a renamed file's diff are both its names, so git pairs them and shows what changed in it. `literal`
// keeps a name such as `[id].tsx` from being read as a pattern that other files match too.
export function pullPathspecs(file: { path: string; from?: string }): string[] {
  return [file.from, file.path].filter(path => path !== undefined).map(path => `:(top,literal)${path}`)
}
