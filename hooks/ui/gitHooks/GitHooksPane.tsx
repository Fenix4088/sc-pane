// The Git hooks tab's container (FR-HOOK-2, FR-HOOK-6, FR-HOOK-7): reads the store, binds handlers to `$`, and
// draws the state line, the question about the repository file's folders, and the hooks by what the pane does
// with them, as the Git hooks boards draw it. Components below it get data and handlers only, never `$`.
import type { EngineInterface } from 'claude-code'

import type { GitHook, GitHooksState, HookRun, HookSettings } from '../../../types'
import { showCheckpointsTab } from '../../actions/checkpoints'
import { showConflictsTab } from '../../actions/conflicts'
import { answerHookTrust, refreshGitHooks } from '../../actions/gitHooks'
import { refreshGraph } from '../../actions/graph'
import { showHarnessTab } from '../../actions/harness'
import { showPullsTab } from '../../actions/pullRequests'
import { refreshWithSettings } from '../../actions/panes'
import { GAP, ICON, TONE } from '../../constants'
import { DEFAULT_SETTINGS } from '../../helpers/config'
import { ageFrom, isRunEvent, RUN_EVENTS, trustQuestion } from '../../helpers/gitHooks'
import { errorText } from '../../helpers/text'
import { listGap, plainOnTerminal, sectionGap, tightGap } from '../../helpers/view'
import { clearNotice, readHasConflicts, readPaneView, run, setNotice, setUi } from '../../store'
import type { ConfigOptions, Kit, OnPress } from '../../types'
import { ConfirmCard, Icon, IconButton, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { SectionHeader } from '../sourceControl/SectionHeader'

type Tone = 'success' | 'warning' | 'dim'

// What the tab says about a hook on its title row (FR-HOOK-7).
function statusOf(hook: GitHook, state: GitHooksState, settings: HookSettings, now: number): { text: string; tone: Tone } {
  if (hook.state === 'inactive') return { text: 'Inactive', tone: 'dim' }
  if (hook.state === 'blocked') return { text: hook.problem ?? "Can't start", tone: 'warning' }
  if (!isRunEvent(hook.event)) return { text: 'Runs from the terminal only', tone: 'dim' }
  if (!settings.enabled) return { text: 'Off', tone: 'dim' }
  if (settings.skip.includes(hook.event)) return { text: 'Skipped in sc-pane.json', tone: 'dim' }
  if (hook.fromRepoFile && state.trust === null) return { text: 'Waiting for your answer', tone: 'dim' }
  if (hook.fromRepoFile && state.trust === 'denied') return { text: 'Not run: you said no', tone: 'dim' }
  const last: HookRun | undefined = state.runs[hook.event]
  if (!last) return { text: 'Not run yet', tone: 'dim' }

  return last.isOk ? { text: `Passed ${ageFrom(last.at, now)}`, tone: 'success' } : { text: `Failed ${ageFrom(last.at, now)}`, tone: 'warning' }
}

// The file that set a hooks value, as the tab names it.
function fileLabel(source: HookSettings['enabledFrom']): string {
  return source === 'repo' ? '.claude/sc-pane.json' : '~/.claude/sc-pane.json'
}

type Line = { color?: 'success' | 'warning'; lead: string; name: string | null; text: string }

// The line under the top bar: whether hooks run, from where, and what to do (the boards' state line).
function stateLine(state: GitHooksState, settings: HookSettings): Line | null {
  const live = state.hooks.filter(hook => hook.state !== 'inactive')
  const waiting = live.some(hook => hook.fromRepoFile) && state.trust === null
  if (state.hooks.length === 0) return null
  if (!settings.enabled) {
    return {
      lead: '● Turned off in',
      name: fileLabel(settings.enabledFrom),
      text: 'Commits and pushes from the pane skip these hooks; the built-in commitlint check still runs. Remove hooks.enabled, or set it to true, to turn them back on.',
    }
  }
  if (waiting) {
    return {
      color: 'warning',
      lead: '● Asks to run hooks from',
      name: state.repoFolders.join(', '),
      text: "This repository's sc-pane.json names the folders to take hooks from. Nothing runs from them until you say yes.",
    }
  }
  if (live.length > 0) {
    const answered =
      state.trust === 'allowed'
        ? " You allowed the folders this repository's sc-pane.json names."
        : state.trust === 'denied'
          ? " You chose not to run the folders this repository's sc-pane.json names."
          : ''
    return {
      color: 'success',
      lead: '● Running from',
      name: `${state.looked.join(', ')}${state.manager ? ` (${state.manager})` : ''}`,
      text: `These run before Commit and Push in this pane. Turn them off, or skip one, in sc-pane.json.${answered}`,
    }
  }
  const folder = state.hooks[0]?.folder ?? ''

  return {
    color: 'warning',
    lead: '● Not set up in this clone',
    name: null,
    text:
      folder === '.husky'
        ? "Husky's hooks are in .husky, but git isn't using that folder yet, so nothing runs. Run npm install to set Husky up, then refresh."
        : `The hooks in ${folder} aren't in the folder git uses (${state.gitFolder ?? '.git/hooks'}), so nothing runs.`,
  }
}

export async function drawGitHooks($: EngineInterface, kit: Kit, options: ConfigOptions) {
  const { Box, Text } = kit
  const { stored, repo, busy, notice, ui, config, gitHooks } = await readPaneView($)
  const settings = (config.settings ?? DEFAULT_SETTINGS).hooks
  let now = 0
  try {
    now = await $.clock.now()
  } catch {
    now = 0
  }

  // For actions that only read or keep an answer: no busy label, but an error still shows.
  const quietly = (action: () => Promise<unknown>) => () => {
    void action().catch(error => setNotice($, 'error', errorText(error)))
  }
  const tabs: TabActions = {
    showChanges: () => void setUi($, { tab: 'changes' }),
    showCheckpoints: quietly(() => showCheckpointsTab($)),
    showGraph: () => {
      void (async () => {
        await setUi($, { tab: 'graph' })
        await run($, 'Reading history…', () => refreshGraph($))
      })()
    },
    showConflicts: (await readHasConflicts($)) ? quietly(() => showConflictsTab($)) : null,
    showHooks: quietly(() => refreshGitHooks($)),
    showHarness: quietly(() => showHarnessTab($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="hooks" actions={tabs}>
      <RefreshButton kit={kit} id="hooks-refresh" onPress={() => void run($, 'Reading hooks…', () => refreshWithSettings($, options))} />
    </TopBar>
  )
  const toast = <Toast kit={kit} busy={busy} notice={notice} onDismiss={() => void clearNotice($)} />

  if (!repo) {
    return (
      <Box flexDirection="column" gap="md">
        {topBar}
        {toast}
        <Text dimColor>{stored ? 'Reading the repository…' : 'This folder is not a git repository.'}</Text>
      </Box>
    )
  }

  const isOpen = (id: string) => !ui.collapsed.includes(id)
  const toggle = (id: string): OnPress => () =>
    void setUi($, { collapsed: isOpen(id) ? [...ui.collapsed, id] : ui.collapsed.filter(one => one !== id) })
  const isWaiting = gitHooks.trust === null && gitHooks.hooks.some(hook => hook.fromRepoFile && hook.state !== 'inactive')
  const line = stateLine(gitHooks, settings)
  const runOrder = (hook: GitHook) => RUN_EVENTS.indexOf(hook.event as (typeof RUN_EVENTS)[number])
  const runByPane = gitHooks.hooks.filter(hook => hook.state !== 'inactive' && isRunEvent(hook.event)).sort((a, b) => runOrder(a) - runOrder(b))
  const notRun = gitHooks.hooks.filter(hook => hook.state !== 'inactive' && !isRunEvent(hook.event))
  const inactive = gitHooks.hooks.filter(hook => hook.state === 'inactive')
  // The last run's output shows once per event, under its first hook; open after a failure, closed after a pass,
  // either way until toggled.
  const shownOutput = new Set<string>()
  const outputOf = (hook: GitHook): { run: HookRun; isOpen: boolean; onToggle: OnPress } | null => {
    const last = gitHooks.runs[hook.event]
    if (!last || last.lines.length === 0 || hook.state === 'inactive' || shownOutput.has(hook.event)) return null
    shownOutput.add(hook.event)
    const id = `hooks-output:${hook.event}`
    const isToggled = ui.collapsed.includes(id)

    return { run: last, isOpen: last.isOk ? isToggled : !isToggled, onToggle: toggle(id) }
  }
  const items = (hooks: GitHook[], section: string) =>
    hooks.map((hook, index) => (
      <HookItem
        kit={kit}
        id={`${section}-${index}`}
        hook={hook}
        status={statusOf(hook, gitHooks, settings, now)}
        isLive={hook.state === 'active' && settings.enabled && !(hook.fromRepoFile && gitHooks.trust !== 'allowed')}
        output={outputOf(hook)}
      />
    ))
  const section = (id: string, title: string, hooks: GitHook[]) =>
    hooks.length > 0 && (
      <Box flexDirection="column" gap={listGap(kit)}>
        <SectionHeader kit={kit} id={id} title={title} count={hooks.length} isOpen={isOpen(id)} onToggle={toggle(id)} />
        {isOpen(id) && <Box flexDirection="column" gap={sectionGap(kit)}>{items(hooks, id)}</Box>}
      </Box>
    )

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {topBar}
      {line ? (
        <StateLine
          kit={kit}
          line={line}
          tools={gitHooks.tools}
          onReset={gitHooks.trust !== null && gitHooks.repoFolders.length > 0 ? quietly(() => answerHookTrust($, null)) : null}
        />
      ) : (
        <EmptyHooks kit={kit} looked={gitHooks.looked} isNamed={settings.paths !== null} />
      )}
      {toast}
      {isWaiting && settings.enabled && (
        <ConfirmCard
          kit={kit}
          text={trustQuestion(gitHooks.repoFolders)}
          confirmKey="hooks-allow"
          cancelKey="hooks-deny"
          confirmLabel="Run them"
          cancelLabel="Don't run"
          onConfirm={quietly(() => answerHookTrust($, true))}
          onCancel={quietly(() => answerHookTrust($, false))}
        />
      )}
      {section('hooks-run', 'Run by the pane', runByPane)}
      {section('hooks-not-run', 'Not run by the pane', notRun)}
      {section('hooks-inactive', 'Inactive', inactive)}
    </Box>
  )
}

function StateLine(props: { kit: Kit; line: Line; tools: string[]; onReset: OnPress | null }) {
  const { Box, Text, Button } = props.kit
  const { line } = props

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Box flexDirection="row" gap="xs" alignItems="flex-start">
        <Text size="footnote" color={line.color} dimColor={!line.color}>
          {line.lead}
        </Text>
        {line.name && (
          <Box flexShrink={1}>
            <Text size="caption" mono dimColor wrap="truncate-end">
              {line.name}
            </Text>
          </Box>
        )}
      </Box>
      <Text size="footnote" dimColor>
        {line.text}
      </Text>
      {props.tools.length > 0 && (
        <Text size="footnote" dimColor>
          {`Also set up: ${props.tools.join(', ')}.`}
        </Text>
      )}
      {props.onReset && (
        <Box flexDirection="row">
          <Button key="hooks-trust-reset" label="Ask again" plain={plainOnTerminal(props.kit)} onPress={props.onReset} />
        </Box>
      )}
    </Box>
  )
}

// A hook's state on the right of its title row; a pass leads with the tick (✓ where no icon is drawn).
function HookStatus(props: { kit: Kit; status: { text: string; tone: Tone } }) {
  const { Box, Text, Svg } = props.kit
  const { text, tone } = props.status
  const isPassed = tone === 'success'

  return (
    <Box flexDirection="row" gap="xs" alignItems="center" flexShrink={0}>
      {isPassed && <Icon kit={props.kit} paths={ICON.check} alt="Passed" tone={TONE.green} />}
      <Text size="footnote" color={tone === 'dim' ? undefined : tone} dimColor={tone === 'dim'}>
        {isPassed && !Svg ? `✓ ${text}` : text}
      </Text>
    </Box>
  )
}

// One hook: its event and status, the file, what it runs (lint-staged's rules under it), and its last run's output.
function HookItem(props: {
  kit: Kit
  id: string
  hook: GitHook
  status: { text: string; tone: Tone }
  isLive: boolean
  output: { run: HookRun; isOpen: boolean; onToggle: OnPress } | null
}) {
  const { Box, Text } = props.kit
  const { hook, status, output } = props

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap="sm" justifyContent="space-between" alignItems="flex-start">
        <Box flexShrink={1}>
          <Text weight="medium" dimColor={!props.isLive} wrap="truncate-end">
            {hook.event}
          </Text>
        </Box>
        <HookStatus kit={props.kit} status={status} />
      </Box>
      <Text size="caption" mono dimColor wrap="truncate-start">
        {hook.source}
      </Text>
      {hook.commands.map(command => (
        <Text size="caption" mono dimColor={!props.isLive}>
          {command}
        </Text>
      ))}
      {hook.rules.map(rule => (
        <Box paddingLeft={2}>
          <Text size="caption" mono dimColor>
            {rule}
          </Text>
        </Box>
      ))}
      {output && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row">
            <IconButton
              kit={props.kit}
              id={`hooks-output:${props.id}`}
              icon={output.isOpen ? 'chevronDown' : 'chevronRight'}
              name={`Output of the last run, ${output.isOpen ? 'open' : 'closed'}`}
              text="Output of the last run"
              plain
              dimColor
              onPress={output.onToggle}
            />
          </Box>
          {output.isOpen && (
            <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
              {output.run.lines.map(text => (
                <Text size="caption" mono>
                  {text || ' '}
                </Text>
              ))}
            </Box>
          )}
        </Box>
      )}
    </Box>
  )
}

// No hooks found: where the pane looked, and how to name another folder (the boards' empty state).
function EmptyHooks(props: { kit: Kit; looked: string[]; isNamed: boolean }) {
  const { Box, Text } = props.kit
  const where = props.looked.join(', ') || '.git/hooks'

  return (
    <Box flexDirection="column" alignItems="center" gap="xs" paddingY={1}>
      <Text weight="semibold">No git hooks found</Text>
      <Text size="footnote" dimColor>
        {props.isNamed
          ? `Looked in ${where}, the folders sc-pane.json names. Nothing runs before commit or push.`
          : `Looked in ${where}, the folder git uses here. Nothing runs before commit or push.`}
      </Text>
      <Text size="footnote" dimColor>
        Hooks in another folder? Name it in sc-pane.json:
      </Text>
      <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
        <Text size="caption" mono>
          {'"hooks": {'}
        </Text>
        <Box paddingLeft={2}>
          <Text size="caption" mono>
            {'"paths": [".githooks"]'}
          </Text>
        </Box>
        <Text size="caption" mono>
          {'}'}
        </Text>
      </Box>
    </Box>
  )
}
