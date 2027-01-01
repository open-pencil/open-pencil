import { afterEach, describe, expect, test } from 'bun:test'

import { disposeCardEditors, nestedSlotCard } from '#core-tests/helpers/slot-card'

import { SceneGraph } from '@open-pencil/scene-graph'
import { hasInstanceOverride, syncInstances } from '@open-pencil/scene-graph/instances'

import { FigmaAPI } from '#core/figma-api'
import { computeAllLayouts } from '#core/layout'
import { setLayout, setLayoutChild } from '#core/tools/modify/layout'

afterEach(disposeCardEditors)

function row() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const screen = graph.createNode('FRAME', page, { width: 1000, height: 600 })
  const frame = graph.createNode('FRAME', screen.id, {
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const child = graph.createNode('RECTANGLE', frame.id, { width: 50, height: 50, layoutGrow: 1 })
  return { graph, page, screen, frame, child, figma: new FigmaAPI(graph) }
}

describe('set_layout counter alignment', () => {
  test('aligns children by baseline', () => {
    const { graph, frame, figma } = row()
    setLayout.execute(figma, { id: frame.id, counter_align: 'BASELINE' })
    expect(graph.getNode(frame.id)?.counterAxisAlign).toBe('BASELINE')
  })

  test('refuses an alignment the frame cannot take before changing anything', () => {
    const { graph, frame, figma } = row()
    expect(() =>
      setLayout.execute(figma, { id: frame.id, spacing: 8, counter_align: 'STRETCH' })
    ).toThrow('Invalid arguments for set_layout')
    expect(graph.getNode(frame.id)?.itemSpacing).toBe(0)
  })
})

describe('set_layout_child grow and alignment', () => {
  test('a layer grows with 1 and keeps its size with 0', () => {
    const { graph, child, figma } = row()
    setLayoutChild.execute(figma, { id: child.id, grow: 0 })
    expect(graph.getNode(child.id)?.layoutGrow).toBe(0)
    setLayoutChild.execute(figma, { id: child.id, grow: '1' })
    expect(graph.getNode(child.id)?.layoutGrow).toBe(1)
  })

  test.each([
    ['a share between', { grow: 0.5 }],
    ['a larger share', { grow: 2 }],
    ['an alignment a layer cannot take', { align_self: 'BASELINE' }]
  ])('refuses %s before changing anything', (_, args) => {
    const { graph, child, figma } = row()
    expect(() =>
      setLayoutChild.execute(figma, { id: child.id, sizing_vertical: 'FILL', ...args })
    ).toThrow('Invalid arguments for set_layout_child')
    expect(graph.getNode(child.id)?.layoutAlignSelf).toBe('AUTO')
  })
})

describe('set_layout_child relative sizes', () => {
  test('a share of the parent or the viewport sizes the layer and stops it filling', () => {
    const { graph, page, child, figma } = row()
    expect(
      setLayoutChild.execute(figma, {
        id: child.id,
        relative_width: '25%',
        relative_height: '10vh'
      })
    ).toEqual({ id: child.id, updated: ['relativeWidth', 'relativeHeight'] })
    computeAllLayouts(graph, page)
    expect(graph.getNode(child.id)).toMatchObject({
      width: 100,
      height: 60,
      layoutGrow: 0,
      relativeWidth: { percent: 25, basis: 'PARENT' }
    })
    setLayoutChild.execute(figma, { id: child.id, relative_width: '' })
    expect(graph.getNode(child.id)?.relativeWidth).toBeNull()
  })

  test('a share that cannot apply is refused and changes nothing', () => {
    const { graph, screen, child, figma } = row()
    expect(setLayoutChild.execute(figma, { id: child.id, relative_width: '10vh' })).toEqual({
      error: '"10vh" is not a share such as 50% or 100vw'
    })
    expect(setLayoutChild.execute(figma, { id: screen.id, relative_width: '50%' })).toEqual({
      error: 'A relative size needs a parent frame'
    })
    expect(
      setLayoutChild.execute(figma, { id: child.id, grow: 0, relative_height: '50vw' })
    ).toMatchObject({ error: expect.any(String) })
    expect(graph.getNode(child.id)?.layoutGrow).toBe(1)
  })

  test('a share measures the parent as the other changes leave the layer in it', () => {
    const { graph, frame, child, figma } = row()
    graph.updateNode(frame.id, { paddingLeft: 50, paddingRight: 50 })
    setLayoutChild.execute(figma, { id: child.id, positioning: 'ABSOLUTE', relative_width: '50%' })
    expect(graph.getNode(child.id)?.width).toBe(200)
  })

  test('a share is checked where the call leaves the layer', () => {
    const { graph, screen, figma } = row()
    const grid = graph.createNode('FRAME', screen.id, {
      width: 400,
      height: 100,
      layoutMode: 'GRID'
    })
    const cell = graph.createNode('RECTANGLE', grid.id, { width: 50, height: 50 })
    expect(setLayoutChild.execute(figma, { id: cell.id, relative_width: '50%' })).toMatchObject({
      error: expect.any(String)
    })
    expect(
      setLayoutChild.execute(figma, { id: cell.id, positioning: 'ABSOLUTE', relative_width: '50%' })
    ).toMatchObject({ updated: ['layoutPositioning', 'relativeWidth'] })
    expect(graph.getNode(cell.id)?.width).toBe(200)
  })

  test('a share set on an instance is its override', () => {
    const { graph, frame, figma } = row()
    const component = figma.createComponent()
    component.resize(40, 40)
    const instance = component.createInstance()
    figma.getNodeById(frame.id)?.appendChild(instance)
    setLayoutChild.execute(figma, { id: instance.id, relative_width: '50%' })
    expect(hasInstanceOverride(graph, instance.id, 'relativeWidth')).toBe(true)
  })

  test('a share on an instance drops only the size binding, and the rest follow the component', () => {
    const { graph, frame, figma } = row()
    const component = figma.createComponent()
    component.resize(40, 40)
    const collection = graph.createCollection('Card')
    const width = graph.createVariable('width', 'FLOAT', collection.id, 40)
    const opacity = graph.createVariable('opacity', 'FLOAT', collection.id, 1)
    graph.bindVariable(component.id, 'width', width.id)
    graph.bindVariable(component.id, 'opacity', opacity.id)
    const instance = component.createInstance()
    figma.getNodeById(frame.id)?.appendChild(instance)
    setLayoutChild.execute(figma, { id: instance.id, relative_width: '50%' })
    expect(graph.getNode(instance.id)?.boundVariables).toEqual({ opacity: opacity.id })

    const faded = graph.createVariable('faded', 'FLOAT', collection.id, 0.5)
    graph.bindVariable(component.id, 'opacity', faded.id)
    syncInstances(graph, component.id)
    expect(graph.getNode(instance.id)?.boundVariables).toEqual({ opacity: faded.id })
  })
})

test('set_layout writes to a frame named by the id it had before a slot edit', async () => {
  const { graph, figma, idOf } = await nestedSlotCard()
  const id = idOf('Panel slot')
  figma.getNodeById(idOf('Default'))?.remove()
  expect(idOf('Panel slot')).not.toBe(id)
  await setLayout.execute(figma, { id, direction: 'HORIZONTAL' })
  expect(graph.getNode(idOf('Panel slot'))).toMatchObject({
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG'
  })
})
