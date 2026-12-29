# Icons

Every icon in the pane comes from **Lucide** (https://lucide.dev/icons/), version 1.96.0. No other pack, no hand-drawn shapes, no emoji. Built in 0.9.0 (NFR-15). Seen in the desktop app, dark theme, on 23 December 2026; what is left to check is below (OPEN-30).

## Rules

**Source**

- A mod cannot import an npm package: the engine refuses it ("a hooks module imports its own files by relative path and "claude-code", nothing else"). Copy the shapes into `ICON` in `hooks/constants.ts` instead. Users then get them with the plugin and install nothing.
- To add one: open `https://unpkg.com/lucide-static@1.96.0/icons/<name>.svg` and copy only what is inside `<svg>`. `svg()` in `hooks/helpers/view.ts` adds the outer tag, with the size and colour.
- The key is Lucide's own name in camelCase (`git-branch` is `ICON.gitBranch`), so any icon can be looked up on lucide.dev. Never edit the shapes.
- Add the icon to the table below in the same change. Remove an icon nothing draws.
- Licence: Lucide is ISC, and the icons it took from Feather (the arrows, chevrons, `check`, `minus`, `plus`, `trash-2`, `x` and others) are MIT. Both notices ship in `THIRD_PARTY_NOTICES.md` at the repository root, copied from `https://unpkg.com/lucide-static@1.96.0/LICENSE`.

**Drawing**

- An icon on its own is `Icon` (`hooks/ui/common.tsx`), wherever `kit.Svg` exists, with its glyph as the fallback. At the start of a line of text it is `LeadIcon`, which takes the glyph as its child.
- An icon in a Button is always `IconButton` (`common.tsx`); never build one by hand. A call gives the icon's name (`icon="plus"`), then `text` for the word beside it or `name` for what a screen reader says when there is no word ("Refresh", "Stage all"). Refresh and Back are ready-made: `RefreshButton`, `BackButton`. The one exception is `PickerButton`, a button that opens a branch list: it looks like the app's own Select, with its caret after the words.
- Each button icon's glyph and motion are written once, in `BUTTON_ICON` (`hooks/constants.ts`). Pass `glyph` only where one icon stands for two glyphs (Next, `›`). Where no glyph says what the icon does, it is `null`, and the terminal and VS Code draw the button's `name` (View file, Copy path).
- The terminal and VS Code draw the glyph, then the word, because VS Code draws a Button's label alone and the terminal draws no `Svg`.
- **With no word**, a desktop draws the icon alone: no ground, 16 px (14 px in a file's or folder's row), moving while the pointer is on it. The icon lies under an empty Button, because a Button can neither swap nor move what it holds.
- **With a word**, a desktop draws a grey button. It pads a grey Button that holds a card by 12 px on every side, so `IconButton` asks for a `plain` card and draws the native button's 28 px ground itself (`BUTTON`). Never put a card in a grey Button directly.
- **On a main button** (`isPrimary`: Sync and Publish), the same, drawn as the native primary button (`PRIMARY`). `counts` adds more icons, each with its number (Sync's ↓3 ↑2). A main button with no icon, such as Commit, stays the app's own Button.
- Motion: small, starting and ending at rest, and repeating while the pointer stays. A motion that ran once would show on the first hover only, since the app shows equal SVGs as one image and never replays it. It rests when the system asks for less motion, and a dimmed button doesn't move. Don't turn `+` or `✕`: halfway round, each reads as the other.
- The `Svg` always takes a non-empty `alt` (OPEN-1).
- Keep every Button's `key`: the tests and the requirements name them.
- Sizes: 14 px in a Button or a row (the default), 16 px for the branch and the clean tree's tick. Stroke width stays 2.

**Colour**

- An icon-only button's icon is the app's text colour: `#F0F0F0` on the dark theme, `#191919` on the light one (`INK`). A mod cannot read the theme, but an SVG drawn as an image follows it through `@media (prefers-color-scheme: light)` in its own `<style>` (`liveSvg`).
- Every other icon has a fixed tone from `TONE` that reads on both: `muted` by default, `green` for a success and `blue` for incoming commits.
- `dimColor` does not dim an image. `IconButton` fades a dimmed button's icon to 0.45 (`DIM_OPACITY`), as the boards draw it.
- A main button's fill is light on the dark theme and dark on the light one, so its icon is `INK` the other way round (`PRIMARY.ink`).

## Icons

| Lucide icon | Means | Glyph elsewhere | Where |
|---|---|---|---|
| [`git-branch`](https://lucide.dev/icons/git-branch) | Branch | ⎇ | Branch picker |
| [`check`](https://lucide.dev/icons/check) | Done, passed | ✓ | "Working tree clean"; the status line's result; the branch checked out or picked in a branch list; a hook's "Passed"; Copy path once it has copied (Copied elsewhere) |
| [`folder`](https://lucide.dev/icons/folder) | Folder | none | Folder rows in the tree view and on Harness |
| [`rotate-cw`](https://lucide.dev/icons/rotate-cw) | Read again | ↻ | Refresh on every tab |
| [`refresh-cw`](https://lucide.dev/icons/refresh-cw) | Sync with the remote | ↻ | Sync |
| [`arrow-down-to-line`](https://lucide.dev/icons/arrow-down-to-line) | Fetch | ⤓ | Fetch, with its word and alone beside Sync |
| [`arrow-down`](https://lucide.dev/icons/arrow-down) | From the remote | ↓ | Pull; INCOMING rows (blue); Sync's behind count |
| [`arrow-up`](https://lucide.dev/icons/arrow-up) | To the remote | ↑ | Push; OUTGOING rows; Sync's ahead count |
| [`cloud-upload`](https://lucide.dev/icons/cloud-upload) | Publish the branch | ↑ | Publish |
| [`ellipsis`](https://lucide.dev/icons/ellipsis) | More actions | ⋯ | Top bar menu; the menu beside Sync |
| [`sparkles`](https://lucide.dev/icons/sparkles) | Written by Claude | ✦ | Generate; Resolve all conflicts |
| [`plus`](https://lucide.dev/icons/plus) | Stage | + | File row, folder row, Stage all, the diff view's Stage |
| [`minus`](https://lucide.dev/icons/minus) | Unstage | − | File row, folder row, Unstage all, the diff view's Unstage |
| [`undo-2`](https://lucide.dev/icons/undo-2) | Discard changes; abort an operation; undo | ↺ | File row, Discard all, the diff view's Discard, Abort (FR-OP-2), the Conflicts tab's Undo (FR-RES-11) |
| [`trash-2`](https://lucide.dev/icons/trash-2) | Delete the file | ↺ | An untracked file's row and the diff view's Delete, since both delete it |
| [`chevron-down`](https://lucide.dev/icons/chevron-down) | Open, or opens a menu | ▾ | Commit menu; the buttons that open a branch list (the branch, a `⋯` form's, the Graph's scope); an open folder; a hook's open output |
| [`chevron-right`](https://lucide.dev/icons/chevron-right) | Closed; next | ▸ and › | Closed section headings on every tab; a closed folder; a hook's closed output; the diff views' Next (Source Control, Checkpoints, Conflicts, Pull requests) |
| [`chevron-left`](https://lucide.dev/icons/chevron-left) | Previous | ‹ | The diff views' Previous (Source Control, Checkpoints, Conflicts, Pull requests) |
| [`arrow-left`](https://lucide.dev/icons/arrow-left) | Back | ‹ | Back in the diff views, in View file, in an open checkpoint, in an open pull request and in the `⋯` menu's Branches list |
| [`x`](https://lucide.dev/icons/x) | Dismiss | ✕ | The status line |
| [`file-text`](https://lucide.dev/icons/file-text) | Read the file | View file | Harness: beside an open item's path |
| [`copy`](https://lucide.dev/icons/copy) | Copy | Copy path | Harness: beside an open item's path |

## What stays text

| Glyph | Why |
|---|---|
| `●` before a state line | It takes the theme's own green, amber or blue, which an image cannot. |
| Graph lanes (`● ○ │ ─ ╭ ╮` and the rest) | They join only as characters in fixed cells (FR-GR-4). |
| `⇄` in a ref label | It sits inside a label that is coloured, measured and cut as text (FR-GR-5). |
| `M A D R U !` | Git's own status letters. |
| `+12 −4` line counts | Numbers with a sign, not actions. |
| `↵` beside the message box and the branch search | The engine takes text only there (OPEN-12). |
| `↵` on a row of the branch list | It names the key that picks that row, and matches the one beside the field. |
| Tabs | Decided on 23 December 2026, when there were four: words alone. Few of them have an icon people know, and icons would take over 90 px more, so the tabs would wrap in more panes. |
| **Open in browser** on a pull request | It is the engine's `Link`, which takes text only. |
| Menu commands, Commit, Amend, Apply, Pop, Drop, Check out, Copy and other worded buttons | The words say it, and the boards draw them without icons. |

Messages, the README and `docs/configuration.md` name a button by its word (Refresh, Generate), not by its glyph.

## To check in the desktop app

1. The icon-only buttons: that a press always lands. Their look and their motion on hover were seen on desktop on 23 December 2026, and so were Sync and Publish.
2. The light theme: `INK`, `PRIMARY`, `muted`, and `BUTTON.ground` against a native grey button.
