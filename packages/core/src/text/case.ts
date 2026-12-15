import type { SceneNode, TextCase } from '@open-pencil/scene-graph'
import { styleRunPieces } from '@open-pencil/scene-graph/text'

type CasedText = Pick<SceneNode, 'text' | 'textCase' | 'textLanguage' | 'styleRuns'>

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu
const WORD_END = /[\p{L}\p{M}\p{N}]$/u
const WORD_REST = /^[\p{L}\p{M}\p{N}]+/u
const MARK = /^\p{M}$/u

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

/** A shown character and the index of the character of `text` it comes from. */
interface ShownCharacter {
  character: string
  sourceIndex: number
}

/**
 * The characters `segment` shows, each with its source index. The stretch is cased whole, as
 * `shownText` cases it, so a letter that depends on its neighbors (a final `ς`, a Turkish `I`
 * with a combining dot) is the one shown; a case can give one character several (`ß` to `SS`).
 */
function segmentCharacters(node: CasedText, segment: TextCaseSegment): ShownCharacter[] {
  const slice = node.text.slice(segment.start, segment.end)
  const startsInWord = continuesWord(node.text, segment.start)
  const whole = Array.from(transformTextCase(slice, segment.textCase, startsInWord, segment.locale))
  const sources: Array<{ character: string; count: number; sourceIndex: number }> = []
  let sourceIndex = segment.start
  for (const character of slice) {
    const shown = transformTextCase(
      character,
      segment.textCase,
      continuesWord(node.text, sourceIndex),
      segment.locale
    )
    sources.push({ character, count: Array.from(shown).length, sourceIndex })
    sourceIndex += character.length
  }
  // Casing each character on its own usually shows as many characters as casing the stretch
  // whole. Where it does not, the context that changed the count lies inside a letter and the
  // marks after it (a Turkish `I` with a combining dot lower-cases to `i`), so each such cluster
  // is cased on its own: the marks it ends with that casing leaves as they were keep their own
  // source, and the rest of its characters go to its first source character.
  if (sources.reduce((count, source) => count + source.count, 0) !== whole.length) {
    for (const cluster of markClusters(sources)) {
      const first = cluster[0]
      const text = cluster.map(({ character }) => character).join('')
      const shown = Array.from(
        transformTextCase(
          text,
          segment.textCase,
          continuesWord(node.text, first.sourceIndex),
          segment.locale
        )
      )
      if (cluster.reduce((sum, source) => sum + source.count, 0) === shown.length) continue
      let kept = 0
      while (
        kept < cluster.length - 1 &&
        kept < shown.length - 1 &&
        cluster[cluster.length - 1 - kept].character === shown[shown.length - 1 - kept]
      ) {
        kept++
      }
      for (const [i, source] of cluster.entries()) source.count = i < cluster.length - kept ? 0 : 1
      first.count = shown.length - kept
    }
  }
  // Each source character takes its share of the whole, which holds every character's value in
  // its context (a final `ς`).
  const result: ShownCharacter[] = []
  for (const [i, source] of sources.entries()) {
    const last = i === sources.length - 1
    const until = last ? whole.length : Math.min(whole.length, result.length + source.count)
    while (result.length < until) {
      result.push({ character: whole[result.length], sourceIndex: source.sourceIndex })
    }
  }
  return result
}

/** Characters grouped as a letter and the combining marks after it. */
function markClusters<T extends { character: string }>(characters: T[]): T[][] {
  const clusters: T[][] = []
  for (const item of characters) {
    const current = clusters.at(-1)
    if (current && MARK.test(item.character)) current.push(item)
    else clusters.push([item])
  }
  return clusters
}

/** The index of the first of `characters` that comes from `from` or later. */
function firstFrom(characters: ShownCharacter[], from: number): number {
  let low = 0
  let high = characters.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (characters[middle].sourceIndex < from) low = middle + 1
    else high = middle
  }
  return low
}

/** The shown part of `segment` that comes from `text[start, end)`. */
function segmentSlice(
  node: CasedText,
  segment: TextCaseSegment,
  start: number,
  end: number,
  characters: () => ShownCharacter[]
): string {
  const from = Math.max(start, segment.start)
  const to = Math.min(end, segment.end)
  if (to <= from) return ''
  if (segment.textCase === 'ORIGINAL') return node.text.slice(from, to)
  const shown = characters()
  let text = ''
  for (let i = firstFrom(shown, from); i < shown.length && shown[i].sourceIndex < to; i++) {
    text += shown[i].character
  }
  return text
}

/**
 * A function that gives `text[start, end)` as it is shown, for callers that cut one text into
 * many ranges: each stretch is cased at most once, however many ranges touch it.
 */
export function shownTextSlicer(node: CasedText): (start: number, end: number) => string {
  const segments = textCaseSegments(node)
  const cased = new Map<TextCaseSegment, ShownCharacter[]>()
  const charactersOf = (segment: TextCaseSegment) => () => {
    let characters = cased.get(segment)
    if (!characters) {
      characters = segmentCharacters(node, segment)
      cased.set(segment, characters)
    }
    return characters
  }
  return (start, end) =>
    segments
      .map((segment) => segmentSlice(node, segment, start, end, charactersOf(segment)))
      .join('')
}

/**
 * `text[start, end)` as it is shown, in the case each of its characters has. A cased stretch the
 * range touches is cased whole, so a range that ends beside a final `ς` still shows it.
 */
export function shownTextSlice(node: CasedText, start: number, end: number): string {
  return textCaseSegments(node)
    .map((segment) =>
      segmentSlice(node, segment, start, end, () => segmentCharacters(node, segment))
    )
    .join('')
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
 * a case can give one character several, as `ß` upper-cases to `SS`.
 */
export function shownCharacters(node: CasedText): ShownCharacter[] {
  return textCaseSegments(node).flatMap((segment) => segmentCharacters(node, segment))
}

/** The index of the character of `text` each UTF-16 unit of the shown text comes from. */
export function shownSourceIndices(node: CasedText): number[] {
  return shownCharacters(node).flatMap(({ character, sourceIndex }) =>
    Array.from({ length: character.length }, () => sourceIndex)
  )
}
