// The Harness tab's actions (FR-HARN-*): reading the harness, opening a row, View file, Copy path, and Link into
// .claude/skills with its copy fallback. Nothing here deletes or edits a file; Link and its copy are the only
// writes (FR-HARN-11).
import type { EngineInterface, RenderSurface } from 'claude-code'

import type { HarnessFile, HarnessItem } from '../../types'
import { HARNESS_FILE_BUDGET } from '../constants'
import { exists, isWindowsHost, listFolder } from '../files'
import { harnessStamps, readHarness } from '../harness'
import { fileBody, sourceLabel } from '../helpers/harness'
import { errorText } from '../helpers/text'
import {
  editHarness,
  editHarnessFile,
  readHarnessFile,
  readHarnessState,
  setHarnessFile,
  setNotice,
  setUi,
  writeHarnessRead,
} from '../store'

export async function refreshHarness($: EngineInterface) {
  await writeHarnessRead($, await readHarness($))
}

// The 5 s tick: reads again only when a scanned folder or settings file changed (FR-HARN-10).
export async function refreshHarnessIfChanged($: EngineInterface) {
  const saved = await readHarnessState($)
  if (saved.stamps !== '' && saved.stamps === (await harnessStamps($))) return
  await refreshHarness($)
}

// ↻ and a Claude turn: the lists and the shown file read again.
export async function refreshHarnessAll($: EngineInterface) {
  await refreshHarness($)
  await refreshHarnessFile($)
}

// The tab moves at once and the harness is read behind it, keeping the status line (FR-HARN-1).
export async function showHarnessTab($: EngineInterface) {
  await setUi($, { tab: 'harness' })
  await refreshHarness($)
}

// One row open at a time; pressing the open one closes it (FR-HARN-5).
export async function toggleHarnessItem($: EngineInterface, id: string) {
  await editHarness($, state => ({ open: state.open === id ? null : id, copied: null }))
}

// A skill's path, as `skill.prompt` gives it when the skill runs: the only way to learn where a plugin's skill is.
export async function recordSkillPath($: EngineInterface, skill: string, path: string) {
  const state = await readHarnessState($)
  if (state.skillPaths[skill] === path) return
  await editHarness($, current => ({ skillPaths: { ...current.skillPaths, [skill]: path } }))
}

function labelOf(item: HarnessItem): string {
  return item.isLoaded === false ? 'Not loaded' : sourceLabel(item.source, item.plugin)
}

async function loadFile($: EngineInterface, id: string, path: string, shown: string) {
  try {
    const stat = await $.fs.stat(path)
    const length = HARNESS_FILE_BUDGET * 4
    const text = await $.fs.read(path, { offset: 0, length })
    const body = fileBody(text, HARNESS_FILE_BUDGET)
    const isCut = body.isCut || stat.size > length
    await editHarnessFile($, id, { text: body.text, note: body.text === '' ? 'The file is empty.' : null, isCut, lines: body.lines })
  } catch (error) {
    await editHarnessFile($, id, { text: null, note: `Could not read ${shown}: ${errorText(error)}`, isCut: false, lines: 0 })
  }
}

// View file: the file in place of the lists, read behind it (FR-HARN-6).
export async function viewHarnessFile($: EngineInterface, item: HarnessItem) {
  if (!item.path) return
  const shown = item.shownPath ?? item.path
  const file: HarnessFile = {
    id: item.id,
    name: item.name,
    label: labelOf(item),
    tokens: item.tokens,
    path: item.path,
    shownPath: shown,
    description: item.description,
    text: null,
    note: null,
    isCut: false,
    lines: 0,
  }
  await setHarnessFile($, file)
  await loadFile($, item.id, item.path, shown)
}

export async function refreshHarnessFile($: EngineInterface) {
  const shown = await readHarnessFile($)
  if (shown) await loadFile($, shown.id, shown.path, shown.shownPath)
}

export async function closeHarnessFile($: EngineInterface) {
  await setHarnessFile($, null)
}

// Copy path: the button reads Copied; only a failure shows in the status line (FR-HARN-7).
export async function copyHarnessPath($: EngineInterface, item: HarnessItem, surface: RenderSurface) {
  if (!item.path) return
  const copied = await $.ui.copy({ text: item.path, surface })
  if (copied.isCopied) await editHarness($, () => ({ copied: item.id }))
  else await setNotice($, 'error', 'Could not reach the clipboard.')
}

// The skill's folder name in .agents/skills, from its SKILL.md's path.
function skillFolder(item: HarnessItem): string {
  const parts = (item.path ?? '').split('/')

  return parts.at(-2) ?? item.name
}

// After Link or its copy: the skill counts as linked, Claude Code reloads its skills where it can, and the tab
// reads again (FR-HARN-9).
async function afterLink($: EngineInterface, folder: string, verb: string) {
  await editHarness($, state => ({ linked: state.linked.includes(folder) ? state.linked : [...state.linked, folder], open: null }))
  let isReloaded = false
  try {
    const commands = await $.command.list()
    if (commands.some(command => command.name === 'reload-skills')) {
      await $.command.run({ command: 'reload-skills' })
      isReloaded = true
    }
  } catch {
    isReloaded = false
  }
  await refreshHarness($)
  await setNotice(
    $,
    'ok',
    isReloaded ? `${verb} ${folder}. Claude Code reloaded its skills.` : `${verb} ${folder}. It loads in your next session.`,
  )
}

// Link into .claude/skills (FR-HARN-8): a relative link to the folder in .agents/skills. Runs inside `run()`.
// When the system refuses the link (Windows without Developer Mode), the question card offers a copy instead.
export async function linkSkill($: EngineInterface, item: HarnessItem) {
  const { root } = await readHarnessState($)
  if (!root || !item.isLinkable) return
  const folder = skillFolder(item)
  if (await exists($, `${root}/.claude/skills/${folder}`)) throw new Error(`.claude/skills/${folder} already exists.`)

  const isWindows = await isWindowsHost($)
  const hasFolder = await exists($, `${root}/.claude/skills`)
  if (!hasFolder) {
    const made = await $.process.run(isWindows ? ['cmd', '/c', 'mkdir', '.claude\\skills'] : ['mkdir', '-p', '.claude/skills'], { cwd: root })
    if (made.exitCode !== 0) throw new Error(`Could not create .claude/skills: ${made.stderr.trim() || 'the system refused.'}`)
  }
  const linked = await $.process.run(
    isWindows
      ? ['cmd', '/c', 'mklink', '/D', `.claude\\skills\\${folder}`, `..\\..\\.agents\\skills\\${folder}`]
      : ['ln', '-s', `../../.agents/skills/${folder}`, `.claude/skills/${folder}`],
    { cwd: root },
  )
  if (linked.exitCode !== 0) {
    await setUi($, { confirm: `harness-copy:${item.id}` })
    return
  }
  await afterLink($, folder, 'Linked')
}

// The files under a folder, by their path below it.
async function filesUnder($: EngineInterface, folder: string, prefix = ''): Promise<string[]> {
  const found: string[] = []
  for (const entry of await listFolder($, `${folder}${prefix ? `/${prefix}` : ''}`)) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.kind === 'dir') found.push(...(await filesUnder($, folder, path)))
    else if (entry.kind === 'file') found.push(path)
  }

  return found
}

// The copy Link falls back to (FR-HARN-8): the skill's folder copied file by file. Runs inside `run()`.
export async function copySkill($: EngineInterface, item: HarnessItem) {
  const { root } = await readHarnessState($)
  if (!root || !item.isLinkable) return
  const folder = skillFolder(item)
  const from = `${root}/.agents/skills/${folder}`
  const to = `${root}/.claude/skills/${folder}`
  if (await exists($, to)) throw new Error(`.claude/skills/${folder} already exists.`)
  for (const path of await filesUnder($, from)) await $.fs.copy(`${from}/${path}`, `${to}/${path}`)
  await afterLink($, folder, 'Copied')
}
