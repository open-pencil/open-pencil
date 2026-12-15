import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { behaviourControls } from '@open-pencil/dom-css/export'
import {
  emptyBehaviour,
  missingBindings,
  readBehaviour,
  readListingPart,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'
import { expectDefined } from '@open-pencil/test-support/assert'

describe('setBehaviour', () => {
  test('adds, edits, and removes as single undo steps', () => {
    const editor = createEditor()
    const set = editor.graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
      name: 'Switch'
    })
    editor.setBehaviour(set.id, emptyBehaviour('switch'))
    expect(editor.undo.undoLabel).toBe('Add behaviour')
    editor.setBehaviour(set.id, { ...emptyBehaviour('switch'), parts: { thumb: 'x' } })
    expect(editor.undo.undoLabel).toBe('Edit behaviour')
    editor.setBehaviour(set.id, null)
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)).toBeNull()

    editor.undo.undo()
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)?.parts).toEqual({ thumb: 'x' })
    editor.undo.undo()
    editor.undo.undo()
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)).toBeNull()
  })
})

describe('completing a behaviour', () => {
  /** A main component drawn as a plain rectangle, as a designer starts one. */
  function bareComponent(kind: Behaviour['kind']) {
    const editor = createEditor()
    const component = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {
      name: 'Field',
      width: 220,
      height: 120
    })
    editor.graph.createNode('RECTANGLE', component.id, { name: 'Box', width: 220, height: 120 })
    editor.setBehaviour(component.id, emptyBehaviour(kind))
    const behaviour = () => readBehaviour(editor.graph.getNode(component.id) ?? component)
    return { editor, component, behaviour }
  }

  test('a textarea drawn as a rectangle gets a text layer and property in one step', () => {
    const { editor, component, behaviour } = bareComponent('textarea')
    const undoDepth = editor.undo.undoLabel
    const id = expectDefined(editor.addBehaviourText(component.id, 'value', 'Text'), 'property id')
    if (!id) throw new Error('No text property')

    const text = editor.graph.getChildren(component.id).find((child) => child.type === 'TEXT')
    expect(text?.componentPropertyReferences).toEqual([{ propertyId: id, field: 'TEXT' }])
    expect(editor.graph.getNode(component.id)?.componentPropertyDefinitions).toEqual([
      { id, name: 'Text', type: 'TEXT', defaultValue: 'Text' }
    ])
    const current = behaviour()
    expect(current && missingBindings(editor.graph, component, current)).toEqual([])

    editor.undo.undo()
    expect(editor.undo.undoLabel).toBe(undoDepth)
    expect(editor.graph.getChildren(component.id).map((child) => child.type)).toEqual(['RECTANGLE'])
    expect(behaviour()?.texts).toEqual({})
    expect(editor.graph.getNode(component.id)?.componentPropertyDefinitions).toEqual([])
  })

  test('an existing text layer becomes the text instead of a new one', () => {
    const { editor, component } = bareComponent('textField')
    const label = editor.graph.createNode('TEXT', component.id, { name: 'Label', text: 'Email' })
    const id = expectDefined(editor.addBehaviourText(component.id, 'value', 'Text'), 'property id')
    expect(
      editor.graph.getChildren(component.id).filter((child) => child.type === 'TEXT')
    ).toHaveLength(1)
    expect(editor.graph.getNode(label.id)?.componentPropertyReferences).toEqual([
      { propertyId: id, field: 'TEXT' }
    ])
    expect(editor.graph.getNode(component.id)?.componentPropertyDefinitions[0]?.defaultValue).toBe(
      'Email'
    )
  })

  test('a switch set gets Off and On variants of each variant in one step', () => {
    const editor = createEditor()
    const set = editor.graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
      name: 'Switch'
    })
    editor.graph.createNode('COMPONENT', set.id, { name: 'Default', width: 40, height: 20 })
    editor.setBehaviour(set.id, emptyBehaviour('switch'))
    const undoDepth = editor.undo.undoLabel

    const id = expectDefined(editor.addBehaviourVariant(set.id, 'value', 'On'), 'property id')
    const variants = editor.graph.getChildren(set.id)
    expect(variants.map((variant) => variant.componentPropertyValues.On)).toEqual(['Off', 'On'])
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)?.booleans.value).toEqual({
      propertyId: id,
      on: 'On',
      off: 'Off'
    })

    editor.undo.undo()
    expect(editor.undo.undoLabel).toBe(undoDepth)
    expect(editor.graph.getChildren(set.id)).toHaveLength(1)
  })

  test('a slider gets a new slot frame for a missing part', () => {
    const { editor, component, behaviour } = bareComponent('slider')
    const id = expectDefined(editor.addBehaviourPart(component.id, 'track', 'Track'), 'property id')
    const frame = editor.graph.getChildren(component.id).find((child) => child.name === 'Track')
    expect(frame?.componentPropertyReferences).toEqual([{ propertyId: id, field: 'SLOT_CONTENT' }])
    expect(behaviour()?.parts.track).toBe(id)
    editor.undo.undo()
    expect(editor.graph.getChildren(component.id).map((child) => child.name)).toEqual(['Box'])
  })

  test('a lone slider gets state variants as a new set that keeps its behaviour, in one step', () => {
    const { editor, component } = bareComponent('slider')
    const track = expectDefined(
      editor.addBehaviourPart(component.id, 'track', 'Track'),
      'property id'
    )
    const page = editor.state.currentPageId
    const undoDepth = editor.undo.undoLabel

    const id = expectDefined(editor.addBehaviourStates(component.id), 'property id')
    const set = editor.graph.getNode(component.parentId ?? '')
    if (set?.type !== 'COMPONENT_SET' || !id) throw new Error('No set')
    const variants = editor.graph.getChildren(set.id)
    expect(variants.map((variant) => variant.componentPropertyValues.State)).toEqual([
      'Default',
      'Hover',
      'Pressed',
      'Focus',
      'Disabled'
    ])
    // Laid out side by side, inside the set.
    expect(new Set(variants.map((variant) => variant.x)).size).toBe(5)
    expect(set.width).toBeGreaterThan(5 * component.width)
    expect(readBehaviour(editor.graph.getNode(component.id) ?? component)).toBeNull()
    const behaviour = readBehaviour(set)
    expect(behaviour?.parts.track).toBe(track)
    expect(behaviour?.states).toEqual({
      propertyId: id,
      rest: 'Default',
      hover: 'Hover',
      pressed: 'Pressed',
      focus: 'Focus',
      disabled: 'Disabled'
    })

    editor.undo.undo()
    expect(editor.undo.undoLabel).toBe(undoDepth)
    expect(editor.graph.getNode(set.id)).toBeUndefined()
    expect(editor.graph.getNode(component.id)?.parentId).toBe(page)
    expect(readBehaviour(editor.graph.getNode(component.id) ?? component)?.parts.track).toBe(track)
  })

  test('a states property takes a free name when the set already has State', () => {
    const editor = createEditor()
    const set = editor.graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
      name: 'Switch'
    })
    editor.graph.createNode('COMPONENT', set.id, { name: 'Default', width: 40, height: 20 })
    editor.setBehaviour(set.id, emptyBehaviour('switch'))
    editor.addBehaviourVariant(set.id, 'value', 'State')
    editor.addBehaviourStates(set.id)
    const names = editor.graph
      .getNode(set.id)
      ?.componentPropertyDefinitions.map((item) => item.name)
    expect(names).toEqual(['State', 'Interaction'])
    // A switch is a form control, so it draws invalid too; a slider above does not.
    expect(editor.graph.getChildren(set.id)).toHaveLength(12)
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)?.states?.invalid).toBe('Invalid')
  })

  test('a lone switch gets Off and On variants as a new set', () => {
    const { editor, component } = bareComponent('switch')
    const id = expectDefined(editor.addBehaviourVariant(component.id, 'value', 'On'), 'property id')
    const set = editor.graph.getNode(component.parentId ?? '')
    expect(set?.type).toBe('COMPONENT_SET')
    expect(set && readBehaviour(set)?.booleans.value).toEqual({
      propertyId: id,
      on: 'On',
      off: 'Off'
    })
  })

  test('a part added to a set is one slot in every variant', () => {
    const { editor, component } = bareComponent('slider')
    editor.addBehaviourStates(component.id)
    const set = editor.graph.getNode(component.parentId ?? '')
    if (!set) throw new Error('No set')
    const id = expectDefined(editor.addBehaviourPart(set.id, 'thumb', 'Thumb'), 'property id')
    const slots = editor.graph
      .getChildren(set.id)
      .map((variant) =>
        editor.graph.getChildren(variant.id).find((child) => child.name === 'Thumb')
      )
    expect(slots).toHaveLength(5)
    for (const slot of slots)
      expect(slot?.componentPropertyReferences).toEqual([{ propertyId: id, field: 'SLOT_CONTENT' }])
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)?.parts.thumb).toBe(id)
  })
})

describe('setListingPart', () => {
  /** A dropdown menu drawn open, its content listing a heading and two items, and an instance. */
  function menu() {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', pageId, { name: 'Menu' })
    const slot = (name: string, propertyId: string) =>
      editor.graph.createNode('FRAME', component.id, {
        name,
        componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
      })
    slot('Trigger', 'trigger-slot')
    const content = slot('Content', 'content-slot')
    editor.setBehaviour(component.id, {
      ...emptyBehaviour('dropdownMenu'),
      parts: { trigger: 'trigger-slot', content: 'content-slot' }
    })
    const heading = editor.graph.createNode('TEXT', content.id, { name: 'Heading', text: 'Me' })
    for (const text of ['Profile', 'Log out'])
      editor.graph.createNode('TEXT', content.id, { name: text, text })
    const card = editor.graph.createNode('FRAME', pageId, { name: 'Card' })
    const instance = expectDefined(editor.graph.createInstance(component.id, card.id), 'instance')
    const options = () =>
      [...behaviourControls(editor.graph, card.id).values()][0]?.options.map(({ text }) => text)
    return { editor, heading, instance, options }
  }

  test('marks a layer of a listing in one undo step, and preview and export follow', async () => {
    const { editor, heading, options } = menu()
    expect(options()).toEqual(['Me', 'Profile', 'Log out'])

    editor.setListingPart(heading.id, 'label')
    expect(editor.undo.undoLabel).toBe('Set listing role')
    expect(readListingPart(editor.graph.getNode(heading.id) ?? heading)).toBe('label')
    // Instances follow their component once the edit's sync runs.
    await Promise.resolve()
    expect(options()).toEqual(['Profile', 'Log out'])

    editor.undo.undo()
    await Promise.resolve()
    expect(readListingPart(editor.graph.getNode(heading.id) ?? heading)).toBeUndefined()
    expect(options()).toEqual(['Me', 'Profile', 'Log out'])
  })

  test('an item clears the mark, and setting the same role adds no step', () => {
    const { editor, heading } = menu()
    editor.setListingPart(heading.id, 'separator')
    editor.setListingPart(heading.id, 'separator')
    editor.setListingPart(heading.id, undefined)
    expect(readListingPart(editor.graph.getNode(heading.id) ?? heading)).toBeUndefined()
    editor.undo.undo()
    expect(readListingPart(editor.graph.getNode(heading.id) ?? heading)).toBe('separator')
    editor.undo.undo()
    expect(editor.undo.undoLabel).toBe('Add behaviour')
  })
})

test('setListingPart marks the same layer in every variant of a set, in one undo step', () => {
  const editor = createEditor()
  const set = editor.graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
    name: 'Menu'
  })
  const headings = ['Open=No', 'Open=Yes'].map((name) => {
    const variant = editor.graph.createNode('COMPONENT', set.id, { name })
    const content = editor.graph.createNode('FRAME', variant.id, { name: 'Content' })
    return editor.graph.createNode('TEXT', content.id, { name: 'Heading' })
  })
  const parts = () =>
    headings.map((heading) => readListingPart(editor.graph.getNode(heading.id) ?? heading))
  editor.setListingPart(headings[1].id, 'label')
  expect(parts()).toEqual(['label', 'label'])
  editor.undo.undo()
  expect(parts()).toEqual([undefined, undefined])
})
