import type { SceneGraph } from '@open-pencil/scene-graph'
import { buildSketchGraph, readSketchArchive, type SketchArchive } from '@open-pencil/sketch'

import type { ReadDocumentInput } from '#core/io/types'
import { layOutPreparedText } from '#core/layout'
import { registerEmbeddedFonts, type EmbeddedFont } from '#core/text/font/embedded'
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
 * Reads a `.sketch` file, its embedded fonts registered first so its text names them by their own
 * family and style. Its layers keep the boxes Sketch saved, as a `.fig` file's do, except text an
 * instance overrides: Sketch saves no size for it, so it is measured and the auto layout around
 * it, which Smart Layout became, laid out again.
 */
export async function readSketchDocument(input: ReadDocumentInput): Promise<SceneGraph> {
  const archive = readSketchArchive(input.data)
  const fonts = await registerEmbeddedFonts(
    embeddedFonts(archive),
    async (path) => archive.files.get(path) ?? null
  )
  const { graph, skipped, overriddenTexts } = buildSketchGraph(archive, { fonts })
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
