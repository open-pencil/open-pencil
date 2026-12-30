import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentKey,
  codeInstanceFields,
  codeInstanceKey,
  codeSlotBoxes,
  codeSlotPlaceholderLayer,
  isCodeInstanceStale,
  readCodeComponent,
  readCodeSlot,
  UNDRAWN_COMPONENT_RENDER_SIZE,
  withCodeComponent,
  withCodeRender,
  type CodeComponent,
  type CodeComponentProp,
  type CodeSlotBox
} from '@open-pencil/scene-graph/code-components'
import { computeAbsoluteBounds } from '@open-pencil/scene-graph/geometry'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { applyGraphTransfer, prepareGraphTransfer } from '@open-pencil/scene-graph/transfer'

/** What a component rendered with its props. */
export interface CodeComponentRender {
  /** The layers of the render, on the first page of a graph. */
  layers: SceneGraph
  /** The props the component declares, where its framework knows them when it runs. */
  props: readonly CodeComponentProp[]
  /** The slots the component's source declares, where it names them. */
  slots?: readonly string[]
}

/**
 * Renders a component with its props and its slot content, each slot layer as an element of the
 * layer's size whose `id` is `codeSlotPlaceholderId` of the layer's.
 */
export type CodeComponentRenderer = (
  component: CodeComponent,
  slots: readonly CodeSlotBox[]
) => Promise<CodeComponentRender>

const installedRenderers: CodeComponentRenderer[] = []

/**
 * Makes `renderer` what draws code components until the returned function uninstalls it, when
 * the most recent one still installed takes over. Components run in a browser, so an engine
 * without one installs none and its code instances stay undrawn.
 */
export function installCodeComponentRenderer(renderer: CodeComponentRenderer): () => void {
  installedRenderers.push(renderer)
  return () => {
    const index = installedRenderers.lastIndexOf(renderer)
    if (index !== -1) installedRenderers.splice(index, 1)
  }
}

/**
 * What the installed renderer draws for `component`, or null where none is installed. A component
 * that fails to compile or mount rejects with why.
 */
export async function renderCodeComponent(
  component: CodeComponent,
  slots: readonly CodeSlotBox[] = []
): Promise<CodeComponentRender | null> {
  const renderer = installedRenderers.at(-1)
  return renderer ? renderer(component, slots) : null
}

/**
 * Draws a code instance from the component, props, and slot content it has now; false where
 * nothing can render components, which leaves it as it was.
 */
export async function renderCodeInstance(graph: SceneGraph, id: string): Promise<boolean> {
  const node = graph.getNode(id)
  const component = node && readCodeComponent(node)
  if (!component) throw new Error('The layer is not a code instance')
  const slots = codeSlotBoxes(graph, id)
  const key = codeComponentKey(component, slots)
  const rendered = await renderCodeComponent(component, slots)
  const now = graph.getNode(id)
  // Deleted, or given another component, props or slot content, while this one rendered: what
  // rendered is not what it has, so it stays as it was.
  if (!rendered || !now || codeInstanceKey(graph, now) !== key) return false
  setCodeInstanceLayers(graph, id, rendered)
  return true
}

/**
 * The code instances whose sublayers are not drawn from the component, props, and slot content
 * they have.
 */
export function staleCodeInstances(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.type === 'COMPONENT_RENDER' && isCodeInstanceStale(graph, node)
  )
}

/**
 * A new code instance for `component`, without sublayers: draw what the component rendered with
 * `setCodeInstanceLayers`.
 */
export function createCodeInstance(
  graph: SceneGraph,
  parentId: string,
  component: CodeComponent,
  props: Partial<SceneNode> = {}
): SceneNode {
  return graph.createNode('COMPONENT_RENDER', parentId, {
    ...codeInstanceFields(component),
    ...props,
    pluginData: withCodeComponent({ pluginData: props.pluginData ?? [] }, component)
  })
}

/**
 * Where each slot layer goes: the place on the page of the layer that stands in for it in
 * `rendered`. The stand-ins stay among the rendered layers as empty boxes, so layout run over
 * them later keeps the room the component gave its slot content.
 */
function slotPlaces(rendered: SceneGraph, pageId: string): Map<string, Vector> {
  const places = new Map<string, Vector>()
  const visit = (id: string) => {
    for (const child of rendered.getChildren(id)) {
      const layerId = codeSlotPlaceholderLayer(child.name)
      if (layerId === undefined) visit(child.id)
      else places.set(layerId, rendered.getAbsolutePosition(child.id))
    }
  }
  visit(pageId)
  return places
}

/**
 * Replaces the sublayers a code instance drew with the layers `render` holds, what its component
 * rendered, sizes the instance to them, and records the props the component declared. The layers
 * keep their places relative to each other, their top-left corner at the instance's. Its slot
 * content stays, above what was rendered, each layer where the render placed it. The instance is
 * then drawn from the component and slot content it has, so set new props before this; or from
 * what `drawnFrom` is the `codeComponentKey` of, where the render was asked for with other slot
 * content than the instance has by now, which leaves it stale.
 */
export function setCodeInstanceLayers(
  graph: SceneGraph,
  id: string,
  render: CodeComponentRender,
  drawnFrom?: string
): void {
  const rendered = render.layers
  const instance = graph.getNode(id)
  if (instance?.type !== 'COMPONENT_RENDER') throw new Error('The layer is not a code instance')
  const content = graph.getChildren(id).filter((child) => readCodeSlot(child) !== null)
  for (const child of graph.getChildren(id)) {
    if (readCodeSlot(child) === null) graph.deleteNode(child.id)
  }

  const [page] = rendered.getPages()
  const roots = rendered.getChildren(page.id)
  const bounds =
    roots.length > 0
      ? computeAbsoluteBounds(roots, (rootId) => rendered.getAbsolutePosition(rootId))
      : { x: 0, y: 0, width: 1, height: 1 }
  const places = slotPlaces(rendered, page.id)
  if (roots.length > 0) {
    const plan = prepareGraphTransfer({
      source: rendered,
      rootIds: roots.map((root) => root.id),
      // The internal pages hold what the layers draw from, such as components.
      dependencyPageIds: rendered
        .getPages(true)
        .filter((other) => other.internalOnly)
        .map((other) => other.id),
      target: graph,
      parentId: id
    })
    const rootIds = new Set(plan.rootIds)
    for (const node of plan.nodes) {
      if (!rootIds.has(node.id)) continue
      node.props.x = (node.props.x ?? 0) - bounds.x
      node.props.y = (node.props.y ?? 0) - bounds.y
    }
    applyGraphTransfer(graph, plan)
  }
  for (const layer of content) {
    const place = places.get(layer.id)
    // A layer the component gave no place, as content of a slot it does not render, stays put.
    if (place) graph.updateNode(layer.id, { x: place.x - bounds.x, y: place.y - bounds.y })
    graph.insertChildAt(layer.id, id, graph.getChildren(id).length - 1)
  }
  // One that takes no room, as a closed dialog or an empty table row, keeps enough to be
  // seen and picked on the canvas.
  const side = (size: number) =>
    roots.length === 0 || size < 1 ? UNDRAWN_COMPONENT_RENDER_SIZE : size
  graph.updateNode(id, {
    width: side(bounds.width),
    height: side(bounds.height),
    pluginData: withCodeRender(graph, instance, render.props, render.slots, drawnFrom)
  })
}

/** The instance's plugin data with its component's props replaced. */
export function withCodeInstanceProps(
  instance: SceneNode,
  props: CodeComponent['props']
): SceneNode['pluginData'] {
  const component = readCodeComponent(instance)
  if (!component) throw new Error('The layer is not a code instance')
  return withCodeComponent(instance, { ...component, props })
}
