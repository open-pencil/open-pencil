import type { SceneGraph } from '@open-pencil/scene-graph'
import { buildSketchGraph, readSketchArchive, type SketchArchive } from '@open-pencil/sketch'

import type { ReadDocumentInput } from '#core/io/types'
import { registerEmbeddedFonts, type EmbeddedFont } from '#core/text/font/embedded'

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
 * family and style. Its layers keep the boxes Sketch saved, as a `.fig` file's do.
 */
export async function readSketchDocument(input: ReadDocumentInput): Promise<SceneGraph> {
  const archive = readSketchArchive(input.data)
  const fonts = await registerEmbeddedFonts(
    embeddedFonts(archive),
    async (path) => archive.files.get(path) ?? null
  )
  const { graph, skipped } = buildSketchGraph(archive, { fonts })
  if (skipped.size > 0) {
    const kinds = [...skipped].map(([kind, count]) => `${count} ${kind}`).join(', ')
    console.warn(`Sketch layers not read yet: ${kinds}`)
  }
  return graph
}
