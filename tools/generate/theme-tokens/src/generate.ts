import { readFile, writeFile } from 'node:fs/promises'

import { tokensPath, withThemeColors } from '#theme-tokens/tokens'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

const path = tokensPath(await resolveWorkspaceRoot(process.cwd()))
const css = await readFile(path, 'utf8')
const written = withThemeColors(css)
if (written !== css) await writeFile(path, written)
