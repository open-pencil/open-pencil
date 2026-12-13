import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { getPageColor, setPageBackgrounds } from '@open-pencil/core/figma-api'
import { createComponentPreview, showPreviewVariant } from '@open-pencil/core/library'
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
    expect(instance?.componentId).toBe(variants[0].id)
    expect(instance?.parentId).toBe(preview.pageId)
    // The preview keeps its source's IDs, so a value read there names the same layer.
    expect(preview.graph.getNode(variants[1].id)?.name).toBe('Size=Large')
  })

  test('switches variants on the preview without changing the source', () => {
    const { graph, variants } = library()
    const before = graph.nodes.size
    const preview = createComponentPreview(graph, variants[0].id)
    const editor = createEditor({ graph: preview.graph, skipInitialGraphSetup: true })
    try {
      const definition = editor
        .getInstanceComponentPropertyDefinitions(preview.instanceId)
        .find((item) => item.name === 'Size')
      if (!definition) throw new Error('Size property missing')

      editor.setInstanceComponentProperty(preview.instanceId, definition.id, 'Large')

      const instance = preview.graph.getNode(preview.instanceId)
      expect(preview.graph.getNode(instance?.componentId ?? '')?.name).toBe('Size=Large')
      expect(instance?.width).toBe(120)
      expect(graph.nodes.size).toBe(before)
    } finally {
      editor.dispose()
    }
  })

  test('carries the images its layers paint with and the components it is asked to include', () => {
    const { graph, variants } = library()
    graph.images.set('hash', new Uint8Array([1, 2, 3]))
    graph.createNode('RECTANGLE', variants[0].id, {
      name: 'Photo',
      fills: [
        {
          type: 'IMAGE',
          imageHash: 'hash',
          imageScaleMode: 'FILL',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    const unrelated = [...graph.nodes.values()].find((node) => node.name === 'Unrelated')
    const preview = createComponentPreview(graph, variants[0].id, {
      include: [unrelated?.id ?? '']
    })
    expect([...preview.graph.images.keys()]).toEqual(['hash'])
    expect(names(preview.graph)).toContain('Unrelated')
  })

  test('tries an existing instance out as it is, values and slot content included', () => {
    const { graph, variants } = library()
    const instance = graph.createInstance(variants[1].id, graph.getPages()[0].id, { x: 400 })
    if (!instance) throw new Error('Instance not created')
    const before = graph.nodes.size
    const preview = createComponentPreview(graph, variants[1].id, { instanceId: instance.id })
    expect(preview.instanceId).toBe(instance.id)
    expect(preview.graph.getNode(instance.id)?.componentId).toBe(variants[1].id)
    expect(preview.graph.getChildren(instance.id).map((node) => node.name)).toEqual(['Icon'])
    // The preview is a copy: changing it leaves the source alone.
    preview.graph.updateNode(instance.id, { name: 'Changed' })
    expect(graph.getNode(instance.id)?.name).not.toBe('Changed')
    expect(graph.nodes.size).toBe(before)
  })

  test('puts the instance alone on a page of its own, on its page’s color and in its modes', () => {
    const { graph, variants } = library()
    const page = graph.getPages()[0]
    const dark = { r: 0.17, g: 0.17, b: 0.17 }
    setPageBackgrounds(graph, page, [
      { type: 'SOLID', color: { ...dark, a: 1 }, opacity: 1, visible: true, blendMode: 'NORMAL' }
    ])
    graph.updateNode(page.id, { variableModes: { theme: 'dark' } })
    const frame = graph.createNode('FRAME', page.id, { variableModes: { density: 'compact' } })
    const instance = graph.createInstance(variants[1].id, frame.id, { x: 40, y: 24 })
    if (!instance) throw new Error('Instance not created')

    for (const preview of [
      createComponentPreview(graph, variants[0].id),
      createComponentPreview(graph, variants[1].id, { instanceId: instance.id })
    ]) {
      const stage = preview.graph.getNode(preview.pageId)
      if (!stage) throw new Error('No stage page')
      expect(preview.graph.getChildren(stage.id).map((node) => node.id)).toEqual([
        preview.instanceId
      ])
      expect(getPageColor(stage)).toEqual({ ...dark, a: 1 })
      const { x, y } = preview.graph.getNode(preview.instanceId) ?? {}
      expect([x, y]).toEqual([0, 0])
    }
    // An instance tried out from where it is keeps the modes its frame put it in.
    const explored = createComponentPreview(graph, variants[1].id, { instanceId: instance.id })
    expect(explored.graph.getNode(explored.pageId)?.variableModes).toEqual({
      theme: 'dark',
      density: 'compact'
    })
  })

  test('shows a variant of a sparse set in one step', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Sparse' })
    const first = graph.createNode('COMPONENT', set.id, {
      name: 'Letter=A, Number=1',
      componentPropertyValues: { Letter: 'A', Number: '1' }
    })
    graph.createNode('COMPONENT', set.id, {
      name: 'Letter=B, Number=2',
      componentPropertyValues: { Letter: 'B', Number: '2' }
    })
    const preview = createComponentPreview(graph, first.id)
    const target = [...preview.graph.nodes.values()].find((node) =>
      node.name.startsWith('Letter=B')
    )
    expect(showPreviewVariant(preview, target?.id ?? '')).toBe(true)
    expect(preview.graph.getNode(preview.instanceId)?.componentId).toBe(target?.id)
  })

  test('rejects a node that is not a component', () => {
    const { graph, set } = library()
    expect(() => createComponentPreview(graph, set.id)).toThrow('Preview component not found')
  })
})
