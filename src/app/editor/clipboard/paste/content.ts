import type { Editor } from '@open-pencil/core'
import { isSVGMarkup } from '@open-pencil/core/io/formats/svg'
import { detectMermaidDiagram } from '@open-pencil/mermaid'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { messageStores } from '@open-pencil/vue/i18n'

import { toast } from '@/app/shell/ui'

import { matchingClipboardSnapshot } from '../memory'

export async function pasteClipboardHTML(
  editor: Editor,
  html: string,
  cursorPos?: Vector,
  options: Parameters<Editor['pasteFromHTML']>[2] = {}
): Promise<void> {
  const snapshot = matchingClipboardSnapshot(html)
  if (snapshot) await editor.pasteSnapshot(snapshot, cursorPos, options)
  else await editor.pasteFromHTML(html, cursorPos, options)
}

/** Where a paste without a copied position goes: the cursor, else the middle of the view. */
export function pastePoint(editor: Editor, cursorPos?: Vector): Vector {
  const { panX, panY, zoom } = editor.state
  return (
    cursorPos ?? {
      x: (-panX + window.innerWidth / 2) / zoom,
      y: (-panY + window.innerHeight / 2) / zoom
    }
  )
}

/** Paste SVG markup, such as Figma's Copy as SVG, as layers; false when the text is not SVG. */
export async function pasteSVGText(
  editor: Editor,
  text: string,
  cursorPos?: Vector
): Promise<boolean> {
  if (!isSVGMarkup(text)) return false
  const { x, y } = pastePoint(editor, cursorPos)
  return editor.pasteSVG(text, x, y)
}

/** Whether pasted text becomes layers of its own, as SVG markup and Mermaid diagrams do. */
export function isLayerText(text: string): boolean {
  return isSVGMarkup(text) || detectMermaidDiagram(text) !== null
}

/**
 * Paste a Mermaid flowchart as FigJam layers laid out around the point; false when the text is
 * not one. A flowchart Mermaid cannot read reports why, its first line being Mermaid's summary.
 */
export async function pasteMermaidText(
  editor: Editor,
  text: string,
  cursorPos?: Vector
): Promise<boolean> {
  if (!detectMermaidDiagram(text)) return false
  const { x, y } = pastePoint(editor, cursorPos)
  try {
    return await editor.pasteMermaid(text, x, y)
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split('\n')[0] ?? '') : ''
    toast.error(messageStores.files.get().mermaidPasteFailed({ error: reason }))
    return true
  }
}

/** Paste text that becomes layers of its own; false for any other text. */
export async function pasteLayerText(
  editor: Editor,
  text: string,
  cursorPos?: Vector
): Promise<boolean> {
  return (
    (await pasteSVGText(editor, text, cursorPos)) ||
    (await pasteMermaidText(editor, text, cursorPos))
  )
}

/** The attribute Figma Specs marks its copied blocks with, beside their Markdown as plain text. */
const FIGMA_SPEC_ROOT = 'data-figspec-root-guid'

/** Whether clipboard HTML is blocks copied from a Figma Spec. */
export function isFigmaSpecClipboard(html: string): boolean {
  if (!html.includes(FIGMA_SPEC_ROOT)) return false
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return doc.querySelector(`[${FIGMA_SPEC_ROOT}]`) !== null
}

/**
 * Paste blocks copied from a Figma Spec as a spec of their Markdown, which Figma writes as the
 * plain text beside them; false for any other clipboard.
 */
export async function pasteFigmaSpec(
  editor: Editor,
  { html, text }: { html: string; text: string },
  cursorPos?: Vector
): Promise<boolean> {
  if (!text.trim() || !isFigmaSpecClipboard(html)) return false
  await editor.placeSpecMarkdown(editor.state.currentPageId, pastePoint(editor, cursorPos), text)
  return true
}
