import { darkColors } from './dark'
import { lightColors } from './light'

/** The built-in colors of each appearance, which every other theme derives from. */
export const appearanceColors = { dark: darkColors, light: lightColors } as const

export type ThemeAppearance = keyof typeof appearanceColors
