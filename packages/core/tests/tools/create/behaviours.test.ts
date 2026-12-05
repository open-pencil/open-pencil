import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readListingPart } from '@open-pencil/scene-graph/behaviours'

function tool(name: string) {
  const found = ALL_TOOLS.find((item) => item.name === name)
  if (!found) throw new Error(`No tool ${name}`)
  return (figma: FigmaAPI, args: Record<string, unknown>) => found.execute(figma, args)
}
const createSlot = { execute: tool('create_slot') }
const setBehaviour = { execute: tool('set_behaviour') }
const getBehaviour = { execute: tool('get_behaviour') }
const setListingRole = { execute: tool('set_listing_role') }

/** A component with a Checked BOOLEAN property and a Box frame, as an agent finds it. */
function checkbox() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const component = figma.createComponent()
  component.name = 'Checkbox'
  component.addComponentProperty('Checked', 'BOOLEAN', false)
  const box = figma.createFrame()
  box.name = 'Box'
  component.appendChild(box)
  return { figma, component, box }
}

describe('behaviour tools', () => {
  test('an agent makes a slot, binds a behaviour by name, and reads it back', () => {
    const { figma, component, box } = checkbox()
    expect(createSlot.execute(figma, { id: box.id })).toEqual({ slot: 'Box' })
    expect(
      setBehaviour.execute(figma, {
        id: component.id,
        behaviour: { kind: 'checkbox', values: { value: 'Checked' }, parts: { indicator: 'Box' } }
      })
    ).toMatchObject({ kind: 'checkbox', parts: { indicator: 'Box' }, missing: [] })
    expect(getBehaviour.execute(figma, { id: component.id })).toMatchObject({
      values: { value: 'Checked' }
    })
    expect(setBehaviour.execute(figma, { id: component.id, behaviour: null })).toEqual({ ok: true })
    expect(getBehaviour.execute(figma, { id: component.id })).toEqual({ behaviour: null })
  })

  test('mistakes come back as errors naming what exists, and kinds are listed without an ID', () => {
    const { figma, component } = checkbox()
    expect(
      setBehaviour.execute(figma, {
        id: component.id,
        behaviour: { kind: 'checkbox', values: { value: 'State' } }
      })
    ).toEqual({
      error: 'value needs a VARIANT or BOOLEAN property named "State"; the component has "Checked"'
    })
    expect(JSON.stringify(getBehaviour.execute(figma, {}))).toContain('"kind":"accordion"')
  })

  test('an agent marks a menu layer as a separator, and a layer outside a listing fails', () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const menu = figma.createComponent()
    const frames = ['Trigger', 'Content'].map((name) => {
      const frame = figma.createFrame()
      frame.name = name
      menu.appendChild(frame)
      createSlot.execute(figma, { id: frame.id })
      return frame
    })
    const [trigger, content] = frames
    const line = figma.createFrame()
    content.appendChild(line)
    setBehaviour.execute(figma, {
      id: menu.id,
      behaviour: { kind: 'dropdownMenu', parts: { trigger: 'Trigger', content: 'Content' } }
    })
    expect(setListingRole.execute(figma, { id: line.id, role: 'separator' })).toEqual({
      id: line.id,
      role: 'separator'
    })
    const marked = graph.getNode(line.id)
    expect(marked && readListingPart(marked)).toBe('separator')
    expect(getBehaviour.execute(figma, { id: menu.id })).toMatchObject({
      kind: 'dropdownMenu',
      listing: { part: 'content', entries: [{ id: line.id, role: 'separator' }] }
    })
    expect(setListingRole.execute(figma, { id: trigger.id, role: 'label' })).toMatchObject({
      error: expect.stringContaining('Trigger is not in a listing')
    })
  })
})
