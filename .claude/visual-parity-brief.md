# Visual parity brief: the pane against the canvas, all four tabs

Written 23 December 2026 for the agent who will make the changes. Nothing in the project was changed to produce it; this file is the only addition and is not committed.

Goal: the four tabs (Source Control, Graph, Git hooks, Harness) look like one app and like the boards of the **Source Control Panel Redesign** canvas (https://claude.ai/artifact/GH9Fptjpu6J51ewirXickC), as far as the engine can draw them.

Read `.claude/CLAUDE.md` and `.claude/REQUIREMENTS.md` first. BR-* and NFR-* are hard constraints. Every change here is desktop drawing; keep the terminal's output as it is unless a step says otherwise (branch on `kit.isDesktop`, as the code already does).

## 1. Evidence and its limits

- **Measured**: two screenshots of the Harness tab in the desktop app beside the Harness overview board, read pixel by pixel.
- **Read**: all UI code under `hooks/ui/`, every board's source on the canvas (`project/*.dc.html`), its tokens (`project/ds/sc-pane-ui/tokens.json`), the Graph board of the older canvas, the engine-limits doc, the engine's types (`.claude-plugin/types/claude-code/index.d.ts`) and its two docs pages.
- **Not seen live**: Source Control, Graph and Git hooks. Their findings come from code against boards, plus the shared components measured on Harness. Screenshot each of them before and after.
- **The engine's docs and types give no desktop pixel values.** Every desktop size below is measured from the screenshots. Values marked *estimate* are derived, not read.

Two things inflate the difference in the screenshots and are not defects:

- The canvas was zoomed to 133.6 % (the 360 px board is 481 px wide). The app looks zoomed to about 110 % (*estimate*: its grey button measures 31 px high, the board draws it 28). So the board's text is drawn about a quarter larger than the pane's. At equal zoom the body text is the same size within 1 px.
- The board is 360 px wide and the pane was about 720 px wide, so each row's name and its source label sit 450 px apart in the pane.

Compare at 100 % zoom on both sides, with the pane dragged to about 360 px.

### Measured, Harness tab (screenshot pixels)

Board values are CSS px from the board's source. To compare a pane value with them, divide it by about 1.1.

| What | Pane | Board |
|---|---|---|
| Selected tab's ground | 68 × 22, square corners, hugs the text | 66 × 28, radius 6, padding 4 × 8 |
| Selected tab's label | semibold | medium (500), as every tab |
| Inactive tab's label | regular | medium (500) |
| Tab labels against ↻ | label centre 5 px above the button's centre | same centre (both 28 high) |
| ↻ button | 38 × 31, fill `#3A3A3A`, radius about 8 | 30 × 28, fill `#2A2A2A`, radius 6 |
| Top bar to state line (ground bottom to text top) | 43 | about 19 |
| State line, line to line | 27.5 | 22 (18 line + 4 gap) |
| State line to first heading (text to text) | 40 | about 25 |
| Closed headings, one to the next | 39.5 | 28 (16 line + 12 gap) |
| Heading's left edge | 7 right of the content edge | on the content edge |
| Heading label | body size, regular weight | 11 px, semibold, +0.06em tracking |
| Heading label to pill | 21 | 8 |
| Count pill | 15 × 19 (one digit), square, number `#F0F0F0`, regular | 18 × 16, radius 8, number dim, semibold |
| List row, one to the next | 22 | 28 |
| Row text's left edge | on the content edge | 4 in from it |
| Tokens (mono) | body size, baseline 1 px above its label, column 18 to 36 wide | 11 px, same baseline, fixed 32 wide, right aligned |
| Source label's right edge | moves 19 px between rows ("70" against "0.3k") | fixed |
| "Not loaded" | at the pane's right edge | at the source column's edge, tokens column left empty |
| ● in the state line | 11.5 wide | about 9 |
| Text / dim / amber / ground | `#F0F0F0` / `#9B9B9B` / `#E59326` / `#181818` | `#E8E9EB` / `#A0A4AB` / `#E3A857` / `#151618` |

Text cap heights in the pane: body 11, footnote 10, caption 10, mono at body 11. The board steps 13 / 12 / 11 px. So the engine's size steps sit closer together than the board's.

## 2. What the plugin cannot change

Do not spend time on these. Each needs a change on the canvas, the design system (https://claude.ai/artifact/DYY3BVaUYnLJHNN3YGMWcu) and the limits doc (https://claude.ai/artifact/SVMyQ7Cx4CgVSvLRiKNFhF) instead, so the boards show what ships.

| Board draws | Engine | Board change |
|---|---|---|
| `system-ui` (SF Pro on a Mac) and `ui-monospace` | `Text` takes `size`, `weight`, `mono`, `tabular`; the face is the app's | Note that the face is the app's; the "smoother" look is partly this and partly the 133 % zoom |
| Sizes 13 / 12 / 11 px with set line heights | Five named steps, no line height | Record the measured steps once calibrated (step 0) |
| Heading tracking `0.06em` | No letter-spacing on an element (only in `$.theme.set` message styles) | Drop the tracking |
| Buttons 28 high at radius 6, fill `#2A2A2A`; small 24 px buttons (✦ Generate, −, ↺, +, ✕, Details) | One native size and look; measured 31 high at about 110 %, fill `#3A3A3A`, radius about 8 | One button size; update `button-plain` to the measured fill |
| Fixed hex text, dim, amber, ground | Theme keys (NFR-5); measured values above | Update the stand-in tokens to the measured values |
| `align-items: baseline` on name, label and mono figure | `alignItems` has no `baseline` | Keep; section 3, S6 gets the pane close |
| Rounded fills: tab 6, pill 8, row 6, chip 4 | No radius prop on `Box` or `Text` | Depends on step 0; if nothing rounds, draw them square on the boards |

## 3. Shared fixes

These cause most of what is visible, on every tab. Do them first, in `hooks/ui/common.tsx` and `hooks/constants.ts`, so the tabs cannot drift apart again.

### Step 0. Calibrate on the desktop before changing layout

Draw one throwaway tree in the pane (a scratch branch; do not ship it), screenshot it at 100 % zoom and read the pixels. It settles what the rest of this brief can only estimate.

1. **Spacing steps**: two one-line `Text`s in a column `Box` at `gap` `xs`, `sm`, `md`, `lg`, `xl`, and at `gap={1}`. Same across, for `paddingX`. *Estimate* from the Harness screenshot: areas at `lg` end up 28 to 30 px apart at about 110 % zoom, against the board's 16.
2. **Text steps**: one line each of `caption`, `footnote`, `body`, `heading`, with and without `mono`. Read font size and line height.
3. **Button boxes**: a default Button, a `plain` label Button, a `plain` card Button (`<Button plain><Box><Text>x</Text></Box></Button>`). Read height and side padding. *Estimate*: a plain label Button is one text line high with about 7 px side padding; a plain card has none (the Harness rows confirm the card).
4. **Rounded fills**, three candidates beside each other:
   - `<Box borderStyle="round" borderColor={TINT.neutral} backgroundColor={TINT.neutral} paddingX="xs">`: does the fill follow the border's corners, does the border double the tint into a visible ring, what radius.
   - An `Svg` pill: `<rect rx="8">` in `#8A8A8A33` with the number as `<text>`, `width` and `height` set in CSS px, `alt` the number. Check that an `Svg` draws at all (OPEN-1), how it sits on the row's centre line, and the number's face against the app's.
   - For the selected tab only: the app's own grey Button (not `plain`). Native radius, but its fill measured `#3A3A3A`, stronger than the tint's `#2C2C2C`.
5. **Hover inside a card**: a keyed `Box` with `hover={{ backgroundColor }}` around a card Button, as `FileRow` has.

Write what you find into the limits doc and the design system, and into REQUIREMENTS section 8 (OPEN-1, OPEN-2, OPEN-11, OPEN-14, OPEN-22, OPEN-25 each name one of these checks). If no candidate rounds a fill, keep the fills square, say so in both documents and ask the designer to square the boards. Do not fake corners with glyphs.

### S1. Tabs (`common.tsx:31`, `Tab`)

Now: the current tab is a `Text` with a background and a space each side; the others are plain label Buttons. Hence the 22 px square ground against 28 px, the heavier label, the 5 px drop against ↻ and the uneven gap before the current tab (17 px against 24).

Change, desktop only:

- Draw all four tabs with one inner box: `<Box paddingX="sm" paddingY="xs"><Text weight="medium" dimColor={!isCurrent}>{label}</Text></Box>`. The current tab is that box with `backgroundColor={TINT.neutral}`; the others are that box inside `<Button key="tab-…" plain>` (a card, so the app adds no padding of its own), inside a keyed `Box` with `hover={{ backgroundColor: TINT.hover }}`.
- Drop the padded-space string.
- Target: every tab 28 px high (at 100 %), 4 px apart (`gap="xs"`, already set), labels on ↻'s centre line, medium weight.
- Corners follow step 0.

Keep each Button's `key` (`tab-changes`, `tab-graph`, `tab-hooks`, `tab-harness`): tests and FR-PANE-2 name them.

### S2. Section heading (`sourceControl/SectionHeader.tsx`, used by every tab)

Now: the title is a plain label Button, so the app draws it at body size, regular weight, with its own side padding. That gives the 7 px indent, the 39.5 px step between closed headings and the 21 px gap to the pill. Two other headings are drawn another way (`Text size="caption" weight="semibold" dimColor`: COMMIT MESSAGE at `CommitSection.tsx:54`, CHANGES on a clean tree at `Changes.tsx:227`), so the word CHANGES changes size, weight and indent when the tree becomes clean.

Change:

- Move `SectionHeader` to `common.tsx` and add a `Caption` component (`Text size="caption" weight="semibold" dimColor`, upper case). Every heading in the pane uses `Caption`.
- On desktop the toggle is a card: `<Button key={`toggle:${id}`} label={…} plain><Box flexDirection="row" gap="sm" alignItems="center"><Caption>…</Caption><CountPill/></Box></Button>`. The pill moves inside the press target, as the board has it. Keep the `label` prop as it is today (`▸ SKILLS` closed, `SKILLS` open): `tests/sc-pane.test.ts:678`, `:2107` and `:2108` read it.
- Section actions (−, ↺, +) stay at the right of the row.
- Target: heading on the content edge, 8 px to the pill, closed headings about 28 px apart.

### S3. Count pill and chips (`common.tsx:222`, `CountPill`)

Now: `Text` with a background and a space each side; the number at full strength and regular weight.

Change: `<Box paddingX="xs" backgroundColor={TINT.neutral}><Text size="caption" weight="semibold" dimColor tabular>{count}</Text></Box>`. Corners follow step 0. Make it one `Chip` component and use it for the three hand-padded fills: the count pill, the Graph's HEAD ref label (`GraphRow.tsx:45`) and the hash chip (`CommitPanel.tsx:51`).

### S4. One spacing scale (`constants.ts`)

Board, every tab: 16 between areas, 12 between sections and between hook items, 8 from a heading to its rows and inside an area, 4 between small things, 2 between the two lines of a row.

Now: the outer gap is `lg` on Source Control (`SourceControlPane.tsx:384`, `:416`, `:427`), Git hooks (`GitHooksPane.tsx:181`) and Harness (`HarnessPane.tsx:149`, `:543`), `md` on Graph (`GraphPane.tsx:103`), `md` on the three "not a git repository" views and inside `DiffView.tsx:47`. Areas read 1.5 to 2 times further apart than on the board while rows are tighter than the board's, which is the "bad margins" impression.

Change: add `GAP = { area, section, block, tight }` to `constants.ts`, set each to the step nearest 16 / 12 / 8 / 4 as measured in step 0, and use only these names in the four containers and their sub-views. My recommendation before calibration: `area` is `md`, not `lg` (*estimate*: `lg` overshoots 16 by more than `md` undershoots it). Whatever the values, all four tabs take them from the same constant.

After S2 the heading is 16 px high instead of a button, so add `gap={GAP.block}` between a heading and its list where there is none today: `Changes.tsx:42` and `:56`, `CommitList.tsx:25`, `Stashes.tsx:24`. STAGED and CHANGES are separate areas on the board (16 apart); `Changes.tsx:40` has `sm`. Same for INCOMING and OUTGOING (`SourceControlPane.tsx:462`).

### S5. One list row

Board, every list: `min-height: 28px; padding: 0 4px; gap: 8px`, the hover or selected ground covering the whole row.

Now there are five different rows:

| Row | Press target | Left inset | Hover |
|---|---|---|---|
| File (`Changes.tsx:155`) | card | 2 cells (about 16 px) | yes |
| Harness item (`HarnessPane.tsx:221`) | card | none | yes |
| Harness hook, plugin, server, auto-memory file (`:380`, `:435`, `:482`, `:359`) | plain label Button on the name only | the button's 7 px, on the first line only | no |
| Stash, incoming, outgoing (`Stashes.tsx:44`, `CommitList.tsx:29`) | none | 2 cells | no |
| Graph commit (`GraphRow.tsx:21`) | plain label Button on the subject | the button's 7 px | selected tint only |

Change: one `ListRow` in `common.tsx`: a keyed row `Box`, `gap="sm"`, `alignItems="center"`, `paddingX="xs"`, the hover tint on desktop, an optional selected ground; its card's inner `Box` takes `paddingY="xs"`, so the row and its press target are 28 px high. Use it for every row above except Graph commits (R2).

In the two-line rows whose name is a label Button (Harness hooks, plugins, servers), the first line is indented by the button's padding and the second is not, so their left edges are 7 px apart. Put both lines in one card, as the board does (one button around both lines, 2 px between them).

Tree view keeps its per-level indent on top of the 4 px inset. "…and n more" and "None." take the same 4 px inset as the rows above them (`Changes.tsx:105` has 2 cells, `HarnessPane.tsx:198` and `:209` have none).

### S6. Mono text and right-hand columns

Board: mono is always 11 / 16 px, one step under the 12 px label beside it.

Now: `<Text mono>` with no `size` draws at body size. It is larger than the footnote label beside it and sits 1 px off its baseline, in every row of Harness and in every line of a Git hook. Source Control and Graph use `footnote` for mono, so the same kind of text has two sizes across tabs.

Change: every `mono` Text takes `size="caption"`, except the `Code` element and the Graph's lanes. Places:

- `HarnessPane.tsx`: tokens in `Row` (`:256`), the path in `ItemDetails` (`:276`), auto-memory tokens (`:366`), a hook's matcher and command (`:396`, `:404`), `FileView`'s tokens and path (`:559`, `:564`), a server's tools (`:517`, `:521`).
- `GitHooksPane.tsx`: the state line's name (`:225`), a hook's file, commands and rules (`:272`, `:276`, `:282`), the output lines (`:301`), the sc-pane.json example (`:328` to `:332`).
- `BranchSection.tsx:99` (upstream), `Changes.tsx:172` (status letter: `size="caption" weight="semibold" mono` in a `Box width={2}`; the board gives it a 12 px column), `Changes.tsx:204` (`LineCounts`), `CommitList.tsx:36`, `Stashes.tsx:48`, `DiffView.tsx:70`, `CommitPanel.tsx:51` and `:114`.

If step 0 shows `caption` and `footnote` are the same size on desktop, the rule becomes: mono is never larger than the label beside it.

Right-hand figures get a fixed column so the label before them lines up down the list: `<Box width={5} flexShrink={0} justifyContent="flex-end">` around the tokens, `tabular` on the Text. `GraphRow.tsx:63` already does this for the age. Draw the empty column when there is no figure (a skill that is not loaded), so "Not loaded" ends where the other labels end.

### S7. One state line

Board, three tabs: `● words` at 12 / 18 in the state's colour, then a name in mono 11 dim, 4 px apart on one baseline; under it dim 12 / 18 lines, 4 px apart (22 px line to line).

Now three implementations: `SyncLine` (`BranchSection.tsx:88`), Git hooks' `StateLine` (`GitHooksPane.tsx:213`), Harness's `StateLine` (`HarnessPane.tsx:171`). They differ: the Git hooks name is body-size mono beside a footnote lead with `alignItems="flex-start"`; Harness lines measure 27.5 px apart.

Change: one `StateLine` in `common.tsx` taking the lead and its tone, an optional mono name, dim lines and amber lines. `alignItems="center"`, mono at `caption`. Between the lines use the gap that lands nearest 22 px line to line (step 0; *estimate*: no gap, since a footnote line already measures about 23 px).

The ● is 11.5 px wide, larger than the capitals beside it. Low priority. If step 0 shows `Svg` draws, an 8 px `Svg` dot in the tone's colour is the fix; make it in the shared component so the three tabs match (`helpers/harness.ts:541`, `GitHooksPane.tsx:51` to `:82`, `BranchSection.tsx:95` hold the glyph today).

### S8. Cards

| Card | Board | Now | Change |
|---|---|---|---|
| Question (`common.tsx:93`) | padding 12 all round, gap 8 | `paddingX={1}`, no vertical padding | `padding` at the 12 px step |
| Hook output (`GitHooksPane.tsx:299`) | padding 8 all round | `paddingX={1}` only | `padding` at the 8 px step |
| sc-pane.json example (`GitHooksPane.tsx:327`) | padding 8 × 12 | `paddingX={1}` only | 8 down, 12 across |
| Open Harness item (`HarnessPane.tsx:239`, `:273`) | inner padding 0 × 8, 6 between lines, 8 under | `paddingX={1}`, `xs`, `paddingBottom="xs"` | `paddingBottom` at the 8 px step |

### S9. Disclosure toggles

Four things open and close and each is drawn its own way: section headings (S2), a tree folder's ▸/▾ (`Changes.tsx:124`), "▸ Output of the last run" (`GitHooksPane.tsx:292`, a plain label Button, so 7 px right of the hook's other lines; the board draws it on their edge at 12 / 18, medium, dim), and the auto-memory row. Make one `Disclosure` card (glyph plus a `Text` in the wanted style) and use it for all but the section heading, which is S2.

### S10. Empty states

Five wordings and layouts today: `CleanTree` (`Changes.tsx:227`: semibold body, centred, `paddingY={2}`), `EmptyHooks` (`GitHooksPane.tsx:312`: semibold body, centred, `paddingY={1}`), Harness "None." (footnote, dim, left), Graph "No commits yet." (body, dim, left), "This folder is not a git repository." (body, dim, left). The board has one centred pattern: a title at 14 / 20 semibold (`size="heading"`), a 12 / 18 dim line under it 4 px away, 24 px above and below.

Change: one `EmptyState` (title at `heading` semibold, dim footnote lines, the 24 px step above and below) for the clean tree, no hooks, no commits and not a repository. "None." inside an open section stays a single dim footnote line, inset as S5.

## 4. Per tab, after the shared fixes

### Harness

- **H1** Rows: S5 and S6. Checks: names 4 px in, 28 px apart, source labels ending on one vertical line, tokens right aligned in their column.
- **H2** CLAUDE CODE HOOKS, PLUGINS, MCP SERVERS: one card per item holding both lines (S5). Hooks on the board: event at medium weight, matcher mono dim, source at the right; command mono under it, 2 px away; items 4 px apart.
- **H3** Open item: actions are the app's grey buttons, 8 px apart, as on the board; nothing else to change beyond S6 and S8.
- **H4** View file (`:538`): outer gap from `GAP.area`; the title row uses the same tokens column as the list.
- **H5** Not visual, for the owner: the state line read "422.9k tokens". `harnessSummary` (`helpers/harness.ts:509`) adds every MCP server's token estimate to the loaded items'. With 29 servers that reads as if it were all in context. I did not check whether deferred tools are counted; worth a look.

### Source Control

- **C1** Headings: S2. STAGED, CHANGES, INCOMING, OUTGOING, STASHES, COMMIT MESSAGE and the clean tree's CHANGES become one style.
- **C2** Spacing: S4 (areas, heading to list).
- **C3** File rows: S5 (4 px inset in place of 2 cells) and S6 (status letter, line counts).
- **C4** Remote buttons (`BranchSection.tsx:110`): the board wraps them (`flex-wrap`); add `flexWrap="wrap"` so Fetch, Pull, Push do not overflow a narrow pane.
- **C5** Clean tree: S10. Compact form (ahead or behind): the tick row takes the 4 px row inset.
- **C6** Stash and commit rows: S5. Their second line's mono part: S6.
- **C7** Diff view: no board (OPEN-24). Give it the shared shell: `GAP.area`, the file row as `ListRow`, mono at `caption`.
- **C8** Board and spec disagree; the code follows the spec, leave it and tell the designer: the message box is 6 rows (FR-MSG-1), the board draws 3; ✦ Generate and the section actions are 24 px buttons on the board (section 2).

### Git hooks

- **G1** State line: S7.
- **G2** Hook item (`:249`): every mono line to `caption` (S6). This is the tab's biggest visible change: three to five body-size mono lines per hook make it heavier than the board. Board spacing inside an item: 2 px between lines, the command 2 px further from the file.
- **G3** Output toggle and box: S9 and S8.
- **G4** No hooks found: S10; example card S8.
- **G5** Board and spec disagree, leave the code: FR-HOOK-7 indents lint-staged's rules; the board draws them on the same edge as the command.

### Graph

The current canvas has no Graph board. The older board is in another visual language (420 px frame, `#1b1b1b`, divider lines, two tabs, outlined pills). Rule: the Graph tab takes everything in section 3 and keeps only its row anatomy (lanes, ref labels, subject, age; the open commit under its row). Ask the designer for a Graph board in the current language; the limits doc already lists it among the changes to make on the boards.

- **R1** Outer gap from `GAP.area`, status line and scope row as now.
- **R2** Commit row: the subject is a plain label Button. Make it a card **with no vertical padding**: `<Button plain key><Box><Text wrap="truncate-end">…</Text></Box></Button>`. Graph rows are exempt from the 28 px row height, because the lane glyphs only join when each row is exactly one text line high (OPEN-2). A card is one line high; the label Button may not be (step 0, item 3), which would be the cause of gaps in the lanes if you see any.
- **R3** HEAD ref label and hash chip: the shared `Chip` (S3).
- **R4** Open commit's actions (`CommitPanel.tsx:65`): four buttons in one row; add `flexWrap="wrap"` to that line, as the old board has, or they overflow at 360 px.
- **R5** Confirmation (`CommitPanel.tsx:164`): amber text with buttons, where the other three tabs use the amber-bordered `ConfirmCard` with the question in the text colour. For one app, use `ConfirmCard` inside the panel line. FR-GR-9 words the amber text, so this changes the spec; confirm with the owner before doing it.

## 5. The rule that keeps the tabs alike

After this work a tab's file draws only layout and data. Anything with a look comes from `common.tsx`: `TopBar`, `Caption`, `SectionHeader`, `Chip` / `CountPill`, `StateLine`, `Toast`, `ConfirmCard`, `MenuCard`, `ListRow`, `Disclosure`, `EmptyState`, and spacing from `GAP`. No tab calls `Text` with a `backgroundColor`, pads with space characters, or uses a plain label Button where text has to line up with other text.

## 6. Spec, tests, documents

- `.claude/REQUIREMENTS.md`: FR-PANE-2 (how tabs are drawn), FR-CHG-1 and FR-CHG-5, FR-HOOK-7, FR-HARN-4 to 6, FR-GR-9 if R5 goes ahead, NFR-3 (cards now carry headings and tabs), the file table in 3.1, the OPEN items step 0 settles, a new OPEN item for fill corners. Bump the version and date.
- Tests: keep Button keys and the heading's `label`. `tests/sc-pane.test.ts:473` reads a `backgroundColor`; search the file for `label`, `text` and `backgroundColor` assertions on anything you restructure. Reference the FR ids in new test names.
- Validator: components stay top-level functions, no `$` in props (NFR-9); keys unique in a tree (NFR-4); a card holds `Box`, `Text`, `Svg` only: no Button, no hover `display`, no absolute position (NFR-3).
- Run `npm run typecheck`, `npm run validate`, `npm test`.
- Update the design system and the limits doc with what step 0 found, as `.claude/CLAUDE.md` requires.

## 7. Done when

Screenshots of each tab at 100 % zoom in a 360 px pane, beside its board at 100 %:

1. The top bar is identical on the four tabs: tabs one height, labels on ↻'s centre line, the current tab's ground padded like a button.
2. The state line, every heading and every dim line start on one vertical line; row text starts 4 px right of it; nothing else has its own indent.
3. Headings are one style everywhere, the pill 8 px after the label, its number dim.
4. Closed headings about 28 px apart, list rows 28 px, state-line lines about 22 px (each within 2 px).
5. Areas are the same distance apart on all four tabs.
6. Mono text is never larger than the label beside it; right-hand figures are right aligned in one column.
7. In Graph the lanes join from row to row with no gaps.
8. The terminal draws as before.
