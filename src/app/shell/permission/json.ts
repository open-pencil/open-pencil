import { highlightCode, tagHighlighter, tags } from '@lezer/highlight'
import { parser } from '@lezer/json'

/** What a piece of JSON is, as it is colored: the code editor's palette (`src/theme/code/editor.ts`). */
export type JSONTone = 'key' | 'string' | 'literal' | 'punctuation' | 'plain'

export interface JSONToken {
  text: string
  tone: JSONTone
}

const highlighter = tagHighlighter([
  { tag: tags.propertyName, class: 'key' },
  { tag: tags.string, class: 'string' },
  { tag: [tags.number, tags.bool, tags.null], class: 'literal' },
  { tag: tags.punctuation, class: 'punctuation' }
])

function toneOf(classes: string): JSONTone {
  switch (classes) {
    case 'key':
    case 'string':
    case 'literal':
    case 'punctuation':
      return classes
    default:
      return 'plain'
  }
}

/** One line of JSON: how deep it is indented, in characters, and its colored tokens after that. */
export interface JSONLine {
  indent: number
  tokens: JSONToken[]
}

/**
 * JSON text as lines of colored tokens, read by Lezer's JSON grammar. Each line's leading spaces
 * become its indent, so a long line that wraps can keep to it.
 */
export function jsonLines(json: string): JSONLine[] {
  const lines: JSONToken[][] = [[]]
  highlightCode(
    json,
    parser.parse(json),
    highlighter,
    (text, classes) => lines.at(-1)?.push({ text, tone: toneOf(classes) }),
    () => lines.push([])
  )
  return lines.map((tokens) => {
    const first = tokens.at(0)
    const indent = first ? first.text.length - first.text.trimStart().length : 0
    if (!first || indent === 0) return { indent, tokens }
    const rest = first.text.slice(indent)
    return {
      indent,
      tokens: rest ? [{ ...first, text: rest }, ...tokens.slice(1)] : tokens.slice(1)
    }
  })
}
