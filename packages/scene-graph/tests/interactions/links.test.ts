import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '#scene-graph/graph'
import { detachInstance, instanceLayerId } from '#scene-graph/instances'
import {
  interactionTargetIds,
  interactionVariableIds,
  mapInteractionReferences,
  type Interaction,
  type LinkNavigation
} from '#scene-graph/interactions'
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
