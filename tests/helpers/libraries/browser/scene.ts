import type { SceneGraph } from '@open-pencil/scene-graph'

/** A Button set with a Type variant property and a Label text property. */
export function createButtonSet(graph: SceneGraph, pageId: string) {
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Button',
    componentKey: 'button',
    width: 260,
    height: 60,
    componentPropertyDefinitions: [
      {
        id: 'prop:type',
        name: 'Type',
        type: 'VARIANT',
        defaultValue: 'Primary',
        variantOptions: ['Primary', 'Secondary']
      },
      { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Play' }
    ]
  })
  const variants = ['Primary', 'Secondary'].map((type, index) => {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `Type=${type}`,
      x: index * 120,
      width: 96 + index * 20,
      height: 40,
      componentPropertyValues: { Type: type }
    })
    graph.createNode('TEXT', variant.id, {
      name: 'Label',
      text: 'Play',
      width: 60,
      height: 20,
      componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
    })
    return variant
  })
  return { setId: set.id, primaryId: variants[0].id, secondaryId: variants[1].id }
}

/** A Card component with a Body slot that prefers a Star component, and an instance of Card. */
export function createSlottedCard(graph: SceneGraph, pageId: string) {
  const star = graph.createNode('COMPONENT', pageId, {
    name: 'Star',
    componentKey: 'star',
    width: 24,
    height: 24
  })
  const card = graph.createNode('COMPONENT', pageId, {
    name: 'Card',
    y: 80,
    width: 200,
    height: 120,
    componentPropertyDefinitions: [
      { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '', preferredValues: ['star'] }
    ]
  })
  graph.createNode('FRAME', card.id, {
    name: 'Body',
    width: 180,
    height: 80,
    componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
  })
  const instance = graph.createInstance(card.id, pageId, { x: 300, y: 80 })
  if (!instance) throw new Error('Instance not created')
  return { cardId: card.id, starId: star.id, instanceId: instance.id }
}
