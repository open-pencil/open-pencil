import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codeComponentName,
  codeInstanceFields,
  readCodeComponent,
  withCodeComponent
} from '@open-pencil/scene-graph/code-components'

import { codeComponentPropsSchema, readElementProps } from './schema'
import type { TreeNode } from './tree'

/**
 * `<CodeComponent file="Card.vue" source="…" props={{ title: 'Team' }}>`: a Vue or React
 * component drawn as layers. Rendering makes the instance; the engine's `codeComponent` service
 * draws what the component renders, where components can run.
 */
export const CODE_COMPONENT_ELEMENT = 'code-component'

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
