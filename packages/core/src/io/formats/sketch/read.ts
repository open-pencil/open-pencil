import type { SceneGraph } from '@open-pencil/scene-graph'
import type { FontFamilyStyle } from '@open-pencil/scene-graph/font-style'
import {
  buildSketchGraph,
  readSketchArchive,
  readSketchClipboard,
  sketchFontNames,
  type SketchArchive,
  type SketchContents
} from '@open-pencil/sketch'

import type { ReadDocumentInput } from '#core/io/types'
import { layOutPreparedText } from '#core/layout'
import { registerEmbeddedFonts, type EmbeddedFont } from '#core/text/font/embedded'
import { fontManager } from '#core/text/font/manager'
import { prepareGraphFonts } from '#core/text/prepare'

/** The fonts a file embeds, each under every PostScript name its text may use for it. */
function embeddedFonts(archive: SketchArchive): EmbeddedFont[] {
  return archive.fonts.flatMap((reference) => {
    const url = reference.fontData?._ref
    if (!url) return []
    return reference.postscriptNames.map((name) => ({ name, url }))
  })
}

/**
 * The faces the contents' text names by PostScript name: the `known` ones, such as fonts a file
 * embeds, and the others as installed, local, or bundled fonts give them. Sketch's text names a
 * face only so, and the clipboard's carries nothing else to tell its family by.
 */
async function sketchFaces(
  contents: SketchContents,
  known: ReadonlyMap<string, FontFamilyStyle>
): Promise<Map<string, FontFamilyStyle>> {
  const unknown = sketchFontNames(contents).filter((name) => !known.has(name))
  const found = await Promise.all(
    unknown.map(async (name) => [name, await fontManager.faceForPostScriptName(name)] as const)
  )
  const faces = new Map(known)
  for (const [name, face] of found) if (face) faces.set(name, face)
  return faces
}

/**
 * Builds the layers of a document's or the clipboard's contents. They keep the boxes Sketch
 * saved, as a `.fig` file's do, except text an instance overrides: Sketch saves no size for it,
 * so it is measured and the auto layout around it, which Smart Layout became, laid out again.
 */
async function buildSketchLayers(
  contents: SketchContents,
  fonts: ReadonlyMap<string, FontFamilyStyle> = new Map()
): Promise<SceneGraph> {
  const { graph, skipped, overriddenTexts } = buildSketchGraph(contents, {
    fonts: await sketchFaces(contents, fonts)
  })
  if (overriddenTexts.length > 0) {
    await prepareGraphFonts(graph, overriddenTexts)
    layOutPreparedText(graph, overriddenTexts)
  }
  if (skipped.size > 0) {
    const kinds = [...skipped].map(([kind, count]) => `${count} ${kind}`).join(', ')
    console.warn(`Sketch layers not read yet: ${kinds}`)
  }
  return graph
}

/**
 * Reads a `.sketch` file, its embedded fonts registered first so its text names them by their own
 * family and style.
 */
export async function readSketchDocument(input: ReadDocumentInput): Promise<SceneGraph> {
  const archive = readSketchArchive(input.data)
  const fonts = await registerEmbeddedFonts(
    embeddedFonts(archive),
    async (path) => archive.files.get(path) ?? null
  )
  return buildSketchLayers(archive, fonts)
}

/**
 * The layers Sketch put on the clipboard, as its pasteboard type holds them
 * (`SKETCH_PASTEBOARD_TYPE`), on one page with the symbols they use on the internal page.
 */
export function readSketchClipboardLayers(bytes: Uint8Array): Promise<SceneGraph> {
  return buildSketchLayers(readSketchClipboard(bytes))
}
