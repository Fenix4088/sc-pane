// The hosts the Pull requests tab reads (FR-PR-2 to FR-PR-5): which one a remote is on, the commands its own
// command-line tool is asked with, what a failed call means, and the words shown when something is not set up.
// Pure, no `$`: `hooks/hosts.ts` runs what this file spells.
import type { OwnHost, PullHost, PullRemote, PullRequest, PullSetup } from '../../types'
import { PULL_LIMIT } from '../constants'

type Known = {
  // The host, its command-line tool, and whose tool that is, as the tab words them.
  name: string
  cli: string
  cliName: string
  maker: string
  install: { label: string; href: string }
  // What a number is written with: `#12`, or GitLab's `!12`.
  mark: '#' | '!'
  // Prompts, update checks and telemetry off, so a call never waits and its output is the answer alone (NFR-18).
  env: Record<string, string>
}

export const PULL_HOSTS: Record<PullHost, Known> = {
  github: {
    name: 'GitHub',
    cli: 'gh',
    cliName: 'GitHub CLI',
    maker: 'GitHub',
    install: { label: 'cli.github.com', href: 'https://cli.github.com' },
    mark: '#',
    env: { NO_COLOR: '1', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', GH_TELEMETRY: 'false' },
  },
  azure: {
    name: 'Azure DevOps',
    cli: 'az',
    cliName: 'Azure CLI',
    maker: 'Microsoft',
    install: { label: "Microsoft's install page", href: 'https://learn.microsoft.com/cli/azure/install-azure-cli' },
    mark: '#',
    env: {
      NO_COLOR: '1',
      AZURE_CORE_NO_COLOR: 'true',
      AZURE_CORE_ONLY_SHOW_ERRORS: 'true',
      AZURE_CORE_DISABLE_CONFIRM_PROMPT: 'true',
      AZURE_CORE_COLLECT_TELEMETRY: 'no',
      AZURE_EXTENSION_USE_DYNAMIC_INSTALL: 'no',
    },
  },
  gitlab: {
    name: 'GitLab',
    cli: 'glab',
    cliName: 'GitLab CLI',
    maker: 'GitLab',
    install: { label: 'its GitLab page', href: 'https://gitlab.com/gitlab-org/cli' },
    mark: '!',
    env: { NO_COLOR: '1', GLAB_NO_PROMPT: '1', GLAB_CHECK_UPDATE: 'false', GLAB_SEND_TELEMETRY: 'false' },
  },
  bitbucket: {
    name: 'Bitbucket',
    cli: 'twg',
    cliName: 'Teamwork Graph CLI',
    maker: 'Atlassian',
    install: {
      label: "Atlassian's install page",
      href: 'https://developer.atlassian.com/cloud/twg-cli/getting-started/installation/',
    },
    mark: '#',
    env: { NO_COLOR: '1' },
  },
}

// Which server an address is on, with the names a host uses for SSH beside its own.
const SERVERS: Record<string, { host: PullHost; server: string }> = {
  'github.com': { host: 'github', server: 'github.com' },
  'ssh.github.com': { host: 'github', server: 'github.com' },
  'dev.azure.com': { host: 'azure', server: 'dev.azure.com' },
  'ssh.dev.azure.com': { host: 'azure', server: 'dev.azure.com' },
  'vs-ssh.visualstudio.com': { host: 'azure', server: 'dev.azure.com' },
  'gitlab.com': { host: 'gitlab', server: 'gitlab.com' },
  'altssh.gitlab.com': { host: 'gitlab', server: 'gitlab.com' },
  'bitbucket.org': { host: 'bitbucket', server: 'bitbucket.org' },
  'altssh.bitbucket.org': { host: 'bitbucket', server: 'bitbucket.org' },
}

export function hostOf(server: string, own: Record<string, OwnHost>): { host: PullHost | null; server: string } {
  const known = SERVERS[server]
  if (known) return known
  if (server.endsWith('.visualstudio.com')) return { host: 'azure', server: 'dev.azure.com' }

  return { host: own[server] ?? null, server }
}

// `sshName` is the server as an SSH address writes it, null in any other address: SSH settings match it letter by letter.
type RemoteAddress = { server: string; path: string; sshName: string | null }

// The server and path of a remote's address: `https://…`, `ssh://…`, or git's own `user@host:path`. A user name, a
// password and a port are dropped here and kept nowhere. Null for a folder on this computer.
export function remoteAddress(url: string): RemoteAddress | null {
  const link = /^(?<scheme>https?|ssh|git):\/\/(?:[^/@]*@)?(?<server>[^/:]+)(?::\d+)?\/(?<path>.+)$/i.exec(url)
  // A single letter before the colon is a Windows drive, not a server.
  const scp = link ? null : /^(?:[^/@:]+@)?(?<server>[^/:@]{2,}):(?!\/\/)(?<path>.+)$/.exec(url)
  const { scheme = 'ssh', server = '', path = '' } = (link ?? scp)?.groups ?? {}
  if (!server) return null

  return {
    server: server.toLowerCase(),
    path: path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, ''),
    sshName: scheme.toLowerCase() === 'ssh' ? server : null,
  }
}

// The remotes of `git remote -v` that are on a server, in git's order.
function listedRemotes(output: string): { name: string; address: RemoteAddress }[] {
  return output.split(/\r?\n/).flatMap(line => {
    const [, name = '', url = ''] = /^([^\s-]\S*)\t(.+?) \(fetch\)/.exec(line) ?? []
    const address = remoteAddress(url)

    return name && address ? [{ name, address }] : []
  })
}

// A name `ssh` takes as a server and nothing else: never an option, never a character a command line reads as its own.
const SSH_NAME = /^[a-z\d][a-z\d._-]*$/i

// The names in SSH addresses that no host is known for. Each may be a nickname from the person's own SSH settings, as
// people with two accounts on one host use, so `ssh` is asked which server it stands for (FR-PR-2).
export function sshNicknames(output: string, own: Record<string, OwnHost>): string[] {
  const names = listedRemotes(output).flatMap(({ address }) =>
    address.sshName !== null && SSH_NAME.test(address.sshName) && !hostOf(address.server, own).host ? [address.sshName] : [],
  )

  return [...new Set(names)]
}

// The server in what `ssh -G` prints, one setting a line.
export function sshServerIn(output: string): string | null {
  return /^hostname (\S+)\s*$/im.exec(output)?.[1]?.toLowerCase() ?? null
}

// The host and server of an address, a nickname in it read as the server it stands for. A full server name whose SSH
// settings lead to an address nobody knows, such as one inside a company's network, stays as it was written.
function serverOf(address: RemoteAddress, own: Record<string, OwnHost>, sshServers: ReadonlyMap<string, string>) {
  const written = hostOf(address.server, own)
  const server = address.sshName === null ? undefined : sshServers.get(address.sshName)
  if (written.host || server === undefined) return written
  const meant = hostOf(server, own)

  return meant.host || !address.server.includes('.') ? meant : written
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

// Azure DevOps' organisation, project and repository from any of its addresses, joined by `/`. A repository named
// like its project may leave the project out.
function azurePath(server: string, path: string): string {
  const parts = path.split('/').filter(Boolean).map(decoded)
  if (parts[0] === 'v3') return parts.slice(1, 4).join('/')
  const at = parts.indexOf('_git')
  if (at < 0) return ''
  const own = server.endsWith('.visualstudio.com') ? server.slice(0, -'.visualstudio.com'.length) : undefined
  const before = parts.slice(0, at).filter(part => part !== 'DefaultCollection')
  const org = own ?? before.shift() ?? ''
  const repository = parts.slice(at + 1).find(part => part !== '_full' && part !== '_optimized') ?? ''

  return [org, before[0] ?? repository, repository].join('/')
}

// The names in a path go to a command as arguments, through `cmd` on Windows, and may not hold anything but these.
const SAFE_NAME = /^[\p{L}\p{N}_.~][\p{L}\p{N}_.~() -]*$/u

function isSafePath(host: PullHost | null, path: string): boolean {
  const parts = path.split('/')
  const isWhole = host === 'azure' ? parts.length === 3 : host === 'gitlab' || host === null ? parts.length >= 2 : parts.length === 2

  return isWhole && parts.every(part => SAFE_NAME.test(part))
}

// `git remote -v` as the repositories a person can choose from (FR-PR-2): one remote per repository, origin first.
// `sshServers` holds the server each SSH nickname stands for.
export function pullRemotes(
  output: string,
  own: Record<string, OwnHost>,
  sshServers: ReadonlyMap<string, string> = new Map(),
): PullRemote[] {
  const found: PullRemote[] = []
  for (const { name, address } of listedRemotes(output)) {
    const { host, server } = serverOf(address, own, sshServers)
    const path = host === 'azure' ? azurePath(address.server, address.path) : address.path
    if (isSafePath(host, path)) found.push({ name, server, path, host })
  }
  const inOrder = [...found.filter(one => one.name === 'origin'), ...found.filter(one => one.name !== 'origin')]

  return inOrder.filter((one, at) => inOrder.findIndex(other => other.server === one.server && other.path === one.path) === at)
}

// A repository as `gh` takes it: with its server unless that is github.com.
function githubRepo(remote: PullRemote): string {
  return remote.server === 'github.com' ? remote.path : `${remote.server}/${remote.path}`
}

function azureOrganization(remote: PullRemote): string {
  return `https://dev.azure.com/${encodeURIComponent(remote.path.split('/')[0] ?? '')}`
}

function gitlabApi(remote: PullRemote, endpoint: string): string[] {
  return ['glab', 'api', '--hostname', remote.server, endpoint]
}

function gitlabProject(remote: PullRemote): string {
  return `projects/${encodeURIComponent(remote.path)}`
}

function bitbucketTarget(remote: PullRemote): string[] {
  const [workspace = '', repository = ''] = remote.path.split('/')

  // Without `none`, a call the tool takes for an agent's may wrap its JSON in a summary.
  return ['-w', workspace, '-r', repository, '-o', 'json', '--output-summary', 'none']
}

const GITHUB_LIST_FIELDS =
  'number,title,author,headRefName,baseRefName,isDraft,createdAt,url,isCrossRepository,headRepositoryOwner'

// The calls that read the list (FR-PR-4). `own` are the calls that say which are the person's: `mine` and `waiting`
// answer with pull requests, `me` with who is signed in.
export type ListCalls = { list: string[]; own: { mine?: string[]; waiting?: string[]; me?: string[] } }

export function listCalls(remote: PullRemote): ListCalls {
  const limit = String(PULL_LIMIT)
  if (remote.host === 'azure') {
    const [, project = '', repository = ''] = remote.path.split('/')
    const list = [
      ...['az', 'repos', 'pr', 'list', '--status', 'active', '--top', limit],
      ...['--organization', azureOrganization(remote), '--project', project, '--repository', repository],
      ...['--detect', 'false', '--output', 'json'],
    ]

    return {
      list,
      own: { mine: [...list, '--creator', 'me'], waiting: [...list, '--reviewer', 'me'], me: ['az', 'account', 'show', '--output', 'json'] },
    }
  }
  if (remote.host === 'gitlab') {
    return {
      list: gitlabApi(remote, `${gitlabProject(remote)}/merge_requests?state=opened&per_page=${limit}`),
      own: { me: gitlabApi(remote, 'user') },
    }
  }
  if (remote.host === 'bitbucket') {
    const list = ['twg', 'bitbucket', 'pull-requests', 'query', ...bitbucketTarget(remote), '--state', 'OPEN', '-n', limit]
    const mine = [...list, '--scope', 'me', '--role']

    return { list, own: { mine: [...mine, 'author'], waiting: [...mine, 'reviewer'] } }
  }

  const list = ['gh', 'pr', 'list', '-R', githubRepo(remote), '--state', 'open', '--limit', limit]

  return {
    list: [...list, '--json', GITHUB_LIST_FIELDS],
    own: {
      mine: [...list, '--json', 'number', '--author', '@me'],
      waiting: [...list, '--json', 'number', '--search', 'review-requested:@me'],
    },
  }
}

// The calls that read one pull request's description, reviews and checks (FR-PR-7), the first holding the description.
export function detailCalls(remote: PullRemote, id: number): string[][] {
  const number = String(id)
  if (remote.host === 'azure') {
    const target = ['--id', number, '--organization', azureOrganization(remote), '--detect', 'false', '--output', 'json']

    return [
      ['az', 'repos', 'pr', 'show', ...target],
      ['az', 'repos', 'pr', 'policy', 'list', ...target],
    ]
  }
  if (remote.host === 'gitlab') {
    const request = `${gitlabProject(remote)}/merge_requests/${number}`

    return [gitlabApi(remote, request), gitlabApi(remote, `${request}/approvals`)]
  }
  if (remote.host === 'bitbucket') {
    return [['twg', 'bitbucket', 'pull-requests', 'get', number, '--statuses', '--full', ...bitbucketTarget(remote)]]
  }

  return [
    ['gh', 'pr', 'view', number, '-R', githubRepo(remote), '--json', 'body,reviewDecision,reviewRequests,reviews'],
    // Its own call: the checks `view` lists count a check once for each time it was started.
    ['gh', 'pr', 'checks', number, '-R', githubRepo(remote), '--json', 'name,bucket'],
  ]
}

// The page of a pull request on Azure DevOps, whose list gives an API address instead (as its own `--open` spells it).
export function azureUrl(remote: PullRemote, id: number): string {
  const [org = '', project = '', repository = ''] = remote.path.split('/').map(encodeURIComponent)

  return `https://dev.azure.com/${org}/${project}/_git/${repository}/pullrequest/${id}`
}

const BRANCH = /^[^\s:~^?*[\\\u0000-\u001f\u007f]+$/

// The refs that hold a pull request's target and its source on the remote (FR-PR-8); `head` is null for a source in a
// fork where the host has no ref for it. A name git would not take, or would read as more than a name, is refused.
export function pullRefs(host: PullHost, pull: PullRequest): { base: string; head: string | null } {
  if (!BRANCH.test(pull.target) || !BRANCH.test(pull.source)) throw new Error('the host gave a branch name git cannot read')
  const base = `refs/heads/${pull.target}`
  if (host === 'github') return { base, head: `refs/pull/${pull.id}/head` }
  if (host === 'gitlab') return { base, head: `refs/merge-requests/${pull.id}/head` }

  return { base, head: pull.fork === null ? `refs/heads/${pull.source}` : null }
}

type Answer = { exitCode: number; stdout: string; stderr: string }

// What a failed call says is not set up (FR-PR-5), or null for any other failure.
export function setupProblem(host: PullHost, answer: Answer): PullSetup['kind'] | null {
  const words = `${answer.stderr}\n${answer.stdout}`
  if (host === 'github') return answer.exitCode === 4 || isRefusedToken(answer) ? 'signedOut' : null
  if (host === 'azure') {
    if (/'repos' is (?:misspelled|not in)|requires the extension azure-devops/i.test(words)) return 'noExtension'

    return /az login|az devops login|login command/i.test(words) ? 'signedOut' : null
  }
  if (host === 'gitlab') return /\b401\b|unauthori[sz]ed|glab auth login|not authenticated/i.test(words) ? 'signedOut' : null

  return answer.exitCode === 77 || /"code":\s*"AUTH_/.test(words) ? 'signedOut' : null
}

// GitHub answered, and refused the token `gh` sent: a sign-in that ran out, or a token from an environment variable.
export function isRefusedToken(answer: Answer): boolean {
  return /HTTP 401|Bad credentials/i.test(answer.stderr)
}

// The environment variable `gh auth status` names as the source of a token GitHub refused.
export function refusedTokenIn(status: string): string | null {
  return /token in ((?:GH|GITHUB)_\w+) is invalid/i.exec(status)?.[1] ?? null
}

// `gh pr checks` fails on a pull request that has no checks, which is an answer all the same.
export function hasNoChecks(host: PullHost, answer: Answer): boolean {
  return host === 'github' && answer.exitCode === 1 && /^no checks reported\b/im.test(answer.stderr)
}

// The last line of a failed call's own words, which is where each of the four tools says what went wrong.
export function hostFailure(host: PullHost, answer: Answer): string {
  const lines = (answer.stderr || answer.stdout).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const said = lines.findLast(line => !/^(?:at|trace id|try|to check)\b/i.test(line)) ?? ''

  return said.replace(/^(?:ERROR|Error|error):\s*/, '') || `${PULL_HOSTS[host].cli} exited with code ${answer.exitCode}`
}

// The command that signs in to a host, for the person to run in a terminal.
// `twg` keeps Bitbucket's token beside an Atlassian sign-in, and without that sign-in its set-up does nothing.
function signInCommand(host: PullHost, server: string): string {
  if (host === 'azure') return 'az login'
  if (host === 'bitbucket') return 'twg login\ntwg setup bitbucket'
  const own = server === 'github.com' || server === 'gitlab.com' ? '' : ` --hostname ${server}`

  return `${host === 'github' ? 'gh' : 'glab'} auth login${own}`
}

// What the tab shows in place of a list it cannot read (FR-PR-5): `lead` and `then` stand around the install link.
export type SetupWords = {
  title: string
  text: string
  install?: { lead: string; link: { label: string; href: string }; then: string }
  command?: string
  aside?: { text: string; isWarning: boolean }
}

const AZURE_EXTENSION = 'az extension add --name azure-devops'

export function setupWords(setup: PullSetup, remote: PullRemote | undefined): SetupWords {
  if (setup.kind === 'noRemote' || !remote) {
    return {
      title: 'No remote to read pull requests from',
      text: 'The tab reads the repository a git remote points at. This one has none on a server, or its address is not a repository the tab can read.',
    }
  }
  if (setup.kind === 'unknownHost' || !remote.host) {
    return {
      title: `Which host is ${remote.server}?`,
      text: 'The tab reads GitHub, Azure DevOps, GitLab and Bitbucket. A GitHub Enterprise or GitLab server of your own needs a name in your sc-pane.json:',
      command: `"pullRequests": {\n  "hosts": {\n    "${remote.server}": "gitlab"\n  }\n}`,
      aside: { text: 'Your own file only (~/.claude/sc-pane.json): the CLI may send your sign-in to the host named here.', isWarning: false },
    }
  }

  const host = PULL_HOSTS[remote.host]
  const signIn = signInCommand(remote.host, remote.server)
  if (setup.kind === 'noCli') {
    return {
      title: `${host.cliName} not found`,
      text: `The tab reads pull requests with ${host.cli}, ${host.maker}'s own command-line tool, and its sign-in. The pane never holds a token.`,
      install: { lead: 'Install it from ', link: host.install, then: ', then run this in a terminal and press Refresh:' },
      command: remote.host === 'azure' ? `${AZURE_EXTENSION}\n${signIn}` : signIn,
    }
  }
  if (setup.kind === 'noExtension') {
    return {
      title: 'Azure DevOps extension not found',
      text: 'az reads pull requests with its azure-devops extension. Run this in a terminal, then press Refresh:',
      command: AZURE_EXTENSION,
    }
  }

  // `gh` will not sign anyone in while a variable holds a token, so the variable has to go first.
  return {
    title: `Not signed in to ${host.name}`,
    text: setup.refusedToken
      ? `Remove ${setup.refusedToken} from your environment and restart Claude. Then run this in a terminal and press Refresh:`
      : 'Run this in a terminal, then press Refresh:',
    command: signIn,
    aside: setup.refusedToken
      ? {
          text: `${host.name} refused the token in ${setup.refusedToken}. While it is set, ${host.cli} uses it and won't sign you in.`,
          isWarning: true,
        }
      : undefined,
  }
}
