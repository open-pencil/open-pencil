import { SceneGraph } from '@open-pencil/scene-graph'
import type { FontFamilyStyle } from '@open-pencil/scene-graph/font-style'
import { internalCanvas } from '@open-pencil/scene-graph/shared-styles'

import { readSketchArchive, type SketchArchive } from './archive'
import { createAssets } from './assets'
import type { Build } from './fields'
import { createImageStore } from './images'
import { createChildren, fitAddedContainers, frame } from './layers'
import { populateInstances } from './symbols'
import { createFonts } from './text'

export interface SketchReadOptions {
  /**
   * The family and style of faces by the PostScript names the document's text uses, as the host
   * knows them, such as from the fonts the file embeds. Others are named from the document.
   */
  fonts?: ReadonlyMap<string, FontFamilyStyle>
}

export interface SketchReadResult {
  graph: SceneGraph
  /**
   * What the reader leaves out, by kind: layers by Sketch class, such as `slice`, and overrides by
   * property, such as `override isVisible`.
   */
  skipped: ReadonlyMap<string, number>
  /**
   * Texts an override gave other content or another style. Sketch measures them again and lets
   * Smart Layout move what holds them, which a host that measures text does by laying them out.
   */
  overriddenTexts: readonly string[]
}

/**
 * Builds the scene graph of an archive `readSketchArchive` read. Shared styles and colour
 * variables come first, so layers link them as they are read; symbols copied from libraries go on
 * the internal page with the styles, and instances are filled once every symbol is read.
 */
export function buildSketchGraph(
  archive: SketchArchive,
  options: SketchReadOptions = {}
): SketchReadResult {
  const graph = new SceneGraph()
  for (const page of graph.getPages(true)) graph.deleteNode(page.id)
  graph.documentColorSpace = archive.displayP3 ? 'display-p3' : 'srgb'

  const images = createImageStore(graph, archive.files)
  const fonts = createFonts(archive.fonts, options.fonts ?? new Map())
  const build: Build = {
    graph,
    images,
    fonts,
    assets: createAssets(graph, archive, images, fonts),
    components: new Map(),
    masters: new Map(),
    sources: new Map(),
    pending: new Map(),
    fitted: [],
    skipped: new Map(),
    overriddenTexts: new Set()
  }
  for (const page of archive.pages) {
    const canvas = graph.addPage(page.name)
    createChildren(page.layers, canvas.id, build)
  }
  if (archive.librarySymbols.length > 0) {
    const internal = internalCanvas(graph)
    for (const master of archive.librarySymbols) frame(master, internal.id, build)
  }
  populateInstances(build)
  fitAddedContainers(build)
  if (graph.getPages().length === 0) graph.addPage('Page 1')
  const overriddenTexts = [...build.overriddenTexts].filter((id) => graph.getNode(id))
  return { graph, skipped: build.skipped, overriddenTexts }
}

/** Reads a `.sketch` file; throws `SketchFileError` for one it cannot read. */
export function parseSketchFile(
  bytes: Uint8Array,
  options: SketchReadOptions = {}
): SketchReadResult {
  return buildSketchGraph(readSketchArchive(bytes), options)
}
