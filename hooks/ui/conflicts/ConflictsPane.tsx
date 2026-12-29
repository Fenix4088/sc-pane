// The Conflicts tab's container (FR-RES-*): reads the store, binds handlers to `$`, and draws what the Conflicts boards draw:
// the files with the field and button that have Claude resolve them, Claude's questions one at a time, what it resolved
// with Undo, and one file open in place of the lists. Components below it get data and handlers only.
import type { EngineInterface } from 'claude-code'

import type { ConflictFile, ConflictQuestion, ConflictSide, ConflictsState, ConflictView, FileChange, Repo } from '../../../types'
import { showCheckpointsTab } from '../../actions/checkpoints'
import {
  cancelResolving,
  closeConflict,
  leaveToMe,
  openConflict,
  pickAnswer,
  rereadConflicts,
  resolveConflicts,
  resolvingLabel,
  showConflictsTab,
  typeAnswer,
  undoConflicts,
} from '../../actions/conflicts'
import { refreshGitHooks } from '../../actions/gitHooks'
import { refreshGraph } from '../../actions/graph'
import { showHarnessTab } from '../../actions/harness'
import { showPullsTab } from '../../actions/pullRequests'
import { GAP, LIST_LIMIT } from '../../constants'
import {
  conflictLists,
  type ConflictsLine,
  conflictsLine,
  forClaude,
  isSameConflicts,
  openQuestion,
  undoable,
  undoQuestion,
  viewOrder,
} from '../../helpers/conflicts'
import { errorText, plural, printable, shortDir, splitPath } from '../../helpers/text'
import { codeColor, listGap, plainOnTerminal, sectionGap, tightGap } from '../../helpers/view'
import { clearNotice, editConflicts, readConflictsView, run, setNotice, setUi } from '../../store'
import type { ConfigOptions, Kit, OnPress } from '../../types'
import { Centred, ConfirmCard, IconButton, PressRow, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { DiffBody, DiffFileLine, DiffSteps } from '../diffParts'
import { LineCounts } from '../sourceControl/Changes'
import { SectionHeader } from '../sourceControl/SectionHeader'

const UNDO = 'conflicts-undo'

export async function drawConflicts($: EngineInterface, kit: Kit, options: ConfigOptions) {
  const { Box, Text, Button } = kit
  const { stored, repo, busy, notice, ui, conflicts, view, isWorking } = await readConflictsView($)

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
    showConflicts: quietly(() => showConflictsTab($)),
    showHooks,
    showHarness: quietly(() => showHarnessTab($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="conflicts" actions={tabs}>
      <RefreshButton kit={kit} id="conflicts-refresh" onPress={quietly(() => rereadConflicts($))} />
    </TopBar>
  )
  // While Claude resolves, the tab says so itself, above Cancel.
  const { working } = conflicts
  const toast = (
    <Toast kit={kit} busy={working ? null : busy} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />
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

  const done = undoable(repo, conflicts)
  if (repo.conflicts === 0 && done.length === 0) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        {toast}
        <Centred kit={kit} title="No conflicts">
          <Text size="footnote" dimColor>
            When a merge, pull, rebase or stash stops on conflicts, the files show here.
          </Text>
        </Centred>
      </Box>
    )
  }
  // What was read for a commit or an operation that is over is not drawn for this one.
  if (!isSameConflicts(repo, conflicts)) {
    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        {toast}
        <Text dimColor>Reading the conflicts…</Text>
      </Box>
    )
  }

  const order = viewOrder(repo, conflicts)
  const open = (path: string, isResolved: boolean) => quietly(() => openConflict($, path, isResolved))
  if (view) {
    const position = order.findIndex(file => file.path === view.path)
    const step = (file: (typeof order)[number] | undefined, end: string) =>
      quietly(() => (file ? openConflict($, file.path, file.isResolved) : setNotice($, 'error', end)))

    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        <DiffSteps
          kit={kit}
          position={position}
          total={order.length}
          back={quietly(() => closeConflict($))}
          prev={step(position > 0 ? order[position - 1] : undefined, 'This is the first file.')}
          next={step(position >= 0 ? order[position + 1] : undefined, 'This is the last file.')}
        />
        <Opened kit={kit} view={view} count={conflicts.files.find(file => file.path === view.path)?.count ?? 0} change={changeOf(repo, view.path)}>
          {toast}
        </Opened>
      </Box>
    )
  }

  const isOpen = (id: string) => !ui.collapsed.includes(id)
  const toggle = (id: string): OnPress => () =>
    void setUi($, { collapsed: isOpen(id) ? [...ui.collapsed, id] : ui.collapsed.filter(one => one !== id) })
  const at = openQuestion(conflicts)
  const question = working ? undefined : conflicts.questions[at]
  const able = forClaude(conflicts)
  const isLast = conflicts.questions.filter(one => !one.isAnswered).length === 1
  // After the last question the files answered in the person's own words go to Claude, so the label says so.
  const answering = (own: boolean) => {
    const paths = conflicts.questions.flatMap(one => (one.said !== null || (own && one === question) ? [one.path] : []))

    return isLast && paths.length > 0 ? resolvingLabel(new Set(paths).size) : 'Saving your answer…'
  }
  const canUndo = done.length > 0 && !working && !question
  const lists = conflictLists(conflicts)
  const list = (id: string, title: string, rows: JSX.Element[]) => (
    <Section kit={kit} id={`conflicts-${id}`} title={title} rows={rows} isOpen={isOpen(`conflicts-${id}`)} onToggle={toggle(`conflicts-${id}`)} />
  )
  const row = (file: ConflictFile) => <ConflictRow kit={kit} file={file} onOpen={open(file.path, false)} />

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {topBar}
      <StateLine kit={kit} line={conflictsLine(repo, conflicts)} />
      {working && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="column" gap={tightGap(kit)}>
            <Text size="footnote" color="suggestion">
              {resolvingLabel(working.count)}
            </Text>
            {working.text && (
              <Text size="footnote" dimColor>
                {`You said: “${printable(working.text)}”`}
              </Text>
            )}
            <Text size="footnote" dimColor>
              Your files stay as they are until Claude has answered.
            </Text>
          </Box>
          <Box flexDirection="row">
            <Button key="conflicts-cancel" label="Cancel" onPress={quietly(() => cancelResolving($))} />
          </Box>
        </Box>
      )}
      {canUndo && (
        <Box flexDirection="row" gap="xs">
          {repo.conflicts === 0 && repo.operation?.kind !== 'rebase' && (
            <Button key="conflicts-done" label="Go to Source Control" variant="primary" onPress={() => void setUi($, { tab: 'changes', confirm: null })} />
          )}
          <IconButton kit={kit} id={UNDO} icon="undo2" text="Undo" onPress={() => void setUi($, { confirm: UNDO })} />
        </Box>
      )}
      {!working && !question && able.length > 0 && (
        <Ask
          kit={kit}
          text={conflicts.text}
          isDimmed={isWorking}
          onEdit={text => void editConflicts($, () => ({ text }))}
          onResolve={act(resolvingLabel(able.length), () => resolveConflicts($, options))}
        />
      )}
      {toast}
      {canUndo && ui.confirm === UNDO && (
        <ConfirmCard
          kit={kit}
          text={undoQuestion(repo, conflicts)}
          confirmKey="conflicts-undo-confirm"
          cancelKey="conflicts-undo-cancel"
          confirmLabel="Put conflicts back"
          onConfirm={act('Putting the conflicts back…', () => undoConflicts($))}
          onCancel={() => void setUi($, { confirm: null })}
        />
      )}
      {question && (
        <Question
          kit={kit}
          question={question}
          answer={conflicts.answer}
          onPick={option => act(answering(false), () => pickAnswer($, options, option))}
          onEdit={answer => void editConflicts($, () => ({ answer }))}
          onAnswer={text => void run($, answering(true), () => typeAnswer($, options, text))}
          onLeave={act(answering(false), () => leaveToMe($, options))}
        />
      )}
      <Box flexDirection="column" gap={sectionGap(kit)}>
        {list('open', 'To resolve', lists.open.map(row))}
        {list('waiting', 'Waiting for your answers', lists.waiting.map(row))}
        {list(
          'resolved',
          'Resolved by Claude',
          done.map(file => <ResolvedRow kit={kit} change={changeOf(repo, file.path)} note={file.note} onOpen={open(file.path, true)} />),
        )}
        {list('left', 'Left to you', lists.left.map(row))}
      </Box>
    </Box>
  )
}

// A resolved file as the index has it, with its line counts; one that ended up as the last commit has it is not listed there.
function changeOf(repo: Repo, path: string): FileChange {
  return repo.staged.find(file => file.path === path) ?? repo.unstaged.find(file => file.path === path) ?? { path, code: 'M' }
}

function StateLine(props: { kit: Kit; line: ConflictsLine }) {
  const { Box, Text } = props.kit
  const { line } = props

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Text size="footnote" color={line.tone}>
        {`● ${line.title}`}
      </Text>
      {line.hint && (
        <Text size="footnote" dimColor>
          {line.hint}
        </Text>
      )}
      {line.command && (
        <Text size="caption" mono dimColor>
          {line.command}
        </Text>
      )}
      {line.after && (
        <Text size="footnote" dimColor>
          {line.after}
        </Text>
      )}
    </Box>
  )
}

// What Claude should know, and the button that has it resolve (FR-RES-6). Enter in the field keeps what was typed: only the
// button starts, since a request takes minutes.
function Ask(props: { kit: Kit; text: string; isDimmed: boolean; onEdit: (text: string) => void; onResolve: OnPress }) {
  const { Box, Button, Input } = props.kit
  const { kit, isDimmed } = props
  const label = 'Resolve all conflicts'

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      {Input && (
        <Input
          key="conflicts-text"
          rows={3}
          label="What Claude should know"
          placeholder="Anything Claude should know? (optional)"
          value={props.text}
          onInput={props.onEdit}
          onSubmit={props.onEdit}
        />
      )}
      <Box flexDirection="row">
        {kit.isDesktop && isDimmed ? (
          <Button key="conflicts-resolve" label={label} variant="primary" dimColor onPress={props.onResolve} />
        ) : (
          <IconButton kit={kit} id="conflicts-resolve" icon="sparkles" text={label} isPrimary dimColor={isDimmed} onPress={props.onResolve} />
        )}
      </Box>
    </Box>
  )
}

function FileHead(props: { kit: Kit; code: string; path: string; aside: string }) {
  const { Box, Text } = props.kit
  const { name, dir } = splitPath(props.path)

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      <Text size="caption" color={codeColor(props.code)} weight="bold" mono>
        {props.code}
      </Text>
      <Box flexShrink={1}>
        <Text weight="semibold" wrap="truncate-end">
          {printable(name)}
        </Text>
      </Box>
      <Box flexGrow={1} flexShrink={1}>
        <Text size="footnote" dimColor wrap="truncate-end">
          {dir ? printable(shortDir(dir)) : ' '}
        </Text>
      </Box>
      <Box flexShrink={0}>
        <Text size="footnote" dimColor>
          {props.aside}
        </Text>
      </Box>
    </Box>
  )
}

// One side of a conflict: whose it is, then its lines, numbered as the file has them.
function Side(props: { kit: Kit; path: string; side: ConflictSide }) {
  const { Box, Text, Code } = props.kit
  const { kit, side } = props

  return (
    <Box flexDirection="column" gap={tightGap(kit)}>
      <Box flexDirection="row" gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center">
        <Box flexShrink={1}>
          <Text size="caption" mono wrap="truncate-end">
            {side.name}
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text size="footnote" dimColor>
            {side.role}
          </Text>
        </Box>
      </Box>
      {side.text ? (
        <Code source={side.text} path={printable(props.path)} startLine={side.line} />
      ) : (
        <Text size="footnote" dimColor>
          Nothing: this side takes the lines out.
        </Text>
      )}
    </Box>
  )
}

// What Claude asks about one conflict (FR-RES-8): the question, both sides, the ready answers, a field for the person's own
// words, and leaving the file to them.
function Question(props: {
  kit: Kit
  question: ConflictQuestion
  answer: string
  onPick: (option: ConflictQuestion['options'][number]) => OnPress
  onEdit: (answer: string) => void
  onAnswer: (answer: string) => void
  onLeave: OnPress
}) {
  const { Box, Text, Button, Input } = props.kit
  const { kit, question } = props

  return (
    <Box flexDirection="column" gap={GAP.area}>
      <Box flexDirection="column" gap={listGap(kit)}>
        <FileHead kit={kit} code="!" path={question.path} aside={`line ${question.line}`} />
        <Text>{question.text}</Text>
        {question.sides.map(side => (
          <Side kit={kit} path={question.path} side={side} />
        ))}
      </Box>
      <Box flexDirection="column" gap={listGap(kit)}>
        {question.options.length > 0 && (
          <Box flexDirection="column" alignItems="flex-start" gap={listGap(kit)}>
            {question.options.map((option, index) => (
              <Button key={`conflicts-option:${index}`} label={option.label} onPress={props.onPick(option)} />
            ))}
          </Box>
        )}
        {Input && (
          <Box flexDirection="row" gap="sm" alignItems="flex-start">
            <Input
              key="conflicts-answer"
              rows={2}
              label="Your answer"
              placeholder={question.options.length > 0 ? 'Or answer in your own words' : 'Answer in your own words'}
              value={props.answer}
              submitLabel="Answer"
              onInput={props.onEdit}
              onSubmit={props.onAnswer}
            />
          </Box>
        )}
        <Box flexDirection="row">
          <Button key="conflicts-leave" label="Leave this file to me" plain={plainOnTerminal(kit)} onPress={props.onLeave} />
        </Box>
      </Box>
    </Box>
  )
}

function Section(props: { kit: Kit; id: string; title: string; rows: JSX.Element[]; isOpen: boolean; onToggle: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, id, rows, isOpen } = props
  const hidden = rows.length - LIST_LIMIT
  if (rows.length === 0) return null

  return (
    <Box key={`group:${id}`} flexDirection="column" gap={listGap(kit)}>
      <SectionHeader kit={kit} id={id} title={props.title} count={rows.length} isOpen={isOpen} onToggle={props.onToggle} />
      {isOpen && (
        <Box flexDirection="column">
          {rows.slice(0, LIST_LIMIT)}
          {hidden > 0 && (
            <Text size="footnote" dimColor>
              {`…and ${hidden} more: step through them with › in an open file.`}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}

function FileRow(props: { kit: Kit; path: string; code: string; aside: JSX.Children; below: string; onOpen: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, path, code } = props
  const { name, dir } = splitPath(path)

  return (
    <PressRow
      kit={kit}
      id={`conflict:${path}`}
      row={`conflict-row:${path}`}
      name={printable(path)}
      onPress={props.onOpen}
      aside={props.aside}
      below={
        props.below ? (
          <Box flexDirection="row" flexGrow={1} flexShrink={1} paddingLeft={2}>
            <Text size="footnote" dimColor wrap={kit.isDesktop ? 'truncate-end' : undefined}>
              {props.below}
            </Text>
          </Box>
        ) : null
      }
    >
      <Text size="caption" color={codeColor(code)} weight="bold" mono>
        {code}
      </Text>
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{printable(name)}</Text>
      </Box>
      {/* In a narrow pane the folder is cut before the name: a part of a pixel off the name would already cut a letter. */}
      {dir ? (
        <Box flexShrink={1000}>
          <Text size="footnote" dimColor wrap="truncate-end">
            {printable(shortDir(dir))}
          </Text>
        </Box>
      ) : null}
    </PressRow>
  )
}

// A file with conflicts: how many, or on a second line why it is for the person.
function ConflictRow(props: { kit: Kit; file: ConflictFile; onOpen: OnPress }) {
  const { Text } = props.kit
  const { kit, file } = props
  const count = file.reason === null && (
    <Text size="footnote" dimColor>
      {plural(file.count, 'conflict')}
    </Text>
  )

  return <FileRow kit={kit} path={file.path} code="!" aside={count || null} below={file.reason ?? ''} onOpen={props.onOpen} />
}

// A file Claude resolved: its line counts, and what Claude says it kept.
function ResolvedRow(props: { kit: Kit; change: FileChange; note: string; onOpen: OnPress }) {
  const { kit, change } = props

  return <FileRow kit={kit} path={change.path} code={change.code} aside={<LineCounts kit={kit} file={change} />} below={props.note} onOpen={props.onOpen} />
}

// One file in place of the lists: its conflicts with both sides, or its diff once Claude resolved it (FR-RES-3, FR-RES-10).
function Opened(props: { kit: Kit; view: ConflictView; count: number; change: FileChange; children?: JSX.Children }) {
  const { Box, Text } = props.kit
  const { kit, view, count, change } = props
  if (view.isResolved) {
    const diff = view.diff ?? { text: view.note ? '' : null, note: view.note, isCut: false, lines: 0 }

    return (
      <Box flexDirection="column" gap={GAP.area}>
        <Box flexDirection="column" gap={listGap(kit)}>
          <DiffFileLine kit={kit} path={view.path} file={change} />
          <Text size="footnote" dimColor>
            Resolved by Claude and staged: the file now against the last commit.
          </Text>
        </Box>
        {props.children}
        <DiffBody kit={kit} diff={{ ...diff, path: view.path }} />
      </Box>
    )
  }

  const spots = view.spots ?? []

  return (
    <Box flexDirection="column" gap={GAP.area}>
      <Box flexDirection="column" gap={listGap(kit)}>
        <FileHead kit={kit} code="!" path={view.path} aside={count > 0 ? plural(count, 'conflict') : ''} />
        {view.note && <Text size="footnote">{view.note}</Text>}
        {spots.length > 0 && (
          <Text size="footnote" dimColor>
            Read-only here. Change it in your editor, or go back and tell Claude what you want.
          </Text>
        )}
      </Box>
      {props.children}
      {view.spots === null && <Text dimColor>Reading the file…</Text>}
      {spots.map((spot, index) => (
        <Box flexDirection="column" gap={listGap(kit)}>
          <Text size="footnote" dimColor>
            {`Conflict ${index + 1} of ${spots.length + view.hidden}, line ${spot.line}`}
          </Text>
          {spot.sides.map(side => (
            <Side kit={kit} path={view.path} side={side} />
          ))}
        </Box>
      ))}
      {view.hidden > 0 && (
        <Text size="footnote" dimColor>
          {`…and ${plural(view.hidden, 'more conflict')}: too long to draw here.`}
        </Text>
      )}
    </Box>
  )
}
