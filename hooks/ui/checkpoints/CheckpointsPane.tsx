// The Checkpoints tab's container (FR-CKP-*): reads the store, binds handlers to `$`, and draws the checkpoints as the
// Checkpoints boards draw them: the list, one open in the list's place, and one of its files' diff in place of that.
// Components below it get data and handlers only.
import type { EngineInterface } from 'claude-code'

import type { Checkpoint, CheckpointsState, CheckpointView, FileChange, Repo } from '../../../types'
import {
  askRestore,
  closeCheckpoint,
  closeCheckpointFile,
  editCheckpointName,
  openCheckpoint,
  openCheckpointFile,
  refreshCheckpointsWithSettings,
  removeCheckpoint,
  restoreCheckpoint,
  saveNamed,
  showCheckpointsTab,
  switchToCheckpointBranch,
} from '../../actions/checkpoints'
import { showConflictsTab } from '../../actions/conflicts'
import { refreshGitHooks } from '../../actions/gitHooks'
import { refreshGraph } from '../../actions/graph'
import { showHarnessTab } from '../../actions/harness'
import { showPullsTab } from '../../actions/pullRequests'
import { GAP, LIST_LIMIT, RESTORING, SAVING_CHECKPOINT } from '../../constants'
import {
  checkpointsLine,
  deleteQuestion,
  leftOutText,
  refusal,
  restoreFileQuestion,
  restoreQuestion,
  sinceText,
  type CheckpointsLine,
  type Refusal,
} from '../../helpers/checkpoints'
import { DEFAULT_SETTINGS } from '../../helpers/config'
import { pullAge } from '../../helpers/pullRequests'
import { errorText } from '../../helpers/text'
import { listGap, plainOnTerminal, sectionGap, tightGap } from '../../helpers/view'
import { clearNotice, readCheckpointsView, readHasConflicts, run, setNotice, setUi } from '../../store'
import type { ConfigOptions, Kit, OnPress } from '../../types'
import { AgeColumn, BackButton, Centred, ConfirmCard, PressRow, RefreshButton, TopBar, Toast, type TabActions } from '../common'
import { ChangedFiles, DiffBody, DiffFileLine, DiffSteps } from '../diffParts'
import { SectionHeader } from '../sourceControl/SectionHeader'

// A question waiting for its answer: the card's words, its button, and what it is about: deleting the checkpoint, or
// restoring all its files or `only` one.
type Question = { text: string; label: string; only: string | null; isDelete: boolean }

// The open question, or null. One about restoring goes away by itself when Restore can no longer run.
function questionOf(confirm: string | null, view: CheckpointView, repo: Repo, refused: Refusal | null): Question | null {
  const { checkpoint, files } = view
  if (confirm === `checkpoint-delete:${checkpoint.id}`) {
    return { text: deleteQuestion(checkpoint.name), label: 'Delete', only: null, isDelete: true }
  }
  if (refused || !files) return null
  if (confirm === `checkpoint-restore:${checkpoint.id}` && files.length > 0 && !view.diff) {
    return { text: restoreQuestion(checkpoint.name, files, repo.staged.length > 0), label: 'Restore', only: null, isDelete: false }
  }
  const file = files.find(one => confirm === `checkpoint-file:${one.path}`)
  if (!file || view.diff?.path !== file.path) return null

  return { ...restoreFileQuestion(checkpoint.name, file), only: file.path, isDelete: false }
}

export async function drawCheckpoints($: EngineInterface, kit: Kit, options: ConfigOptions) {
  const { Box, Text } = kit
  const { stored, repo, busy, notice, ui, config, checkpoints, view, isWorking } = await readCheckpointsView($)
  let now = 0
  try {
    now = await $.clock.now()
  } catch {
    now = 0
  }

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
    showConflicts: (await readHasConflicts($)) ? quietly(() => showConflictsTab($)) : null,
    showHooks,
    showHarness: quietly(() => showHarnessTab($)),
    showPulls: quietly(() => showPullsTab($)),
  }
  const topBar = (
    <TopBar kit={kit} tab="checkpoints" actions={tabs}>
      <RefreshButton kit={kit} id="checkpoints-refresh" onPress={quietly(() => refreshCheckpointsWithSettings($, options))} />
    </TopBar>
  )
  const toast = (
    <Toast kit={kit} busy={busy ?? checkpoints.reading} notice={notice} onDismiss={() => void clearNotice($)} onDetails={showHooks} />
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
  const isRead = checkpoints.root === repo.root
  const shown = isRead ? view : null
  if (shown) {
    const { checkpoint } = shown
    const refused = refusal(checkpoint, repo, checkpoints.missing, isWorking)
    const asked = questionOf(ui.confirm, shown, repo, refused)
    const card = asked && (
      <ConfirmCard
        kit={kit}
        text={asked.text}
        confirmKey="checkpoint-confirm"
        cancelKey="checkpoint-cancel"
        confirmLabel={asked.label}
        onConfirm={
          asked.isDelete
            ? act('Deleting the checkpoint…', () => removeCheckpoint($, checkpoint))
            : act(RESTORING, () => restoreCheckpoint($, checkpoint, asked.only))
        }
        onCancel={() => void setUi($, { confirm: null })}
      />
    )

    if (shown.diff) {
      const files = shown.files ?? []
      const { diff } = shown
      const position = files.findIndex(file => file.path === diff.path)
      const open = (file: FileChange | undefined, end: string) =>
        quietly(() => (file ? openCheckpointFile($, file) : setNotice($, 'error', end)))

      return (
        <Box flexDirection="column" gap={GAP.area}>
          {topBar}
          <DiffSteps
            kit={kit}
            position={position}
            total={files.length}
            back={quietly(() => closeCheckpointFile($))}
            prev={open(position > 0 ? files[position - 1] : undefined, 'This is the first changed file.')}
            next={open(position >= 0 ? files[position + 1] : undefined, 'This is the last changed file.')}
          />
          <FileHead
            kit={kit}
            name={checkpoint.name}
            path={diff.path}
            file={files[position]}
            refused={refused}
            onRestore={quietly(() => askRestore($, shown, diff.path))}
          />
          {toast}
          {card}
          <DiffBody kit={kit} diff={diff} />
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={GAP.area}>
        {topBar}
        <Box flexDirection="row">
          <BackButton kit={kit} id="checkpoint-back" onPress={quietly(() => closeCheckpoint($))} />
        </Box>
        <Head kit={kit} checkpoint={checkpoint} now={now} />
        <Actions
          kit={kit}
          checkpoint={checkpoint}
          refused={refused}
          hasChanges={shown.files === null || shown.files.length > 0}
          onRestore={quietly(() => askRestore($, shown, null))}
          onSwitch={act('Switching branch…', () => switchToCheckpointBranch($, checkpoint.branch ?? ''))}
          onDelete={() => void setUi($, { confirm: `checkpoint-delete:${checkpoint.id}` })}
        />
        {toast}
        {card}
        <ChangedFiles
          kit={kit}
          id="checkpoint-file"
          title="CHANGED SINCE"
          files={shown.files}
          note={shown.filesNote}
          none="No changes since."
          onOpen={file => quietly(() => openCheckpointFile($, file))}
        />
      </Box>
    )
  }

  const settings = (config.settings ?? DEFAULT_SETTINGS).checkpoints
  const isOpen = (id: string) => !ui.collapsed.includes(id)
  const toggle = (id: string): OnPress => () =>
    void setUi($, { collapsed: isOpen(id) ? [...ui.collapsed, id] : ui.collapsed.filter(one => one !== id) })
  const rows = isRead ? checkpoints.rows : null
  const section = (id: string, title: string, isNamed: boolean) => (
    <Section
      kit={kit}
      id={id}
      title={title}
      rows={(rows ?? []).filter(row => row.isNamed === isNamed)}
      changed={checkpoints.changed}
      now={now}
      isOpen={isOpen(id)}
      onToggle={toggle(id)}
      onOpen={row => quietly(() => openCheckpoint($, row))}
    />
  )

  return (
    <Box flexDirection="column" gap={GAP.area}>
      {topBar}
      <StateLine kit={kit} line={checkpointsLine(settings, checkpoints.saveProblem)} note={isRead ? checkpoints.note : null} />
      <NameField
        kit={kit}
        text={checkpoints.text}
        onEdit={text => void editCheckpointName($, text)}
        onSave={text => void run($, SAVING_CHECKPOINT, () => saveNamed($, text))}
      />
      {toast}
      {rows?.length === 0 && (
        <Centred kit={kit} title="No checkpoints yet">
          <Text size="footnote" dimColor>
            {settings.auto
              ? 'Your next prompt saves one. Save your own when the code is in a state worth keeping.'
              : 'Save one when the code is in a state worth keeping.'}
          </Text>
        </Centred>
      )}
      {rows && rows.length > 0 && (
        <Box flexDirection="column" gap={sectionGap(kit)}>
          {section('checkpoints-named', 'Named', true)}
          {section('checkpoints-automatic', 'Automatic', false)}
        </Box>
      )}
    </Box>
  )
}

// What saves automatically, or why nothing does (FR-CKP-7): one block of text.
function StateLine(props: { kit: Kit; line: CheckpointsLine; note: CheckpointsState['note'] }) {
  const { Box, Text } = props.kit
  const { line, note } = props
  const isDim = line.tone === 'dim'

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Text size="footnote" color={line.tone === 'dim' ? undefined : line.tone} dimColor={isDim}>
        {line.lead}
        {line.file && ' '}
        {line.file && (
          <Text size="caption" mono>
            {line.file}
          </Text>
        )}
      </Text>
      <Text size="footnote" dimColor>
        {line.hint}
      </Text>
      {note && (
        <Text size="footnote" dimColor>
          {note}
        </Text>
      )}
    </Box>
  )
}

// The name and the button that saves (FR-CKP-5). A desktop draws a field's own button beside it at all times, so there that
// one is the Checkpoint button (OPEN-12); elsewhere, and where there is no field, it is a Button of the pane's.
function NameField(props: { kit: Kit; text: string; onEdit: (text: string) => void; onSave: (text: string) => void }) {
  const { Box, Button, Input } = props.kit
  const { kit, text } = props
  const isInField = kit.isDesktop && Input !== undefined

  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      {Input && (
        <Input
          key="checkpoint-name"
          placeholder="Name (optional)"
          value={text}
          submitLabel={isInField ? 'Checkpoint' : 'save'}
          onInput={props.onEdit}
          onSubmit={props.onSave}
        />
      )}
      {!isInField && <Button key="checkpoint-save" label="Checkpoint" onPress={() => props.onSave(text)} />}
    </Box>
  )
}

function Section(props: {
  kit: Kit
  id: string
  title: string
  rows: Checkpoint[]
  changed: CheckpointsState['changed']
  now: number
  isOpen: boolean
  onToggle: OnPress
  onOpen: (row: Checkpoint) => OnPress
}) {
  const { Box, Text } = props.kit
  const { kit, id, rows, isOpen } = props
  const hidden = rows.length - LIST_LIMIT
  if (rows.length === 0) return null

  return (
    <Box key={`group:${id}`} flexDirection="column" gap={listGap(kit)}>
      <SectionHeader kit={kit} id={id} title={props.title} count={rows.length} isOpen={isOpen} onToggle={props.onToggle} />
      {isOpen && (
        <Box flexDirection="column" gap={tightGap(kit)}>
          {rows.slice(0, LIST_LIMIT).map(row => (
            <CheckpointRow kit={kit} row={row} since={sinceText(props.changed[row.id])} now={props.now} onOpen={props.onOpen(row)} />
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

// One checkpoint in the list: its name and age; then its branch, cut when long, and how many files changed since.
function CheckpointRow(props: { kit: Kit; row: Checkpoint; since: string; now: number; onOpen: OnPress }) {
  const { Box, Text } = props.kit
  const { kit, row, since } = props

  return (
    <PressRow
      kit={kit}
      id={`checkpoint:${row.id}`}
      row={`checkpoint-row:${row.id}`}
      name={row.name}
      onPress={props.onOpen}
      aside={<AgeColumn kit={kit} age={pullAge(row.at, props.now)} />}
      below={
        <Box flexDirection="row" flexGrow={1} flexShrink={1} gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center">
          <Box flexShrink={1}>
            <Text size="caption" mono dimColor wrap="truncate-end">
              {row.branch ?? 'no branch'}
            </Text>
          </Box>
          {since && (
            <Box flexShrink={0}>
              <Text size="footnote" dimColor>
                {since}
              </Text>
            </Box>
          )}
        </Box>
      }
    >
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{row.name}</Text>
      </Box>
    </PressRow>
  )
}

function Head(props: { kit: Kit; checkpoint: Checkpoint; now: number }) {
  const { Box, Text } = props.kit
  const { checkpoint } = props
  const age = pullAge(checkpoint.at, props.now)
  const saved = age === 'now' ? 'saved just now' : age ? `saved ${age} ago` : ''
  const leftOut = leftOutText(checkpoint.leftOut)

  return (
    <Box flexDirection="column" gap={tightGap(props.kit)}>
      <Text weight="semibold">{checkpoint.name}</Text>
      <Text size="footnote" dimColor>
        <Text size="caption" mono>
          {checkpoint.branch ?? 'no branch'}
        </Text>
        {saved && ` · ${saved}`}
      </Text>
      {leftOut && (
        <Text size="footnote" dimColor>
          {leftOut}
        </Text>
      )}
    </Box>
  )
}

// Restore and Delete, with why Restore can't run above them, and Switch to the branch where that is why (FR-CKP-10). One
// that can never run has no Restore.
function Actions(props: {
  kit: Kit
  checkpoint: Checkpoint
  refused: Refusal | null
  hasChanges: boolean
  onRestore: OnPress
  onSwitch: OnPress
  onDelete: OnPress
}) {
  const { Box, Text, Button } = props.kit
  const { kit, checkpoint, refused } = props
  const grey = plainOnTerminal(kit)

  return (
    <Box flexDirection="column" gap={listGap(kit)}>
      {refused && (
        <Text size="footnote" dimColor>
          {refused.text}
        </Text>
      )}
      <Box flexDirection="row" flexWrap="wrap" gap={kit.isDesktop ? 'xs' : 'sm'} alignItems="center">
        {refused?.kind !== 'gone' && (
          <Button
            key="checkpoint-restore"
            label="Restore"
            variant="primary"
            dimColor={refused !== null || !props.hasChanges}
            onPress={props.onRestore}
          />
        )}
        {refused?.kind === 'branch' && (
          <Button key="checkpoint-switch" label={`Switch to ${checkpoint.branch}`} plain={grey} onPress={props.onSwitch} />
        )}
        <Button key="checkpoint-delete" label="Delete" plain={grey} onPress={props.onDelete} />
      </Box>
    </Box>
  )
}

// The file's row, what the diff compares, and Restore this file (FR-CKP-13).
function FileHead(props: {
  kit: Kit
  name: string
  path: string
  file: FileChange | undefined
  refused: Refusal | null
  onRestore: OnPress
}) {
  const { Box, Text, Button } = props.kit
  const { kit, refused } = props

  return (
    <Box flexDirection="column" gap="xs">
      <DiffFileLine kit={kit} path={props.path} file={props.file} />
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
        <Box flexShrink={1}>
          <Text size="footnote" dimColor>
            {`“${props.name}” against now`}
          </Text>
        </Box>
        {props.file && refused?.kind !== 'gone' && (
          <Box flexShrink={0}>
            <Button
              key="checkpoint-restore-file"
              label="Restore this file"
              plain={plainOnTerminal(kit)}
              dimColor={refused !== null}
              onPress={props.onRestore}
            />
          </Box>
        )}
      </Box>
    </Box>
  )
}
