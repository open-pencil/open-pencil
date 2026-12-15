import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codeComponentName,
  codeInstanceFields,
  DEFAULT_CODE_SLOT,
  readCodeComponent,
  withCodeComponent,
  withCodeSlot
} from '@open-pencil/scene-graph/code-components'

import { codeComponentPropsSchema, readElementProps } from './schema'
import type { DesignJSXServices } from './services'
import type { TreeNode } from './tree'

/**
 * `<CodeComponent file="Card.vue" source="…" props={{ title: 'Team' }}>`: a Vue or React
 * component drawn as layers. Rendering makes the instance; the engine's `codeComponent` service
 * draws what the component renders, where components can run.
 */
export const CODE_COMPONENT_ELEMENT = 'code-component'

/** The prop a layer between `<CodeComponent>`'s tags names its slot by; without it, the default. */
export const CODE_SLOT_PROP = 'slot'

/**
 * The props an element takes for being written between the tags of an element named `parent`,
 * besides its own: `slot` inside a `<CodeComponent>`, whose children are its slot content.
 */
export function slotContentProps(parent: string): readonly string[] {
  return parent === 'CodeComponent' ? [CODE_SLOT_PROP] : []
}

/**
 * Marks `layers`, rendered from `content` between a `<CodeComponent>`'s tags, as its slot content,
 * each in the slot its `slot` prop names, sizes them, since the component lays out a box of each
 * one's size, and has the engine draw the instance; false where components cannot run.
 */
export async function drawCodeComponent<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  instance: SceneNode,
  content: readonly TreeNode[],
  layers: readonly SceneNode[]
): Promise<boolean> {
  layers.forEach((layer, index) => {
    const slot = content[index].props[CODE_SLOT_PROP]
    graph.updateNode(layer.id, {
      pluginData: withCodeSlot(layer, typeof slot === 'string' ? slot : DEFAULT_CODE_SLOT)
    })
  })
  if (layers.length > 0) {
    const ids = layers.map((layer) => layer.id)
    await services.prepareFonts?.(graph, ids)
    services.layout(graph, ids)
  }
  return (await services.codeComponent?.(graph, instance.id)) ?? false
}

/** The code instance an element describes, with `layer`'s fields, its sublayers not drawn yet. */
export function renderCodeComponentNode(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  layer: Partial<SceneNode>
): SceneNode {
  const { file, source, props } = readElementProps(codeComponentPropsSchema, tree.props)
  const framework = file === undefined ? undefined : codeComponentFramework(file)
  if (file === undefined || !framework)
    throw new Error('<CodeComponent> needs `file`, the name of a .vue, .tsx, or .jsx file')
  if (source === undefined) throw new Error('<CodeComponent> needs `source`, the file’s text')
  const component = { framework, filename: file, source, props: props ?? {} }
  return graph.createNode('COMPONENT_RENDER', parentId, {
    ...codeInstanceFields(component),
    ...layer,
    pluginData: withCodeComponent({ pluginData: layer.pluginData ?? [] }, component)
  })
}

/**
 * A code instance's own props as `<CodeComponent>` writes them, after its name and position: its
 * file, its source, and the props it renders with when it has any.
 */
export function codeComponentProps(node: SceneNode): Array<[string, unknown]> {
  const component = readCodeComponent(node)
  if (!component) return []
  const props: Array<[string, unknown]> = [
    ['file', component.filename],
    ['source', component.source]
  ]
  if (Object.keys(component.props).length > 0) props.push(['props', component.props])
  return props
}

/** Whether the instance still has the name its file gives it, which `<CodeComponent>` leaves out. */
export function hasCodeComponentName(node: SceneNode): boolean {
  const component = readCodeComponent(node)
  return component !== null && node.name === codeComponentName(component)
}
