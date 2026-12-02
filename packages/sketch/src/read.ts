import { SceneGraph } from '@open-pencil/scene-graph'
import type { FontFamilyStyle } from '@open-pencil/scene-graph/font-style'
import { copySources } from '@open-pencil/scene-graph/instances'
import { internalCanvas } from '@open-pencil/scene-graph/shared-styles'

import { readSketchArchive, type SketchContents } from './archive'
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
 * Builds the scene graph of what a document's archive or the clipboard holds. Shared styles and
 * colour variables come first, so layers link them as they are read; symbols off the pages go on
 * the internal page with the styles, and instances are filled once every symbol is read.
 */
export function buildSketchGraph(
  archive: SketchContents,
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
  return {
    graph,
    skipped: build.skipped,
    overriddenTexts: overriddenCopies(graph, build.overriddenTexts)
  }
}

/**
 * The texts an override changed and every copy of them, as an instance of a symbol holding an
 * overridden text copies it before it is measured.
 */
function overriddenCopies(graph: SceneGraph, overridden: ReadonlySet<string>): string[] {
  const texts: string[] = []
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'TEXT') continue
    if (overridden.has(node.id) || [...copySources(graph, node)].some((id) => overridden.has(id)))
      texts.push(node.id)
  }
  return texts
}

/** Reads a `.sketch` file; throws `SketchFileError` for one it cannot read. */
export function parseSketchFile(
  bytes: Uint8Array,
  options: SketchReadOptions = {}
): SketchReadResult {
  return buildSketchGraph(readSketchArchive(bytes), options)
}
