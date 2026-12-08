import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A Tab set of two variants, each holding `layer` (a label, or a caption instance), and a Tabs
 * component holding an Off tab, with an instance of Tabs whose copy of the tab is returned.
 */
export function tabsWithTemplate(
  layer: (graph: SceneGraph, variantId: string) => void,
  graph = new SceneGraph()
) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Tab' })
  const variant = (name: string, y: number) => {
    const node = graph.createNode('COMPONENT', set.id, { name, y })
    layer(graph, node.id)
    return node
  }
  const off = variant('Selected=Off', 0)
  const on = variant('Selected=On', 40)
  const tabs = graph.createNode('COMPONENT', pageId, { name: 'Tabs', x: 300 })
  const trigger = expectDefined(graph.createInstance(off.id, tabs.id))
  const label = () =>
    expectDefined(graph.flattenTree(trigger.id).find(({ node }) => node.type === 'TEXT')?.node)
  const copyOf = () => {
    const outer = expectDefined(graph.createInstance(tabs.id, pageId, { x: 600 }))
    return expectDefined(graph.getChildren(outer.id)[0])
  }
  const copyLabel = (copy: SceneNode) =>
    expectDefined(graph.flattenTree(copy.id).find(({ node }) => node.type === 'TEXT')?.node)
  return { graph, off, on, tabs, label, copyOf, copyLabel }
}
