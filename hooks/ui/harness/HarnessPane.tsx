// The Harness tab's container (FR-HARN-*): reads the store, binds handlers to `$`, and draws what the session
// loaded by kind, as the Harness boards draw it: the state line, closed sections that open on a press, a row that
// opens under itself, and View file in place of the lists. Components below it get data and handlers only.
import type { EngineInterface } from 'claude-code'

import type { HarnessFile, HarnessHook, HarnessItem, HarnessKind, HarnessPlugin, HarnessServer } from '../../../types'
import { showCheckpointsTab } from '../../actions/checkpoints'
import { refreshGitHooks } from '../../actions/gitHooks'
import { refreshGraph } from '../../actions/graph'
import {
  closeHarnessFile,
  copyHarnessPath,
  copySkill,
  linkSkill,
  refreshHarness,
  refreshHarnessAll,
  toggleHarnessItem,
  viewHarnessFile,
} from '../../actions/harness'
import { showPullsTab } from '../../actions/pullRequests'
import { GAP, HARNESS_SECTIONS, LIST_LIMIT, PLUGIN_HOOKS_NOTE, PLUGIN_PATH_UNKNOWN, ROUNDED, TINT } from '../../constants'
import {
  formatTokens,
  harnessSummary,
  HOOK_SOURCE_LABEL,
  PLUGIN_STATE,
  pluginDetail,
  SERVER_STATE,
  serverDetail,
  sourceLabel,
} from '../../helpers/harness'
import { errorText } from '../../helpers/text'
import { listGap, plainOnTerminal, sectionGap, tightGap } from '../../helpers/view'
import { clearNotice, readHarnessView, run, setNotice, setUi } from '../../store'
import type { Kit, OnPress } from '../../types'
import { BackButton, ConfirmCard, IconButton, PressRow, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { SectionHeader } from '../sourceControl/SectionHeader'

type Tone = 'success' | 'warning' | 'dim'

const KIND_OF_SECTION: Partial<Record<(typeof HARNESS_SECTIONS)[number]['id'], HarnessKind>> = {
  'harness-instructions': 'instruction',
  'harness-skills': 'skill',
  'harness-commands': 'command',
  'harness-agents': 'agent',
}

// What an item's row shows on its right: where it comes from, or that it is not loaded.
function labelOf(item: HarnessItem): { text: string; tone: Tone } {
  if (item.isLoaded === false) return { text: item.reason?.startsWith('Loads next session') ? 'Loads next session' : 'Not loaded', tone: 'warning' }

  return { text: sourceLabel(item.source, item.plugin), tone: 'dim' }
}

// What pressing View file or Copy path says when the pane has no path for the item (FR-HARN-7).
function noPathText(item: HarnessItem): string {
  return item.source === 'plugin' ? PLUGIN_PATH_UNKNOWN : "Claude Code doesn't tell the pane where this file is."
}

export type ItemActions = {
  toggle: (item: HarnessItem) => OnPress
  view: (item: HarnessItem) => OnPress
  copy: (item: HarnessItem) => OnPress
  link: (item: HarnessItem) => OnPress
  tell: (text: string) => OnPress
}

export async function drawHarness($: EngineInterface, kit: Kit) {
  const { Box } = kit
  const { busy, notice, ui, harness, file } = await readHarnessView($)

  const act = (label: string, action: () => Promise<void>) => () => {
    void run($, label, action)
  }
  // For actions that only read or move the pane's own state: no busy label, but an error still shows.
  const quietly = (action: () => Promise<unknown>) => () => {
    void action().catch(error => setNotice($, 'error', errorText(error)))
  }
  const showHooks = quietly(async () => {
    await setUi($, { tab: 'hooks' })
    await refreshGitHooks($)
  })
  const tabs: TabActions = {
    showChanges: () => void setUi($, { tab: 'changes' }),
    showCheckpoints: quietly(() => showCheckpointsTab($)),
    showGraph: () => {
      void (async () => {
        await setUi($, { tab: 'graph' })
        await run($, 'Reading history…', () => refreshGraph($))
      })()
    },
    showHooks,
    showHarness: quietly(() => refreshHarness($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="harness" actions={tabs}>
      <RefreshButton kit={kit} id="harness-refresh" onPress={act('Reading the harness…', () => refreshHarnessAll($))} />
    </TopBar>
  )
  const toast = <Toast kit={kit} busy={busy} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />

  if (file) {
    return <FileView kit={kit} topBar={topBar} toast={toast} file={file} onBack={quietly(() => closeHarnessFile($))} />
  }

  const isOpen = (id: string) => ui.collapsed.includes(id)
  const toggle = (id: string): OnPress => () =>
    void setUi($, { collapsed: isOpen(id) ? ui.collapsed.filter(one => one !== id) : [...ui.collapsed, id] })
  const actions: ItemActions = {
    toggle: item => quietly(() => toggleHarnessItem($, item.id)),
    view: item => (item.path ? quietly(() => viewHarnessFile($, item)) : () => void setNotice($, 'error', noPathText(item))),
    copy: item => (item.path ? press => void copyHarnessPath($, item, press.surface).catch(error => setNotice($, 'error', errorText(error))) : () => void setNotice($, 'error', noPathText(item))),
    link: item => act(`Linking ${item.name}…`, () => linkSkill($, item)),
    tell: text => () => void setNotice($, 'error', text),
  }
  const summary = harnessSummary(harness)
  const copyId = ui.confirm?.startsWith('harness-copy:') ? ui.confirm.slice('harness-copy:'.length) : null
  const copyItem = copyId ? harness.items.find(one => one.id === copyId) : undefined

  const sections = HARNESS_SECTIONS.map(section => {
    const kind = KIND_OF_SECTION[section.id]
    const items = kind ? harness.items.filter(one => one.kind === kind) : []
    const count =
      section.id === 'harness-hooks' ? harness.hooks.length : section.id === 'harness-plugins' ? harness.plugins.length : section.id === 'harness-servers' ? harness.servers.length : items.length
    const body = !isOpen(section.id) ? null : section.id === 'harness-hooks' ? (
      <HookList kit={kit} hooks={harness.hooks} openId={harness.open} onToggle={id => quietly(() => toggleHarnessItem($, id))} />
    ) : section.id === 'harness-plugins' ? (
      <PluginList kit={kit} plugins={harness.plugins} items={harness.items} openId={harness.open} onToggle={id => quietly(() => toggleHarnessItem($, id))} />
    ) : section.id === 'harness-servers' ? (
      <ServerList kit={kit} servers={harness.servers} openId={harness.open} onToggle={id => quietly(() => toggleHarnessItem($, id))} />
    ) : kind === 'instruction' ? (
      <InstructionList kit={kit} items={items} openId={harness.open} copiedId={harness.copied} actions={actions} onToggle={id => quietly(() => toggleHarnessItem($, id))} />
    ) : (
      <ItemList kit={kit} items={items} openId={harness.open} copiedId={harness.copied} actions={actions} />
    )

    return (
      <Box key={`harness-group:${section.id}`} flexDirection="column" gap={listGap(kit)}>
        <SectionHeader kit={kit} id={section.id} title={section.title} count={count} isOpen={isOpen(section.id)} onToggle={toggle(section.id)} />
        {body}
      </Box>
    )
  })

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {topBar}
      <StateLine kit={kit} summary={summary.summary} note={summary.note} warnings={summary.warnings} problems={harness.problems} />
      {toast}
      {copyItem && (
        <ConfirmCard
          kit={kit}
          text={`Copy ${copyItem.name} into .claude/skills instead? The copy won't follow updates to .agents/skills.`}
          confirmKey="harness-link-copy"
          cancelKey="harness-link-cancel"
          confirmLabel="Copy"
          onConfirm={act(`Copying ${copyItem.name}…`, () => copySkill($, copyItem))}
          onCancel={() => void setUi($, { confirm: null })}
        />
      )}
      <Box flexDirection="column" gap={sectionGap(kit)}>
        {sections}
      </Box>
    </Box>
  )
}

// The lines under the top bar, one block of text: the summary, a note, what needs attention in amber (FR-HARN-3).
function StateLine(props: { kit: Kit; summary: string; note: string | null; warnings: string[]; problems: string[] }) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Text size="footnote" dimColor>
        {props.summary}
      </Text>
      {props.note && (
        <Text size="footnote" dimColor>
          {props.note}
        </Text>
      )}
      {props.warnings.map(warning => (
        <Text size="footnote" color="warning">
          {warning}
        </Text>
      ))}
      {props.problems.map(problem => (
        <Text size="footnote" dimColor>
          {problem}
        </Text>
      ))}
    </Box>
  )
}

function More(props: { kit: Kit; count: number }) {
  const { Text } = props.kit
  if (props.count <= 0) return null

  return (
    <Text size="footnote" dimColor>
      {`…and ${props.count} more`}
    </Text>
  )
}

function Empty(props: { kit: Kit }) {
  const { Text } = props.kit

  return (
    <Text size="footnote" dimColor>
      None.
    </Text>
  )
}

// The width of the tokens column on a desktop, in digit widths: room for "99.9k" in small mono figures. A longer
// figure runs into the gap before it.
const TOKENS_WIDTH = 4.5

// An item's tokens, small. On a desktop they stand in a column of their own at the row's right, so the labels before
// them end in one line whatever the figure, and the column stays, empty, for an item with none. Elsewhere a Box of a
// set width would break a longer figure in two, so the figure stands alone.
function Tokens(props: { kit: Kit; tokens: number | null }) {
  const { Box, Text } = props.kit
  const figure =
    props.tokens === null ? null : (
      <Text size="caption" mono dimColor tabular>
        {formatTokens(props.tokens)}
      </Text>
    )
  if (!props.kit.isDesktop) return figure

  return (
    <Box width={TOKENS_WIDTH} flexShrink={0} justifyContent="flex-end">
      {figure}
    </Box>
  )
}

// What a row says at its right: where the item comes from, its state, or that it is not loaded. It keeps its width, so
// a long name gives way to it and not the other way round.
function RowLabel(props: { kit: Kit; label: { text: string; tone: Tone } }) {
  const { Box, Text } = props.kit

  return (
    <Box flexShrink={0}>
      <Text size="footnote" wrap="truncate-end" {...toneProps(props.label.tone)}>
        {props.label.text}
      </Text>
    </Box>
  )
}

// What a row and its details stand on: open, a translucent blue ground on desktop (FR-HARN-5).
function RowGround(props: { kit: Kit; id: string; isOpen: boolean; children?: JSX.Children }) {
  const { Box } = props.kit
  const { kit, id, isOpen } = props
  const ground = kit.isDesktop && isOpen ? { ...ROUNDED, padding: 0, backgroundColor: TINT.selected } : {}

  return (
    <Box key={`harness-row:${id}`} flexDirection="column" gap="xs" {...ground} paddingBottom={isOpen ? 'xs' : undefined}>
      {props.children}
    </Box>
  )
}

// An item's row, which opens under itself: its name, then its label and tokens (FR-HARN-4).
function Row(props: {
  kit: Kit
  id: string
  name: string
  label: { text: string; tone: Tone }
  tokens: number | null
  isOpen: boolean
  onToggle: OnPress
  children?: JSX.Children
}) {
  const { Box, Text } = props.kit
  const { kit, id, name, label, tokens, isOpen, onToggle } = props

  return (
    <RowGround kit={kit} id={id} isOpen={isOpen}>
      <PressRow
        kit={kit}
        id={`harness-item:${id}`}
        row={`harness-line:${id}`}
        name={name}
        onPress={onToggle}
        aside={[<RowLabel kit={kit} label={label} />, <Tokens kit={kit} tokens={tokens} />]}
      >
        <Box flexShrink={1}>
          <Text wrap="truncate-end">{name}</Text>
        </Box>
      </PressRow>
      {isOpen && props.children}
    </RowGround>
  )
}

// A hook's, a plugin's or a server's row: its name and state, and a second line across the row, cut to fit. Open, that
// line reads in full, with the details under it (FR-HARN-4).
function TwoLineRow(props: {
  kit: Kit
  id: string
  button: string
  name: string
  matcher?: string
  label: { text: string; tone: Tone }
  detail: string
  isDetailMono?: boolean
  isOpen: boolean
  onToggle: OnPress
  children?: JSX.Children
}) {
  const { Box, Text } = props.kit
  const { kit, id, button, name, matcher, label, detail, isDetailMono, isOpen, onToggle } = props
  const look = isDetailMono ? ({ size: 'caption', mono: true } as const) : ({ size: 'footnote', dimColor: true } as const)

  return (
    <RowGround kit={kit} id={id} isOpen={isOpen}>
      <PressRow
        kit={kit}
        id={button}
        row={`harness-line:${id}`}
        name={name}
        // Open, its first line stays where it was while closed.
        height={1}
        onPress={onToggle}
        aside={<RowLabel kit={kit} label={label} />}
        below={
          isOpen ? null : (
            <Text {...look} wrap="truncate-end">
              {detail}
            </Text>
          )
        }
      >
        <Box flexShrink={matcher ? 0 : 1}>
          <Text weight={kit.isDesktop ? 'medium' : undefined} wrap="truncate-end">
            {name}
          </Text>
        </Box>
        {matcher ? (
          <Box flexShrink={1}>
            <Text size="caption" mono dimColor wrap="truncate-end">
              {matcher}
            </Text>
          </Box>
        ) : null}
      </PressRow>
      {isOpen && (
        <Box flexDirection="column" paddingX={1}>
          <Text {...look}>{detail}</Text>
          {props.children}
        </Box>
      )}
    </RowGround>
  )
}

// An open item: what it is, where it is, why it is not loaded, and what can be done with it (FR-HARN-5 to 8).
function ItemDetails(props: { kit: Kit; item: HarnessItem; isCopied: boolean; actions: ItemActions }) {
  const { Box, Text, Button } = props.kit
  const { kit, item, isCopied, actions } = props
  const plain = plainOnTerminal(kit)
  const folder = (item.path ?? '').split('/').at(-2) ?? item.name

  return (
    <Box flexDirection="column" gap="xs" paddingX={1}>
      {item.description && <Text>{item.description}</Text>}
      <Box flexDirection="row" gap="sm" alignItems="center">
        {item.shownPath && (
          <Box flexShrink={1}>
            <Text size="caption" mono dimColor>
              {item.shownPath}
            </Text>
          </Box>
        )}
        <Box flexDirection="row" flexShrink={0} gap="xs">
          <IconButton kit={kit} id="harness-view" icon="fileText" name="View file" plain={plain} dimColor={!item.path} onPress={actions.view(item)} />
          <IconButton
            kit={kit}
            id="harness-copy"
            icon={isCopied ? 'check' : 'copy'}
            name={isCopied ? 'Copied' : 'Copy path'}
            plain={plain}
            dimColor={!item.path}
            onPress={actions.copy(item)}
          />
        </Box>
      </Box>
      {item.reason && (
        <Text size="footnote" color="warning">
          {item.reason}
        </Text>
      )}
      {item.isLinkable && (
        <Box flexDirection="row">
          <Button key="harness-link" label="Link into .claude/skills" variant="primary" onPress={actions.link(item)} />
        </Box>
      )}
      {item.isLinkable && (
        <Text size="footnote" dimColor>
          {`Link adds .claude/skills/${folder} as a link to the folder in .agents/skills, so the skill follows its updates.`}
        </Text>
      )}
    </Box>
  )
}

function ItemList(props: { kit: Kit; items: HarnessItem[]; openId: string | null; copiedId: string | null; actions: ItemActions }) {
  const { Box } = props.kit
  if (props.items.length === 0) return <Empty kit={props.kit} />

  return (
    <Box flexDirection="column">
      {props.items.slice(0, LIST_LIMIT).map(item => (
        <Row
          kit={props.kit}
          id={item.id}
          name={item.name}
          label={labelOf(item)}
          tokens={item.tokens}
          isOpen={props.openId === item.id}
          onToggle={props.actions.toggle(item)}
        >
          <ItemDetails kit={props.kit} item={item} isCopied={props.copiedId === item.id} actions={props.actions} />
        </Row>
      ))}
      <More kit={props.kit} count={props.items.length - LIST_LIMIT} />
    </Box>
  )
}

const AUTO_ID = 'instruction:auto'

// INSTRUCTIONS: each memory file a row, auto memory one row that opens to its files (FR-HARN-4).
function InstructionList(props: {
  kit: Kit
  items: HarnessItem[]
  openId: string | null
  copiedId: string | null
  actions: ItemActions
  onToggle: (id: string) => OnPress
}) {
  const { Box, Text } = props.kit
  const own = props.items.filter(one => one.source !== 'auto')
  const auto = props.items.filter(one => one.source === 'auto')
  if (props.items.length === 0) return <Empty kit={props.kit} />
  const autoTokens = auto.reduce((sum, one) => sum + (one.tokens ?? 0), 0)

  return (
    <Box flexDirection="column">
      {own.length > 0 && <ItemList kit={props.kit} items={own} openId={props.openId} copiedId={props.copiedId} actions={props.actions} />}
      {auto.length > 0 && (
        <Row
          kit={props.kit}
          id={AUTO_ID}
          name={`Auto memory · ${auto.length} ${auto.length === 1 ? 'file' : 'files'}`}
          label={{ text: 'Auto memory', tone: 'dim' }}
          tokens={autoTokens}
          isOpen={props.openId === AUTO_ID}
          onToggle={props.onToggle(AUTO_ID)}
        >
          <Box flexDirection="column" paddingX={1}>
            {auto.slice(0, LIST_LIMIT).map(item => (
              <PressRow
                kit={props.kit}
                id={`harness-auto:${item.id}`}
                row={`harness-line:${item.id}`}
                name={item.name}
                onPress={props.actions.view(item)}
                aside={<Tokens kit={props.kit} tokens={item.tokens} />}
              >
                <Box flexShrink={1}>
                  <Text wrap="truncate-end">{item.name}</Text>
                </Box>
              </PressRow>
            ))}
          </Box>
        </Row>
      )}
    </Box>
  )
}

// CLAUDE CODE HOOKS: two lines a hook, then why plugin hooks are missing (FR-HARN-4).
function HookList(props: { kit: Kit; hooks: HarnessHook[]; openId: string | null; onToggle: (id: string) => OnPress }) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="column" gap="sm">
      {props.hooks.length === 0 && <Empty kit={props.kit} />}
      {props.hooks.slice(0, LIST_LIMIT).map(hook => {
        const id = `hook:${hook.id}`

        return (
          <TwoLineRow
            kit={props.kit}
            id={id}
            button={`harness-hook:${hook.id}`}
            name={hook.event}
            matcher={hook.matcher}
            label={{ text: HOOK_SOURCE_LABEL[hook.source], tone: 'dim' }}
            detail={hook.command}
            isDetailMono
            isOpen={props.openId === id}
            onToggle={props.onToggle(id)}
          >
            <Text size="footnote" dimColor>
              {`From ${hook.file}`}
            </Text>
            {hook.timeout !== null && (
              <Text size="footnote" dimColor>
                {`Timeout ${hook.timeout} s`}
              </Text>
            )}
          </TwoLineRow>
        )
      })}
      <More kit={props.kit} count={props.hooks.length - LIST_LIMIT} />
      <Text size="footnote" dimColor>
        {PLUGIN_HOOKS_NOTE}
      </Text>
    </Box>
  )
}

function toneProps(tone: Tone): { color?: 'success' | 'warning'; dimColor?: boolean } {
  return tone === 'dim' ? { dimColor: true } : { color: tone }
}

// PLUGINS: name and state, what it provides; open, the names of its skills, commands and agents (FR-HARN-4).
function PluginList(props: { kit: Kit; plugins: HarnessPlugin[]; items: HarnessItem[]; openId: string | null; onToggle: (id: string) => OnPress }) {
  const { Box, Text } = props.kit
  if (props.plugins.length === 0) return <Empty kit={props.kit} />

  return (
    <Box flexDirection="column" gap="sm">
      {props.plugins.slice(0, LIST_LIMIT).map((plugin, index) => {
        const id = `plugin:${index}`
        const state = PLUGIN_STATE[plugin.state] ?? { text: plugin.state, tone: 'dim' as const }
        const own = props.items.filter(one => one.source === 'plugin' && one.plugin === plugin.name)

        return (
          <TwoLineRow
            kit={props.kit}
            id={id}
            button={`harness-plugin:${index}`}
            name={plugin.name}
            label={state}
            detail={pluginDetail(plugin)}
            isOpen={props.openId === id}
            onToggle={props.onToggle(id)}
          >
            {own.length === 0 && (
              <Text size="footnote" dimColor>
                Nothing listed for it in this session.
              </Text>
            )}
            {own.slice(0, LIST_LIMIT).map(one => (
              <Text size="footnote">{`${one.kind === 'command' ? '' : `${one.kind} `}${one.name}`}</Text>
            ))}
          </TwoLineRow>
        )
      })}
      <More kit={props.kit} count={props.plugins.length - LIST_LIMIT} />
    </Box>
  )
}

// MCP SERVERS: name and state, tools and tokens; open, each tool, deferred ones dimmed (FR-HARN-4).
function ServerList(props: { kit: Kit; servers: HarnessServer[]; openId: string | null; onToggle: (id: string) => OnPress }) {
  const { Box, Text } = props.kit
  if (props.servers.length === 0) return <Empty kit={props.kit} />

  return (
    <Box flexDirection="column" gap="sm">
      {props.servers.slice(0, LIST_LIMIT).map((server, index) => {
        const id = `server:${index}`
        const state = SERVER_STATE[server.state] ?? { text: server.state, tone: 'dim' as const }

        return (
          <TwoLineRow
            kit={props.kit}
            id={id}
            button={`harness-server:${index}`}
            name={server.name}
            label={state}
            detail={serverDetail(server)}
            isOpen={props.openId === id}
            onToggle={props.onToggle(id)}
          >
            {server.tools.length === 0 && (
              <Text size="footnote" dimColor>
                No tools listed for it in this session.
              </Text>
            )}
            {server.tools.slice(0, LIST_LIMIT).map(tool => (
              <Box flexDirection="row" gap="sm">
                <Box flexGrow={1} flexShrink={1}>
                  <Text size="caption" mono dimColor={!tool.isLoaded} wrap="truncate-end">
                    {tool.name}
                  </Text>
                </Box>
                <Text size="caption" mono dimColor tabular>
                  {tool.isLoaded ? formatTokens(tool.tokens) : 'deferred'}
                </Text>
              </Box>
            ))}
            <More kit={props.kit} count={server.tools.length - LIST_LIMIT} />
          </TwoLineRow>
        )
      })}
      <More kit={props.kit} count={props.servers.length - LIST_LIMIT} />
    </Box>
  )
}

// View file: the file as Markdown in place of the lists, with ‹ Back (FR-HARN-6).
function FileView(props: { kit: Kit; topBar: JSX.Element; toast: JSX.Element | null; file: HarnessFile; onBack: OnPress }) {
  const { Box, Text, Markdown } = props.kit
  const { file } = props

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {props.topBar}
      <Box flexDirection="row">
        <BackButton kit={props.kit} id="harness-back" onPress={props.onBack} />
      </Box>
      <Box flexDirection="column">
        <Box flexDirection="row" gap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Text weight="semibold" wrap="truncate-end">
              {file.name}
            </Text>
          </Box>
          <Text size="footnote" color={file.label === 'Not loaded' ? 'warning' : undefined} dimColor={file.label !== 'Not loaded'}>
            {file.label}
          </Text>
          {file.tokens !== null && <Tokens kit={props.kit} tokens={file.tokens} />}
        </Box>
        <Text size="caption" mono dimColor>
          {file.shownPath}
        </Text>
        {file.description && (
          <Text size="footnote" dimColor>
            {file.description}
          </Text>
        )}
        <Text size="footnote" dimColor>
          Read-only here: ask Claude to change it.
        </Text>
      </Box>
      {props.toast}
      {file.note ? (
        <Text dimColor>{file.note}</Text>
      ) : file.text === null ? (
        <Text dimColor>Reading the file…</Text>
      ) : (
        <Markdown key="harness-file-text" text={file.text} />
      )}
      {file.isCut && (
        <Text size="footnote" dimColor>
          {`Showing the first ${file.lines} lines: the rest is too long to draw here.`}
        </Text>
      )}
    </Box>
  )
}
