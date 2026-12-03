import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  behaviourOwner,
  emptyBehaviour,
  guessInteractionStates,
  interactionStatesOf,
  listingPart,
  missingBindings,
  readBehaviour,
  recommendedBindings,
  withBehaviour
} from '@open-pencil/scene-graph/behaviours'

/** A Switch set with a State variant property and a Thumb slot. */
function switchSet() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Switch',
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['On', 'Off']
      }
    ]
  })
  const on = graph.createNode('COMPONENT', set.id, {
    name: 'State=On',
    componentPropertyValues: { State: 'On' },
    componentPropertyDefinitions: [{ id: 'thumb', name: 'Thumb', type: 'SLOT', defaultValue: '' }]
  })
  return { graph, set, on }
}

describe('behaviour model', () => {
  test('a variant keeps its behaviour on its set', () => {
    const { graph, set, on } = switchSet()
    expect(behaviourOwner(graph, on)?.id).toBe(set.id)
    expect(behaviourOwner(graph, set)?.id).toBe(set.id)
  })

  test('round-trips through plugin data and reports what is still unbound', () => {
    const { graph, set } = switchSet()
    const behaviour = emptyBehaviour('switch')
    graph.updateNode(set.id, { pluginData: withBehaviour(set, behaviour) })
    expect(readBehaviour(set)).toEqual(behaviour)
    expect(missingBindings(graph, set, behaviour)).toEqual(['value'])

    const bound = {
      ...behaviour,
      booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
    }
    expect(missingBindings(graph, set, bound)).toEqual([])
    expect(missingBindings(graph, set, { ...bound, parts: { thumb: 'state' } })).toEqual([])

    graph.updateNode(set.id, { pluginData: withBehaviour(set, null) })
    expect(readBehaviour(set)).toBeNull()
  })

  test('a slider keeps its own number range and requires track and thumb slots', () => {
    const { graph, set } = switchSet()
    const slider = emptyBehaviour('slider')
    expect(slider.numbers.value).toEqual({ min: 0, max: 100, step: 1, default: 50 })
    expect(missingBindings(graph, set, slider)).toEqual(['track', 'thumb'])
    expect(
      missingBindings(graph, set, { ...slider, parts: { track: 'state', thumb: 'thumb' } })
    ).toEqual(['track'])
  })

  test("a dialog's title and description and a select's viewport are optional parts that list items", () => {
    const { graph, set } = switchSet()
    const dialog = emptyBehaviour('dialog')
    expect(missingBindings(graph, set, dialog)).toEqual(['trigger', 'content'])
    const listing = (kind: 'select' | 'dropdownMenu', bound: string[]) =>
      listingPart(kind, (part) => bound.includes(part))?.id
    expect(listing('select', ['content', 'viewport'])).toBe('viewport')
    // Reka's viewport is optional: without one, a select's content lists its items.
    expect(listing('select', ['content'])).toBe('content')
    expect(listing('dropdownMenu', ['content'])).toBe('content')
    expect(missingBindings(graph, set, emptyBehaviour('select'))).toEqual(['trigger', 'content'])
  })

  test('a dialog recommends a title slot without requiring it, and other kinds recommend none', () => {
    const { graph, set } = switchSet()
    const dialog = emptyBehaviour('dialog')
    expect(recommendedBindings(graph, set, dialog)).toEqual(['title'])
    expect(recommendedBindings(graph, set, { ...dialog, parts: { title: 'thumb' } })).toEqual([])
    // A title bound to a property that is no slot is still unbound.
    expect(recommendedBindings(graph, set, { ...dialog, parts: { title: 'state' } })).toEqual([
      'title'
    ])
    expect(missingBindings(graph, set, dialog)).not.toContain('title')
    for (const kind of ['popover', 'select', 'switch'] as const)
      expect(recommendedBindings(graph, set, emptyBehaviour(kind))).toEqual([])
  })

  test('a number range that cannot be stepped through reads as no behaviour', () => {
    const { graph, set } = switchSet()
    const slider = emptyBehaviour('slider')
    for (const range of [
      { min: 100, max: 0, step: 1, default: 50 },
      { min: 0, max: 100, step: 0, default: 50 }
    ]) {
      graph.updateNode(set.id, {
        pluginData: withBehaviour(set, { ...slider, numbers: { value: range } })
      })
      expect(readBehaviour(set)).toBeNull()
    }
  })

  test('a stored invalid state reads only on a kind that can be invalid', () => {
    const { graph, set } = switchSet()
    const states = { propertyId: 'state', rest: 'Off', invalid: 'On' }
    graph.updateNode(set.id, {
      pluginData: withBehaviour(set, { ...emptyBehaviour('button'), states })
    })
    expect(readBehaviour(set)?.states).toEqual({ propertyId: 'state', rest: 'Off' })
    graph.updateNode(set.id, {
      pluginData: withBehaviour(set, { ...emptyBehaviour('switch'), states })
    })
    expect(readBehaviour(set)?.states).toEqual(states)
  })

  test('unreadable plugin data reads as no behaviour', () => {
    const { graph, set } = switchSet()
    graph.updateNode(set.id, {
      pluginData: [{ pluginId: 'open-pencil', key: 'behaviour', value: '{"kind":"dial"}' }]
    })
    expect(readBehaviour(set)).toBeNull()
  })

  test('interaction states are guessed from variant value names', () => {
    expect(
      guessInteractionStates('button', 'interaction', [
        'Idle',
        'Hovered',
        'Active',
        'Focus visible',
        'Error',
        'Big'
      ])
    ).toEqual({
      propertyId: 'interaction',
      rest: 'Idle',
      hover: 'Hovered',
      pressed: 'Active',
      focus: 'Focus visible'
    })
  })

  // The shadcn/ui kit draws Checkbox and RadioGroup invalid as `Invalid`, and Radio as `Error`,
  // beside Disabled on one property; a button has no invalid state, so its Error is left alone.
  test('only a form control is guessed invalid', () => {
    const values = ['Default', 'Focus', 'Disabled', 'Invalid']
    expect(guessInteractionStates('checkbox', 'state', values)).toEqual({
      propertyId: 'state',
      rest: 'Default',
      focus: 'Focus',
      disabled: 'Disabled',
      invalid: 'Invalid'
    })
    expect(guessInteractionStates('radio', 'state', ['Default', 'Error']).invalid).toBe('Error')
    expect(guessInteractionStates('tabs', 'state', values).invalid).toBeUndefined()
    expect(interactionStatesOf('textField')).toContain('invalid')
    expect(interactionStatesOf('toggle')).not.toContain('invalid')
  })
})
