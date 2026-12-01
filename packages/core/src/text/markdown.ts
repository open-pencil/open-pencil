import type { MarkdownDocument } from 'comark/core'
import { createMarkdownParser } from 'comark/core'
import html from 'comark/plugins/html'
import linkify from 'comark/plugins/linkify'
import taskList from 'comark/plugins/task-list'
import { uniq } from 'es-toolkit'

import type { CharacterStyleOverride, SceneNode } from '@open-pencil/scene-graph'

import {
  BOLD,
  markdownParagraphs,
  ownStyle,
  paragraphsText,
  type MarkdownStyles,
  type MarkdownText
} from './markdown/read'

export {
  codeText,
  markdownParagraphs,
  ownStyle,
  paragraphsText,
  splitBreaks,
  type MarkdownStyles,
  type MarkdownText,
  type Paragraph,
  type Segment
} from './markdown/read'

/** The style of the text Markdown is written into, which headings and code are relative to. */
export type MarkdownBase = Pick<SceneNode, 'fontSize' | 'fontWeight'>

/** Gives the text Markdown read beforehand writes into a text in `base`'s style. */
export type MarkdownReader = (source: string, base: MarkdownBase) => MarkdownText

/** FigJam's heading sizes, as multiples of the text's own size; deeper levels keep it. */
const HEADING_SCALE: Readonly<Partial<Record<number, number>>> = { 1: 2.5, 2: 1.5 }
const HEADING_LINE_HEIGHT = { unit: 'PERCENT', value: 150 } as const
/** FigJam sets inline code in Roboto Mono, Medium below SemiBold and Bold from it. */
const CODE_FAMILY = 'Roboto Mono'
const CODE_BOLD_FROM = 600
const CODE_MEDIUM = 500

/** How FigJam styles Markdown typed into a text in `base`'s style. */
function figJamStyles(base: MarkdownBase): MarkdownStyles {
  return {
    bold: (style) => ({ ...style, fontWeight: BOLD }),
    heading: (style, level) => {
      const scale = HEADING_SCALE[level]
      return {
        ...style,
        fontWeight: BOLD,
        lineHeight: HEADING_LINE_HEIGHT,
        ...(scale ? { fontSize: base.fontSize * scale } : {})
      }
    },
    quote: (style) => ({ ...style, italic: true }),
    code: (style): CharacterStyleOverride => {
      const weight = style.fontWeight ?? base.fontWeight
      return {
        ...style,
        fontFamily: CODE_FAMILY,
        fontWeight: weight >= CODE_BOLD_FROM ? BOLD : CODE_MEDIUM
      }
    },
    link: (style, href) => ({ ...style, hyperlink: { type: 'URL', value: href } })
  }
}

/** Comark, reading GFM Markdown with the HTML in it, task boxes, and bare URLs as links. */
const parse = createMarkdownParser({ plugins: [taskList(), html(), linkify()] })

function documentText(parsed: MarkdownDocument, base: MarkdownBase): MarkdownText {
  return paragraphsText(markdownParagraphs(parsed.nodes, figJamStyles(base)), (style) =>
    ownStyle(style, base)
  )
}

/**
 * Reads Markdown sources with Comark, which reads asynchronously, for code that writes them
 * into texts as it goes, such as a render: the reader gives each source's text over a style.
 */
export async function readMarkdown(sources: readonly string[]): Promise<MarkdownReader> {
  const read = new Map(
    await Promise.all(uniq(sources).map(async (source) => [source, await parse(source)] as const))
  )
  return (source, base) => {
    const parsed = read.get(source)
    if (!parsed) throw new Error('Markdown is read before it is written into a text')
    return documentText(parsed, base)
  }
}

/**
 * Text written in Markdown as a text's characters, ranges, and paragraphs, styled as FigJam
 * styles Markdown typed into a text: headings bold at 2.5×, 1.5×, or the text's own size with
 * a 150% line height, bold and italic in the text's family, inline code in Roboto Mono, lists
 * and quotes as paragraphs, task boxes, and HTML as the words a page shows. Links keep their URL;
 * content the text model has no place for, such as images and rules, keeps its words or is left
 * out.
 */
export async function markdownText(markdown: string, base: MarkdownBase): Promise<MarkdownText> {
  return documentText(await parse(markdown), base)
}
