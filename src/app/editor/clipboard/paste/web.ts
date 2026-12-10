import { escapeRegExp } from 'es-toolkit'

import type {
  ClipboardSnapshot,
  Editor,
  EditorUndoEntry,
  PastedTextLink,
  PlacementDestination
} from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { loadHTMLImporter } from '@/app/document/io/importer'
import { pageFetch } from '@/app/document/io/url/fetch'
import { importIconMatcher } from '@/app/editor/icons/provider'
import { toast } from '@/app/shell/ui'

import { isDesignClipboardHTML } from '../html'
import { rememberWebClipboard } from '../memory'
import { readWebClipboard } from '../read'
import { pasteClipboardHTML, pastePoint } from './content'

/** What a copy from outside OpenPencil holds: its text and, from a web page, its HTML. */
export interface WebClipboard {
  html: string
  text: string
}

interface HTMLPasteOptions {
  beforePaste?: () => void
  destination?: PlacementDestination
}

/** The undo entry Core records for a text paste, which Paste as layers takes back. */
const PASTE_TEXT_LABEL = 'Paste text'

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

function linkURL(href: string): string | null {
  try {
    return LINK_PROTOCOLS.has(new URL(href).protocol) ? href : null
  } catch {
    return null
  }
}

function parseHTML(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html')
}

/**
 * Whether copied text is HTML source, as copied from an editor: it starts with a tag and parses
 * to elements. Its own HTML then is the editor's highlighted rendering, not the markup.
 */
export function isHTMLMarkup(text: string): boolean {
  const trimmed = text.trimStart()
  if (!/^<[a-zA-Z!]/.test(trimmed)) return false
  return parseHTML(trimmed).body.children.length > 0
}

/**
 * The HTML that Paste as layers lays out: copied HTML source as written, else what a web page
 * put on the clipboard. Null when the copy holds neither.
 */
export function layerMarkup({ html, text }: WebClipboard): string | null {
  if (isHTMLMarkup(text)) return text
  return html.trim().length > 0 ? html : null
}

function collapseSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The words, matched across any run of whitespace, as the page's text and its plain text differ. */
function wordsPattern(words: string): RegExp {
  return new RegExp(words.split(' ').map(escapeRegExp).join('\\s+'), 'g')
}

/** Elements whose text the page does not show, so it is not in the copied plain text. */
const UNSHOWN_TAGS = new Set(['head', 'noscript', 'script', 'style', 'template', 'title'])

function isUnshown(element: Element): boolean {
  if (UNSHOWN_TAGS.has(element.tagName.toLowerCase()) || element.hasAttribute('hidden')) return true
  return element instanceof HTMLElement && element.style.display === 'none'
}

/**
 * The page's links, each with the shown text before it: what the copied plain text holds of the
 * page, as hidden elements and scripts leave nothing there.
 */
function linksWithShownText(document: Document): { anchor: Element; before: string }[] {
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) =>
        node instanceof Element && isUnshown(node)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT
    }
  )
  const links: { anchor: Element; before: string }[] = []
  let shown = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      if (node.matches('a[href]')) links.push({ anchor: node, before: shown })
    } else {
      shown += node.textContent ?? ''
    }
  }
  return links
}

/**
 * The copied text with the links its page had, as Figma keeps them on paste. Each `<a href>` is
 * found as the same occurrence of its words in the text as in the shown text of the page, so a
 * repeated word links where the page linked it and a line break inside the link does not lose
 * it. Like Figma, only the copied plain text is pasted; a copy of HTML alone pastes no text.
 */
export function pastedText({ html, text }: WebClipboard): {
  text: string
  links: PastedTextLink[]
} {
  const links: PastedTextLink[] = []
  if (!html || text.length === 0 || isHTMLMarkup(text)) return { text, links }
  // The plain text is scanned once for each link text, however many links share it.
  const matches = new Map<string, RegExpExecArray[]>()
  const matchesOf = (words: string) => {
    let found = matches.get(words)
    if (!found) {
      found = [...text.matchAll(wordsPattern(words))]
      matches.set(words, found)
    }
    return found
  }
  for (const { anchor, before } of linksWithShownText(parseHTML(html))) {
    const words = collapseSpace(anchor.textContent)
    const url = linkURL(anchor.getAttribute('href') ?? '')
    if (!words || !url) continue
    const occurrence = collapseSpace(before).match(wordsPattern(words))?.length ?? 0
    const match = matchesOf(words).at(occurrence)
    if (match?.index !== undefined) links.push({ start: match.index, length: match[0].length, url })
  }
  return { text, links }
}

/**
 * Whether pasting as text should offer layers: the copy is HTML source, or its HTML lays boxes
 * out. A sentence copied from a page or a document carries text styling only, so it does not.
 */
export async function offersLayers(clipboard: WebClipboard): Promise<boolean> {
  if (isHTMLMarkup(clipboard.text)) return true
  if (clipboard.html === '') return false
  const { browserHTMLHasBoxes } = await loadHTMLImporter()
  return browserHTMLHasBoxes(clipboard.html)
}

/**
 * The layers HTML makes, laid out as a browser would at the width of the frame they go into, or
 * the import viewport on the canvas. The destination is read before layout and again after it,
 * and the HTML laid out again until neither it nor its width changed meanwhile.
 */
async function prepareLayers(
  editor: Editor,
  markup: string,
  destination?: HTMLPasteOptions['destination']
): Promise<ClipboardSnapshot | null> {
  const { HTML_IMPORT_VIEWPORT, browserHTMLToDesignDocument, loadPageFontFaces } =
    await loadHTMLImporter()
  // Each further pass needs the destination to change again while the HTML is laid out.
  for (;;) {
    const target = editor.htmlPasteTarget(destination)
    const width = target.width ?? HTML_IMPORT_VIEWPORT.width
    const fetch = pageFetch()
    const styled = await browserHTMLToDesignDocument(markup, {
      compute: { layout: true, viewport: { width, height: HTML_IMPORT_VIEWPORT.height } },
      // Pictures and fonts a copied page uses by web address come with its layers.
      fetch
    })
    const snapshot = await editor.prepareStyledHTML(styled, {
      matchIcon: importIconMatcher(editor),
      pageFamilies: await loadPageFontFaces(styled, fetch)
    })
    const now = editor.htmlPasteTarget(destination)
    if (now.id === target.id && now.width === target.width) return snapshot
  }
}

/**
 * Pastes HTML as layers centred on the point. The layers are built first, so `beforePaste`, which
 * the notice uses to take its text back, runs only once there is something to paste instead.
 */
export async function pasteHTMLAsLayers(
  editor: Editor,
  markup: string,
  cursorPos?: Vector,
  { beforePaste, destination }: HTMLPasteOptions = {}
): Promise<boolean> {
  const point = pastePoint(editor, cursorPos)
  let snapshot: ClipboardSnapshot | null
  try {
    snapshot = await prepareLayers(editor, markup, destination)
  } catch (error) {
    if (destination) throw error
    const reason = errorMessage(error)
    toast.error(messageStores.files.get().htmlPasteFailed({ error: reason }))
    return true
  }
  if (!snapshot) {
    toast.info(messageStores.files.get().htmlPasteEmpty)
    return true
  }
  beforePaste?.()
  await editor.pasteSnapshot(snapshot, point, { destination })
  return true
}

/**
 * Pastes a copy from outside OpenPencil as text, as Figma does. When its HTML lays boxes out, a
 * notice offers to paste it as layers instead, taking the text back first.
 */
export async function pasteWebClipboard(
  editor: Editor,
  clipboard: WebClipboard,
  cursorPos?: Vector
): Promise<boolean> {
  const { text, links } = pastedText(clipboard)
  const { x, y } = pastePoint(editor, cursorPos)
  rememberWebClipboard(clipboard.html, clipboard.text)
  const markup = layerMarkup(clipboard)
  // A laid-out copy without text, such as an empty card, has nothing to paste but its layers.
  if (text.trim().length === 0) {
    const offered = markup !== null && (await offersLayers(clipboard).catch(() => false))
    return offered && markup ? pasteHTMLAsLayers(editor, markup, { x, y }) : false
  }
  const pastedId = await editor.pasteText(text, x, y, links)
  if (!pastedId || !markup) return pastedId !== null
  // The step this paste made, which the offer and its undo are about, whatever is pasted later.
  // `pasteText` selects its text and records its step together, so while the text is still the
  // whole selection, no later paste has recorded one since.
  const selected = editor.state.selectedIds
  const own = selected.size === 1 && selected.has(pastedId)
  const step =
    own && editor.undo.undoLabel === PASTE_TEXT_LABEL ? (editor.undo.peekUndo() ?? null) : null
  // The text is in first; the offer of layers waits for the importer, which may load slowly or
  // not at all, and shows only while that paste is still the last edit.
  void offerLayers(editor, clipboard, markup, { step, pastedId }, { x, y })
  return true
}

/**
 * Whether the paste that made `step` is still the last edit, with the text it pasted, `pastedId`,
 * selected as the paste left it. A later paste of text has the same label but is another step.
 */
function isLastTextPaste(editor: Editor, step: EditorUndoEntry | null, pastedId: string): boolean {
  const selected = editor.state.selectedIds
  return (
    step !== null &&
    editor.undo.peekUndo() === step &&
    selected.size === 1 &&
    selected.has(pastedId)
  )
}

/**
 * Offers to paste the clipboard's HTML as layers in place of the text just pasted, when the HTML
 * lays boxes out and that paste is still the last edit.
 */
async function offerLayers(
  editor: Editor,
  clipboard: WebClipboard,
  markup: string,
  { step, pastedId }: { step: EditorUndoEntry | null; pastedId: string },
  point: Vector
): Promise<void> {
  if (!(await offersLayers(clipboard).catch(() => false))) return
  if (!isLastTextPaste(editor, step, pastedId)) return
  // Only the paste this notice is about is taken back, while it is still the last edit.
  const takeBackText = () => {
    if (isLastTextPaste(editor, step, pastedId)) editor.undoAction()
  }
  toast.info(messageStores.files.get().pastedAsText, {
    label: messageStores.menu.get().pasteAsLayers,
    run: (toastId) => {
      toast.remove(toastId)
      void pasteHTMLAsLayers(editor, markup, point, { beforePaste: takeBackText })
    }
  })
}

/**
 * Paste as layers: lays the clipboard's HTML out as layers, as HTML import does. Layers copied
 * here or from Figma paste as they always do, and a clipboard without HTML says so.
 */
export async function pasteClipboardAsLayers(editor: Editor, cursorPos?: Vector): Promise<void> {
  const clipboard = await readWebClipboard()
  if (isDesignClipboardHTML(clipboard.html)) {
    await pasteClipboardHTML(editor, clipboard.html, cursorPos)
    return
  }
  const markup = layerMarkup(clipboard)
  if (!markup) {
    toast.info(messageStores.files.get().noHTMLToPasteAsLayers)
    return
  }
  await pasteHTMLAsLayers(editor, markup, cursorPos)
}
