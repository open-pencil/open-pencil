import { afterEach, describe, expect, test } from 'bun:test'

import { editingWorldFixture } from '#core-tests/editor/text/helpers'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill, SceneNode, Stroke, VectorRegion } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

const RED = colorToFill('#ff0000')
const BLUE = colorToFill('#0000ff')
const GREEN = colorToFill('#00ff00')
const editWorld = editingWorldFixture()
const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function openEditor() {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

function stroke(fill: Fill, weight = 7): Stroke {
  return { ...fill, weight, align: 'OUTSIDE', cap: 'ROUND', join: 'MITER' }
}

function paintSnapshot(node: SceneNode) {
  return structuredClone({
    fills: node.fills,
    strokes: node.strokes,
    boundVariables: node.boundVariables,
    variableBindingScales: node.variableBindingScales,
    styleRuns: node.styleRuns,
    vectorNetwork: node.vectorNetwork
  })
}

function regionVector(
  editor: ReturnType<typeof createEditor>,
  regions: VectorRegion[],
  fills: Fill[] = [],
  strokes: Stroke[] = []
) {
  const zero = { x: 0, y: 0 }
  return editor.graph.createNode('VECTOR', editor.state.currentPageId, {
    fills,
    strokes,
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
        { start: 1, end: 2, tangentStart: zero, tangentEnd: zero },
        { start: 2, end: 0, tangentStart: zero, tangentEnd: zero }
      ],
      regions
    }
  })
}

function paintedSelection() {
  const editor = openEditor()
  const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
    fills: [RED],
    strokes: [stroke(BLUE)],
    boundVariables: {
      'fills/0/color': 'fill-color',
      'strokes/0/color': 'stroke-color'
    },
    variableBindingScales: {
      'fills/0/opacity': 0.5,
      'strokes/0/opacity': 0.75
    }
  })
  editor.select([node.id])
  return { editor, id: node.id }
}

describe('selection paint actions', () => {
  test('removing either paint list keeps the other paint, bindings, and one-step undo', () => {
    const cases = [
      {
        list: 'fills',
        remove: (editor: ReturnType<typeof createEditor>) => editor.removeSelectedFills(),
        variables: { 'strokes/0/color': 'stroke-color' },
        scales: { 'strokes/0/opacity': 0.75 }
      },
      {
        list: 'strokes',
        remove: (editor: ReturnType<typeof createEditor>) => editor.removeSelectedStrokes(),
        variables: { 'fills/0/color': 'fill-color' },
        scales: { 'fills/0/opacity': 0.5 }
      }
    ] as const

    for (const { list, remove, variables, scales } of cases) {
      const { editor, id } = paintedSelection()
      const original = paintSnapshot(expectDefined(editor.graph.getNode(id)))

      remove(editor)

      const changed = expectDefined(editor.graph.getNode(id))
      expect(changed[list]).toEqual([])
      expect(changed[list === 'fills' ? 'strokes' : 'fills']).toEqual(
        original[list === 'fills' ? 'strokes' : 'fills']
      )
      expect(changed.boundVariables).toEqual(variables)
      expect(changed.variableBindingScales).toEqual(scales)

      editor.undoAction()
      const restored = expectDefined(editor.graph.getNode(id))
      expect(restored.fills).toEqual(original.fills)
      expect(restored.strokes).toEqual(original.strokes)
      expect(restored.boundVariables).toEqual(original.boundVariables)
      expect(restored.variableBindingScales).toEqual(original.variableBindingScales)
    }
  })

  test('swapping preserves bindings, per-paint stroke geometry, undo, and retained geometry', () => {
    const { editor, id } = paintedSelection()
    editor.updateNode(id, {
      fills: [RED, GREEN],
      strokes: [stroke(BLUE, 7), stroke(RED, 3)],
      boundVariables: {
        'fills/0/color': 'fill-0',
        'fills/1/color': 'fill-1',
        'strokes/0/color': 'stroke-0',
        'strokes/1/color': 'stroke-1'
      },
      variableBindingScales: {
        'fills/0/opacity': 0.25,
        'fills/1/opacity': 0.5,
        'strokes/0/opacity': 0.75,
        'strokes/1/opacity': 1
      }
    })
    const original = paintSnapshot(expectDefined(editor.graph.getNode(id)))

    editor.swapSelectedFillsAndStrokes()

    const swapped = expectDefined(editor.graph.getNode(id))
    expect(swapped.fills).toEqual([BLUE, RED])
    expect(swapped.strokes).toEqual([stroke(RED, 7), stroke(GREEN, 3)])
    expect(swapped.boundVariables).toEqual({
      'fills/0/color': 'stroke-0',
      'fills/1/color': 'stroke-1',
      'strokes/0/color': 'fill-0',
      'strokes/1/color': 'fill-1'
    })
    expect(swapped.variableBindingScales).toEqual({
      'fills/0/opacity': 0.75,
      'fills/1/opacity': 1,
      'strokes/0/opacity': 0.25,
      'strokes/1/opacity': 0.5
    })

    editor.undoAction()
    const restored = expectDefined(editor.graph.getNode(id))
    expect(restored.fills).toEqual(original.fills)
    expect(restored.strokes).toEqual(original.strokes)
    expect(restored.boundVariables).toEqual(original.boundVariables)
    expect(restored.variableBindingScales).toEqual(original.variableBindingScales)

    editor.updateNode(id, {
      fills: [RED],
      strokes: [],
      boundVariables: { 'fills/0/color': 'fill-color' },
      variableBindingScales: { 'fills/0/opacity': 0.5 },
      strokeCap: 'SQUARE',
      strokeJoin: 'ROUND',
      dashPattern: [8, 4]
    })

    editor.swapSelectedFillsAndStrokes()

    expect(expectDefined(editor.graph.getNode(id)).strokes).toEqual([
      {
        ...RED,
        weight: expect.any(Number),
        align: expect.any(String),
        cap: 'SQUARE',
        join: 'ROUND',
        dashPattern: [8, 4]
      }
    ])
  })

  test('removing region-only fills clears every region and undoes', () => {
    const editor = openEditor()
    const vector = regionVector(editor, [
      { windingRule: 'NONZERO', loops: [[0, 1, 2]], fills: [RED] },
      { windingRule: 'EVENODD', loops: [[0, 2, 1]], fills: [BLUE] }
    ])
    editor.select([vector.id])
    const original = paintSnapshot(vector)

    editor.removeSelectedFills()

    const removed = expectDefined(editor.graph.getNode(vector.id))
    expect(removed.fills).toEqual([])
    expect(removed.vectorNetwork?.regions).toEqual([
      { windingRule: 'NONZERO', loops: [[0, 1, 2]] },
      { windingRule: 'EVENODD', loops: [[0, 2, 1]] }
    ])

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(vector.id)))).toEqual(original)
  })

  test('swapping a region style resolves its paints and bindings, and undoes', () => {
    const editor = openEditor()
    const style = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      fills: [BLUE],
      sharedStyleType: 'FILL',
      internalOnly: true,
      boundVariables: { 'fills/0/color': 'brand' },
      variableBindingScales: { 'fills/0/opacity': 0.5 }
    })
    style.source.id = 'style:brand'
    const vector = regionVector(
      editor,
      [{ windingRule: 'NONZERO', loops: [[0, 1, 2]], fillStyleId: style.source.id }],
      [],
      [stroke(GREEN)]
    )
    editor.graph.updateNode(vector.id, {
      boundVariables: { 'strokes/0/color': 'outline' },
      variableBindingScales: { 'strokes/0/opacity': 0.75 }
    })
    editor.select([vector.id])
    const original = paintSnapshot(vector)

    editor.swapSelectedFillsAndStrokes()

    const swapped = expectDefined(editor.graph.getNode(vector.id))
    expect(swapped.fills).toEqual([GREEN])
    expect(swapped.strokes).toEqual([stroke(BLUE, 7)])
    expect(swapped.boundVariables).toEqual({
      'fills/0/color': 'outline',
      'strokes/0/color': 'brand'
    })
    expect(swapped.variableBindingScales).toEqual({
      'fills/0/opacity': 0.75,
      'strokes/0/opacity': 0.5
    })
    expect(swapped.vectorNetwork?.regions).toEqual([{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }])

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(vector.id)))).toEqual(original)
  })

  test('removing mixed layer and region fills clears both and undoes', () => {
    const editor = openEditor()
    const vector = regionVector(
      editor,
      [
        { windingRule: 'NONZERO', loops: [[0, 1, 2]] },
        { windingRule: 'EVENODD', loops: [[0, 2, 1]], fills: [BLUE] }
      ],
      [RED]
    )
    editor.select([vector.id])
    const original = paintSnapshot(vector)

    editor.removeSelectedFills()

    const removed = expectDefined(editor.graph.getNode(vector.id))
    expect(removed.fills).toEqual([])
    expect(removed.vectorNetwork?.regions.every((region) => region.fills === undefined)).toBe(true)

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(vector.id)))).toEqual(original)
  })

  test('swapping mixed layer and region fills keeps every source and undoes', () => {
    const editor = openEditor()
    const vector = regionVector(
      editor,
      [
        { windingRule: 'NONZERO', loops: [[0, 1, 2]] },
        { windingRule: 'EVENODD', loops: [[0, 2, 1]], fills: [BLUE] }
      ],
      [RED],
      [stroke(GREEN, 7)]
    )
    editor.select([vector.id])
    const original = paintSnapshot(vector)

    editor.swapSelectedFillsAndStrokes()

    const swapped = expectDefined(editor.graph.getNode(vector.id))
    expect(swapped.fills).toEqual([GREEN])
    expect(swapped.strokes).toEqual([stroke(RED, 7), expect.objectContaining(BLUE)])
    expect(swapped.vectorNetwork?.regions.every((region) => region.fills === undefined)).toBe(true)

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(vector.id)))).toEqual(original)
  })

  test('removing fills from styled text clears its whole-text fill overrides', () => {
    const editor = openEditor()
    const node = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
      fills: [RED],
      styleRuns: [
        {
          start: 1,
          length: 3,
          style: {
            fills: [BLUE],
            boundVariables: { 'fills/0/color': 'range-fill' }
          }
        }
      ]
    })
    editor.select([node.id])

    editor.removeSelectedFills()

    const updated = expectDefined(editor.graph.getNode(node.id))
    expect(updated.fills).toEqual([])
    expect(updated.styleRuns).toEqual([])
  })

  test('removing fills styles only selected characters while text is being edited', async () => {
    const { editor, id, node } = await editWorld({
      fills: [RED],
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

    editor.removeSelectedFills()

    expect(node().fills).toEqual([RED])
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { fills: [] } }])
  })

  test('removing a text fill stored only in a run updates the whole text and undoes', () => {
    const editor = openEditor()
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
      fills: [],
      styleRuns: [
        {
          start: 1,
          length: 4,
          style: {
            fills: [BLUE],
            boundVariables: { 'fills/0/color': 'range-fill' }
          }
        }
      ]
    })
    editor.select([text.id])
    const original = paintSnapshot(text)

    editor.removeSelectedFills()

    const updated = expectDefined(editor.graph.getNode(text.id))
    expect(updated.fills).toEqual([])
    expect(updated.styleRuns).toEqual([])
    expect(updated.boundVariables).toEqual({})

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(text.id)))).toEqual(original)
  })

  test('swapping a text fill stored only in a run uses it as the stroke and undoes', () => {
    const editor = openEditor()
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
      fills: [],
      styleRuns: [
        {
          start: 1,
          length: 4,
          style: {
            fills: [BLUE],
            boundVariables: { 'fills/0/color': 'range-fill' }
          }
        }
      ]
    })
    editor.select([text.id])
    const original = paintSnapshot(text)

    editor.swapSelectedFillsAndStrokes()

    const updated = expectDefined(editor.graph.getNode(text.id))
    expect(updated.fills).toEqual([])
    expect(updated.strokes).toEqual([
      {
        ...BLUE,
        weight: expect.any(Number),
        align: expect.any(String),
        cap: expect.any(String),
        join: expect.any(String)
      }
    ])
    expect(updated.styleRuns).toEqual([])
    expect(updated.boundVariables).toEqual({ 'strokes/0/color': 'range-fill' })

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(text.id)))).toEqual(original)
  })

  test('swapping a run-only fill inherits layer binding metadata and undoes exactly', () => {
    const editor = openEditor()
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
      fills: [],
      boundVariables: { 'fills/0/color': 'layer-fill' },
      variableBindingScales: { 'fills/0/opacity': 0.5 },
      styleRuns: [{ start: 1, length: 4, style: { fills: [BLUE] } }]
    })
    editor.select([text.id])
    const original = paintSnapshot(text)

    editor.swapSelectedFillsAndStrokes()

    const swapped = expectDefined(editor.graph.getNode(text.id))
    expect(swapped.strokes).toEqual([
      {
        ...BLUE,
        weight: expect.any(Number),
        align: expect.any(String),
        cap: expect.any(String),
        join: expect.any(String)
      }
    ])
    expect(swapped.boundVariables).toEqual({ 'strokes/0/color': 'layer-fill' })
    expect(swapped.variableBindingScales).toEqual({ 'strokes/0/opacity': 0.5 })
    expect(swapped.styleRuns).toEqual([])

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(text.id)))).toEqual(original)
  })

  test('an explicit empty run binding override drops inherited fill scales and undoes exactly', () => {
    const editor = openEditor()
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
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
          start: 1,
          length: 4,
          style: { fills: [BLUE], boundVariables: {} }
        }
      ]
    })
    editor.select([text.id])
    const original = paintSnapshot(text)

    editor.swapSelectedFillsAndStrokes()

    const swapped = expectDefined(editor.graph.getNode(text.id))
    expect(swapped.boundVariables).toEqual({ fontSize: 'layer-font-size' })
    expect(swapped.variableBindingScales).toEqual({ fontSize: 2 })
    expect(swapped.styleRuns).toEqual([{ start: 1, length: 4, style: { boundVariables: {} } }])

    editor.undoAction()
    expect(paintSnapshot(expectDefined(editor.graph.getNode(text.id)))).toEqual(original)
  })

  test('removing a selected-range fill preserves layer paint metadata and exact undo', async () => {
    const { editor, id, node } = await editWorld({
      fills: [RED],
      strokes: [stroke(BLUE)],
      boundVariables: {
        'fills/0/color': 'layer-fill',
        'strokes/0/color': 'layer-stroke'
      },
      variableBindingScales: {
        'fills/0/opacity': 0.5,
        'strokes/0/opacity': 0.75
      },
      styleRuns: [
        {
          start: 6,
          length: 5,
          style: {
            fills: [GREEN],
            boundVariables: { 'fills/0/color': 'range-fill' }
          }
        }
      ]
    })
    editor.select([id])
    const original = paintSnapshot(node())

    editor.removeSelectedFills()

    const updated = node()
    expect(updated.fills).toEqual([RED])
    expect(updated.strokes).toEqual([stroke(BLUE)])
    expect(updated.boundVariables).toEqual(original.boundVariables)
    expect(updated.variableBindingScales).toEqual(original.variableBindingScales)
    expect(updated.styleRuns).toEqual([{ start: 6, length: 5, style: { fills: [] } }])

    editor.undoAction()
    expect(paintSnapshot(node())).toEqual(original)
  })

  test('swapping a selected-range explicit binding override keeps exact metadata and undoes', async () => {
    const { editor, id, node } = await editWorld({
      fills: [RED],
      strokes: [stroke(BLUE)],
      boundVariables: {
        'fills/0/color': 'layer-fill',
        'strokes/0/color': 'layer-stroke'
      },
      variableBindingScales: {
        'fills/0/opacity': 0.5,
        'strokes/0/opacity': 0.75
      },
      styleRuns: [
        {
          start: 6,
          length: 5,
          style: {
            fills: [GREEN],
            boundVariables: { 'fills/0/color': 'layer-fill' }
          }
        }
      ]
    })
    editor.select([id])
    const original = paintSnapshot(node())

    editor.swapSelectedFillsAndStrokes()

    const updated = node()
    expect(updated.fills).toEqual([RED])
    expect(updated.strokes).toEqual([stroke(GREEN)])
    expect(updated.boundVariables).toEqual({
      'fills/0/color': 'layer-fill',
      'strokes/0/color': 'layer-fill'
    })
    expect(updated.variableBindingScales).toEqual({ 'fills/0/opacity': 0.5 })
    expect(updated.styleRuns).toEqual([
      {
        start: 6,
        length: 5,
        style: {
          fills: [BLUE],
          boundVariables: { 'fills/0/color': 'layer-stroke' }
        }
      }
    ])

    editor.undoAction()
    expect(paintSnapshot(node())).toEqual(original)
  })

  test('a pending text edit is recorded before a paint change', async () => {
    const { editor, id, node, state } = await editWorld({ fills: [RED] })
    editor.select([id])
    state.selectionAnchor = null
    state.cursor = node().text.length
    editor.textEditor?.insert('!', node())
    editor.updateTextEditNode(id, { text: expectDefined(editor.textEditor?.state).text })

    editor.removeSelectedFills()
    editor.undoAction()

    expect(node().text).toBe('Hello world!')
    expect(node().fills).toEqual([RED])
  })
})
