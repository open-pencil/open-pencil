import { beforeEach } from 'bun:test'
import { existsSync } from 'node:fs'

import { fontManager } from '@open-pencil/core/text'
import { repoPath } from '@open-pencil/test-support/paths'

/**
 * Test preload: no web font provider is on, so no test waits on Google or Fontsource, whose
 * answers outside a browser would come from the real network. A test that needs a provider turns
 * it on with `setOnlineFontProviders`, stubs `setWebFontFetch`, and restores what it found. They
 * go off before each test, since the app's fonts module turns them on as it loads.
 */
const managers = [fontManager]

/**
 * The CLI and the MCP server import Core as their package exports give it, its build, while this
 * preload gets Core's source through the root tsconfig, so their tests hold a second
 * `fontManager`. It goes offline too, when Core has been built.
 */
const builtText = Bun.resolveSync('@open-pencil/core/text', repoPath('packages/mcp'))
if (
  builtText !== Bun.resolveSync('@open-pencil/core/text', import.meta.dir) &&
  existsSync(builtText)
) {
  const built: { fontManager: typeof fontManager } = await import(builtText)
  managers.push(built.fontManager)
}

function goOffline() {
  for (const manager of managers) manager.setOnlineFontProviders({})
}
goOffline()
beforeEach(goOffline)

/**
 * Nor does the CLI read the machine's installed fonts, in the tests or the CLI they run, so a
 * document draws in the same fonts on every machine. A test that needs installed fonts names
 * its own folders in `OPENPENCIL_FONT_DIRS`.
 */
process.env.OPENPENCIL_FONT_DIRS = ''
