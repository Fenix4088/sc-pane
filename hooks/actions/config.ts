// ⋯ → Create config file (FR-CFG-6): writes the repository's sc-pane.json once, with no values in it.
import type { EngineInterface } from 'claude-code'

import { loadSettings } from '../config'
import { CONFIG_STARTER, REPO_CONFIG } from '../constants'
import { requireRepo, setNotice } from '../store'
import type { ConfigOptions } from '../types'

export async function createConfig($: EngineInterface, options: ConfigOptions) {
  const repo = await requireRepo($)
  // `ifVersion: 0` writes only while no file stands there, so an existing file is never replaced.
  const written = await $.fs.write(`${repo.root}/${REPO_CONFIG}`, CONFIG_STARTER, { ifVersion: 0 })
  if (!written.isSet) throw new Error(`${REPO_CONFIG} already exists in this repository.`)

  await loadSettings($, repo.root, options)
  await setNotice($, 'ok', `Created ${REPO_CONFIG}: add settings, and your editor completes them from its schema.`)
}
