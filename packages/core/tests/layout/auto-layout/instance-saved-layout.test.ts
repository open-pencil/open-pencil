import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import {
  archiveWithSavedLayout,
  HUG_ROW,
  openLaidOut,
  rowComponent,
  ROW_SAVED_WITH_WIDER_LEAD
} from '#core-tests/helpers/fig/saved-instance-layout'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { createEditor } from '#core/editor'
import { computeAllLayouts } from '#core/layout'

setDefaultTimeout(30_000)

function instanceNamed(graph: SceneGraph, name: string): SceneNode {
  const instance = [...graph.getAllNodes()].find(
    (node) => node.type === 'INSTANCE' && node.name === name
  )
  if (!instance) {
    throw new Error(`Missing instance ${name}`)
  }
  return instance
}

function rowShape(graph: SceneGraph, row: SceneNode) {
  const [lead, tail] = graph.getChildren(row.id)
  return { width: row.width, lead: lead.width, tail: tail.x }
}

async function openSavedRow() {
  const source = new SceneGraph()
  const page = source.getPages()[0]
  const row = rowComponent(source, page.id, 'Row', 20)
  source.createInstance(row.id, page.id, { name: 'Placed', y: 100 })
  const graph = await openLaidOut(
    await archiveWithSavedLayout(source, { Placed: ROW_SAVED_WITH_WIDER_LEAD })
  )
  return { graph, placed: instanceNamed(graph, 'Placed') }
}

const SAVED_ONLY_PIN_X = 115

async function openSavedBar(savedPinX: number) {
  const source = new SceneGraph()
  const page = source.getPages()[0]
  const bar = source.createNode('COMPONENT', page.id, {
    ...HUG_ROW,
    name: 'Bar',
    primaryAxisSizing: 'FIXED',
    width: 200,
    height: 40
  })
  source.createNode('RECTANGLE', bar.id, { name: 'Knob', x: 10, y: 10, width: 20, height: 20 })
  const grow = source.createNode('FRAME', bar.id, {
    name: 'Grow',
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'HUG',
    primaryAxisAlign: 'MAX',
    layoutGrow: 1,
    x: 40,
    y: 10,
    width: 150,
    height: 20
  })
  source.createNode('RECTANGLE', grow.id, { name: 'Pin', x: 130, width: 20, height: 20 })
  source.createInstance(bar.id, page.id, { name: 'Placed bar', y: 100 })
  const bytes = await archiveWithSavedLayout(source, {
    'Placed bar': {
      width: 200,
      layers: { Knob: { width: 30 }, Grow: { x: 50, width: 140 }, Pin: { x: savedPinX } }
    }
  })
  const graph = await openLaidOut(bytes)
  const placed = instanceNamed(graph, 'Placed bar')
  const [, filled] = graph.getChildren(placed.id)
  const [pin] = graph.getChildren(filled.id)
  const shape = () => [filled.x, filled.width, pin.x]
  return { graph, placed, pin, shape }
}

describe('an instance opened from a .fig file keeps the layout Figma saved for it', () => {
  test('until something changes it, laying it out again included', async () => {
    const { graph, placed } = await openSavedRow()
    expect(rowShape(graph, placed)).toEqual({ width: 80, lead: 30, tail: 50 })
    computeAllLayouts(graph)
    expect(rowShape(graph, placed)).toEqual({ width: 80, lead: 30, tail: 50 })
  })

  test('inside a nested instance as well', async () => {
    const source = new SceneGraph()
    const page = source.getPages()[0]
    const row = rowComponent(source, page.id, 'Row', 20)
    const card = source.createNode('COMPONENT', page.id, {
      name: 'Card',
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      width: 70,
      height: 40
    })
    source.createInstance(row.id, card.id, { name: 'Inner' })
    source.createInstance(card.id, page.id, { name: 'Placed card', y: 100 })
    const bytes = await archiveWithSavedLayout(source, {
      'Placed card': {
        width: 80,
        layers: { Inner: { width: 80 }, ...ROW_SAVED_WITH_WIDER_LEAD.layers }
      }
    })
    const graph = await openLaidOut(bytes)
    const [inner] = graph.getChildren(instanceNamed(graph, 'Placed card').id)
    expect(rowShape(graph, inner)).toEqual({ width: 80, lead: 30, tail: 50 })
  })

  test('lays the instance out again for another mode, around the layers it leaves as saved', async () => {
    const source = new SceneGraph()
    const page = source.getPages()[0]
    const row = rowComponent(source, page.id, 'Row', 20)
    const spacing = source.createCollection('Spacing')
    const gap = source.createVariable('gap', 'FLOAT', spacing.id, 10)
    const loose = source.createMode(spacing.id, 'Loose')
    if (!loose) {
      throw new Error('Missing mode')
    }
    gap.valuesByMode[loose] = 16
    source.bindVariable(row.id, 'itemSpacing', gap.id)
    source.createInstance(row.id, page.id, { name: 'Placed', y: 100 })
    const graph = await openLaidOut(
      await archiveWithSavedLayout(source, { Placed: ROW_SAVED_WITH_WIDER_LEAD })
    )
    const placed = instanceNamed(graph, 'Placed')
    const api = new FigmaAPI(graph)
    const instance = api.getNodeById(placed.id)
    instance?.setExplicitVariableModeForCollection(spacing.id, loose)
    expect(instance?.width).toBe(86)
    expect(rowShape(graph, placed)).toEqual({ width: 86, lead: 30, tail: 56 })
  })

  test('lays out a layer that fills once its parent resizes it', async () => {
    const { graph, placed, pin, shape } = await openSavedBar(120)
    expect(shape()).toEqual([50, 140, 120])
    const api = new FigmaAPI(graph)
    const instance = api.getNodeById(placed.id)
    if (instance?.type !== 'INSTANCE') {
      throw new Error('Missing instance')
    }
    instance.itemSpacing = 20
    expect(api.getNodeById(pin.id)?.x).toBe(110)
    expect(shape()).toEqual([60, 130, 110])
  })

  test('gives the saved layout back once the edit that resized a layer is undone', async () => {
    const { graph, placed, shape } = await openSavedBar(SAVED_ONLY_PIN_X)
    const editor = createEditor({ graph })
    try {
      editor.updateNodeWithUndo(placed.id, { itemSpacing: 20 })
      expect(shape()).toEqual([60, 130, 110])
      editor.undoAction()
      expect(shape()).toEqual([50, 140, SAVED_ONLY_PIN_X])
      editor.runLayoutForNode(placed.id)
      expect(shape()).toEqual([50, 140, SAVED_ONLY_PIN_X])
    } finally {
      editor.dispose()
    }
  })

  test('gives the saved layout back once a preview that resized a layer is cancelled', async () => {
    const { graph, placed, shape } = await openSavedBar(SAVED_ONLY_PIN_X)
    const editor = createEditor({ graph })
    try {
      const preview = editor.beginNodePreview('Gap')
      preview.update(placed.id, { itemSpacing: 20 })
      expect(shape()).toEqual([60, 130, 110])
      preview.cancel()
      editor.runLayoutForNode(placed.id)
      expect(shape()).toEqual([50, 140, SAVED_ONLY_PIN_X])
    } finally {
      editor.dispose()
    }
  })

  test('lays out a pinned layer once its constraints resize it', async () => {
    const source = new SceneGraph()
    const page = source.getPages()[0]
    const badge = source.createNode('COMPONENT', page.id, {
      ...HUG_ROW,
      name: 'Badge',
      width: 40,
      height: 40
    })
    source.createNode('RECTANGLE', badge.id, { name: 'Knob', x: 10, y: 10, width: 20, height: 20 })
    const overlay = source.createNode('FRAME', badge.id, {
      name: 'Overlay',
      layoutMode: 'HORIZONTAL',
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'STRETCH',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      primaryAxisAlign: 'MAX',
      x: 0,
      y: 0,
      width: 40,
      height: 10
    })
    source.createNode('RECTANGLE', overlay.id, { name: 'Pin', x: 30, width: 10, height: 10 })
    source.createInstance(badge.id, page.id, { name: 'Placed badge', y: 100 })
    const bytes = await archiveWithSavedLayout(source, {
      'Placed badge': { width: 40, layers: { Pin: { x: 25 } } }
    })
    const graph = await openLaidOut(bytes)
    const placed = instanceNamed(graph, 'Placed badge')
    const [, pinned] = graph.getChildren(placed.id)
    const [pin] = graph.getChildren(pinned.id)
    expect(pin.x).toBe(25)
    const api = new FigmaAPI(graph)
    const instance = api.getNodeById(placed.id)
    if (instance?.type !== 'INSTANCE') {
      throw new Error('Missing instance')
    }
    instance.paddingRight = 20
    expect([api.getNodeById(pinned.id)?.width, api.getNodeById(pin.id)?.x]).toEqual([50, 40])
  })
})
