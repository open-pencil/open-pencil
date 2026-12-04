import type { SceneNode, TextCase } from '@open-pencil/scene-graph'
import { styleRunPieces } from '@open-pencil/scene-graph/text'

type CasedText = Pick<SceneNode, 'text' | 'textCase' | 'textLanguage' | 'styleRuns'>

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu
const WORD_END = /[\p{L}\p{M}\p{N}]$/u
const WORD_REST = /^[\p{L}\p{M}\p{N}]+/u

/** The undetermined language: Unicode's default case mappings, whatever the machine's locale. */
const DEFAULT_CASING = 'und'

/**
 * The locale a text in `language` is cased in, so `i` upper-cases to `İ` in Turkish and to `I`
 * in English. A text without a language, or with a tag that names none, takes Unicode's default
 * mappings rather than the machine's locale, so it shows and exports the same everywhere.
 */
function casingLocale(language: string | null | undefined): string {
  if (!language) return DEFAULT_CASING
  try {
    return Intl.getCanonicalLocales(language.replaceAll('_', '-'))[0] ?? DEFAULT_CASING
  } catch {
    return DEFAULT_CASING
  }
}

/** A word with its first character, which may be astral, in upper case and the rest in lower. */
function capitalized(word: string, locale: string): string {
  const first = String.fromCodePoint(word.codePointAt(0) ?? 0)
  return first.toLocaleUpperCase(locale) + word.slice(first.length).toLocaleLowerCase(locale)
}

/**
 * `text` in `textCase`, cased as `locale` cases it. Title case capitalizes each word; a stretch
 * that `continuesWord` starts inside a word, so its first word goes on in lower case.
 */
export function transformTextCase(
  text: string,
  textCase: TextCase,
  continuesWord = false,
  locale = DEFAULT_CASING
): string {
  if (textCase === 'UPPER') return text.toLocaleUpperCase(locale)
  if (textCase === 'LOWER') return text.toLocaleLowerCase(locale)
  if (textCase === 'TITLE') {
    // The rest of a word the stretch starts inside, marks and all, goes on in lower case.
    const rest = continuesWord ? (WORD_REST.exec(text)?.[0] ?? '') : ''
    return (
      rest.toLocaleLowerCase(locale) +
      text.slice(rest.length).replace(WORD, (word) => capitalized(word, locale))
    )
  }
  return text
}

/** Whether the character at `index` goes on with a word the characters before it started. */
function continuesWord(text: string, index: number): boolean {
  return index > 0 && WORD_END.test(text.slice(Math.max(0, index - 2), index))
}

/** A stretch of a text shown in one case, cased as one locale cases it. */
export interface TextCaseSegment {
  start: number
  end: number
  textCase: TextCase
  locale: string
}

/**
 * The text in stretches of one case and language each: its runs' own, and the text's between
 * them.
 */
export function textCaseSegments(node: CasedText): TextCaseSegment[] {
  const segments: TextCaseSegment[] = []
  const add = (start: number, end: number, textCase: TextCase, locale: string) => {
    if (end <= start) return
    const previous = segments.at(-1)
    if (previous?.end === start && previous.textCase === textCase && previous.locale === locale) {
      previous.end = end
    } else segments.push({ start, end, textCase, locale })
  }
  for (const { start, end, style } of styleRunPieces(node.styleRuns, node.text.length)) {
    const language = style?.textLanguage !== undefined ? style.textLanguage : node.textLanguage
    add(start, end, style?.textCase ?? node.textCase, casingLocale(language))
  }
  return segments
}

/** `text[start, end)` as it is shown, in the case each of its characters has. */
export function shownTextSlice(node: CasedText, start: number, end: number): string {
  let shown = ''
  for (const segment of textCaseSegments(node)) {
    const from = Math.max(start, segment.start)
    const to = Math.min(end, segment.end)
    if (to <= from) continue
    shown += transformTextCase(
      node.text.slice(from, to),
      segment.textCase,
      continuesWord(node.text, from),
      segment.locale
    )
  }
  return shown
}

/** A text as it is shown, in the case each of its characters has. */
export function shownText(node: CasedText): string {
  if (
    node.styleRuns.every(
      (run) => run.style.textCase === undefined && run.style.textLanguage === undefined
    )
  ) {
    return transformTextCase(node.text, node.textCase, false, casingLocale(node.textLanguage))
  }
  return shownTextSlice(node, 0, node.text.length)
}

/**
 * Each character of the shown text with the index of the character of `text` it comes from;
 * a case can give one character several, as `ß` upper-cases to `SS`. Each stretch is cased as
 * a whole, as `shownText` cases it, so a letter that depends on its word, such as a final `ς`,
 * is the one shown.
 */
export function shownCharacters(
  node: CasedText
): Array<{ character: string; sourceIndex: number }> {
  const result: Array<{ character: string; sourceIndex: number }> = []
  for (const segment of textCaseSegments(node)) {
    const slice = node.text.slice(segment.start, segment.end)
    const whole = Array.from(
      transformTextCase(
        slice,
        segment.textCase,
        continuesWord(node.text, segment.start),
        segment.locale
      )
    )
    const sources: Array<{ shown: string[]; sourceIndex: number }> = []
    let sourceIndex = segment.start
    for (const sourceCharacter of slice) {
      const shown = transformTextCase(
        sourceCharacter,
        segment.textCase,
        continuesWord(node.text, sourceIndex),
        segment.locale
      )
      sources.push({ shown: Array.from(shown), sourceIndex })
      sourceIndex += sourceCharacter.length
    }
    // Where casing the stretch whole shows as many characters as casing each one, each source
    // character takes its own share of the whole; otherwise each keeps its own casing.
    const aligned =
      sources.reduce((count, source) => count + source.shown.length, 0) === whole.length
    let at = 0
    for (const source of sources) {
      for (const character of source.shown) {
        result.push({ character: aligned ? whole[at] : character, sourceIndex: source.sourceIndex })
        at++
      }
    }
  }
  return result
}

/** The index of the character of `text` each UTF-16 unit of the shown text comes from. */
export function shownSourceIndices(node: CasedText): number[] {
  return shownCharacters(node).flatMap(({ character, sourceIndex }) =>
    Array.from({ length: character.length }, () => sourceIndex)
  )
}
