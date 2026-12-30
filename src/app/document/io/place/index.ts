import { useFileDialog } from '@vueuse/core'

import type { Editor } from '@open-pencil/core'
import {
  CODE_COMPONENT_EXTENSIONS,
  isCodeComponentFile
} from '@open-pencil/scene-graph/code-components'
import { IMPORTABLE_RASTER_TYPES } from '@open-pencil/scene-graph/images'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { filterCanvasFiles } from '@open-pencil/vue/canvas/drop'

import { placeCodeComponent } from '@/app/code/components/place/components'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { pastePoint } from '@/app/editor/clipboard/paste/content'
import { pasteHTMLAsLayers } from '@/app/editor/clipboard/paste/web'
import { isDesignMarkdownFileName } from '@/app/editor/tokens/design-tokens'
import {
  DOM_DOCUMENT_EXTENSIONS,
  isDOMDocumentFile,
  isMarkdownFile,
  MARKDOWN_EXTENSIONS
} from '@/app/shell/menu/files'
import { showsDocument } from '@/app/tabs'

import { reportPlacementFailure } from './notify'

/** The space between specs placed together from several Markdown files. */
const PLACED_SPEC_GAP = 40

/**
 * Places files on the current page at `point`: images, SVG, and Lottie animations as the canvas
 * places them, HTML pages as their layers, laid out as HTML import lays them out, as pasting HTML
 * does, Markdown as a spec, and Vue and React component files as code instances. Other files are
 * left out.
 */
export async function placeFiles(
  editor: Editor,
  files: readonly File[],
  point: Vector
): Promise<void> {
  const pages = files.filter((file) => isDOMDocumentFile(file.name))
  const specs = files.filter((file) => isMarkdownFile(file.name))
  const htmlDestination = pages.length > 0 ? editor.capturePlacementDestination() : undefined
  const pageDestination = editor.capturePlacementDestination(editor.state.currentPageId)
  const shown = filterCanvasFiles(files)
  if (shown.length > 0) {
    await editor.placeFiles(shown, point.x, point.y).catch((error: unknown) => {
      reportPlacementFailure(shown.map((file) => file.name).join(', '), error)
    })
  }
  // Each page on its own, so one that cannot be read is reported and the rest still land.
  for (const page of pages) {
    try {
      await pasteHTMLAsLayers(editor, await page.text(), point, { destination: htmlDestination })
    } catch (error) {
      reportPlacementFailure(page.name, error)
    }
  }
  // Markdown becomes a spec named after its file, the first with its top-left at the point and
  // each next one to the right of the last, so they don't cover each other.
  let x = point.x
  for (const file of specs) {
    try {
      const name = file.name.replace(/\.(md|markdown)$/i, '')
      const at = { x, y: point.y }
      // A DESIGN.md keeps its front matter and the document's tokens in step.
      const spec = await editor.placeSpecMarkdown(pageDestination, at, await file.text(), {
        name,
        designSystem: isDesignMarkdownFileName(file.name)
      })
      x += spec.width + PLACED_SPEC_GAP
    } catch (error) {
      reportPlacementFailure(file.name, error)
    }
  }
  // A component file becomes a code instance, placed after the specs so nothing covers it.
  for (const file of files.filter((candidate) => isCodeComponentFile(candidate.name))) {
    try {
      const id = await placeCodeComponent(
        editor,
        { name: file.name, source: await file.text() },
        { x, y: point.y },
        pageDestination
      )
      x += (editor.graph.getNode(id)?.width ?? 0) + PLACED_SPEC_GAP
    } catch (error) {
      reportPlacementFailure(file.name, error)
    }
  }
}

/**
 * What File → Place… offers: the images, SVG, and Lottie animations the canvas places, HTML
 * pages, Markdown, and Vue and React component files.
 */
const PLACEABLE = [
  ...IMPORTABLE_RASTER_TYPES,
  '.svg',
  '.json',
  '.lottie',
  ...[...DOM_DOCUMENT_EXTENSIONS, ...MARKDOWN_EXTENSIONS, ...CODE_COMPONENT_EXTENSIONS].map(
    (extension) => `.${extension}`
  )
].join(',')

const placeDialog = useFileDialog({ accept: PLACEABLE, multiple: true, reset: true })

placeDialog.onChange((files) => {
  if (!files || files.length === 0 || !showsDocument()) return
  const editor = getActiveEditorStore()
  void placeFiles(editor, Array.from(files), pastePoint(editor))
})

/**
 * File → Place…: picks images, SVG, Lottie animations, HTML pages, or Markdown and places them in
 * the view.
 */
export function createPlaceMenuActions() {
  return {
    place: () => {
      if (showsDocument()) placeDialog.open()
    }
  }
}
