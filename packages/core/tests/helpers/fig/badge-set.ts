import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { applyComponentPropertyValue } from '@open-pencil/scene-graph/components'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

export function named(graph: SceneGraph, name: string): SceneNode {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  )
}

/**
 * A set as Figma leaves it after combining two components: its defaults are the Plain variant's,
 * and the Fancy one keeps its own text, shown dot, and faded sun. The instances are on `Uses`.
 */
export function badgeSet(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const [moon, sun] = ['Moon', 'Sun'].map((name) => {
    const icon = graph.createNode('COMPONENT', page, { name })
    graph.createNode('RECTANGLE', icon.id, { name: `${name} shape` })
    return icon
  })
  const set = graph.createNode('COMPONENT_SET', page, {
    name: 'Badge',
    componentPropertyDefinitions: [
      {
        id: '40:1',
        name: 'Kind',
        type: 'VARIANT',
        defaultValue: 'Plain',
        variantOptions: ['Plain', 'Fancy']
      },
      { id: '40:2', name: 'Label', type: 'TEXT', defaultValue: 'Plain' },
      { id: '40:3', name: 'Dot', type: 'BOOLEAN', defaultValue: 'false' },
      { id: '40:4', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: moon.id }
    ]
  })
  const variant = (kind: string, dot: boolean, icon: SceneNode) => {
    const main = graph.createNode('COMPONENT', set.id, {
      name: `Kind=${kind}`,
      componentPropertyValues: { Kind: kind }
    })
    graph.createNode('TEXT', main.id, {
      name: 'Label',
      text: kind,
      componentPropertyReferences: [{ propertyId: '40:2', field: 'TEXT' }]
    })
    graph.createNode('RECTANGLE', main.id, {
      name: 'Dot',
      visible: dot,
      componentPropertyReferences: [{ propertyId: '40:3', field: 'VISIBLE' }]
    })
    const nested = expectDefined(graph.createInstance(icon.id, main.id), 'icon')
    graph.updateNode(nested.id, {
      name: 'Icon',
      componentPropertyReferences: [{ propertyId: '40:4', field: 'INSTANCE_SWAP' }]
    })
    return { main, shape: graph.getChildren(nested.id)[0] }
  }
  variant('Plain', false, moon)
  const fancy = variant('Fancy', true, sun)
  graph.updateNode(fancy.shape.id, { opacity: 0.5 })
  recordInstanceOverride(graph, fancy.shape.id, ['opacity'])
  const uses = graph.addPage('Uses').id
  const use = (component: SceneNode, name: string, parentId = uses) =>
    expectDefined(graph.createInstance(component.id, parentId, { name }), name)
  use(fancy.main, 'Default use')
  const assigned = use(fancy.main, 'Assigned use')
  const values = new Map([
    ['40:2', 'Mine'],
    ['40:3', 'true'],
    ['40:4', moon.id]
  ])
  for (const definition of set.componentPropertyDefinitions) {
    const value = values.get(definition.id)
    if (value !== undefined) {
      applyComponentPropertyValue(graph, assigned.id, definition, value)
    }
  }
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  use(fancy.main, 'Nested use', card.id)
  use(card, 'Card use')
  return graph
}

/** What the layer called `holder` shows of the set's properties. */
export function badgeLook(graph: SceneGraph, holder: string) {
  const [label, dot, icon] = graph.getChildren(named(graph, holder).id)
  return {
    label: label.text,
    dot: dot.visible,
    icon: graph.getNode(icon.componentId ?? '')?.name,
    faded: graph.getChildren(icon.id)[0].opacity
  }
}

export const MAIN_LOOK = { label: 'Fancy', dot: true, icon: 'Sun', faded: 0.5 }
/** Figma shows the default text and visibility, and the main's icon (desktop 126). */
export const DEFAULT_LOOK = { label: 'Plain', dot: false, icon: 'Sun', faded: 0.5 }
export const ASSIGNED_LOOK = { label: 'Mine', dot: true, icon: 'Moon', faded: 1 }
