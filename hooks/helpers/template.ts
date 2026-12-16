// Commit message templates (FR-CFG-3) and diff exclusions (FR-CFG-4): pure functions, no `$`.
import type { Draft } from '../../types'

// The parts the model writes, and the parts git supplies. The model never writes `ticket` or `branch`.
export const MODEL_PARTS = ['type', 'scope', 'summary', 'details'] as const
export const GIT_PARTS = ['ticket', 'branch'] as const

export type ModelPart = (typeof MODEL_PARTS)[number]
export type Parts = Partial<Record<ModelPart | (typeof GIT_PARTS)[number], string>>

const PLACEHOLDER = /\{([a-z]+)\}/g

// The placeholder names a template uses, each once, in order.
export function placeholdersOf(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map(match => match[1] ?? ''))]
}

export function isKnownPart(name: string): boolean {
  return (MODEL_PARTS as readonly string[]).includes(name) || (GIT_PARTS as readonly string[]).includes(name)
}

// The parts the model must answer for this template, in a fixed order; `summary` always.
export function modelPartsOf(subject: string, body: string[] | false): ModelPart[] {
  const used = new Set([...placeholdersOf(subject), ...(body === false ? [] : body.flatMap(placeholdersOf)), 'summary'])

  return MODEL_PARTS.filter(part => used.has(part))
}

function valueOf(parts: Parts, name: string): string {
  return (parts as Record<string, string | undefined>)[name] ?? ''
}

// The subject from its template. An empty placeholder takes the brackets directly around it, so
// `{type}({scope}): {summary}` reads `fix: …` with no scope; doubled spaces close up.
export function fillSubject(template: string, parts: Parts): string {
  const oneLine = (name: string) => valueOf(parts, name).replace(/\s*\r?\n\s*/g, ' ').trim()

  return template
    .replace(/\(\{([a-z]+)\}\)|\[\{([a-z]+)\}\]/g, (whole, round?: string, square?: string) =>
      oneLine(round ?? square ?? '') ? whole : '',
    )
    .replace(PLACEHOLDER, (_, name: string) => oneLine(name))
    .replace(/ {2,}/g, ' ')
    .trim()
}

// The body from its template, one entry per line. A line whose placeholders are all empty is dropped, a
// multi-line part spreads over several lines, and blank lines never repeat, lead or trail.
export function fillBody(lines: readonly string[], parts: Parts): string {
  const filled: string[] = []
  for (const line of lines) {
    const names = placeholdersOf(line)
    if (names.length > 0 && names.every(name => !valueOf(parts, name).trim())) continue
    filled.push(...line.replace(PLACEHOLDER, (_, name: string) => valueOf(parts, name).trim()).split(/\r?\n/))
  }

  const kept: string[] = []
  for (const line of filled) {
    const isBlank = !line.trim()
    if (isBlank && (kept.length === 0 || !kept[kept.length - 1]?.trim())) continue
    kept.push(isBlank ? '' : line.trimEnd())
  }
  while (kept.length > 0 && !kept[kept.length - 1]?.trim()) kept.pop()

  return kept.join('\n')
}

export function fillMessage(subject: string, body: string[] | false, parts: Parts): Draft {
  return { subject: fillSubject(subject, parts), body: body === false ? '' : fillBody(body, parts) }
}

// The ticket in a branch name: the first group of the expression when it has one, else the whole match.
export function ticketFrom(branch: string, pattern: string | null): string {
  if (!pattern) return ''
  try {
    const match = new RegExp(pattern).exec(branch)

    return match ? (match[1] ?? match[0]) : ''
  } catch {
    return ''
  }
}

const PART_TEXT: Record<ModelPart, string> = {
  type: 'The kind of change.',
  scope: 'The area most of the change touches, or an empty string when none fits.',
  summary: 'What the change does, in the imperative mood.',
  details: 'What changed and why, or an empty string for a trivial change.',
}

// The JSON schema the model's answer is held to: exactly the parts the template uses, each a string, `type` and
// `scope` limited to their lists when the file gives them.
export function partsSchema(parts: readonly ModelPart[], types: string[] | null, scopes: string[] | null) {
  const properties: Record<string, Record<string, unknown>> = {}
  for (const part of parts) {
    const choices = part === 'type' ? types : part === 'scope' && scopes ? [...scopes, ''] : null
    properties[part] = choices
      ? { type: 'string', enum: choices, description: PART_TEXT[part] }
      : { type: 'string', description: PART_TEXT[part] }
  }

  return { type: 'object', properties, required: [...parts], additionalProperties: false }
}

// The model's answer as parts: the whole reply as JSON, or the first `{…}` in it when the provider did not apply the
// schema. Null when it is not an object of strings holding every part asked for.
export function parseParts(text: string, parts: readonly ModelPart[]): Parts | null {
  const candidates = [text.trim()]
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1))

  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate)
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue
      const record = value as Record<string, unknown>
      if (parts.every(part => typeof record[part] === 'string')) {
        return Object.fromEntries(parts.map(part => [part, record[part] as string]))
      }
    } catch {
      // Not JSON: try the next candidate.
    }
  }

  return null
}

// A `.gitignore`-style pattern as a glob from the repository root: a pattern with no slash matches the name in any
// folder, one with a slash (or a leading one) is anchored, and a trailing slash matches a folder only.
function globOf(pattern: string): { glob: string; isFolder: boolean } | null {
  let text = pattern.trim().replace(/\\/g, '/')
  if (!text || text.startsWith('#') || text.startsWith('!')) return null
  const isFolder = text.endsWith('/')
  text = text.replace(/\/+$/, '')
  const isAnchored = text.includes('/')
  text = text.replace(/^\/+/, '')
  if (!text) return null

  return { glob: isAnchored ? text : `**/${text}`, isFolder }
}

// Pathspecs that keep the patterns' files out of `git diff`. A glob pathspec does not reach inside a folder it
// names, so a pattern also gets a `/**` form, as `.gitignore` excludes a folder's whole content.
export function excludePathspecs(patterns: readonly string[]): string[] {
  return patterns.flatMap(pattern => {
    const parsed = globOf(pattern)
    if (!parsed) return []
    if (parsed.glob.endsWith('/**')) return [`:(exclude,glob)${parsed.glob}`]
    const inside = `:(exclude,glob)${parsed.glob}/**`

    return parsed.isFolder ? [inside] : [`:(exclude,glob)${parsed.glob}`, inside]
  })
}

// git's glob as a regular expression: `**/` any folders (none too), a closing `/**` everything inside, `*` and `?`
// within one name, `[…]` a set.
function globRegExp(glob: string): RegExp {
  let source = ''
  for (let at = 0; at < glob.length; at += 1) {
    const char = glob[at] ?? ''
    if (glob.startsWith('**/', at)) {
      source += '(?:.*/)?'
      at += 2
    } else if (glob.startsWith('/**', at) && at + 3 === glob.length) {
      source += '/.*'
      at += 2
    } else if (glob.startsWith('**', at)) {
      source += '.*'
      at += 1
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else if (char === '[') {
      const close = glob.indexOf(']', at + 1)
      if (close < 0) source += '\\['
      else {
        source += `[${glob.slice(at + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`
        at = close
      }
    } else source += char.replace(/[.+^${}()|\\]/g, '\\$&')
  }

  return new RegExp(`^${source}$`)
}

// Whether a file's content is left out: the same rule as the pathspecs, for files git diff does not show
// (untracked ones, read from disk). A pattern matches the path itself or any folder above it.
export function isExcluded(path: string, patterns: readonly string[]): boolean {
  const names = path.split('/')
  const folders = names.slice(0, -1).map((_, at) => names.slice(0, at + 1).join('/'))

  return patterns.some(pattern => {
    const parsed = globOf(pattern)
    if (!parsed) return false
    const regexp = globRegExp(parsed.glob)

    return (!parsed.isFolder && regexp.test(path)) || folders.some(folder => regexp.test(folder))
  })
}
