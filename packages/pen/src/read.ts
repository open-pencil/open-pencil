import * as v from 'valibot'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { FontFamilyStyle } from '@open-pencil/scene-graph/font-style'
import { ownLayerId } from '@open-pencil/scene-graph/instances'
import { internalCanvas } from '@open-pencil/scene-graph/shared-styles'

import { settleDropShadows } from './effects'
import { pathNetwork } from './geometry'
import { removeUnusedIconComponents } from './icons'
import { createImageStore } from './images'
import { importedComponentsInUse, withImports, withLayerIds, type PenImports } from './imports'
import { inLayerThemes, populateInstances } from './instances'
import { packFullSpaceBetween, spreadAround } from './layout'
import { createSceneNode, redrawIconAtLaidOutSize, type Build, type PenIconSource } from './nodes'
import { penPages } from './pages'
import { placeLayers } from './placement'
import { penFileSchema, type PenDocument, type PenNode } from './schema'
import { buildVarContext } from './variables'
import { defineVariantProperties } from './variants'

/** Options for reading a document. */
export interface PenReadOptions {
  /**
   * Lays out the graph's auto layout and text, as `layoutAuthoredNodes` in Core does. Turned and
   * mirrored layers are placed after it, since where they land depends on their final size.
   */
  layout?(graph: SceneGraph): void
  /** The image files the document's paints name, by their URL in it; see `penAssets`. */
  images?: ReadonlyMap<string, Uint8Array>
  /** Where icon glyphs come from; icons are empty frames without it. */
  icons?: PenIconSource
  /**
   * The family and style each bundled font file names itself with, by its `name` in the
   * document's `fonts`. pen.dev registers a bundled file under that name, such as
   * `Geist-SemiBold`, and its text uses it as the family; the text takes the file's own names.
   */
  fonts?: ReadonlyMap<string, FontFamilyStyle>
  /**
   * The documents the document imports, by alias, as `importedDocument` gives them. Their
   * components and variables are the document's under `<alias>:`. The components it uses go on
   * the internal page, as a `.fig` file keeps the library components it uses; the rest of their
   * layers are left out.
   */
  imports?: PenImports
}

function collectComponents(nodes: PenNode[], components: Map<string, PenNode>): void {
  for (const node of nodes) {
    if (node.reusable) components.set(node.id, node)
    if (node.children) collectComponents(node.children, components)
  }
}

/** Whether a group sits in an auto layout's flow, where fitting it changes the layout. */
function groupsInFlow(graph: SceneGraph, groupIds: Iterable<string>): boolean {
  for (const id of groupIds) {
    const group = graph.getNode(id)
    const parent = group?.parentId ? graph.getNode(group.parentId) : undefined
    if (parent && parent.layoutMode !== 'NONE') return true
  }
  return false
}

/**
 * Draws each path in its box once boxes have their final size, which fill and fit sizing only give
 * once laid out, and redraws each icon laying out sized.
 */
function drawAtFinalSize(build: Build, laidOut: boolean, keepEmptyAxes = false): void {
  for (const [id, pen] of build.effective) {
    const node = build.graph.getNode(id)
    if (!node) continue
    if (pen.type === 'path') {
      const network = pathNetwork(pen, node.width, node.height, keepEmptyAxes)
      if (network) node.vectorNetwork = network
    } else if (pen.type === 'icon' && laidOut) {
      // In the themes the icon was read in, which its colour and glyph may take variables from.
      inLayerThemes(build, node, pen.theme, () => redrawIconAtLaidOutSize(node, pen, build))
    }
  }
}

/** A `.pen` document's JSON, validated; throws for text that is not one. */
export function parsePenDocument(json: string): PenDocument {
  const parsed = v.safeParse(penFileSchema, json)
  if (!parsed.success) {
    throw new Error(`Not a .pen document: ${v.summarize(parsed.issues)}`)
  }
  return parsed.output
}

/**
 * Builds the scene graph of a document `parsePenDocument` read. Its layers keep their pen.dev
 * IDs, escaped where one could read as a path inside an instance (`ownLayerId`).
 */
export function buildPenGraph(read: PenDocument, options: PenReadOptions = {}): SceneGraph {
  const graph = new SceneGraph()
  const doc = withLayerIds(read, ownLayerId)

  for (const page of graph.getPages(true)) {
    graph.deleteNode(page.id)
  }

  const imports = new Map(
    [...(options.imports ?? [])].map(([alias, imported]) => [
      alias,
      withLayerIds(imported, ownLayerId)
    ])
  )
  const build: Build = {
    graph,
    ctx: buildVarContext(graph, withImports(doc, imports)),
    images: createImageStore(graph, options.images),
    icons: options.icons,
    fonts: options.fonts ?? new Map(),
    components: new Map(),
    effective: new Map(),
    instances: new Map(),
    placements: new Map(),
    groupIds: new Set(),
    aroundIds: new Set(),
    iconComponents: new Map(),
    iconPageId: null,
    replaced: new Set(),
    copying: new Set(),
    copiedFrom: new Map()
  }
  const importedComponents = new Map<string, PenNode>()
  for (const imported of imports.values()) collectComponents(imported.children, importedComponents)
  collectComponents(doc.children, build.components)
  for (const [id, component] of importedComponents) build.components.set(id, component)

  for (const { name, children } of penPages(doc)) {
    const page = graph.addPage(name)
    for (const child of children) createSceneNode(child, page.id, build)
  }
  const used = importedComponentsInUse(doc, importedComponents)
  if (used.length > 0) {
    const internal = internalCanvas(graph)
    // In document order, so a component defined inside another comes with it, not on its own.
    for (const component of used) {
      if (!graph.getNode(component.id)) createSceneNode(component, internal.id, build)
    }
  }
  populateInstances(build)
  packFullSpaceBetween(graph)
  defineVariantProperties(
    graph,
    [...build.components.values()].filter((component) => component.type === 'variants')
  )
  settleDropShadows(graph)

  // Paths get their geometry at the size they were read at, so layout sees their extent: a Fill
  // path a first pass leaves at no width is not a flat line and fills on the next pass.
  if (options.layout) drawAtFinalSize(build, false, true)
  options.layout?.(graph)
  drawAtFinalSize(build, options.layout !== undefined)
  const spread = options.layout ? spreadAround(graph, [...build.aroundIds]) : false
  placeLayers(graph, build.placements, [...build.groupIds])
  if (options.layout && (spread || groupsInFlow(graph, build.groupIds))) {
    options.layout(graph)
    drawAtFinalSize(build, true)
  }
  removeUnusedIconComponents(build)

  if (graph.getPages(true).length === 0) {
    graph.addPage('Page 1')
  }

  return graph
}

export function parsePenFile(json: string, options: PenReadOptions = {}): SceneGraph {
  return buildPenGraph(parsePenDocument(json), options)
}

export async function readPenFile(file: File, options?: PenReadOptions): Promise<SceneGraph> {
  return parsePenFile(await file.text(), options)
}
