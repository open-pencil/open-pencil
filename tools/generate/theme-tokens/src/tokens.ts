import { join } from 'pathe'

import { darkColors, lightColors, THEME_COLOR_TOKENS, type ThemeColors } from '@open-pencil/theme'

export const TOKENS_FILE = 'packages/theme/src/tokens.css'

const START = '  /* Generated from packages/theme/src/colors by `bun run generate:theme-tokens`. */'
const END = '  /* End of the generated colors. */'

/** The declarations of every role whose color differs from `base`, or of all of them. */
export function colorDeclarations(colors: ThemeColors, base?: ThemeColors): string[] {
  return Object.entries(THEME_COLOR_TOKENS)
    .filter(([role]) => base?.[role as keyof ThemeColors] !== colors[role as keyof ThemeColors])
    .map(([role, token]) => `  ${token}: ${colors[role as keyof ThemeColors]};`)
}

/**
 * The stylesheet with its generated blocks filled in: the dark colors in `@theme`, which every
 * page starts with, then only what the light theme changes.
 */
export function withThemeColors(css: string): string {
  const blocks = [colorDeclarations(darkColors), colorDeclarations(lightColors, darkColors)]
  let rest = css
  let written = ''
  for (const declarations of blocks) {
    const start = rest.indexOf(START)
    const end = rest.indexOf(END, start)
    if (start === -1 || end === -1) throw new Error(`${TOKENS_FILE} lacks a generated block`)
    written += rest.slice(0, start) + [START, ...declarations].join('\n') + '\n'
    rest = rest.slice(end)
  }
  if (rest.includes(START, END.length))
    throw new Error(`${TOKENS_FILE} has a third generated block`)
  return written + rest
}

export function tokensPath(root: string): string {
  return join(root, TOKENS_FILE)
}
