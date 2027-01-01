import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '#scene-graph/graph'
import { detachInstance, instanceLayerId, recordInstanceOverride } from '#scene-graph/instances'
import {
  interactionTargetIds,
  interactionVariableIds,
  mapInteractionReferences,
  type Interaction,
  type LinkAction,
  type LinkNavigation
} from '#scene-graph/interactions'
import { linkClonedTrees } from '#scene-graph/transfer'
import { easingPreset } from '#scene-graph/variables'

const link = (targetId: string, navigation: LinkNavigation = 'NAVIGATE'): Interaction => ({
  id: '1:1',
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'LINK', navigation, targetId, transition: null }]
})

function screens() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const section = graph.createNode('SECTION', page.id)
  const home = graph.createNode('FRAME', section.id)
  const about = graph.createNode('FRAME', section.id)
  const button = graph.createNode('RECTANGLE', home.id, { interactions: [link(about.id)] })
  const targets = (id: string | undefined) =>
    interactionTargetIds(graph.getNode(id ?? '')?.interactions ?? [])
  return { graph, page, section, home, about, button, targets }
}

describe('a prototype link', () => {
  test('keeps its screen when only the layer is copied, and takes the copy of one copied along', () => {
    const { about, graph, home, page, section, targets } = screens()
    const alone = graph.cloneTree(home.id, page.id)
    expect(targets(alone?.childIds[0])).toEqual([about.id])

    const both = graph.cloneTree(section.id, page.id)
    const [homeCopy, aboutCopy] = both?.childIds ?? []
    expect(targets(graph.getNode(homeCopy)?.childIds[0])).toEqual([aboutCopy])
  })

  test('inside an instance goes to the copy it means once the instance is detached', () => {
    const { graph, page, targets } = screens()
    const component = graph.createNode('COMPONENT', page.id)
    const end = graph.createNode('RECTANGLE', component.id)
    const top = graph.createNode('RECTANGLE', component.id, {
      interactions: [link(end.id, 'SCROLL_TO')]
    })
    const instance = graph.createInstance(component.id, page.id)
    if (!instance) throw new Error('No instance')

    const taken = graph.cloneTree(instanceLayerId(instance.id, [top.id]), page.id)
    expect(targets(taken?.id)).toEqual([instanceLayerId(instance.id, [end.id])])

    detachInstance(graph, instance.id)
    const [endCopy, topCopy] = graph.getNode(instance.id)?.childIds ?? []
    expect(targets(topCopy)).toEqual([endCopy])
  })

  test('of an instance goes to its own layer once the instance is detached', () => {
    const { graph, page, targets } = screens()
    const component = graph.createNode('COMPONENT', page.id)
    const end = graph.createNode('RECTANGLE', component.id)
    graph.updateNode(component.id, { interactions: [link(end.id, 'SCROLL_TO')] })
    const instance = graph.createInstance(component.id, page.id)
    if (!instance) throw new Error('No instance')
    expect(targets(instance.id)).toEqual([end.id])
    detachInstance(graph, instance.id)
    expect(targets(instance.id)).toEqual(graph.getNode(instance.id)?.childIds ?? [])
  })

  test('a nested instance changes still means the same layer once its owner is detached', () => {
    const { about, graph, page, targets } = screens()
    const button = graph.createNode('COMPONENT', page.id)
    const label = graph.createNode('RECTANGLE', button.id, { interactions: [link(about.id)] })
    const card = graph.createNode('COMPONENT', page.id)
    const end = graph.createNode('RECTANGLE', card.id)
    const nested = graph.createInstance(button.id, card.id)
    if (!nested) throw new Error('No nested instance')
    const nestedLabel = instanceLayerId(nested.id, [label.id])
    graph.updateNode(nestedLabel, { interactions: [link(end.id)] })
    recordInstanceOverride(graph, nestedLabel, ['interactions'])
    const outer = graph.createInstance(card.id, page.id)
    if (!outer) throw new Error('No outer instance')

    detachInstance(graph, outer.id)
    const [endCopy, own] = graph.getNode(outer.id)?.childIds ?? []
    const shown = instanceLayerId(own, [label.id])
    expect(targets(shown)).toEqual([endCopy])
    graph.syncInstances(button.id)
    expect(targets(shown)).toEqual([endCopy])
  })

  test('two instances around it change keeps what each of them changes', () => {
    const { about, graph, home, page } = screens()
    const button = graph.createNode('COMPONENT', page.id)
    const label = graph.createNode('RECTANGLE', button.id, { interactions: [link(about.id)] })
    const card = graph.createNode('COMPONENT', page.id)
    const nested = graph.createInstance(button.id, card.id)
    if (!nested) throw new Error('No nested instance')
    const edit = (id: string, change: Partial<LinkAction>) => {
      const interactions = structuredClone(graph.getNode(id)?.interactions ?? [])
      Object.assign(interactions[0].actions[0], change)
      graph.updateNode(id, { interactions })
      recordInstanceOverride(graph, id, ['interactions'])
    }
    edit(instanceLayerId(nested.id, [label.id]), { targetId: home.id })
    const outer = graph.createInstance(card.id, page.id)
    if (!outer) throw new Error('No outer instance')
    edit(instanceLayerId(outer.id, [nested.id, label.id]), { resetScroll: true })

    const clone = graph.cloneTree(instanceLayerId(outer.id, [nested.id]), page.id)
    detachInstance(graph, outer.id)
    for (const id of [clone?.id, graph.getNode(outer.id)?.childIds[0]]) {
      const shown = () => graph.getNode(instanceLayerId(id ?? '', [label.id]))?.interactions[0]
      const expected = { actions: [{ targetId: home.id, resetScroll: true }] }
      expect(shown()).toMatchObject(expected)
      graph.syncInstances(button.id)
      expect(shown()).toMatchObject(expected)
    }
  })

  // Figma desktop 126: pasting a screen with the ones its instances open.
  test('an instance changes takes the clone, and one it inherits stays the component’s', () => {
    const { about, graph, home, page, targets } = screens()
    const component = graph.createNode('COMPONENT', page.id)
    const label = graph.createNode('RECTANGLE', component.id, { interactions: [link(about.id)] })
    const other = graph.createNode('FRAME', page.id)
    const [follows, claims] = [0, 1].map(() => graph.createInstance(component.id, home.id))
    if (!follows || !claims) throw new Error('No instances')
    const claimed = instanceLayerId(claims.id, [label.id])
    graph.updateNode(claimed, { interactions: [link(other.id)] })
    recordInstanceOverride(graph, claimed, ['interactions'])

    const clones = [home, about, other].map(({ id }) => ({
      sourceId: id,
      cloneId: graph.cloneTree(id, page.id)?.id ?? ''
    }))
    linkClonedTrees(graph, clones)
    const [homeClone, , otherClone] = clones.map(({ cloneId }) => cloneId)
    const [, first, second] = graph.getNode(homeClone)?.childIds ?? []
    const shown = () => [first, second].map((id) => targets(instanceLayerId(id, [label.id])))
    expect(shown()).toEqual([[about.id], [otherClone]])
    graph.syncInstances(component.id)
    expect(shown()).toEqual([[about.id], [otherClone]])
  })
})

describe('the references of an interaction', () => {
  const conditional: Interaction = {
    id: '1:1',
    trigger: { type: 'AFTER_TIMEOUT', timeout: 2, timeoutVariableId: 'delay' },
    actions: [
      {
        type: 'CONDITIONAL',
        blocks: [
          {
            condition: { aliasId: 'signedIn' },
            actions: [
              {
                type: 'LINK',
                navigation: 'NAVIGATE',
                targetId: 'home',
                transition: {
                  style: 'DISSOLVE',
                  duration: 0.3,
                  easing: easingPreset('OUT_CUBIC'),
                  durationVariableId: 'fast'
                }
              }
            ]
          },
          { condition: null, actions: [{ type: 'SET_VARIABLE', variableId: 'tries', value: 0 }] }
        ]
      }
    ]
  }

  test('are found inside conditions too', () => {
    expect(interactionTargetIds([conditional])).toEqual(['home'])
    expect(interactionVariableIds([conditional]).toSorted()).toEqual([
      'delay',
      'fast',
      'signedIn',
      'tries'
    ])
  })

  test('are let go with their variables, and never run a block whose condition is gone', () => {
    const [mapped] = mapInteractionReferences([conditional], {
      target: (id) => `new-${id}`,
      variable: (id) => (id === 'tries' ? 'new-tries' : undefined)
    })
    expect(mapped.trigger).toEqual({ type: 'AFTER_TIMEOUT', timeout: 2 })
    expect(mapped.actions).toEqual([
      {
        type: 'CONDITIONAL',
        blocks: [
          {
            condition: null,
            actions: [{ type: 'SET_VARIABLE', variableId: 'new-tries', value: 0 }]
          }
        ]
      }
    ])
  })
})
