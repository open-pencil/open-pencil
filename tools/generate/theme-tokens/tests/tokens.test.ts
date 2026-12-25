import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { colorDeclarations, TOKENS_FILE, withThemeColors } from '#theme-tokens/tokens'

import { repoPath } from '@open-pencil/test-support/paths'
import { darkColors, lightColors } from '@open-pencil/theme'

describe('theme tokens', () => {
  test('the stylesheet holds the colors of both themes as the data defines them', () => {
    const css = readFileSync(repoPath(TOKENS_FILE), 'utf8')
    expect(withThemeColors(css)).toBe(css)
  })

  test('the light block names only what differs from the dark one', () => {
    const light = colorDeclarations(lightColors, darkColors)
    expect(light).toContain('  --color-panel: #ffffff;')
    expect(light.some((line) => line.startsWith('  --color-on-accent:'))).toBe(false)
    expect(colorDeclarations(darkColors)).toContain('  --color-on-accent: #ffffff;')
  })
})
