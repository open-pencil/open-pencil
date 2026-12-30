import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeInstanceFields,
  isCodeInstanceStale,
  readCodeComponent,
  withCodeComponent,
  withCodeRender,
  type CodeComponent,
  type CodeComponentProp
} from '@open-pencil/scene-graph/code-components'
import { computeAbsoluteBounds } from '@open-pencil/scene-graph/geometry'
import { applyGraphTransfer, prepareGraphTransfer } from '@open-pencil/scene-graph/transfer'

/** What a component rendered with its props. */
export interface CodeComponentRender {
  /** The layers of the render, on the first page of a graph. */
  layers: SceneGraph
  /** The props the component declares, where its framework knows them when it runs. */
  props: readonly CodeComponentProp[]
}

/** Renders a component with its props. */
export type CodeComponentRenderer = (component: CodeComponent) => Promise<CodeComponentRender>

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
  component: CodeComponent
): Promise<CodeComponentRender | null> {
  const renderer = installedRenderers.at(-1)
  return renderer ? renderer(component) : null
}

/**
 * Draws a code instance from the component and props it has now; false where nothing can render
 * components, which leaves it as it was.
 */
export async function renderCodeInstance(graph: SceneGraph, id: string): Promise<boolean> {
  const component = readCodeComponent(graph.getNode(id) ?? { pluginData: [] })
  if (!component) throw new Error('The layer is not a code instance')
  const rendered = await renderCodeComponent(component)
  // Deleted, or given another component, while this one rendered.
  if (!rendered || !graph.getNode(id)) return false
  setCodeInstanceLayers(graph, id, rendered)
  return true
}

/** The code instances whose sublayers are not drawn from the component and props they have. */
export function staleCodeInstances(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.type === 'COMPONENT_RENDER' && isCodeInstanceStale(node)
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
 * Replaces a code instance's sublayers with the layers `render` holds, what its component
 * rendered, sizes the instance to them, and records the props the component declared. The layers keep their places relative to
 * each other, their top-left corner at the instance's. The instance is then drawn from the
 * component it has, so set new props before this.
 */
export function setCodeInstanceLayers(
  graph: SceneGraph,
  id: string,
  render: CodeComponentRender
): void {
  const rendered = render.layers
  const instance = graph.getNode(id)
  if (instance?.type !== 'COMPONENT_RENDER') throw new Error('The layer is not a code instance')
  for (const child of graph.getChildren(id)) graph.deleteNode(child.id)

  const [page] = rendered.getPages()
  const roots = rendered.getChildren(page.id)
  if (roots.length === 0) {
    graph.updateNode(id, {
      width: 1,
      height: 1,
      pluginData: withCodeRender(instance, render.props)
    })
    return
  }
  const bounds = computeAbsoluteBounds(roots, (rootId) => rendered.getAbsolutePosition(rootId))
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
  graph.updateNode(id, {
    width: bounds.width,
    height: bounds.height,
    pluginData: withCodeRender(instance, render.props)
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
