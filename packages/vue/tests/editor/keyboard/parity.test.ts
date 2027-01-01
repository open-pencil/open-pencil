import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { Fill, Stroke, VectorRegion } from '@open-pencil/scene-graph'

import type { useEditorCommands } from '#vue/editor/commands'

import { createKeyboardHarness } from './harness'

const keyboard = createKeyboardHarness()
const { dom, mountKeyboard, press, pressOn } = keyboard

beforeAll(keyboard.install)
afterEach(keyboard.cleanup)
afterAll(keyboard.dispose)

function regionVector(
  editor: Editor,
  regions: VectorRegion[],
  fills: Fill[] = [],
  strokes: Stroke[] = []
) {
  const zero = { x: 0, y: 0 }
  return editor.graph.createNode('VECTOR', editor.state.currentPageId, {
    fills,
    strokes,
    width: 10,
    height: 10,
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

describe('shortcut parity', () => {
  test('Home and End choose adjacent frames on the canvas, not on a focused splitter', () => {
    const editor = mountKeyboard()
    const first = editor.createShape('FRAME', 0, 0, 100, 100)
    const second = editor.createShape('FRAME', 200, 0, 100, 100)
    const canvas = dom.document.createElement('canvas')
    const splitter = dom.document.createElement('div')
    splitter.setAttribute('role', 'separator')
    splitter.tabIndex = 0
    dom.document.body.append(canvas, splitter)

    editor.select([first])
    expect(pressOn(canvas, 'End', { key: 'End' })).toBe(true)
    expect([...editor.state.selectedIds]).toEqual([second])

    splitter.focus()
    expect(pressOn(splitter, 'Home', { key: 'Home' })).toBe(false)
    expect([...editor.state.selectedIds]).toEqual([second])
    canvas.remove()
    splitter.remove()
  })

  test('Shift+Delete heals a selected path point without taking ordinary Delete', () => {
    const editor = mountKeyboard()
    const vector = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
      width: 100,
      height: 100,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 100, y: 0 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      }
    })
    editor.select([vector.id])
    editor.enterNodeEditMode(vector.id)
    const edit = editor.state.nodeEditState
    if (!edit) throw new Error('Missing vector edit state')
    edit.selectedVertexIndices = new Set([1])

    expect(press('Delete', { key: 'Delete', shiftKey: true })).toBe(true)
    expect(editor.state.nodeEditState?.vertices).toHaveLength(2)
    expect(editor.state.nodeEditState?.segments).toHaveLength(1)
  })

  test('paint shortcuts remove or swap every selected paint list', () => {
    const editor = mountKeyboard()
    const id = editor.createShape('RECTANGLE', 0, 0, 100, 100)
    const fill = {
      type: 'SOLID' as const,
      color: { r: 1, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
    const stroke = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 1,
      visible: true,
      weight: 4,
      align: 'CENTER' as const
    }
    editor.updateNode(id, { fills: [fill], strokes: [stroke] })
    editor.select([id])

    press('Slash', { key: '/', altKey: true })
    expect(editor.graph.getNode(id)?.fills).toEqual([])

    editor.updateNode(id, { fills: [fill] })
    press('Slash', { key: '?', shiftKey: true })
    expect(editor.graph.getNode(id)?.strokes).toEqual([])

    editor.updateNode(id, { strokes: [stroke] })
    press('KeyX', { key: 'x', shiftKey: true })
    expect(editor.graph.getNode(id)?.fills).toEqual([
      {
        type: 'SOLID',
        color: stroke.color,
        opacity: stroke.opacity,
        visible: stroke.visible
      }
    ])
    expect(editor.graph.getNode(id)?.strokes).toEqual([
      { ...fill, weight: 4, align: 'CENTER', cap: 'NONE', join: 'MITER' }
    ])
  })

  test('paint shortcuts target fills stored only in text runs', () => {
    const editor = mountKeyboard()
    const fill = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 1,
      visible: true
    }
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Title',
      fills: [],
      styleRuns: [{ start: 1, length: 4, style: { fills: [fill] } }]
    })
    editor.select([text.id])

    press('KeyX', { key: 'x', shiftKey: true })

    const swapped = editor.graph.getNode(text.id)
    expect(swapped?.fills).toEqual([])
    expect(swapped?.strokes).toHaveLength(1)
    expect(swapped?.strokes[0]?.color).toEqual(fill.color)
    expect(swapped?.styleRuns).toEqual([])

    editor.undoAction()
    press('Slash', { key: '/', altKey: true })

    expect(editor.graph.getNode(text.id)?.styleRuns).toEqual([])
  })

  test('paint commands stay unavailable for an explicitly empty selected range', async () => {
    let commands: ReturnType<typeof useEditorCommands> | undefined
    const editor = mountKeyboard({}, (mounted) => {
      commands = mounted
    })
    const ck = await getCanvasKit()
    const surface = ck.MakeSurface(200, 200)
    if (!surface) throw new Error('Expected a CanvasKit surface')
    const renderer = new SkiaRenderer(ck, surface)
    editor.setCanvasKit(ck, renderer)
    await renderer.loadFonts()
    const fill = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 1,
      visible: true
    }
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'AB',
      fills: [],
      styleRuns: [
        { start: 0, length: 1, style: { fills: [] } },
        { start: 1, length: 1, style: { fills: [fill] } }
      ]
    })
    try {
      editor.select([text.id])
      editor.startTextEditing(text.id)
      const state = editor.textEditor?.state
      if (!state) throw new Error('Expected mounted text state')
      if (!commands) throw new Error('Expected mounted command state')
      state.selectionAnchor = 0
      state.cursor = 1

      expect(commands.commands['selection.removeFill'].enabled.value).toBe(false)
      expect(commands.commands['selection.swapFillAndStroke'].enabled.value).toBe(false)
    } finally {
      renderer.destroy()
    }
  })

  test('paint shortcuts target a fill available only through a region style', () => {
    const editor = mountKeyboard()
    const blue = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 1,
      visible: true
    }
    const green = {
      type: 'SOLID' as const,
      color: { r: 0, g: 1, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
    const style = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      fills: [blue],
      sharedStyleType: 'FILL',
      internalOnly: true
    })
    style.source.id = 'style:brand'
    const vector = regionVector(
      editor,
      [{ windingRule: 'NONZERO', loops: [[0, 1, 2]], fillStyleId: style.source.id }],
      [],
      [{ ...green, weight: 7, align: 'OUTSIDE', cap: 'NONE', join: 'MITER' }]
    )
    editor.select([vector.id])

    press('KeyX', { key: 'x', shiftKey: true })
    expect(editor.graph.getNode(vector.id)?.fills).toEqual([green])
    expect(editor.graph.getNode(vector.id)?.strokes[0]).toMatchObject(blue)

    editor.undoAction()
    press('Slash', { key: '/', altKey: true })

    expect(editor.graph.getNode(vector.id)?.vectorNetwork?.regions).toEqual([
      { windingRule: 'NONZERO', loops: [[0, 1, 2]] }
    ])
  })

  test('paint shortcuts swap and remove mixed layer and region fills', () => {
    const editor = mountKeyboard()
    const red = {
      type: 'SOLID' as const,
      color: { r: 1, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
    const blue = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 1,
      visible: true
    }
    const green = {
      type: 'SOLID' as const,
      color: { r: 0, g: 1, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
    const vector = regionVector(
      editor,
      [
        { windingRule: 'NONZERO', loops: [[0, 1, 2]] },
        { windingRule: 'EVENODD', loops: [[0, 2, 1]], fills: [blue] }
      ],
      [red],
      [{ ...green, weight: 7, align: 'OUTSIDE', cap: 'NONE', join: 'MITER' }]
    )
    editor.select([vector.id])

    press('KeyX', { key: 'x', shiftKey: true })
    expect(editor.graph.getNode(vector.id)?.strokes).toEqual([
      expect.objectContaining(red),
      expect.objectContaining(blue)
    ])

    editor.undoAction()
    press('Slash', { key: '/', altKey: true })

    const removed = editor.graph.getNode(vector.id)
    expect(removed?.fills).toEqual([])
    expect(removed?.vectorNetwork?.regions.every((region) => region.fills === undefined)).toBe(true)
  })
})
