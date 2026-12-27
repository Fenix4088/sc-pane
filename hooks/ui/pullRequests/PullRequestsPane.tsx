// The Pull requests tab's container (FR-PR-*): reads the store, binds handlers to `$`, and draws the repository's open
// pull requests as the Pull requests boards draw them: the list in its sections, one open in the list's place, and one
// of its files' diff in place of that. Components below it get data and handlers only.
import type { EngineInterface } from 'claude-code'

import type { FileChange, PullRemote, PullRequest, PullSetup, PullSignal, PullsState, PullView } from '../../../types'
import { refreshGitHooks } from '../../actions/gitHooks'
import { refreshGraph } from '../../actions/graph'
import { showHarnessTab } from '../../actions/harness'
import {
  closePull,
  closePullFile,
  openPull,
  openPullFile,
  pickPullRemote,
  refreshPullsWithSettings,
  showPullsTab,
  toggleWholeBody,
} from '../../actions/pullRequests'
import { GAP, LIST_LIMIT, PULL_LIMIT, SELECT_LIMIT } from '../../constants'
import { PULL_HOSTS, setupWords } from '../../helpers/pullHosts'
import { bodyStart, branchNames, groupPulls, pullAge, pullNumber, sourceLabel, type PullSection } from '../../helpers/pullRequests'
import { errorText, printable, shortDir, splitPath } from '../../helpers/text'
import { codeColor, listGap, plainOnTerminal, sectionGap, tightGap } from '../../helpers/view'
import { clearNotice, readPullsView, run, setNotice, setUi } from '../../store'
import type { ConfigOptions, Kit, OnPress } from '../../types'
import { BackButton, Caption, CountPill, PressRow, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { DiffBody, DiffFileLine, DiffSteps } from '../diffParts'
import { LineCounts } from '../sourceControl/Changes'
import { SectionHeader } from '../sourceControl/SectionHeader'

export async function drawPullRequests($: EngineInterface, kit: Kit, options: ConfigOptions) {
  const { Box, Text } = kit
  const { stored, repo, busy, notice, ui, pulls, view } = await readPullsView($)
  let now = 0
  try {
    now = await $.clock.now()
  } catch {
    now = 0
  }

  // Everything here reads or moves the pane's own state: no busy label, but an error still shows.
  const quietly = (action: () => Promise<unknown>) => () => {
    void action().catch(error => setNotice($, 'error', errorText(error)))
  }
  const showHooks = quietly(async () => {
    await setUi($, { tab: 'hooks' })
    await refreshGitHooks($)
  })
  const tabs: TabActions = {
    showChanges: () => void setUi($, { tab: 'changes' }),
    showGraph: () => {
      void (async () => {
        await setUi($, { tab: 'graph' })
        await run($, 'Reading history…', () => refreshGraph($))
      })()
    },
    showHooks,
    showHarness: quietly(() => showHarnessTab($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="prs" actions={tabs}>
      <RefreshButton kit={kit} id="prs-refresh" onPress={quietly(() => refreshPullsWithSettings($, options))} />
    </TopBar>
  )
  const toast = (
    <Toast kit={kit} busy={busy ?? pulls.reading} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />
  )

  if (!repo) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        {toast}
        <Text dimColor>{stored ? 'Reading the repository…' : 'This folder is not a git repository.'}</Text>
      </Box>
    )
  }

  // What was read for another repository is not drawn for this one.
  const isRead = pulls.root === repo.root
  const remotes = isRead ? pulls.remotes : []
  const remote = remotes.find(one => one.name === pulls.remote)
  const shown = isRead && view && view.remote === remote?.name ? view : null

  if (shown?.diff) {
    const files = shown.files ?? []
    const { diff } = shown
    const position = files.findIndex(file => file.path === diff.path)
    const open = (file: FileChange | undefined, end: string) =>
      quietly(() => (file ? openPullFile($, file) : setNotice($, 'error', end)))

    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        <DiffSteps
          kit={kit}
          position={position}
          total={files.length}
          back={quietly(() => closePullFile($))}
          prev={open(position > 0 ? files[position - 1] : undefined, 'This is the first changed file.')}
          next={open(position >= 0 ? files[position + 1] : undefined, 'This is the last changed file.')}
        />
        <Box flexDirection="column" gap="xs">
          <DiffFileLine kit={kit} path={diff.path} file={files[position]} />
          <Text size="footnote" dimColor>
            {`${pullNumber(remote?.host ?? null, shown.pull.id)}: ${sourceLabel(shown.pull)} against ${shown.pull.target}`}
          </Text>
        </Box>
        {toast}
        <DiffBody kit={kit} diff={diff} />
      </Box>
    )
  }

  if (shown) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        <OpenPull
          kit={kit}
          view={shown}
          remote={remote}
          now={now}
          toast={toast}
          onBack={quietly(() => closePull($))}
          onToggleBody={quietly(() => toggleWholeBody($))}
          onOpenFile={file => quietly(() => openPullFile($, file))}
        />
      </Box>
    )
  }

  const isOpen = (id: string) => !ui.collapsed.includes(id)
  const toggle = (id: string): OnPress => () =>
    void setUi($, { collapsed: isOpen(id) ? [...ui.collapsed, id] : ui.collapsed.filter(one => one !== id) })
  const picker = remotes.length > 1 && (
    <RemotePicker kit={kit} remotes={remotes} remote={remote} onPick={name => quietly(() => pickPullRemote($, name))()} />
  )

  if (isRead && pulls.setup) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        {picker}
        {toast}
        <Setup kit={kit} setup={pulls.setup} remote={remote} />
      </Box>
    )
  }
  if (!isRead || !pulls.rows) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        {picker}
        {toast}
        {isRead && pulls.problem !== null && (
          <Centred kit={kit} title="Could not read the pull requests">
            <Text size="footnote" dimColor>
              {pulls.problem}
            </Text>
          </Centred>
        )}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {topBar}
      <Box flexDirection="column" gap="xs">
        {picker}
        <StateLine kit={kit} pulls={pulls} remote={remote} hasPicker={remotes.length > 1} />
      </Box>
      {toast}
      {pulls.rows.length === 0 ? (
        <Centred kit={kit} title="No open pull requests">
          <Text size="footnote" dimColor>
            One you or a colleague opens will show here after a refresh.
          </Text>
        </Centred>
      ) : (
        <Box flexDirection="column" gap={sectionGap(kit)}>
          {groupPulls(pulls.rows, branchNames(repo)).map(section => (
            <Section
              kit={kit}
              section={section}
              remote={remote}
              now={now}
              isOpen={isOpen(section.id)}
              onToggle={toggle(section.id)}
              onOpen={pull => quietly(() => openPull($, pull))}
            />
          ))}
        </Box>
      )}
    </Box>
  )
}

// The repositories the remotes stand for, when there is more than one (FR-PR-2). Mobile has no Select, so the name alone.
function RemotePicker(props: { kit: Kit; remotes: PullRemote[]; remote: PullRemote | undefined; onPick: (name: string) => void }) {
  const { Box, Text, Select } = props.kit
  const { remote } = props
  const label = (one: PullRemote) => printable(`${one.name} · ${one.path}`)
  if (!Select || !remote) return remote ? <Text dimColor>{label(remote)}</Text> : null
  // The one shown is always among the options, however many there are (NFR-1).
  const listed = props.remotes.slice(0, SELECT_LIMIT)
  const options = listed.includes(remote) ? listed : [remote, ...listed.slice(0, SELECT_LIMIT - 1)]

  return (
    <Box flexDirection="row">
      <Select key="prs-remote" options={options.map(one => ({ value: one.name, label: label(one) }))} value={remote.name} onSelect={props.onPick} />
    </Box>
  )
}

// How many are open and where, one block of text (FR-PR-6).
function StateLine(props: { kit: Kit; pulls: PullsState; remote: PullRemote | undefined; hasPicker: boolean }) {
  const { Box, Text } = props.kit
  const { pulls, remote } = props
  const count = pulls.hasMore ? `${PULL_LIMIT}+` : String(pulls.rows?.length ?? 0)

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Text size="footnote" dimColor>
        {`● ${count} open${remote?.host ? ` on ${PULL_HOSTS[remote.host].name}` : ''}`}
      </Text>
      {!props.hasPicker && remote && (
        <Text size="caption" mono dimColor wrap="truncate-end">
          {printable(remote.path)}
        </Text>
      )}
      {pulls.note && (
        <Text size="footnote" dimColor>
          {pulls.note}
        </Text>
      )}
    </Box>
  )
}

function Section(props: {
  kit: Kit
  section: PullSection
  remote: PullRemote | undefined
  now: number
  isOpen: boolean
  onToggle: OnPress
  onOpen: (pull: PullRequest) => OnPress
}) {
  const { Box, Text } = props.kit
  const { kit, section, isOpen } = props
  const hidden = section.pulls.length - LIST_LIMIT

  return (
    <Box key={`prs-group:${section.id}`} flexDirection="column" gap={listGap(kit)}>
      <SectionHeader kit={kit} id={section.id} title={section.title} count={section.pulls.length} isOpen={isOpen} onToggle={props.onToggle} />
      {isOpen && (
        <Box flexDirection="column" gap={tightGap(kit)}>
          {section.pulls.slice(0, LIST_LIMIT).map(pull => (
            <PullRow kit={kit} pull={pull} remote={props.remote} now={props.now} onOpen={props.onOpen(pull)} />
          ))}
          {hidden > 0 && (
            <Text size="footnote" dimColor>
              {`…and ${hidden} more`}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}

// The width of the age column on a desktop, in digit widths: room for "12mo" in small mono.
const AGE_WIDTH = 3.5

// One pull request in the list: its title, whether it is a draft and its age; then its number, author and branches.
function PullRow(props: { kit: Kit; pull: PullRequest; remote: PullRemote | undefined; now: number; onOpen: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, pull, now } = props
  const age = (
    <Text size="caption" mono dimColor tabular>
      {pullAge(pull.createdAt, now) || ' '}
    </Text>
  )

  return (
    <PressRow
      kit={kit}
      id={`pull:${pull.id}`}
      row={`pull-row:${pull.id}`}
      name={pull.title}
      onPress={props.onOpen}
      aside={[
        pull.isDraft && (
          <Box flexShrink={0}>
            <Text size="footnote" dimColor>
              Draft
            </Text>
          </Box>
        ),
        kit.isDesktop ? (
          <Box width={AGE_WIDTH} flexShrink={0} justifyContent="flex-end">
            {age}
          </Box>
        ) : (
          age
        ),
      ]}
      below={
        <Text size="footnote" dimColor wrap="truncate-end">
          <Text size="caption" mono>
            {pullNumber(props.remote?.host ?? null, pull.id)}
          </Text>
          {`  ${authorOf(pull)}  `}
          <Text size="caption" mono>
            {`${sourceLabel(pull)} → ${pull.target}`}
          </Text>
        </Text>
      }
    >
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{pull.title || 'Untitled'}</Text>
      </Box>
    </PressRow>
  )
}

function authorOf(pull: PullRequest): string {
  return pull.isMine ? 'you' : pull.author || 'unknown'
}

// One pull request in place of the list (FR-PR-7).
function OpenPull(props: {
  kit: Kit
  view: PullView
  remote: PullRemote | undefined
  now: number
  toast: JSX.Element | null
  onBack: OnPress
  onToggleBody: OnPress
  onOpenFile: (file: FileChange) => OnPress
}) {
  const { Box, Text, Link } = props.kit
  const { kit, view, remote } = props
  const { pull } = view
  const age = pullAge(pull.createdAt, props.now)
  const opened = age === 'now' ? 'opened just now' : `opened ${age} ago`
  const about = [pullNumber(remote?.host ?? null, pull.id), authorOf(pull), age && opened].filter(Boolean).join(' · ')

  return (
    <Box flexDirection="column" gap={GAP.area}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <BackButton kit={kit} id="pull-back" onPress={props.onBack} />
        {pull.url && (
          <Text>
            <Link href={pull.url} label="Open in browser" />
          </Text>
        )}
      </Box>
      <Box flexDirection="column" gap={tightGap(kit)}>
        <Text weight="semibold">{pull.title || 'Untitled'}</Text>
        <Text size="footnote" dimColor>
          {pull.isDraft ? `${about}, draft` : about}
        </Text>
        <Text size="caption" mono dimColor>
          {`${sourceLabel(pull)} → ${pull.target}`}
        </Text>
      </Box>
      <Box flexDirection="column" gap={tightGap(kit)}>
        <Signal kit={kit} signal={view.review} />
        <Signal kit={kit} signal={view.checks} />
        {view.detailsNote && (
          <Text size="footnote" color="warning">
            {view.detailsNote}
          </Text>
        )}
      </Box>
      {props.toast}
      <Description kit={kit} view={view} onToggle={props.onToggleBody} />
      <Files kit={kit} view={view} onOpen={props.onOpenFile} />
    </Box>
  )
}

function Signal(props: { kit: Kit; signal: PullSignal | null }) {
  const { Text } = props.kit
  const { signal } = props
  if (!signal) return null

  return (
    <Text size="footnote" color={signal.tone === 'dim' ? undefined : signal.tone} dimColor={signal.tone === 'dim'}>
      {signal.text}
    </Text>
  )
}

function Description(props: { kit: Kit; view: PullView; onToggle: OnPress }) {
  const { Box, Text, Button, Markdown } = props.kit
  const { kit, view } = props
  if (view.body === null) return null
  const start = bodyStart(view.body)

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      <Caption kit={kit}>DESCRIPTION</Caption>
      {view.body ? <Markdown key="pull-body" text={view.isWhole ? view.body : start} /> : <Text dimColor>No description.</Text>}
      {start !== view.body && (
        <Box flexDirection="row">
          <Button key="pull-whole" label={view.isWhole ? 'Show less' : 'Show all'} plain={plainOnTerminal(kit)} onPress={props.onToggle} />
        </Box>
      )}
    </Box>
  )
}

function Files(props: { kit: Kit; view: PullView; onOpen: (file: FileChange) => OnPress }) {
  const { Box, Text } = props.kit
  const { kit, view } = props
  const { files, filesNote } = view
  const sum = (key: 'added' | 'removed') => (files ?? []).reduce((total, file) => total + (file[key] ?? 0), 0)
  const hidden = (files?.length ?? 0) - LIST_LIMIT

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" paddingRight={kit.isDesktop ? 1 : undefined}>
        <Box flexDirection="row" gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center" height={kit.isDesktop ? 1 : undefined}>
          <Caption kit={kit}>CHANGED FILES</Caption>
          {files && <CountPill kit={kit} count={files.length} />}
        </Box>
        <LineCounts kit={kit} file={{ path: '', code: '', added: sum('added'), removed: sum('removed') }} />
      </Box>
      {filesNote && (
        <Text size="footnote" dimColor>
          {filesNote}
        </Text>
      )}
      {files === null && !filesNote && (
        <Text size="footnote" dimColor>
          Reading the files…
        </Text>
      )}
      {files?.length === 0 && (
        <Text size="footnote" dimColor>
          No changed files.
        </Text>
      )}
      {files && files.length > 0 && (
        <Box flexDirection="column">
          {files.slice(0, LIST_LIMIT).map(file => (
            <PullFileRow kit={kit} file={file} onOpen={props.onOpen(file)} />
          ))}
          {hidden > 0 && (
            <Text size="footnote" dimColor>
              {`…and ${hidden} more: step through them with › in a file's diff.`}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}

function PullFileRow(props: { kit: Kit; file: FileChange; onOpen: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, file } = props
  const { name, dir } = splitPath(file.path)

  return (
    <PressRow
      kit={kit}
      id={`pull-file:${file.path}`}
      row={`pull-file-row:${file.path}`}
      name={printable(file.path)}
      onPress={props.onOpen}
      aside={<LineCounts kit={kit} file={file} />}
    >
      <Text size="caption" color={codeColor(file.code)} weight="bold" mono>
        {file.code}
      </Text>
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{printable(name)}</Text>
      </Box>
      {dir ? (
        <Box flexShrink={1}>
          <Text size="footnote" dimColor wrap="truncate-end">
            {printable(shortDir(dir))}
          </Text>
        </Box>
      ) : null}
    </PressRow>
  )
}

// A message in place of a list: its title, then what the caller has to say about it.
function Centred(props: { kit: Kit; title: string; children?: JSX.Children }) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="column" alignItems="center" gap="xs" paddingY={1}>
      <Text weight="semibold">{props.title}</Text>
      {props.children}
    </Box>
  )
}

// What is missing before the tab can read anything, and what to run or write to fix it (FR-PR-5).
function Setup(props: { kit: Kit; setup: PullSetup; remote: PullRemote | undefined }) {
  const { Box, Text, Link } = props.kit
  const words = setupWords(props.setup, props.remote)

  return (
    <Centred kit={props.kit} title={words.title}>
      <Text size="footnote" dimColor>
        {words.text}
      </Text>
      {words.install && (
        <Text size="footnote" dimColor>
          {words.install.lead}
          <Link href={words.install.link.href} label={words.install.link.label} />
          {words.install.then}
        </Text>
      )}
      {words.command && (
        <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
          {words.command.split('\n').map(line => (
            <Text size="caption" mono>
              {line.replace(/^ +/, indent => '\u00a0'.repeat(indent.length))}
            </Text>
          ))}
        </Box>
      )}
      {words.aside && (
        <Text size="footnote" color={words.aside.isWarning ? 'warning' : undefined} dimColor={!words.aside.isWarning}>
          {words.aside.text}
        </Text>
      )}
    </Centred>
  )
}
