# Source Control mod

A Claude Code function-hooks plugin that adds a VS Code-style Source Control pane and a Git Graph pane. `hooks/register.tsx` only wires the hooks; state lives in `hooks/store.ts`, git operations in `hooks/actions/`, pure helpers in `hooks/helpers/` and the panes in `hooks/ui/` (see the file table in the requirements, section 3.1).

## Design

The visual reference for the Source Control tab is the **Source Control Panel Redesign** canvas: https://claude.ai/artifact/GH9Fptjpu6J51ewirXickC (dark, 360 px boards: before, clean working tree, changes to commit, ahead/behind remote). Read it with the claude-artifacts tools (`list_files`, then `read_file` on `project/*.dc.html`) before changing layout, order or copy. Its second row, "Git hooks tab", holds the six Git hooks boards (the Git hooks tab's states, and Source Control with a commit stopped by a hook); its third, "Harness tab", the five Harness boards; its fourth, "Pull requests tab", the nine Pull requests boards; its fifth, "Unfinished operations", the four boards for a stopped merge, cherry-pick or rebase and its Abort; its sixth, "Checkpoints tab", the ten Checkpoints boards; its seventh, "Conflicts tab", the eight boards for resolving conflicts with Claude. All of them are built. It supersedes the older **sc-pane redesign** canvas (https://claude.ai/artifact/NGyYR37bSy2xFhF7e7NBvY) for the Source Control tab; that canvas still holds the only Graph board.

What the engine can and cannot draw, for designers, is kept in the **Claude Code plugin UI (sc-pane)** design system (https://claude.ai/artifact/DYY3BVaUYnLJHNN3YGMWcu), linked to the canvas, and in the doc **Source Control pane: engine limits for the design** (https://claude.ai/artifact/SVMyQ7Cx4CgVSvLRiKNFhF). Update both when the plugin learns to draw something new or a limit turns out wrong. Engine docs: https://code.claude.com/docs/en/plugins/mods/interface (elements per app) and https://code.claude.com/docs/en/plugins/mods/reference (limits); element props are only in the generated `.claude-plugin/types/claude-code/index.d.ts`.

## Icons

Icons come from **Lucide** only (https://lucide.dev/icons/), copied into `ICON` in `hooks/constants.ts`: the engine refuses npm imports, so never add an icon package as a dependency. Read `.claude/ICONS.md` before adding, changing or removing an icon. It holds the rules (source, licence, colour, what each app draws), the list of icons with the glyph each one has on the terminal, and the glyphs that stay text. Keep that list in step with the code.

## Requirements

The requirements and current-state spec is `.claude/REQUIREMENTS.md` (imported below). Read it before changing behaviour; it holds the business rules (BR-*), functional requirements (FR-*), engine constraints (NFR-*), test list and open items (OPEN-*).

@REQUIREMENTS.md

Working rules:

- Treat the BR-* and NFR-* rules as hard constraints. NFR-1 (Select option limit) and NFR-2 (control characters) each blank the whole pane if broken.
- Reference requirement IDs in commit messages and test names.
- When behaviour changes, update `.claude/REQUIREMENTS.md` in the same change: the affected FR rows, the test list in section 7, and section 8 when an open item is resolved or a new one appears. Bump the version and date at the top.
- Where the spec and the code disagree, the code is authoritative; fix the spec.

## Verify

Run types, `plugin validate` and `plugin test` as described in section 7 of the requirements before calling a change done.
