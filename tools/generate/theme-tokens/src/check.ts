import { readFile } from 'node:fs/promises'

import { TOKENS_FILE, tokensPath, withThemeColors } from '#theme-tokens/tokens'
import dedent from 'dedent'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

const css = await readFile(tokensPath(await resolveWorkspaceRoot(process.cwd())), 'utf8')
if (withThemeColors(css) !== css) {
  console.error(dedent`
    ${TOKENS_FILE} does not match the theme colors in packages/theme/src/colors.
    Run bun run generate:theme-tokens.
  `)
  process.exitCode = 1
}
