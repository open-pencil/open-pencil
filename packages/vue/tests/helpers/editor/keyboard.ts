import { afterAll, afterEach, beforeAll } from 'bun:test'

import { detectPlatform } from '@tanstack/hotkeys'
import { Window } from 'happy-dom'
import { defineComponent, h } from 'vue'

import { createEditor, type Editor } from '@open-pencil/core'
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
export function mod() {
  return detectPlatform() === 'mac' ? { metaKey: true } : { ctrlKey: true }
}

/** Registers happy-dom globals and editor mount/key helpers for keyboard test suites. */
export function setupKeyboardFixture() {
  const saved = new Map<string, PropertyDescriptor | undefined>()
  const renderer = createTestRenderer()
  let dom: Window
  let unmount: (() => void) | null = null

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

  afterEach(() => {
    unmount?.()
    unmount = null
    Reflect.deleteProperty(dom.navigator, 'platform')
    Reflect.deleteProperty(dom.navigator, 'userAgent')
  })

  /** Runs the rest of the test as on this platform; call it before mounting the keyboard. */
  function emulatePlatform(platform: 'mac' | 'windows') {
    const value = platform === 'mac' ? 'MacIntel' : 'Win32'
    Object.defineProperty(dom.navigator, 'platform', { configurable: true, value })
    Object.defineProperty(dom.navigator, 'userAgent', { configurable: true, value })
  }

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

  return {
    get dom() {
      return dom
    },
    emulatePlatform,
    mountKeyboard,
    press
  }
}
