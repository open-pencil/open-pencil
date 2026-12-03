import type { Editor } from '@open-pencil/core'
import { isSVGMarkup } from '@open-pencil/core/io/formats/svg'
import { detectMermaidDiagram } from '@open-pencil/mermaid'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'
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

/**
 * The attribute Figma Specs marks its copied blocks' root with, beside their Markdown as plain
 * text, matched inside a tag as `isDesignClipboardHTML` matches Figma's markers.
 */
const FIGMA_SPEC_ROOT = /<[a-z][^>]*\sdata-figspec-root-guid="/i

/**
 * Whether a clipboard is blocks copied from a Figma Spec whose Markdown a spec can hold; a copy
 * past a spec's length pastes as text, as any other text does.
 */
export function isFigmaSpecPaste({ html, text }: { html: string; text: string }): boolean {
  return FIGMA_SPEC_ROOT.test(html) && text.trim() !== '' && text.length <= MAX_SPEC_SOURCE_LENGTH
}

/**
 * Paste blocks copied from a Figma Spec as a spec of their Markdown, which Figma writes as the
 * plain text beside them; false for any other clipboard, or when the spec could not be placed,
 * which the caller then pastes as text.
 */
export async function pasteFigmaSpec(
  editor: Editor,
  clipboard: { html: string; text: string },
  cursorPos?: Vector
): Promise<boolean> {
  if (!isFigmaSpecPaste(clipboard)) return false
  try {
    await editor.placeSpecMarkdown(
      editor.state.currentPageId,
      pastePoint(editor, cursorPos),
      clipboard.text
    )
    return true
  } catch (error) {
    console.warn('A Figma Spec paste could not be placed as a spec:', error)
    return false
  }
}
