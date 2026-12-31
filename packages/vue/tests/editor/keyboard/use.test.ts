import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { detectPlatform } from '@tanstack/hotkeys'
import { Window } from 'happy-dom'
import { defineComponent, h } from 'vue'

import { createDocumentGraph, createEditor, type Editor } from '@open-pencil/core'
import type { VectorNetwork } from '@open-pencil/scene-graph'
import { slideRows } from '@open-pencil/scene-graph/slides'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'

import { provideEditor } from '#vue/editor/context'
import { useEditorKeyboard, type EditorKeyboardOptions } from '#vue/editor/keyboard'

/** The browser globals the keyboard reads, from a happy-dom window, put back after the suite. */
const DOM_GLOBALS = [
  'window',
  'document',
  'navigator',
  'KeyboardEvent',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'HTMLButtonElement',
  'HTMLCanvasElement'
] as const
/** `Mod` on the platform the keyboard detects in the test window: Meta on Apple, Control elsewhere. */
function mod() {
  return detectPlatform() === 'mac' ? { metaKey: true } : { ctrlKey: true }
}
const saved = new Map<string, PropertyDescriptor | undefined>()
let dom: Window

beforeAll(() => {
  dom = new Window()
  for (const name of DOM_GLOBALS) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: name === 'window' ? dom : Reflect.get(dom, name)
    })
  }
})

afterAll(async () => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
  await dom.happyDOM.close()
})

const renderer = createTestRenderer()
let unmount: (() => void) | null = null

afterEach(() => {
  unmount?.()
  unmount = null
})

/** An editor with the keyboard bound to it, as a host mounts it under `provideEditor`. */
function mountKeyboard(options: EditorKeyboardOptions = {}): Editor {
  const editor = createEditor()
  const Keyboard = defineComponent({
    setup() {
      useEditorKeyboard(options)
      return () => h('div')
    }
  })
  const app = renderer.createApp(
    defineComponent({
      setup() {
        provideEditor(editor)
        return () => h(Keyboard)
      }
    })
  )
  app.mount(hostNode())
  unmount = () => {
    app.unmount()
    editor.dispose()
  }
  return editor
}

/** A key pressed with the canvas focused; returns whether the browser's own action was stopped. */
function press(
  code: string,
  init: {
    key?: string
    metaKey?: boolean
    ctrlKey?: boolean
    shiftKey?: boolean
    altKey?: boolean
  } = {},
  type: 'keydown' | 'keyup' = 'keydown'
): boolean {
  const event = new dom.KeyboardEvent(type, {
    code,
    key: init.key ?? (code.startsWith('Key') ? code.slice(3).toLowerCase() : code),
    bubbles: true,
    cancelable: true,
    ...init
  })
  dom.dispatchEvent(event)
  return event.defaultPrevented
}

const TRIANGLE: VectorNetwork = {
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 50, y: 50 }
  ],
  segments: [0, 1, 2].map((start) => ({
    start,
    end: (start + 1) % 3,
    tangentStart: { x: 0, y: 0 },
    tangentEnd: { x: 0, y: 0 }
  })),
  regions: []
}

describe('useEditorKeyboard', () => {
  test('picks tools by key, and only those the host offers', () => {
    const editor = mountKeyboard()
    press('KeyR')
    expect(editor.state.activeTool).toBe('RECTANGLE')
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    press('KeyP')
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('Shift+G hides guides without editing the document or recording undo', () => {
    const editor = mountKeyboard()
    const page = editor.graph.getPages()[0]
    const id = editor.addGuide(page.id, 'x', 27)
    if (!id) throw new Error('Missing guide')
    editor.setSelectedGuide({ ownerId: page.id, guideId: id })
    editor.undo.clear()
    const version = editor.state.sceneVersion
    expect(press('KeyG', { key: 'G', shiftKey: true })).toBe(true)
    expect(editor.state.showGuides).toBe(false)
    expect(editor.state.guides.selected).toBeNull()
    press('KeyG', { key: 'G', shiftKey: true })
    expect(editor.state.showGuides).toBe(true)
    expect(page.guides).toEqual([{ id, axis: 'x', position: 27 }])
    expect(editor.state.sceneVersion).toBe(version)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('Shift+S adds a slide in a deck and picks the Section tool in a design', () => {
    const editor = mountKeyboard()
    press('KeyS', { key: 'S', shiftKey: true })
    expect(editor.state.activeTool).toBe('SECTION')
    editor.setTool('SELECT')
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const before = slideRows(editor.graph, editor.state.currentPageId).flat().length
    expect(press('KeyS', { key: 'S', shiftKey: true })).toBe(true)
    expect(slideRows(editor.graph, editor.state.currentPageId).flat()).toHaveLength(before + 1)
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('holds the hand while Space is down and gives the tool back on release', () => {
    const editor = mountKeyboard()
    press('KeyP')
    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('PEN')
  })

  test('holds the zoom while Z is down and gives the tool back on release', () => {
    const editor = mountKeyboard()
    press('KeyR')
    press('KeyZ')
    expect(editor.state.activeTool).toBe('ZOOM')
    press('KeyZ', {}, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')
  })

  test('holds the zoom while Mod+Space is down and transitions smoothly with Space', () => {
    const editor = mountKeyboard()
    const modCode = detectPlatform() === 'mac' ? 'MetaLeft' : 'ControlLeft'
    press('KeyR')
    // Mod+Space directly enters ZOOM and restores the previous tool on Space release.
    expect(press('Space', { key: ' ', ...mod() })).toBe(true)
    expect(editor.state.activeTool).toBe('ZOOM')
    press('Space', { key: ' ', ...mod() }, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')

    // Holding Space first (HAND), then pressing Mod switches to ZOOM; releasing Mod returns to HAND.
    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
    press(modCode, mod())
    expect(editor.state.activeTool).toBe('ZOOM')
    press(modCode, {}, 'keyup')
    expect(editor.state.activeTool).toBe('HAND')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')
  })

  test('holds the zoom by the letter Z, wherever the layout puts it', () => {
    const editor = mountKeyboard()
    press('KeyW', { key: 'z' })
    expect(editor.state.activeTool).toBe('ZOOM')
    press('KeyW', { key: 'z' }, 'keyup')
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('gives the tool back when Z is let go with Option down, which types another letter', () => {
    const editor = mountKeyboard()
    press('KeyZ')
    press('KeyZ', { key: 'Ω', altKey: true }, 'keyup')
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test("does not hold the zoom while the host's ignore keeps the key", () => {
    const editor = mountKeyboard({ ignore: () => true })
    press('KeyZ')
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('holds the zoom in a read-only document, and not where the host leaves it out', () => {
    const editor = mountKeyboard()
    editor.setReadOnly(true)
    press('KeyZ')
    expect(editor.state.activeTool).toBe('ZOOM')
    press('KeyZ', {}, 'keyup')
    editor.setReadOnly(false)
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    press('KeyZ')
    expect(editor.state.activeTool).toBe('SELECT')
    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
  })

  test("runs undo on the editor's history and stops the browser's own", () => {
    const editor = mountKeyboard()
    editor.createShape('RECTANGLE', 0, 0, 40, 40)
    const drawn = () => editor.graph.getChildren(editor.state.currentPageId).length
    expect(drawn()).toBe(1)
    expect(press('KeyZ', mod())).toBe(true)
    expect(drawn()).toBe(0)
  })

  test('takes Mod+Z from a layout whose Z key types no Latin letter, and the Z AZERTY prints', () => {
    const editor = mountKeyboard()
    const drawn = () => editor.graph.getChildren(editor.state.currentPageId).length
    editor.createShape('RECTANGLE', 0, 0, 40, 40)
    press('KeyZ', { key: 'я', ...mod() })
    expect(drawn()).toBe(0)
    editor.createShape('RECTANGLE', 0, 0, 40, 40)
    // AZERTY prints Z where QWERTY has W.
    press('KeyW', { key: 'z', ...mod() })
    expect(drawn()).toBe(0)
  })

  test('reads the digit row by position where it types symbols, as on AZERTY', () => {
    const editor = mountKeyboard()
    const id = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([id])
    press('Digit5', { key: '(' })
    expect(editor.graph.getNode(id)?.opacity).toBe(0.5)
    const zoom = editor.state.zoom
    // Shift types the digit itself there; Shift+1 still zooms to fit rather than setting opacity.
    press('Digit1', { key: '1', shiftKey: true })
    expect(editor.graph.getNode(id)?.opacity).toBe(0.5)
    expect(editor.state.zoom).not.toBe(zoom)
  })

  test('Enter and Escape open and leave a path, and leave a kept-open one open', () => {
    const editor = mountKeyboard()
    const vector = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
      width: 100,
      height: 50,
      vectorNetwork: structuredClone(TRIANGLE)
    })
    editor.select([vector.id])
    press('Enter')
    expect(editor.state.nodeEditState?.nodeId).toBe(vector.id)
    press('Escape')
    expect(editor.state.nodeEditState).toBeNull()

    editor.enterNodeEditMode(vector.id, { keepOpen: true })
    press('Escape')
    press('Enter')
    expect(editor.state.nodeEditState?.nodeId).toBe(vector.id)
  })

  test("runs the host's keys, and its key on an editor key before the editor's", () => {
    const ran: string[] = []
    const editor = mountKeyboard({
      shortcuts: [
        { id: 'save', keys: 'Mod+S', run: () => ran.push('save') },
        { id: 'host-escape', keys: 'Escape', run: () => ran.push('escape') }
      ]
    })
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    press('KeyS', mod())
    press('Escape')
    expect(ran).toEqual(['save', 'escape'])
    expect(editor.state.selectedIds.has(rect)).toBe(true)
  })

  test("a host key that declines leaves the key to the editor's", () => {
    let popoverOpen = true
    const editor = mountKeyboard({
      shortcuts: [
        {
          id: 'close-popover',
          keys: 'Escape',
          run: () => {
            if (!popoverOpen) return false
            popoverOpen = false
          }
        }
      ]
    })
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    press('Escape')
    expect([popoverOpen, editor.state.selectedIds.has(rect)]).toEqual([false, true])
    press('Escape')
    expect(editor.state.selectedIds.size).toBe(0)
  })

  test('a host Escape goes before the pen, which keeps its points when it declines', () => {
    let drawing = true
    const editor = mountKeyboard({
      shortcuts: [
        {
          id: 'start-over',
          keys: 'Escape',
          run: () => {
            if (!drawing) return false
            editor.penCancel()
          }
        }
      ]
    })
    editor.setTool('PEN')
    editor.penAddVertex(0, 0)
    editor.penAddVertex(40, 0)
    press('Escape')
    expect([
      editor.state.penState,
      editor.graph.getChildren(editor.state.currentPageId).length
    ]).toEqual([null, 0])
    drawing = false
    editor.setTool('PEN')
    editor.penAddVertex(0, 0)
    editor.penAddVertex(40, 0)
    press('Escape')
    expect([
      editor.state.penState,
      editor.graph.getChildren(editor.state.currentPageId).length
    ]).toEqual([null, 1])
  })

  test('leaves keys typed into a text field to the field', () => {
    const editor = mountKeyboard()
    const input = dom.document.createElement('input')
    dom.document.body.appendChild(input)
    input.focus()
    input.dispatchEvent(
      new dom.KeyboardEvent('keydown', { code: 'KeyR', key: 'r', bubbles: true, cancelable: true })
    )
    expect(editor.state.activeTool).toBe('SELECT')
    input.remove()
  })

  test('leaves keys pressed in an open menu to the menu, and takes them once it is closing', () => {
    const editor = mountKeyboard()
    const menu = dom.document.createElement('div')
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-state', 'open')
    menu.tabIndex = -1
    dom.document.body.appendChild(menu)
    const pressInMenu = () =>
      menu.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          code: 'KeyR',
          key: 'r',
          bubbles: true,
          cancelable: true
        })
      )

    pressInMenu()
    expect(editor.state.activeTool).toBe('SELECT')

    menu.setAttribute('data-state', 'closed')
    pressInMenu()
    expect(editor.state.activeTool).toBe('RECTANGLE')
    menu.remove()
  })

  test('keeps a key it takes from the item of a closing menu, which would act on it too', () => {
    const editor = mountKeyboard()
    const menu = dom.document.createElement('div')
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-state', 'closed')
    const item = dom.document.createElement('div')
    item.setAttribute('role', 'menuitem')
    menu.appendChild(item)
    dom.document.body.appendChild(menu)
    const itemKeys: string[] = []
    item.addEventListener('keydown', (event) => {
      if (event instanceof dom.KeyboardEvent) itemKeys.push(event.key)
    })
    const pressInItem = (code: string, key: string) =>
      item.dispatchEvent(
        new dom.KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true })
      )

    pressInItem('KeyR', 'r')
    pressInItem('KeyQ', 'q')
    // X arms a connector only on a board; in a design file it is the menu's.
    pressInItem('KeyX', 'x')

    expect(editor.state.activeTool).toBe('RECTANGLE')
    expect(itemKeys).toEqual(['q', 'x'])
    menu.remove()
  })

  test("a host key on an editor key carries its own view rules, and the editor's runs where it can't", () => {
    const ran: string[] = []
    const editor = mountKeyboard({
      shortcuts: [{ id: 'host-escape', keys: 'Escape', run: () => ran.push('escape') }]
    })
    editor.startPlay()
    press('Escape')
    expect([ran, editor.state.canvasView.id]).toEqual([[], 'edit'])
  })

  test('keeps still while the host says another editor has the keys', () => {
    let active = false
    const editor = mountKeyboard({ active: () => active })
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    const x = () => editor.graph.getNode(rect)?.x
    press('KeyR')
    press('ArrowRight', { key: 'ArrowRight' })
    press('Space', { key: ' ' })
    expect([editor.state.activeTool, x()]).toEqual(['SELECT', 0])
    active = true
    press('ArrowRight', { key: 'ArrowRight' })
    expect(x()).toBe(1)
  })

  test('zooms in a read-only document', () => {
    const editor = mountKeyboard()
    editor.setReadOnly(true)
    const before = editor.state.zoom
    press('Equal', { key: '=', ...mod() })
    expect(editor.state.zoom).toBeGreaterThan(before)
  })

  test('a global host key replaces the editor key of the same name', () => {
    const ran: string[] = []
    const editor = mountKeyboard({
      shortcuts: [
        { id: 'host-delete', keys: 'Delete', run: () => ran.push('delete'), global: true }
      ]
    })
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    press('Delete', { key: 'Delete' })
    expect(ran).toEqual(['delete'])
    expect(editor.graph.getNode(rect)).toBeDefined()
  })

  test('a tool key the host does not offer leaves the held hand to return to the tool before', () => {
    const editor = mountKeyboard()
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    press('Space', { key: ' ' })
    press('KeyP')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('leaves keys pressed in a focused scroll area to it', () => {
    const editor = mountKeyboard()
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    const code = dom.document.createElement('pre')
    code.setAttribute('data-scroll-region', '')
    code.tabIndex = 0
    dom.document.body.appendChild(code)
    code.focus()
    for (const [codeName, key] of [
      ['ArrowRight', 'ArrowRight'],
      ['Delete', 'Delete']
    ]) {
      code.dispatchEvent(
        new dom.KeyboardEvent('keydown', { code: codeName, key, bubbles: true, cancelable: true })
      )
    }
    expect(editor.graph.getNode(rect)?.x).toBe(0)
    expect(editor.graph.getNode(rect)).toBeDefined()
    code.remove()
  })

  test('arrow keys move nothing in a preview', () => {
    const editor = mountKeyboard()
    const rect = editor.createShape('RECTANGLE', 0, 0, 40, 40)
    editor.select([rect])
    editor.startPlay()
    press('ArrowRight', { key: 'ArrowRight' })
    expect(editor.graph.getNode(rect)?.x).toBe(0)
  })

  test('leaves layers the host keeps as they are, and still undoes a path edit', () => {
    const editor = mountKeyboard()
    const vector = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
      width: 100,
      height: 50,
      vectorNetwork: structuredClone(TRIANGLE)
    })
    editor.select([vector.id])
    editor.setHostRestrictions({ layerEdits: 'none' })
    editor.enterNodeEditMode(vector.id, { keepOpen: true })
    editor.nodeEditPushHistory()
    editor.nodeEditSetHandle(0, 'tangentStart', { x: 20, y: 20 })

    for (const [code, init] of [
      ['Delete', { key: 'Delete' }],
      ['Backspace', { key: 'Backspace' }],
      ['KeyA', { shiftKey: true }],
      ['KeyD', mod()],
      ['Digit5', { key: '5' }],
      ['ArrowRight', { key: 'ArrowRight' }]
    ] as const) {
      press(code, init)
    }
    const node = editor.graph.getNode(vector.id)
    expect(node).toMatchObject({ parentId: editor.state.currentPageId, x: 0, opacity: 1 })
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(1)
    expect(editor.state.nodeEditState?.nodeId).toBe(vector.id)

    press('KeyZ', mod())
    expect(editor.state.nodeEditState?.segments[0]?.tangentStart).toEqual({ x: 0, y: 0 })
  })

  test("a global host key runs while text is edited and stops the browser's own action", () => {
    const ran: string[] = []
    const editor = mountKeyboard({
      shortcuts: [{ id: 'host-save', keys: 'Mod+S', run: () => ran.push('save'), global: true }]
    })
    const text = editor.createShape('TEXT', 0, 0, 100, 20)
    editor.state.editingTextId = text
    expect(press('KeyS', mod())).toBe(true)
    expect(ran).toEqual(['save'])
  })

  test("a preview leaves Space to its controls and still stops the browser's own Save", () => {
    const editor = mountKeyboard()
    editor.startPlay()
    expect(press('Space', { key: ' ' })).toBe(false)
    expect(editor.state.activeTool).toBe('SELECT')
    expect(press('KeyS', mod())).toBe(true)
  })

  test('a control in a frame played in place keeps its keys, and Escape stops the frame', () => {
    const editor = mountKeyboard()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      motionPresets: [{ kind: 'rotation', settings: {}, offset: 0 }]
    })
    editor.select([frame.id])
    editor.playFrame(frame.id)
    const island = document.createElement('div')
    island.dataset.island = frame.id
    const control = document.createElement('div')
    control.tabIndex = 0
    const field = document.createElement('input')
    island.append(control, field)
    document.body.append(island)

    control.focus()
    press('ArrowRight', { key: 'ArrowRight' })
    press('KeyR', { key: 'r' })
    expect(press('Space', { key: ' ' })).toBe(false)
    expect(editor.graph.getNode(frame.id)?.x).toBe(0)
    expect(editor.state.activeTool).toBe('SELECT')

    // From a text field too, which keeps every other key.
    field.focus()
    press('Escape', { key: 'Escape' })
    expect(editor.framePlay(frame.id).state).toBeNull()
    expect([...editor.state.selectedIds]).toEqual([frame.id])
    island.remove()
  })
})
