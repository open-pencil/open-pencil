import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { createComponentPreview } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

function library() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const icon = graph.createNode('COMPONENT', page.id, { name: 'Icon', componentKey: 'icon' })
  const star = graph.createNode('COMPONENT', page.id, { name: 'Star', componentKey: 'star' })
  graph.createNode('COMPONENT', page.id, { name: 'Unrelated', componentKey: 'unrelated' })
  const set = graph.createNode('COMPONENT_SET', page.id, { name: 'Button' })
  const variants = ['Small', 'Large'].map((size, index) => {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `Size=${size}`,
      componentPropertyValues: { Size: size },
      width: 80 + index * 40,
      height: 32
    })
    graph.createNode('INSTANCE', variant.id, {
      name: 'Icon',
      componentId: icon.id,
      componentPropertyReferences: [{ propertyId: 'icon', field: 'INSTANCE_SWAP' }]
    })
    return variant
  })
  graph.updateNode(set.id, {
    componentPropertyDefinitions: [
      {
        id: 'size',
        name: 'Size',
        type: 'VARIANT',
        defaultValue: 'Small',
        variantOptions: ['Small', 'Large']
      },
      {
        id: 'icon',
        name: 'Icon',
        type: 'INSTANCE_SWAP',
        defaultValue: icon.id,
        preferredValues: ['star']
      }
    ]
  })
  return { graph, set, variants, star }
}

function names(graph: SceneGraph) {
  return [...graph.nodes.values()]
    .filter((node) => node.type === 'COMPONENT')
    .map((node) => node.name)
    .sort()
}

describe('component preview', () => {
  test('copies the set, its dependencies, and preferred swaps into a scratch graph', () => {
    const { graph, variants } = library()
    const preview = createComponentPreview(graph, variants[0].id)

    expect(names(preview.graph)).toEqual(['Icon', 'Size=Large', 'Size=Small', 'Star'])
    const instance = preview.graph.getNode(preview.instanceId)
    expect(instance?.type).toBe('INSTANCE')
    expect(preview.graph.getNode(instance?.componentId ?? '')?.name).toBe('Size=Small')
    expect(instance?.parentId).toBe(preview.pageId)
    expect(preview.copies.get(variants[1].id)).toBe(
      [...preview.graph.nodes.values()].find((node) => node.name === 'Size=Large')?.id
    )
  })

  test('switches variants on the preview without changing the source', () => {
    const { graph, variants } = library()
    const before = graph.nodes.size
    const preview = createComponentPreview(graph, variants[0].id)
    const editor = createEditor({ graph: preview.graph, skipInitialGraphSetup: true })
    const definition = editor
      .getInstanceComponentPropertyDefinitions(preview.instanceId)
      .find((item) => item.name === 'Size')
    if (!definition) throw new Error('Size property missing')

    editor.setInstanceComponentProperty(preview.instanceId, definition.id, 'Large')

    const instance = preview.graph.getNode(preview.instanceId)
    expect(preview.graph.getNode(instance?.componentId ?? '')?.name).toBe('Size=Large')
    expect(instance?.width).toBe(120)
    expect(graph.nodes.size).toBe(before)
    editor.dispose()
  })

  test('rejects a node that is not a component', () => {
    const { graph, set } = library()
    expect(() => createComponentPreview(graph, set.id)).toThrow('Preview component not found')
  })
})
