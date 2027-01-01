import { describe, expect, test } from 'bun:test'

import { editingWorldFixture } from '#core-tests/editor/text/helpers'

import { colorToFill } from '@open-pencil/scene-graph/color'

const BLUE = colorToFill('#0000ff')
const editWorld = editingWorldFixture()

describe('collapsed text caret paint actions', () => {
  test('Remove Fill clears run fills, bindings, and scales as a whole-text edit', async () => {
    const { editor, id, node, state } = await editWorld({
      fills: [],
      boundVariables: {
        'fills/0/color': 'layer-fill',
        fontSize: 'layer-font-size'
      },
      variableBindingScales: {
        'fills/0/opacity': 0.5,
        fontSize: 2
      },
      styleRuns: [
        {
          start: 6,
          length: 5,
          style: {
            fills: [BLUE],
            boundVariables: { 'fills/0/color': 'range-fill' }
          }
        }
      ]
    })
    editor.select([id])
    state.selectionAnchor = null
    state.cursor = 8

    editor.removeSelectedFills()

    expect(node().fills).toEqual([])
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { boundVariables: {} } }])
    expect(node().boundVariables).toEqual({ fontSize: 'layer-font-size' })
    expect(node().variableBindingScales).toEqual({ fontSize: 2 })

    editor.undoAction()
    expect(node().styleRuns).toEqual([
      {
        start: 6,
        length: 5,
        style: {
          fills: [BLUE],
          boundVariables: { 'fills/0/color': 'range-fill' }
        }
      }
    ])
    expect(node().boundVariables).toEqual({
      'fills/0/color': 'layer-fill',
      fontSize: 'layer-font-size'
    })
    expect(node().variableBindingScales).toEqual({
      'fills/0/opacity': 0.5,
      fontSize: 2
    })
  })

  test('Swap makes strokes from run-only fills and clears them in one undo step', async () => {
    const { editor, id, node, state } = await editWorld({
      fills: [],
      boundVariables: {
        'fills/0/color': 'layer-fill',
        fontSize: 'layer-font-size'
      },
      variableBindingScales: {
        'fills/0/opacity': 0.5,
        fontSize: 2
      },
      styleRuns: [{ start: 6, length: 5, style: { fills: [BLUE] } }]
    })
    editor.select([id])
    state.selectionAnchor = null
    state.cursor = 8

    editor.swapSelectedFillsAndStrokes()

    expect(node().fills).toEqual([])
    expect(node().strokes).toEqual([
      {
        ...BLUE,
        weight: expect.any(Number),
        align: expect.any(String),
        cap: expect.any(String),
        join: expect.any(String)
      }
    ])
    expect(node().styleRuns).toEqual([])
    expect(node().boundVariables).toEqual({
      'strokes/0/color': 'layer-fill',
      fontSize: 'layer-font-size'
    })
    expect(node().variableBindingScales).toEqual({
      'strokes/0/opacity': 0.5,
      fontSize: 2
    })

    editor.undoAction()
    expect(node().strokes).toEqual([])
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { fills: [BLUE] } }])
    expect(node().boundVariables).toEqual({
      'fills/0/color': 'layer-fill',
      fontSize: 'layer-font-size'
    })
    expect(node().variableBindingScales).toEqual({
      'fills/0/opacity': 0.5,
      fontSize: 2
    })
  })
})
