import { describe, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { createAltTap, fullscreenKey, mainMenuKey } from '@/app/shell/title-bar/keys'

type Init = { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean }

/**
 * A key event as Windows' WebView2 sends it. happy-dom reports AltGraph for any Alt, which the
 * hotkeys library reads as AltGr; a browser reports it only for AltGr itself.
 */
function key(type: 'keydown' | 'keyup', code: string, name: string, init: Init = {}) {
  const { ctrlKey = false, altKey = false, shiftKey = false, repeat = false } = init
  return asDouble<KeyboardEvent>({
    type,
    code,
    key: name,
    ctrlKey,
    altKey,
    shiftKey,
    metaKey: false,
    repeat,
    getModifierState: (modifier: string) => modifier === 'AltGraph' && name === 'AltGraph'
  })
}

const mainMenu = (event: KeyboardEvent) => mainMenuKey(event, 'windows')
const altTap = () => createAltTap('windows')

const altDown = (init: Init = {}) => key('keydown', 'AltLeft', 'Alt', { altKey: true, ...init })
const altUp = (init: Init = {}) => key('keyup', 'AltLeft', 'Alt', init)

describe('mainMenuKey', () => {
  test('F10 opens and closes the menu, Alt+F opens it', () => {
    expect(mainMenu(key('keydown', 'F10', 'F10'))).toBe('toggle')
    expect(mainMenu(key('keydown', 'KeyF', 'f', { altKey: true }))).toBe('open')
  })

  test('leaves Shift+F10, AltGr+F, and Alt shortcuts such as Alt+H alone', () => {
    expect(mainMenu(key('keydown', 'F10', 'F10', { shiftKey: true }))).toBeNull()
    expect(mainMenu(key('keydown', 'KeyF', 'f', { altKey: true, ctrlKey: true }))).toBeNull()
    expect(mainMenu(key('keydown', 'KeyH', 'h', { altKey: true }))).toBeNull()
  })
})

describe('fullscreenKey', () => {
  const fullscreen = (event: KeyboardEvent) => fullscreenKey(event, 'windows')

  test('F11 alone is the full screen key', () => {
    expect(fullscreen(key('keydown', 'F11', 'F11'))).toBeTrue()
  })

  test('leaves F11 with a modifier and other function keys alone', () => {
    expect(fullscreen(key('keydown', 'F11', 'F11', { ctrlKey: true }))).toBeFalse()
    expect(fullscreen(key('keydown', 'F11', 'F11', { shiftKey: true }))).toBeFalse()
    expect(fullscreen(key('keydown', 'F10', 'F10'))).toBeFalse()
  })
})

describe('createAltTap', () => {
  test('Alt pressed and released on its own is a tap, held down or not', () => {
    const tap = altTap()
    tap.keydown(altDown())
    tap.keydown(altDown({ repeat: true }))
    expect(tap.keyup(altUp())).toBe('tap')
    expect(tap.keyup(altUp())).toBe('alt')
  })

  test('another key while Alt is down, as in Alt+H, cancels the tap', () => {
    const tap = altTap()
    tap.keydown(altDown())
    tap.keydown(key('keydown', 'KeyH', 'h', { altKey: true }))
    expect(tap.keyup(key('keyup', 'KeyH', 'h', { altKey: true }))).toBeNull()
    expect(tap.keyup(altUp())).toBe('alt')
  })

  test('a pointer or the window losing focus cancels the tap, though Alt goes on repeating', () => {
    const tap = altTap()
    tap.keydown(altDown())
    tap.cancel()
    tap.keydown(altDown({ repeat: true }))
    expect(tap.keyup(altUp())).toBe('alt')
  })

  test('Alt with Ctrl, which is AltGr on Windows, is not a tap', () => {
    const tap = altTap()
    tap.keydown(key('keydown', 'AltRight', 'AltGraph', { altKey: true, ctrlKey: true }))
    expect(tap.keyup(key('keyup', 'AltRight', 'AltGraph', { ctrlKey: true }))).toBeNull()
    tap.keydown(key('keydown', 'ControlLeft', 'Control', { ctrlKey: true }))
    tap.keydown(altDown({ ctrlKey: true }))
    expect(tap.keyup(altUp({ ctrlKey: true }))).toBeNull()
  })
})
