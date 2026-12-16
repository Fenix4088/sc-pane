// ✦ Generate: a commit message written by the model from the diff (FR-MSG-*), shaped by sc-pane.json (FR-CFG-*).
import type { EngineInterface } from 'claude-code'

import type { Draft, Repo, Settings } from '../../types'
import { loadSettings, problemText } from '../config'
import { COMMITLINT_CONFIGS, DIFF_BUDGET, UNTRACKED_FILE_BUDGET } from '../constants'
import { failure, git } from '../git'
import { parseMessage } from '../helpers/parse'
import {
  excludePathspecs,
  fillMessage,
  fillSubject,
  isExcluded,
  type ModelPart,
  modelPartsOf,
  parseParts,
  partsSchema,
  ticketFrom,
} from '../helpers/template'
import { requireRepo, setDraft, setNotice } from '../store'
import type { ConfigOptions } from '../types'

async function commitRules($: EngineInterface, root: string): Promise<string | null> {
  for (const name of COMMITLINT_CONFIGS) {
    const path = `${root}/${name}`
    if (await $.fs.exists(path)) {
      const text = await $.fs.read(path)

      return `${name}:\n${text.slice(0, 4_000)}`
    }
  }

  return null
}

function extraInstructions(settings: Settings): string[] {
  return settings.instructions ? [`Also follow these instructions:\n${settings.instructions}`] : []
}

// No template: the model writes the whole message, following the repository's own convention.
function freePrompt(settings: Settings): string {
  return [
    'You write git commit messages. Reply with the commit message only: no preamble, no quotes, no code fences.',
    `First line: a subject of at most ${settings.subjectMaxLength} characters in the imperative mood, describing what the change does.`,
    settings.body !== false
      ? 'When the change is more than a one-liner, add a blank line and a short body (wrapped at 72 characters) saying what changed and why. Use "-" bullets for several distinct changes. Skip the body for trivial changes.'
      : 'Write the subject line only, no body.',
    'Follow the repository convention shown by its recent commit subjects and its commitlint config when one is given: same type prefixes, scopes and casing. When a scope is required, pick the area most of the change touches.',
    ...extraInstructions(settings),
  ].join('\n')
}

// The characters the subject template takes besides the summary, with the longest type and scope it may get.
function summaryRoom(settings: Settings, ticket: string, branch: string): number {
  const longest = (list: string[] | null, fallback: string) =>
    list ? list.reduce((best, item) => (item.length > best.length ? item : best), '') : fallback
  const fixed = fillSubject(settings.subject ?? '{summary}', {
    type: longest(settings.types, 'refactor'),
    scope: longest(settings.scopes, 'component'),
    ticket,
    branch,
    summary: '',
  })

  return Math.max(20, settings.subjectMaxLength - (fixed ? fixed.length + 1 : 0))
}

// A template: the model answers with the parts as JSON, and the plugin puts them in the template.
function templatePrompt(settings: Settings, parts: readonly ModelPart[], room: number): string {
  const choices = (list: string[] | null) => (list ? `one of: ${list.join(', ')}` : null)
  const describe: Record<ModelPart, string> = {
    type: `"type": the kind of change, ${choices(settings.types) ?? 'one short lowercase word such as feat or fix'}.`,
    scope: `"scope": the area most of the change touches, ${choices(settings.scopes) ?? 'one short lowercase word'}; "" when none fits.`,
    summary: `"summary": what the change does, in the imperative mood, at most ${room} characters, no full stop at the end.`,
    details:
      '"details": when the change is more than a one-liner, what changed and why, wrapped at 72 characters, with "-" bullets for several distinct changes; "" for a trivial change.',
  }

  return [
    'You write the parts of a git commit message; a program puts them together. Reply with a JSON object only, with exactly these keys:',
    ...parts.map(part => `- ${describe[part]}`),
    'Follow the wording and casing shown by the recent commit subjects and the commitlint config when one is given.',
    ...extraInstructions(settings),
  ].join('\n')
}

// The parts as the template needs them, refused when the model left its lists.
function messageFromParts(text: string, settings: Settings, parts: readonly ModelPart[], repo: Repo): Draft {
  const answer = parseParts(text, parts)
  if (!answer) throw new Error('The model did not answer in the expected shape. Press ✦ Generate again.')
  if (settings.types && answer.type !== undefined && !settings.types.includes(answer.type.trim())) {
    throw new Error(`The model chose the type "${answer.type}", which is not in message.types. Press ✦ Generate again.`)
  }
  const scope = answer.scope?.trim() ?? ''
  if (settings.scopes && scope && !settings.scopes.includes(scope)) {
    throw new Error(`The model chose the scope "${scope}", which is not in message.scopes. Press ✦ Generate again.`)
  }

  return fillMessage(settings.subject ?? '{summary}', settings.body, {
    ...answer,
    ticket: ticketFrom(repo.branch, settings.ticketPattern),
    branch: repo.branch,
  })
}

export async function generate($: EngineInterface, options: ConfigOptions) {
  const repo = await requireRepo($)
  const { settings, fresh } = await loadSettings($, repo.root, options)

  const useStaged = repo.staged.length > 0
  if (!useStaged && repo.unstaged.length === 0) throw new Error('No changes to describe.')

  const cwd = repo.root
  const scope = useStaged ? ['--cached'] : []
  // The summary keeps every file's name; the diff leaves out the content of excluded ones (FR-CFG-4).
  const exclude = excludePathspecs(settings.exclude)
  const paths = exclude.length > 0 ? ['--', '.', ...exclude] : []
  const stat = await git($, ['diff', ...scope, '--stat', '--no-color'], { cwd })
  const diff = await git($, ['diff', ...scope, '--no-color', '--no-ext-diff', '-U3', ...paths], { cwd })
  if (diff.exitCode !== 0) throw new Error(failure(diff))

  let budget = DIFF_BUDGET
  let diffText = diff.stdout
  if (diffText.length > budget) {
    diffText = `${diffText.slice(0, budget)}\n[diff cut at ${budget} characters]`
  }
  budget -= diffText.length

  const described = useStaged ? repo.staged : repo.unstaged
  const leftOut = described.filter(file => isExcluded(file.path, settings.exclude)).map(file => file.path)
  const untracked = useStaged ? [] : repo.unstaged.filter(file => file.code === 'U' && !isExcluded(file.path, settings.exclude))
  const newFiles: string[] = []
  for (const file of untracked) {
    if (budget <= 0) {
      newFiles.push(`${file.path} (content not shown)`)
      continue
    }
    try {
      const text = (await $.fs.read(`${cwd}/${file.path}`)).slice(0, Math.min(UNTRACKED_FILE_BUDGET, budget))
      budget -= text.length
      newFiles.push(`--- new file: ${file.path}\n${text}`)
    } catch {
      newFiles.push(`${file.path} (binary or unreadable)`)
    }
  }

  const log = await git($, ['log', '-n', '15', '--format=%s'], { cwd })
  const recent = log.exitCode === 0 ? log.stdout.trim() : ''
  const rules = await commitRules($, cwd)

  const prompt = [
    rules ? `Commit lint rules (${rules})` : null,
    recent ? `Recent commit subjects:\n${recent}` : null,
    `Changes to describe (${useStaged ? 'staged' : 'working tree'}):\n${stat.stdout.trim()}`,
    leftOut.length > 0 ? `Content left out on purpose (named here only):\n${leftOut.join('\n')}` : null,
    diffText.trim() ? `Diff:\n${diffText}` : null,
    newFiles.length > 0 ? `New untracked files:\n${newFiles.join('\n\n')}` : null,
  ]
    .filter(part => part !== null)
    .join('\n\n')

  const parts = settings.subject === null ? null : modelPartsOf(settings.subject, settings.body)
  const ticket = ticketFrom(repo.branch, settings.ticketPattern)
  const reply = await $.model.complete({
    model: settings.model,
    system: parts ? templatePrompt(settings, parts, summaryRoom(settings, ticket, repo.branch)) : freePrompt(settings),
    prompt,
    maxTokens: 800,
    effort: settings.effort,
    timeoutMs: 90_000,
    ...(parts ? { schema: partsSchema(parts, settings.types, settings.scopes) } : {}),
  })
  if (!reply.isAnswered) {
    throw new Error(
      reply.reason === 'api-error'
        ? `The model call failed (${reply.error}${reply.status ? `, HTTP ${reply.status}` : ''}).`
        : `The model gave no message (${reply.reason}).`,
    )
  }

  const draft = parts ? messageFromParts(reply.text, settings, parts, repo) : parseMessage(reply.text)
  if (!draft.subject) throw new Error('The model returned an empty message.')

  await setDraft($, () => draft)
  // The message is in the box either way; a new problem in sc-pane.json is the more useful line (FR-CFG-1).
  if (fresh.length > 0) await setNotice($, 'error', problemText(fresh))
  else await setNotice($, 'ok', `Message written from the ${useStaged ? 'staged' : 'working tree'} changes.`)
}
