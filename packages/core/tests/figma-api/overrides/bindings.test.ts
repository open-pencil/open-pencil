import { describe, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

// Each case repeats a script run in Figma desktop 126; the lists and values are what Figma returned.

const RED = { r: 1, g: 0, b: 0 }
const BLUE = { r: 0, g: 0, b: 1 }

function solidFill(layer: FigmaNodeProxy) {
  const fills = layer.fills
  const [paint] = typeof fills === 'symbol' ? [] : fills
  if (paint?.type !== 'SOLID') throw new Error('Expected a solid fill')
  return paint
}

function setup(bindRow?: 'gap') {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const collection = figma.variables.createVariableCollection('Tokens')
  const mode = collection.modes[0].modeId
  const gap = figma.variables.createVariable('gap', collection, 'FLOAT')
  gap.setValueForMode(mode, 24)
  const other = figma.variables.createVariable('other', collection, 'FLOAT')
  other.setValueForMode(mode, 40)
  const tint = figma.variables.createVariable('tint', collection, 'COLOR')
  tint.setValueForMode(mode, { ...BLUE, a: 1 })
  const blur = figma.variables.createVariable('blur', collection, 'FLOAT')
  blur.setValueForMode(mode, 6)
  const card = figma.createComponent()
  card.name = 'Card'
  card.resize(200, 200)
  const row = figma.createFrame()
  row.name = 'Row'
  row.layoutMode = 'HORIZONTAL'
  row.itemSpacing = 10
  card.appendChild(row)
  if (bindRow) row.setBoundVariable('itemSpacing', gap)
  const box = figma.createRectangle()
  box.name = 'Box'
  box.fills = [{ type: 'SOLID', color: RED }]
  box.effects = [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.5 },
      offset: { x: 0, y: 2 },
      radius: 4,
      spread: 0,
      visible: true,
      blendMode: 'NORMAL'
    }
  ]
  card.appendChild(box)
  const instance = card.createInstance()
  const find = (name: string): FigmaNodeProxy =>
    instance.findOne((node: FigmaNodeProxy) => node.name === name) ??
    (() => {
      throw new Error(`Missing ${name}`)
    })()
  const overrides = () =>
    (instance.overrides ?? []).map((entry) => {
      const layer = instance.findOne((node: FigmaNodeProxy) => node.id === entry.id)?.name
      return `${layer}: ${entry.overriddenFields.join(',')}`
    })
  return { graph, figma, mode, gap, other, tint, blur, row, box, instance, find, overrides }
}

describe('a binding undone inside an instance', () => {
  test('keeps the value its variable gave as an override, listed with the binding', () => {
    const { mode, gap, row, instance, find, overrides } = setup()
    find('Row').setBoundVariable('itemSpacing', gap)
    expect(overrides()).toEqual(['Row: boundVariables'])
    find('Row').setBoundVariable('itemSpacing', null)
    expect(overrides()).toEqual(['Row: boundVariables,itemSpacing'])
    expect(find('Row').itemSpacing).toBe(24)
    expect(find('Row').boundVariables).toEqual({})

    row.itemSpacing = 30
    gap.setValueForMode(mode, 50)
    expect(find('Row').itemSpacing).toBe(24)
    expect(overrides()).toEqual(['Row: boundVariables,itemSpacing'])

    instance.resetOverrides()
    expect(overrides()).toEqual([])
    expect(find('Row').itemSpacing).toBe(30)
  })

  test('keeps the value when the component’s own binding is the one undone', () => {
    const { mode, gap, find, overrides } = setup('gap')
    find('Row').setBoundVariable('itemSpacing', null)
    expect(overrides()).toEqual(['Row: boundVariables,itemSpacing'])
    gap.setValueForMode(mode, 50)
    expect(find('Row').itemSpacing).toBe(24)
  })

  test('stays listed when the kept value equals the component’s', () => {
    const { gap, row, find, overrides } = setup()
    row.itemSpacing = 24
    find('Row').setBoundVariable('itemSpacing', gap)
    find('Row').setBoundVariable('itemSpacing', null)
    expect(overrides()).toEqual(['Row: boundVariables,itemSpacing'])
    find('Row').itemSpacing = 24
    expect(overrides()).toEqual(['Row: boundVariables,itemSpacing'])
  })

  test('lists a paint or an effect alone, which carries its binding', () => {
    const { figma, row, box, tint, blur, find, overrides } = setup()
    const layer = find('Box')
    layer.fills = [figma.variables.setBoundVariableForPaint(solidFill(layer), 'color', tint)]
    expect(overrides()).toEqual(['Box: fills'])
    layer.fills = [figma.variables.setBoundVariableForPaint(solidFill(layer), 'color', null)]
    expect(overrides()).toEqual(['Box: fills'])
    box.fills = [{ type: 'SOLID', color: { r: 0, g: 1, b: 0 } }]
    expect(solidFill(layer).color).toEqual(BLUE)
    expect(row.itemSpacing).toBe(10)

    layer.effects = [figma.variables.setBoundVariableForEffect(layer.effects[0], 'radius', blur)]
    expect(overrides()).toEqual(['Box: effects,fills'])
  })
})

describe('binding a variable inside an instance', () => {
  // As the editor binds them: the paint or effect does not change, only what it follows.
  test('lists a paint or an effect bound to a variable whose value it already shows', () => {
    const { graph, mode, tint, blur, find, overrides } = setup()
    tint.setValueForMode(mode, { ...RED, a: 1 })
    blur.setValueForMode(mode, 4)
    const box = find('Box').id
    graph.bindVariable(box, 'fills/0/color', tint.id)
    expect(overrides()).toEqual(['Box: fills'])
    graph.bindVariable(box, 'effects/0/radius', blur.id)
    expect(overrides()).toEqual(['Box: effects,fills'])
  })

  test('claims nothing for the variable its component binds, unless another was bound first', () => {
    const { gap, other, find, overrides } = setup('gap')
    find('Row').setBoundVariable('itemSpacing', gap)
    expect(overrides()).toEqual([])
    find('Row').setBoundVariable('itemSpacing', other)
    expect(overrides()).toEqual(['Row: boundVariables'])
    find('Row').setBoundVariable('itemSpacing', gap)
    expect(overrides()).toEqual(['Row: boundVariables'])
  })
})
