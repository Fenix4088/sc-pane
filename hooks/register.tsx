// Entry point: reads the options and wires every hook. The work lives in the modules it imports:
// `store` (state), `actions/` (git operations), `helpers/` (pure functions), `ui/` (the pane and its six tabs).
import type { Register } from 'claude-code'

import {
  forgetTurns,
  recordTurnEnd,
  recordTurnStart,
  restoresTold,
  runCheckpointCommand,
  saveAtTurnStart,
  saveBeforePrompt,
  untoldRestores,
} from './actions/checkpoints'
import { refreshGitHooks } from './actions/gitHooks'
import { recordSkillPath } from './actions/harness'
import {
  commandFailed,
  openPane,
  refreshAfterTurn,
  refreshOpenPanes,
  runGraphCommand,
  runHooksCommand,
  runPaneCommand,
  runPullsCommand,
} from './actions/panes'
import { loadSettingsAndReport } from './config'
import { PANE, REFRESH_INTERVAL } from './constants'
import { toKit } from './helpers/view'
import { refresh } from './store'
import type { ConfigOptions } from './types'
import { drawPane } from './ui/pane'

export const register: Register = (on, options) => {
  // The `/config` options; the sc-pane.json files are read over them (FR-CFG-2).
  const configOptions: ConfigOptions = {
    model: typeof options.model === 'string' && options.model ? options.model : 'haiku',
    includeBody: options.includeBody !== false,
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sc-pane',
      description: 'Open the Source Control pane: switch branch, commit, sync and generate a commit message',
    })
    await $.command.register({
      name: 'sc-pane-graph',
      description: 'Open the Source Control pane on its Graph tab: branch lanes, and actions on a commit',
    })
    await $.command.register({
      name: 'sc-pane-hooks',
      description: "Open the Source Control pane on its Git hooks tab: the repository's hooks and their last runs",
    })
    await $.command.register({
      name: 'sc-pane-prs',
      description: "Open the Source Control pane on its Pull requests tab: the repository's open pull requests and their diffs",
    })

    await $.command.register({
      name: 'sc-pane-checkpoint',
      description: 'Save a checkpoint of your files, to go back to from the Checkpoints tab',
      argumentHint: '[name]',
      immediate: true,
    })

    // No turn runs yet, whatever an earlier session left behind.
    await forgetTurns($).catch(() => undefined)
    const repo = await refresh($).catch(() => null)
    if (repo) {
      await loadSettingsAndReport($, repo.root, configOptions).catch(() => undefined)
      await refreshGitHooks($).catch(() => undefined)
      void openPane($)
    }

    $.clock.every(REFRESH_INTERVAL, () => {
      void refreshOpenPanes($, configOptions).catch(() => undefined)
    })

    return next(e)
  })

  on('command.run', { command: 'sc-pane' }, async $ => runPaneCommand($)).catch(commandFailed)
  on('command.run', { command: 'sc-pane-graph' }, async $ => runGraphCommand($)).catch(commandFailed)
  on('command.run', { command: 'sc-pane-hooks' }, async $ => runHooksCommand($)).catch(commandFailed)
  on('command.run', { command: 'sc-pane-prs' }, async $ => runPullsCommand($)).catch(commandFailed)
  on('command.run', { command: 'sc-pane-checkpoint' }, async ($, e) => runCheckpointCommand($, e.args)).catch(() => ({
    text: 'Could not save a checkpoint. Run the command again.',
  }))

  // A checkpoint is saved before the prompt goes on, so Claude can't change a file first, and Claude is told what a restore
  // changed since its last turn. Nothing here stops a prompt (FR-CKP-4, FR-CKP-15, FR-CKP-18).
  on('prompt.submit', async ($, e, next) => {
    // `turnId` is set on one typed while Claude works: the files are half changed then.
    if (e.turnId === undefined) await saveBeforePrompt($, configOptions, e.text, e.origin.kind).catch(() => undefined)
    const untold = await untoldRestores($).catch(() => null)
    if (!untold) return next(e)
    const result = await next({ ...e, context: [...(e.context ?? []), untold.text] })
    // A prompt that was refused told Claude nothing.
    if (result.drop === undefined) await restoresTold($, untold.count).catch(() => undefined)

    return result
  })

  on('turn.start', async ($, e, next) => {
    await recordTurnStart($, e.agentId).catch(() => undefined)
    if (e.agentId === undefined) await saveAtTurnStart($, configOptions, e.text).catch(() => undefined)

    return next(e)
  })

  // A skill's path arrives only when it runs; the Harness tab keeps it to show a plugin's skill file (FR-HARN-7).
  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)
    if (e.path) await recordSkillPath($, e.skill, e.path).catch(() => undefined)

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await recordTurnEnd($, e.agentId).catch(() => undefined)
    await refreshAfterTurn($, configOptions, e.agentId === undefined)

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    drawPane($, toKit($.ui.resolve(e), e.surface), e.props.bodyColumns, configOptions),
  )
}
