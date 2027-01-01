import { describe, expect, test } from 'bun:test'

import { createLibraryRevision, materializeLibraryAsset } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { applyComponentPropertyValue } from '@open-pencil/scene-graph/components'

/** A library whose button swaps its icon through an instance-swap property. */
function libraryWithIconProperty() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const star = graph.createNode('COMPONENT', page.id, { name: 'Star', componentKey: 'star' })
  const heart = graph.createNode('COMPONENT', page.id, { name: 'Heart', componentKey: 'heart' })
  const button = graph.createNode('COMPONENT', page.id, {
    name: 'Button',
    componentKey: 'button',
    componentPropertyDefinitions: [
      { id: 'icon', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: star.id }
    ]
  })
  const icon = graph.createInstance(star.id, button.id)
  if (!icon) throw new Error('Expected the icon instance')
  graph.updateNode(icon.id, {
    componentPropertyReferences: [{ propertyId: 'icon', field: 'INSTANCE_SWAP' }]
  })
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card', componentKey: 'card' })
  const cardButton = graph.createInstance(button.id, card.id)
  if (!cardButton) throw new Error('Expected the card button')
  const property = graph.getNode(button.id)?.componentPropertyDefinitions[0]
  if (!property) throw new Error('Expected the icon property')
  applyComponentPropertyValue(graph, cardButton.id, property, heart.id)
  return graph
}

const named = (graph: SceneGraph, id: string | undefined) => (id ? graph.getNode(id)?.name : null)

describe('references between copied library layers', () => {
  test('point instance-swap properties at the copied components', async () => {
    const revision = await createLibraryRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: libraryWithIconProperty()
    })
    const stored = revision.graph
    const button = [...stored.getAllNodes()].find((node) => node.componentKey === 'button')
    const cardButton = [...stored.getAllNodes()].find(
      (node) => node.type === 'INSTANCE' && node.name === 'Button'
    )
    expect(named(stored, button?.componentPropertyDefinitions[0]?.defaultValue)).toBe('Star')
    expect(named(stored, cardButton?.componentPropertyAssignments.icon)).toBe('Heart')

    const consumer = new SceneGraph()
    const { componentId } = materializeLibraryAsset(consumer, revision, 'card')
    const inserted = consumer.getChildren(componentId)[0]
    const definition = consumer.getNode(inserted?.componentId ?? '')
      ?.componentPropertyDefinitions[0]
    expect(named(consumer, definition?.defaultValue)).toBe('Star')
    expect(named(consumer, inserted?.componentPropertyAssignments.icon)).toBe('Heart')
  })

  test('point text links at the copied layers', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card', componentKey: 'card' })
    const target = graph.createNode('RECTANGLE', card.id, { name: 'Target' })
    graph.createNode('TEXT', card.id, {
      name: 'Label',
      text: 'Go to target',
      styleRuns: [{ start: 0, length: 5, style: { hyperlink: { type: 'NODE', value: target.id } } }]
    })
    const revision = await createLibraryRevision({ libraryId: 'design-system', name: 'DS', graph })
    const linked = (layers: SceneGraph) => {
      const label = [...layers.getAllNodes()].find((node) => node.name === 'Label')
      const link = label?.styleRuns[0]?.style.hyperlink
      const layer = link?.type === 'NODE' ? layers.getNode(link.value) : undefined
      return {
        name: layer?.name,
        inCard: layer ? layers.isDescendant(layer.id, label?.parentId ?? '') : false
      }
    }
    expect(linked(revision.graph)).toEqual({ name: 'Target', inCard: true })

    const consumer = new SceneGraph()
    materializeLibraryAsset(consumer, revision, 'card')
    expect(linked(consumer)).toEqual({ name: 'Target', inCard: true })
  })

  test('leave a component unchanged when a link inside it is all that is renumbered', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const first = graph.createNode('COMPONENT', page.id, { name: 'First', componentKey: 'first' })
    const button = graph.createNode('COMPONENT', page.id, {
      name: 'Button',
      componentKey: 'button'
    })
    const end = graph.createNode('RECTANGLE', button.id)
    graph.updateNode(button.id, {
      interactions: [
        {
          id: '5:1',
          trigger: { type: 'ON_CLICK' },
          actions: [{ type: 'LINK', navigation: 'SCROLL_TO', targetId: end.id, transition: null }]
        }
      ]
    })
    const hash = async () => {
      const revision = await createLibraryRevision({ libraryId: 'ds', name: 'DS', graph })
      return revision.manifest.assets.find(({ key }) => key === 'button')?.contentHash
    }
    const before = await hash()
    graph.createNode('RECTANGLE', first.id)
    expect(await hash()).toBe(before)
  })
})
