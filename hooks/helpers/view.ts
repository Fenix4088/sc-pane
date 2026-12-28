// Presentation helpers: colours, labels and icons the components draw. Pure, no `$`.
import type { ElementTable, RenderSurface } from 'claude-code'

import type { OpenBranchList, Repo } from '../../types'
import { GAP, INK, LIST_TOP, ROW_HEIGHT, type ButtonIcon, type Ink } from '../constants'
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
    Link: elements.Link,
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

// The room between two sections: 12 px on a desktop, a blank row elsewhere (`GAP`).
export function sectionGap(kit: Kit): 'sm' | 'md' {
  return kit.isDesktop ? GAP.section : 'md'
}

// The room between a heading and its list: 8 px on a desktop, none elsewhere.
export function listGap(kit: Kit): 'xs' | undefined {
  return kit.isDesktop ? GAP.list : undefined
}

// The room between the lines of one block of text: 4 px on a desktop, none elsewhere, where a gap is whole rows.
export function tightGap(kit: Kit): number | undefined {
  return kit.isDesktop ? GAP.tight : undefined
}

export function svg(paths: string, stroke: string | Ink, size: number, opacity = 1): string {
  const faded = opacity < 1 ? ` opacity="${opacity}"` : ''
  const [ink, style] = typeof stroke === 'string' ? [stroke, ''] : [stroke.onDark, `<style>${onLight(stroke)}</style>`]

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${faded}>${style}${paths}</svg>`
}

// What turns an icon's stroke with the app's theme.
function onLight(ink: Ink): string {
  return `@media (prefers-color-scheme:light){svg{stroke:${ink.onLight}}}`
}

// How far an icon may move past its own edge without being cut, in pixels on every side.
const MOVE_ROOM = 2

// The width and height an icon of `size` takes once drawn with room to move.
export function liveSize(size: number): number {
  return size + 2 * MOVE_ROOM
}

// An icon-only button's icon: white on the dark theme, dark on the light one, and moving when given a move. A person
// who asked their system for less motion gets it still.
export function liveSvg(paths: string, size: number, options: { move?: string; opacity?: number } = {}): string {
  const box = liveSize(size)
  const room = (MOVE_ROOM * 24) / size
  const faded = options.opacity === undefined ? '' : ` opacity="${options.opacity}"`
  const move = options.move
    ? `g{transform-origin:12px 12px}${options.move}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}" viewBox="${-room} ${-room} ${24 + 2 * room} ${24 + 2 * room}" fill="none" stroke="${INK.onDark}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${faded}><style>${onLight(INK)}${move}</style><g>${paths}</g></svg>`
}

// Discarding an untracked file deletes it, so it shows a bin and says so (FR-CHG-2, FR-DIFF-3).
export function discardFace(code: string): { icon: ButtonIcon; word: string } {
  return code === 'U' ? { icon: 'trash2', word: 'Delete' } : { icon: 'undo2', word: 'Discard' }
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

// The height a floating menu takes, in lines, less what it reaches up (`top`): the Box it is drawn in keeps that much, for
// the reason `branchListRoom` gives. Its edges, then a row a command and a rule between two groups, as high as a row with
// the gaps beside it.
export function menuRoom(kit: Kit, groups: readonly (readonly unknown[])[] | null, top = 0): number | undefined {
  if (!kit.isDesktop || !groups) return undefined

  return top + 0.8 + (groups.flat().length + groups.length - 1) * ROW_HEIGHT
}

// The branch list's width on a desktop, in cells: the pane's, but no wider than a long branch name needs.
export function branchListWidth(columns: number): number {
  return Math.max(24, Math.min(Math.floor(columns), 52))
}

// On a desktop the branch list floats over what is under its button; one in a form is a part of the form.
export function isListFloating(kit: Kit, place: OpenBranchList['place']): boolean {
  return kit.isDesktop && place !== 'form'
}

// The height a tab keeps while its branch list floats over it, in lines. The app cuts a pane where its flow ends, and a
// floating list is not in the flow, so without it a short tab would hide the list's end. As many rows as the list can
// hold, not as many as match, so the tab's height keeps still while the person types.
export function branchListRoom(kit: Kit, place: OpenBranchList['place'], open: OpenBranchList | null, count: number): number | undefined {
  if (open?.place !== place || !isListFloating(kit, place)) return undefined

  // Its edges, the search field and Show more, with the gaps between them.
  const frame = 4.4

  return LIST_TOP + frame + Math.min(count, open.rows) * ROW_HEIGHT
}
