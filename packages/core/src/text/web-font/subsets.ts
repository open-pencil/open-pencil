import { mayHoldEmoji } from '#core/text/emoji'
import {
  ARABIC_CHARACTER,
  HAN_CHARACTER,
  HANGUL_CHARACTER,
  KANA_CHARACTER
} from '#core/text/fallbacks'

export const DEFAULT_WEB_FONT_SUBSETS = [
  'latin',
  'latin-ext',
  'vietnamese',
  'cyrillic',
  'cyrillic-ext',
  'greek',
  'greek-ext'
]

/**
 * The font files to ask a provider for. An emoji family has no other subset than its own, so a
 * provider asked for the others alone gives none of its files.
 */
export function webFontSubsetsForText(text: string): string[] {
  const subsets = new Set(DEFAULT_WEB_FONT_SUBSETS)
  if (mayHoldEmoji(text)) subsets.add('emoji')
  if (ARABIC_CHARACTER.test(text)) subsets.add('arabic')
  if (HANGUL_CHARACTER.test(text)) subsets.add('korean')
  if (KANA_CHARACTER.test(text)) subsets.add('japanese')
  if (HAN_CHARACTER.test(text)) {
    subsets.add('chinese-simplified')
    subsets.add('chinese-traditional')
    subsets.add('japanese')
  }
  return [...subsets]
}
