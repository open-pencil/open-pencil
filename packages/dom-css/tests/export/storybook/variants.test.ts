import { describe, expect, it } from 'bun:test'

import { invalidCheckboxSet, switchSet } from '#dom-css-tests/behaviours/fixtures/controls'
import { variantStories } from '#dom-css/index'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

/** Each variant's story, by the variant's name, as a reader compares them. */
function byVariant(graph: SceneGraph, set: SceneNode) {
  const stories = variantStories(graph, set, 'react') ?? []
  return Object.fromEntries(
    stories.map(({ variantId, args, state }) => [graph.getNode(variantId)?.name, { args, state }])
  )
}

describe('variantStories', () => {
  it('draws each variant with its value as a story sets it, and its state forced or flagged', () => {
    const { graph, set } = switchSet()
    expect(byVariant(graph, set)).toEqual({
      'State=Off, Interaction=Default': { args: { defaultChecked: false }, state: null },
      'State=Off, Interaction=Hover': { args: { defaultChecked: false }, state: 'hover' },
      'State=Off, Interaction=Disabled': {
        args: { defaultChecked: false, disabled: true },
        state: null
      },
      'State=On, Interaction=Default': { args: { defaultChecked: true }, state: null },
      'State=On, Interaction=Hover': { args: { defaultChecked: true }, state: 'hover' },
      'State=On, Interaction=Disabled': {
        args: { defaultChecked: true, disabled: true },
        state: null
      }
    })
  })

  it('flags an invalid variant and focuses a focused one', () => {
    const { graph, set } = invalidCheckboxSet()
    const stories = byVariant(graph, set)
    expect(stories['Checked=On, State=Invalid']).toEqual({
      args: { defaultChecked: true, invalid: true },
      state: null
    })
    expect(stories['Checked=Off, State=Focus']).toEqual({
      args: { defaultChecked: false },
      state: 'focus'
    })
  })

  it('draws a component without a behaviour by its variant properties, as props', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
      name: 'Badge',
      componentPropertyDefinitions: [
        {
          id: 'tone',
          name: 'Tone',
          type: 'VARIANT',
          defaultValue: 'Neutral',
          variantOptions: ['Neutral', 'Danger']
        }
      ]
    })
    for (const tone of ['Neutral', 'Danger'])
      graph.createNode('COMPONENT', set.id, {
        name: `Tone=${tone}`,
        componentPropertyValues: { Tone: tone }
      })
    expect(byVariant(graph, set)).toEqual({
      'Tone=Neutral': { args: { tone: 'Neutral' }, state: null },
      'Tone=Danger': { args: { tone: 'Danger' }, state: null }
    })
  })
})
