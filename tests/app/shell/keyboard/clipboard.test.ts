import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { cancelPrimarySelectionPaste, copyAndDeleteSelection } from '@/app/shell/keyboard/clipboard'

function storeWithCopyResult(result: Promise<void>) {
  let deleted = false
  return {
    clipboard: {
      copy: async () => {
        await result
        return true
      },
      paste: async () => 'unavailable' as const
    },
    store: {
      state: { selectedIds: new Set<string>() },
      deleteSelected: () => {
        deleted = true
      }
    },
    wasDeleted: () => deleted
  }
}

describe('browser keyboard clipboard cut', () => {
  test('deletes only after clipboard data is written', async () => {
    const { store, clipboard, wasDeleted } = storeWithCopyResult(Promise.resolve())
    expect(await copyAndDeleteSelection(store as never, clipboard)).toBe(true)
    expect(wasDeleted()).toBe(true)
  })

  test('preserves selection when clipboard serialization fails', async () => {
    const { store, clipboard, wasDeleted } = storeWithCopyResult(
      Promise.reject(new Error('copy failed'))
    )
    expect(await copyAndDeleteSelection(store as never, clipboard)).toBe(false)
    expect(wasDeleted()).toBe(false)
  })
})

/** The element classes `isEditing` checks, from a happy-dom window, put back after the suite. */
const DOM_GLOBALS = ['HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement'] as const
const saved = new Map<string, PropertyDescriptor | undefined>()
let dom: Window

beforeAll(() => {
  dom = new Window()
  for (const name of DOM_GLOBALS) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, name)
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

/** Releases `button` over a new element of `tag`, returning whether the release was cancelled. */
function release(tag: string, button: number): boolean {
  const target = dom.document.createElement(tag)
  dom.document.body.append(target)
  target.addEventListener('pointerup', (event) => cancelPrimarySelectionPaste(event as never))
  const event = new dom.PointerEvent('pointerup', { button, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  target.remove()
  return event.defaultPrevented
}

describe('middle-button release', () => {
  test('is cancelled over the canvas, so the primary selection is not pasted', () => {
    expect(release('canvas', 1)).toBe(true)
  })

  test('keeps its paste in text fields', () => {
    expect(release('input', 1)).toBe(false)
    expect(release('textarea', 1)).toBe(false)
  })

  test('leaves other buttons alone', () => {
    expect(release('canvas', 0)).toBe(false)
    expect(release('canvas', 2)).toBe(false)
  })
})
