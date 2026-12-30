import { stateStylesToCSS } from '#dom-css/behaviours/states/css'
import { restLayerOf, stateStyles } from '#dom-css/behaviours/states/model'
import { stateStylesToTailwind } from '#dom-css/behaviours/states/tailwind'
import type { StateElement, StateNode, StateStyles } from '#dom-css/behaviours/states/types'
import { DesignTokens } from '#dom-css/tokens/references'
import type { DesignDocument, DesignElement, DesignNode } from '#dom-css/types'
import { zip } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isOverlayKind, readBehaviour } from '@open-pencil/scene-graph/behaviours'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { appendAll } from '@open-pencil/std/arrays'

import { assetFiles, type ExportHTMLFile } from '../bundle/files'
import { serializedElements, serializeHTML } from '../html'
import { containsLottie, LOTTIE_SCRIPT } from '../lottie'
import type { ProjectionServices } from '../projection'
import { claimName, identifierName } from '../storybook/names'
import { drawsAsMain } from './drawn'
import {
  componentModel,
  type ComponentGeneratorOptions,
  type ComponentModel,
  type GeneratedComponent
} from './model'
import { reactComponent } from './react'
import { ownerId } from './references'
import { vueComponent } from './vue'

/** The frameworks a layer can be generated as a component for. */
export const LAYER_COMPONENT_FRAMEWORKS = ['vue', 'react'] as const
export type LayerComponentFramework = (typeof LAYER_COMPONENT_FRAMEWORKS)[number]

/** A layer as a component: its name and the files that make it up. */
export interface LayerComponent {
  name: string
  layerId: string
  files: GeneratedComponent['files']
}

/**
 * The slots a component's behaviour draws its parts in, which stay layers of its own whatever
 * they show; an overlay's trigger may be another component, so an overlay has none.
 */
function partSlots(layer: SceneNode | undefined): ReadonlySet<string> {
  const behaviour = layer && readBehaviour(layer)
  if (!behaviour || isOverlayKind(behaviour.kind)) return new Set()
  return new Set(Object.values(behaviour.parts))
}

/**
 * The components the instances below `layerIds` are drawn as, each a set or a component that
 * stands alone, found once, with the components their own instances use after them. An instance
 * changed beyond its properties draws its own layers, and so do one an instance-swap property
 * swaps, which holds the caller's content, and one a behaviour draws a part in, so what those
 * use is found instead.
 */
function usedComponents(graph: SceneGraph, layerIds: readonly string[]): SceneNode[] {
  const found = new Map<string, SceneNode>()
  const visit = (id: string, parts: ReadonlySet<string>) => {
    for (const child of graph.getChildren(id)) {
      const drawn =
        child.componentPropertyReferences.some(
          (reference) => reference.field === 'INSTANCE_SWAP'
        ) || parts.has(slotPropertyId(child) ?? '')
      const main =
        child.type === 'INSTANCE' && !drawn ? instanceMainComponent(graph, child) : undefined
      const owner = main && drawsAsMain(graph, child, main) && graph.getNode(ownerId(graph, main))
      if (!owner) {
        visit(child.id, parts)
        continue
      }
      if (found.has(owner.id)) continue
      found.set(owner.id, owner)
      visit(owner.id, partSlots(owner))
    }
  }
  for (const id of layerIds) visit(id, partSlots(graph.getNode(id)))
  return [...found.values()]
}

/** The custom properties a Tailwind token stylesheet declares in `@theme`, for its utilities. */
const themeVariables = (graph: SceneGraph) => new DesignTokens(graph).themeVariables()

/**
 * Each layer as a Vue or React component, as the Storybook export generates a component set's:
 * a component set with its variants as props and its behaviour's parts, and any other layer as
 * a plain component of the elements it draws. The components their instances use come after
 * them, and an instance is that component with the values it shows as props rather than its
 * layers. Names stay distinct across the components.
 */
export async function layerComponents(
  graph: SceneGraph,
  layerIds: readonly string[],
  framework: LayerComponentFramework,
  options: ProjectionServices & ComponentGeneratorOptions = {}
): Promise<LayerComponent[]> {
  const generate = framework === 'vue' ? vueComponent : reactComponent
  const requested = layerIds.flatMap((id) => graph.getNode(id) ?? [])
  const requestedIds = new Set(requested.map((layer) => layer.id))
  const layers = [
    ...requested,
    ...usedComponents(graph, layerIds).filter((owner) => !requestedIds.has(owner.id))
  ]
  const taken = new Set<string>()
  const names = new Map(
    layers.map((layer) => [layer.id, claimName(identifierName(layer.name, 'Component'), taken)])
  )
  const model = (layer: SceneNode, references?: ReadonlyMap<string, ComponentModel>) =>
    componentModel(graph, layer, {
      vectorElement: options.vectorElement,
      maskImage: options.maskImage,
      lottieFile: options.lottieFile,
      name: names.get(layer.id),
      references
    })
  // Built alone first, so each knows its props, then knowing the others, so an instance of one
  // uses it, as the Storybook export does.
  const alone = new Map<string, ComponentModel>()
  for (const layer of layers) {
    if (layer.type !== 'COMPONENT' && layer.type !== 'COMPONENT_SET') continue
    const built = model(layer)
    if (built) alone.set(layer.id, built)
  }
  const generatorOptions = {
    styling: options.styling,
    themeVariables: options.themeVariables ?? themeVariables(graph)
  }
  const components: LayerComponent[] = []
  for (const layer of layers) {
    const built = model(layer, alone)
    if (!built) continue
    const { files } = await generate(built, generatorOptions)
    components.push({ name: built.name, layerId: layer.id, files })
  }
  return components
}

/** Layers as HTML and the stylesheet that styles it, and the images it points at. */
export interface LayerMarkup {
  html: string
  /** The layer each element of `html` draws, in the order they open, `null` for none. */
  layerIds: (string | null)[]
  css: string
  images: ExportHTMLFile[]
  /** The scripts the page runs after its markup, such as the one that plays its animations. */
  scripts: string[]
}

/** The state element each element of markup built from it draws, which it builds one for one. */
function drawnBy(
  state: StateNode,
  design: DesignNode,
  found: Map<DesignElement, StateElement>
): void {
  if (state.type === 'text' || design.type === 'text') return
  found.set(design, state)
  for (const [child, built] of zip(state.children, design.children)) drawnBy(child, built, found)
}

/** The layer of each element `serializeHTML` writes for the document, in the order they open. */
function markupLayers(
  graph: SceneGraph,
  styles: StateStyles,
  document: DesignDocument,
  states: ReadonlyMap<DesignElement, StateElement>
) {
  return serializedElements(document).map((element) => {
    const state = element && states.get(element)
    return (state && restLayerOf(graph, styles, state)) ?? null
  })
}

/**
 * Layers as indented HTML with a readable class per layer and one stylesheet, as the generated
 * components draw them, or with Tailwind utilities in place of the classes and no stylesheet.
 * Images are files under `assetBasePath` rather than inlined.
 */
export async function layerMarkup(
  graph: SceneGraph,
  layerIds: readonly string[],
  options: ProjectionServices & ComponentGeneratorOptions & { assetBasePath?: string } = {}
): Promise<LayerMarkup> {
  const theme = options.themeVariables ?? themeVariables(graph)
  const taken = new Set<string>()
  const html: string[] = []
  const layers: (string | null)[] = []
  const css: string[] = []
  const assets = assetFiles(options.assetBasePath ?? 'assets')
  let plays = false
  for (const layerId of layerIds) {
    const layer = graph.getNode(layerId)
    const styles = layer && stateStyles(graph, layer, options)
    if (!layer || !styles) continue
    // Two layers named alike would share class names, and their rules would collide.
    const name = claimName(styles.name, taken, { separator: ' ' })
    const named = { ...styles, name }
    const sheet =
      options.styling && options.styling !== 'css'
        ? {
            document: stateStylesToTailwind(named, { themeVariables: theme }),
            css: ''
          }
        : await stateStylesToCSS(named)
    const { document } = sheet
    // Images and animations become files before the markup is written, as one set for the page.
    const page = { ...document, children: document.children.map(assets.extract) }
    const states = new Map<DesignElement, StateElement>()
    for (const root of page.children) drawnBy(styles.root, root, states)
    // Layers are placed by flex, grid, or absolute position, so whitespace between them changes
    // nothing. Inside a text, the only layer that sets `white-space`, it would show.
    const indent = (element: DesignElement) => !states.get(element)?.base['white-space']
    html.push(serializeHTML(page, { indent }))
    plays ||= containsLottie(document.children)
    appendAll(layers, markupLayers(graph, named, page, states))
    if (sheet.css) css.push(assets.extractCSS(sheet.css))
  }
  return {
    html: html.join('\n\n'),
    layerIds: layers,
    css: css.join('\n'),
    images: assets.files,
    scripts: plays ? [LOTTIE_SCRIPT] : []
  }
}
