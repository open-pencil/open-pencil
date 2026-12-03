import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  font,
  frame,
  group,
  rectangle,
  smartLayout,
  symbolInstance,
  symbolMaster,
  text
} from '@open-pencil/test-support/sketch/archive'

import { readLayers } from './helpers/read'

/** Pinned left, right and top with a fixed height, as a background spanning a button is. */
const SPAN = 63 - 4 - 1 - 32 - 16

const box = (name: string, x: number, y = 0, width = 40, height = 40) =>
  rectangle({ name, frame: frame(x, y, width, height) })

/** A button: a background spanning it and a label 20 from each side, centred across. */
const button = (
  layers = [
    rectangle({ name: 'Background', frame: frame(0, 0, 140, 40), resizingConstraint: SPAN }),
    text('Button', font('Helvetica', 14), { name: 'Label', frame: frame(20, 8, 100, 24) })
  ]
) => symbolMaster('button', layers, { frame: frame(0, 0, 140, 40), groupLayout: smartLayout(0) })

const layout = (node: SceneNode) => ({
  layoutMode: node.layoutMode,
  primaryAxisSizing: node.primaryAxisSizing,
  counterAxisSizing: node.counterAxisSizing,
  itemSpacing: node.itemSpacing,
  padding: [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft]
})

describe('Smart Layout', () => {
  test('lays a button out as auto layout hugging its label, its background spanning it', () => {
    const { graph, children } = readLayers([button()])
    const [symbol] = children
    expect(layout(symbol)).toEqual({
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED',
      itemSpacing: 0,
      padding: [8, 20, 8, 20]
    })
    const [background, label] = graph.getChildren(symbol.id)
    expect(background).toMatchObject({ name: 'Background', layoutPositioning: 'ABSOLUTE' })
    expect(label).toMatchObject({
      name: 'Label',
      layoutPositioning: 'AUTO',
      layoutAlignSelf: 'MIN'
    })
  })

  test('keeps an even gap and lists the row in its order, whatever order Sketch stacks it in', () => {
    const { graph, children } = readLayers([
      symbolMaster('row', [box('c', 100), box('b', 50, 0, 40, 20), box('a', 0)], {
        frame: frame(0, 0, 140, 40),
        groupLayout: smartLayout(0)
      })
    ])
    const [row] = children
    expect(row.itemSpacing).toBe(10)
    expect(graph.getChildren(row.id).map((node) => [node.name, node.layoutAlignSelf])).toEqual([
      ['a', 'MIN'],
      ['b', 'MIN'],
      ['c', 'MIN']
    ])
  })

  test('pads across the axis to a layer neither at the start nor in the centre', () => {
    const [tab] = readLayers([
      symbolMaster(
        'tab',
        [text('Tab', font('Helvetica', 29), { name: 'Label', frame: frame(35, 9, 129, 36) })],
        { frame: frame(0, 0, 199, 56), groupLayout: smartLayout(0, 1) }
      )
    ]).children
    expect(layout(tab)).toMatchObject({ layoutMode: 'HORIZONTAL', padding: [9, 35, 11, 35] })
  })

  test('lays a column out from the top with the space above and below its layers', () => {
    const [column] = readLayers([
      symbolMaster('column', [box('a', 0, 12), box('b', 0, 62)], {
        frame: frame(0, 0, 40, 120),
        groupLayout: smartLayout(1)
      })
    ]).children
    expect(layout(column)).toMatchObject({
      layoutMode: 'VERTICAL',
      itemSpacing: 10,
      padding: [12, 0, 18, 0]
    })
  })

  test('makes a Smart Layout group a frame that shows what reaches past it', () => {
    const [node] = readLayers([
      group([box('a', 0), box('b', 50)], {
        frame: frame(0, 0, 90, 40),
        groupLayout: smartLayout(0)
      })
    ]).children
    expect(node).toMatchObject({ type: 'FRAME', clipsContent: false, layoutMode: 'HORIZONTAL' })
  })

  test('keeps the minimum size a symbol grows from', () => {
    const [symbol] = readLayers([
      symbolMaster('min', [box('a', 10)], {
        frame: frame(0, 0, 80, 40),
        groupLayout: smartLayout(0, 0, 80)
      })
    ]).children
    expect(symbol.minWidth).toBe(80)
  })

  test('leaves layers where they are when auto layout cannot match, and counts the group', () => {
    const { children, skipped } = readLayers([
      symbolMaster('uneven', [box('a', 0), box('b', 50), box('c', 120)], {
        frame: frame(0, 0, 160, 40),
        groupLayout: smartLayout(0)
      }),
      symbolMaster('between', [box('a', 0), box('over', 0, 0, 90, 40), box('b', 50)], {
        frame: frame(0, 0, 90, 40),
        groupLayout: smartLayout(0)
      })
    ])
    expect(children.map((node) => node.layoutMode)).toEqual(['NONE', 'NONE'])
    expect(skipped.get('Smart Layout auto layout cannot match')).toBe(2)
  })

  test('gives instances the auto layout of their symbol', () => {
    const [, instance] = readLayers([
      button(),
      symbolInstance('button', {}, { frame: frame(0, 60, 140, 40) })
    ]).children
    expect(instance).toMatchObject({
      type: 'INSTANCE',
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG'
    })
  })
})
