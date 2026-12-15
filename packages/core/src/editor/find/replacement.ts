import type { SceneNode } from '@open-pencil/scene-graph'
import { paragraphStylesAfterEdit } from '@open-pencil/scene-graph/text'

import { runsAfterTyping } from '#core/text/style-runs'

import type { FindMatch } from './search'

export type TextContent = Pick<SceneNode, 'text' | 'styleRuns' | 'textParagraphs'>

export interface TextReplaceOptions {
  /**
   * Gives the replacement the case of what it replaces, as Figma does unless Match case is on:
   * `PENCIL` becomes `PEN` and `Pencil` becomes `Pen`, while any other case takes it as typed.
   */
  keepCase: boolean
}

function capitalized(text: string): string {
  const [first = ''] = text
  return first.toUpperCase() + text.slice(first.length)
}

function inCaseOf(matched: string, replacement: string): string {
  const lower = matched.toLowerCase()
  if (matched === lower) return replacement
  if (matched === matched.toUpperCase()) return replacement.toUpperCase()
  return matched === capitalized(lower) ? capitalized(replacement) : replacement
}

/**
 * A layer's text with `matches` replaced. Each replacement is styled as if typed over its match, so
 * it takes the style of the first character it replaces, and everything else keeps its own.
 */
export function replacedText(
  content: TextContent,
  matches: readonly Pick<FindMatch, 'start' | 'end'>[],
  replacement: string,
  { keepCase }: TextReplaceOptions
): TextContent {
  let { text, styleRuns, textParagraphs } = content
  // From the end, so the matches before one stay where they were found.
  for (const { start, end } of matches.toSorted((a, b) => b.start - a.start)) {
    const typed = keepCase ? inCaseOf(text.slice(start, end), replacement) : replacement
    textParagraphs = paragraphStylesAfterEdit(textParagraphs, text, start, end, typed)
    styleRuns = runsAfterTyping(styleRuns, text.length, start, end, typed.length)
    text = text.slice(0, start) + typed + text.slice(end)
  }
  return { text, styleRuns, textParagraphs }
}
