import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codeComponentName,
  codeInstanceFields,
  codeSlotSchema,
  DEFAULT_CODE_SLOT,
  projectCodeComponent,
  readCodeComponent,
  withCodeComponent,
  withCodeSlot,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'

import { codeComponentPropsSchema, readElementProps } from './schema'
import type { DesignJSXServices } from './services'
import type { TreeNode } from './tree'

/**
 * `<CodeComponent src="/src/Card.vue" props={{ title: 'Team' }}>`, or with `file` and `source`
 * for one file that stands alone: a Vue or React component drawn as layers. Rendering makes the instance; the engine's `codeComponent` service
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
    // A name a layer cannot keep would leave the layer unmarked, and the render would replace it.
    const name = v.safeParse(codeSlotSchema, slot ?? DEFAULT_CODE_SLOT)
    if (!name.success) {
      throw new Error('`slot` names a slot of a <CodeComponent>, in 1 to 64 characters')
    }
    graph.updateNode(layer.id, { pluginData: withCodeSlot(layer, name.output) })
  })
  if (layers.length > 0) {
    const ids = layers.map((layer) => layer.id)
    await services.prepareFonts?.(graph, ids)
    services.layout(graph, ids)
  }
  return (await services.codeComponent?.(graph, instance.id)) ?? false
}

/**
 * The component an element names: a module of a project by `src`, or one file by its name and
 * text.
 */
function elementComponent(props: v.InferOutput<typeof codeComponentPropsSchema>): CodeComponent {
  const { file, source, src } = props
  if (src !== undefined) {
    const component = projectCodeComponent(src, props.props, props.export)
    if (!component)
      throw new Error('<CodeComponent> needs `src` to name a .vue, .tsx, or .jsx module')
    return component
  }
  const framework = file === undefined ? undefined : codeComponentFramework(file)
  if (file === undefined || !framework)
    throw new Error(
      '<CodeComponent> needs `src`, a module of a project, or `file`, the name of a .vue, .tsx, or .jsx file'
    )
  if (source === undefined) throw new Error('<CodeComponent> needs `source`, the file’s text')
  return { framework, filename: file, source, props: props.props ?? {} }
}

/** The code instance an element describes, with `layer`'s fields, its sublayers not drawn yet. */
export function renderCodeComponentNode(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  layer: Partial<SceneNode>
): SceneNode {
  const component = elementComponent(readElementProps(codeComponentPropsSchema, tree.props))
  return graph.createNode('COMPONENT_RENDER', parentId, {
    ...codeInstanceFields(component),
    ...layer,
    pluginData: withCodeComponent({ pluginData: layer.pluginData ?? [] }, component)
  })
}

/** The `export` a module's component is named by, for one that is not its default export. */
const exportProp = (component: CodeComponent): Array<[string, unknown]> =>
  component.export === undefined ? [] : [['export', component.export]]

/**
 * A code instance's own props as `<CodeComponent>` writes them, after its name and position: its
 * project module, or its file and source, and the props it renders with when it has any.
 */
export function codeComponentProps(node: SceneNode): Array<[string, unknown]> {
  const component = readCodeComponent(node)
  if (!component) return []
  const props: Array<[string, unknown]> =
    component.module === undefined
      ? [
          ['file', component.filename],
          ['source', component.source]
        ]
      : [['src', component.module], ...exportProp(component)]
  if (Object.keys(component.props).length > 0) props.push(['props', component.props])
  return props
}

/** Whether the instance still has the name its file gives it, which `<CodeComponent>` leaves out. */
export function hasCodeComponentName(node: SceneNode): boolean {
  const component = readCodeComponent(node)
  return component !== null && node.name === codeComponentName(component)
}
