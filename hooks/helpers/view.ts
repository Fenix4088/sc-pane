// Presentation helpers: colours, labels and icons the components draw. Pure, no `$`.
import type { ElementTable, RenderSurface } from 'claude-code'

import type { Repo } from '../../types'
import type { Kit } from '../types'

// Picks the elements a component needs from the surface's table; the optional ones are absent where unsupported.
// The engine completes every table with stand-ins that draw nothing, so the surface decides, not the table: the
// terminal has no Svg, mobile no Input or Select, and their components then draw their text fallbacks.
export function toKit(elements: ElementTable, surface: RenderSurface): Kit {
  return {
    isDesktop: surface === 'desktop',
    Box: elements.Box,
    Text: elements.Text,
    Button: elements.Button,
    Input: surface !== 'mobile' && 'Input' in elements ? elements.Input : undefined,
    Select: surface !== 'mobile' && 'Select' in elements ? elements.Select : undefined,
    Svg: surface !== 'terminal' && 'Svg' in elements ? elements.Svg : undefined,
    Code: elements.Code,
    Markdown: elements.Markdown,
  }
}

// A Button's hotkey where the surface draws it as text (the terminal's `f: Fetch`). A desktop draws every hotkey
// as a key cap beside its button, which the design keeps for Commit alone, so elsewhere it gets none.
export function shortcut(kit: Kit, key: string): string | undefined {
  return kit.isDesktop ? undefined : key
}

// A secondary button: the desktop's grey button, as the design draws ↻, ⋯ and the section actions;
// on the terminal the bare label (`r: ↻`), which reads lighter than `[ ↻ ]` in a dense list.
export function plainOnTerminal(kit: Kit): true | undefined {
  return kit.isDesktop ? undefined : true
}

export function svg(paths: string, stroke: string, size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`
}

export function codeColor(code: string): string {
  if (code === 'A' || code === 'U') return 'success'
  if (code === 'D' || code === '!') return 'error'
  if (code === 'R' || code === 'C') return 'suggestion'

  return 'warning'
}

// Why amend and undo cannot run, or null when they can (BR-2).
export function rewriteBlock(repo: Repo): string | null {
  const last = repo.lastCommit
  if (!last) return 'There is no commit yet.'
  if (last.isPushed) return `${last.hash} is already pushed: changing it would rewrite shared history.`

  return null
}

// A dropdown's width in cells on desktop, from its longest label, so the rules between its groups have an edge to
// stop at. A cell is about the width of a "0", wider than the average letter; six more hold the button's own
// padding, the card's, and some room at the end.
export function menuWidth(labels: readonly string[]): number {
  const longest = Math.max(0, ...labels.map(label => label.length))

  return Math.ceil(longest * 0.86) + 6
}
