import { expect, test } from 'bun:test'

import { canvas, graphOf, guid, layer, size } from './fixture'

test('reads linear flow, separate axis sizing, reverse stacking and child constraints', () => {
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'FRAME', 1, {
      size,
      stackMode: 'HORIZONTAL',
      stackPrimarySizing: 'FIXED',
      stackCounterSizing: 'RESIZE_TO_FIT',
      stackSpacing: 4,
      stackCounterSpacing: 7,
      stackPaddingLeft: 1,
      stackPaddingTop: 2,
      stackPaddingRight: 3,
      stackPaddingBottom: 4,
      stackPrimaryAlignItems: 'SPACE_EVENLY',
      stackCounterAlignItems: 'CENTER',
      stackWrap: 'WRAP',
      autoLayoutItemReverseDraw: true,
      autoLayoutIncludeBorders: true
    }),
    layer(3, 'RECTANGLE', 2, {
      stackChildPrimarySizing: 'RESIZE_TO_FIT',
      stackChildCounterSizing: 'RESIZE_TO_FIT',
      minSize: { x: 8, y: 0 },
      maxSize: { x: 120, y: Infinity }
    }),
    layer(4, 'RECTANGLE', 2, { autoLayoutAbsolutePos: true }),
    layer(5, 'FRAME', 1, { stackMode: 'GRID' })
  ])
  const node = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')
  expect(node(2)).toMatchObject({
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'HUG',
    itemSpacing: 4,
    counterAxisSpacing: 7,
    layoutWrap: 'WRAP',
    paddingLeft: 1,
    paddingTop: 2,
    paddingRight: 3,
    paddingBottom: 4,
    primaryAxisAlign: 'SPACE_BETWEEN',
    counterAxisAlign: 'CENTER',
    itemReverseZIndex: true,
    strokesIncludedInLayout: true
  })
  expect(node(3)).toMatchObject({
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH',
    minWidth: 8,
    minHeight: null,
    maxWidth: 120,
    maxHeight: null
  })
  expect(node(4)?.layoutPositioning).toBe('ABSOLUTE')
  expect(node(5)?.layoutMode).toBe('NONE')
  expect(diagnostics).toContainEqual({ kind: 'auto-layout', count: 1, examples: ['0:5'] })
})

test('a swapped root follows the new direction, preserving local placement and explicit resets', () => {
  const original = { size, stackMode: 'HORIZONTAL', stackSpacing: 4, stackPaddingLeft: 5 }
  const replacement = { size, stackMode: 'VERTICAL', stackSpacing: 12, stackPaddingLeft: 7 }
  const { graph, nodeIds } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, original),
    layer(3, 'SYMBOL', 1, replacement),
    layer(4, 'SYMBOL', 1, { size }),
    layer(5, 'INSTANCE', 4, {
      ...original,
      autoLayoutAbsolutePos: true,
      stackChildCounterSizing: 'RESIZE_TO_FIT',
      symbolData: { symbolID: guid(2) }
    }),
    layer(6, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(4),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(5)] },
            overriddenSymbolID: guid(3),
            stackSpacing: 0,
            autoLayoutAbsolutePos: false
          }
        ]
      }
    })
  ])
  const [copy] = graph.getChildren(nodeIds.get('0:6') ?? '')
  expect(copy).toMatchObject({
    layoutMode: 'VERTICAL',
    itemSpacing: 0,
    paddingLeft: 7,
    layoutPositioning: 'AUTO',
    layoutAlignSelf: 'STRETCH'
  })
  expect(graph.getNode(nodeIds.get('0:5') ?? '')?.layoutMode).toBe('HORIZONTAL')
})
