import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { detectPlatform } from '@tanstack/hotkeys'
import { Window } from 'happy-dom'
import { defineComponent, h } from 'vue'

import { createEditor, type Editor } from '@open-pencil/core'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'

import { provideEditor } from '#vue/editor/context'
import { useEditorKeyboard, type EditorKeyboardOptions } from '#vue/editor/keyboard'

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

describe('held zoom shortcuts', () => {
  test('keeps Zoom while another Mod key is held and restores prior tool when Mod releases after Mod+Space', () => {
    const editor = mountKeyboard()
    const modLeft = detectPlatform() === 'mac' ? 'MetaLeft' : 'ControlLeft'
    const modRight = detectPlatform() === 'mac' ? 'MetaRight' : 'ControlRight'
    press('KeyR')

    press('Space', { key: ' ', ...mod() })
    expect(editor.state.activeTool).toBe('ZOOM')
    // Releasing one Mod key while another Mod key remains held keeps ZOOM active.
    press(modLeft, mod(), 'keyup')
    expect(editor.state.activeTool).toBe('ZOOM')
    // Releasing the final Mod key (even if Space keyup was swallowed on macOS) restores prior tool.
    press(modRight, {}, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')
  })

  test('tracks Space hold even when Hand is already selected so Space+Mod activates Zoom', () => {
    const editor = mountKeyboard()
    const modLeft = detectPlatform() === 'mac' ? 'MetaLeft' : 'ControlLeft'
    editor.setTool('HAND')

    press('Space', { key: ' ' })
    press(modLeft, mod())
    expect(editor.state.activeTool).toBe('ZOOM')
    press(modLeft, {}, 'keyup')
    expect(editor.state.activeTool).toBe('HAND')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('HAND')
  })

  test('lets a host Mod+Space shortcut consume the chord and enforces guards on Space+Mod', () => {
    let consumeHost = true
    let isActive = true
    const hostCalls: string[] = []
    const editor = mountKeyboard({
      active: () => isActive,
      shortcuts: [
        {
          id: 'host-mod-space',
          keys: 'Mod+Space',
          run: () => {
            if (!consumeHost) return false
            hostCalls.push('mod-space')
            return true
          }
        }
      ]
    })
    const modLeft = detectPlatform() === 'mac' ? 'MetaLeft' : 'ControlLeft'
    press('KeyR')

    press('Space', { key: ' ', ...mod() })
    expect(hostCalls).toEqual(['mod-space'])
    expect(editor.state.activeTool).toBe('RECTANGLE')

    consumeHost = false
    press('Space', { key: ' ', ...mod() })
    expect(editor.state.activeTool).toBe('ZOOM')
    press('Space', { key: ' ', ...mod() }, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')

    // Guards still apply before Space -> Mod upgrades to Zoom, while Space release still restores.
    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
    isActive = false
    press(modLeft, mod())
    expect(editor.state.activeTool).toBe('HAND')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')
  })
})
