// Entry point: reads the options and wires every hook. The work lives in the modules it imports:
// `store` (state), `actions/` (git operations), `helpers/` (pure functions), `ui/` (the pane and its five tabs).
import type { Register } from 'claude-code'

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

  // A skill's path arrives only when it runs; the Harness tab keeps it to show a plugin's skill file (FR-HARN-7).
  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)
    if (e.path) await recordSkillPath($, e.skill, e.path).catch(() => undefined)

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await refreshAfterTurn($, configOptions, e.agentId === undefined)

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    drawPane($, toKit($.ui.resolve(e), e.surface), e.props.bodyColumns, configOptions),
  )
}
