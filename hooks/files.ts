// File reads the readers share (sc-pane.json, git hooks, the Harness tab). None throws: a file that cannot be
// read counts as missing or empty.
import type { EngineInterface, FsEntry } from 'claude-code'

export const NO_FILE = 'none'

function trimSlash(path: string): string {
  return path.replace(/[\\/]+$/, '')
}

export async function exists($: EngineInterface, path: string): Promise<boolean> {
  try {
    return await $.fs.exists(path)
  } catch {
    return false
  }
}

export async function readText($: EngineInterface, path: string, length = 65_536): Promise<string> {
  try {
    return await $.fs.read(path, { offset: 0, length })
  } catch {
    return ''
  }
}

export async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await readText($, path))
  } catch {
    return undefined
  }
}

// A folder's entries; a missing or unreadable folder has none.
export async function listFolder($: EngineInterface, path: string): Promise<FsEntry[]> {
  try {
    return await $.fs.list(path)
  } catch {
    return []
  }
}

// Claude Code's own folder: `CLAUDE_CONFIG_DIR` when set, else `.claude` in the home folder (`USERPROFILE` on
// Windows when `HOME` is unset).
export async function claudeFolder($: EngineInterface): Promise<string | null> {
  try {
    const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
    if (configDir) return trimSlash(configDir)
    const home = await homeFolder($)

    return home ? `${home}/.claude` : null
  } catch {
    return null
  }
}

export async function homeFolder($: EngineInterface): Promise<string | null> {
  try {
    const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))

    return home ? trimSlash(home) : null
  } catch {
    return null
  }
}

// A file's size and time, so an unchanged file is not read again; anything but a file counts as no file.
export async function fileStamp($: EngineInterface, path: string | null): Promise<string> {
  if (!path) return NO_FILE
  try {
    if (!(await $.fs.exists(path))) return NO_FILE
    const stat = await $.fs.stat(path)

    return stat.kind === 'file' ? `${stat.mtimeMs}:${stat.size}` : NO_FILE
  } catch {
    return NO_FILE
  }
}

// A file's or folder's kind and time: a folder's time moves when an entry is added, removed or renamed.
export async function pathStamp($: EngineInterface, path: string): Promise<string> {
  try {
    if (!(await $.fs.exists(path))) return NO_FILE
    const stat = await $.fs.stat(path)

    return `${stat.kind}:${stat.mtimeMs}:${stat.size}`
  } catch {
    return NO_FILE
  }
}

export async function isWindowsHost($: EngineInterface): Promise<boolean> {
  try {
    return (await $.session.machine()).sysname === 'Windows_NT'
  } catch {
    return false
  }
}
