import { detectPlatform } from '@tanstack/hotkeys'
import { Window } from 'happy-dom'
import { defineComponent, h } from 'vue'

import { createEditor, type Editor } from '@open-pencil/core'
import { asDouble } from '@open-pencil/test-support/doubles'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'

import { useEditorCommands } from '#vue/editor/commands'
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

export type KeyInit = {
  key?: string
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}

/** A shared DOM and mounted editor for keyboard contract tests. */
export function createKeyboardHarness() {
  const dom = new Window()
  const saved = new Map<string, PropertyDescriptor | undefined>()
  const renderer = createTestRenderer()
  let unmount: (() => void) | null = null

  function install() {
    for (const name of DOM_GLOBALS) {
      saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: name === 'window' ? dom : Reflect.get(dom, name)
      })
    }
  }

  function cleanup() {
    unmount?.()
    unmount = null
  }

  async function dispose() {
    cleanup()
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
    await dom.happyDOM.close()
  }

  function mountKeyboard(
    options: EditorKeyboardOptions = {},
    observeCommands?: (commands: ReturnType<typeof useEditorCommands>) => void
  ): Editor {
    const editor = createEditor()
    const Keyboard = defineComponent({
      setup() {
        if (observeCommands) observeCommands(useEditorCommands())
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

  function pressOn(
    target: object,
    code: string,
    init: KeyInit = {},
    type: 'keydown' | 'keyup' = 'keydown'
  ): boolean {
    const event = new dom.KeyboardEvent(type, {
      code,
      key: init.key ?? (code.startsWith('Key') ? code.slice(3).toLowerCase() : code),
      bubbles: true,
      cancelable: true,
      ...init
    })
    Object.defineProperty(event, 'getModifierState', { value: () => false })
    asDouble<EventTarget>(target).dispatchEvent(asDouble<Event>(event))
    return event.defaultPrevented
  }

  function press(code: string, init: KeyInit = {}, type: 'keydown' | 'keyup' = 'keydown'): boolean {
    return pressOn(dom, code, init, type)
  }

  /** `Mod` on the detected platform: Meta on Apple, Control elsewhere. */
  function mod() {
    return detectPlatform() === 'mac' ? { metaKey: true } : { ctrlKey: true }
  }

  return { dom, install, cleanup, dispose, mountKeyboard, press, pressOn, mod }
}
