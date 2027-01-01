import { describe, expect, test } from 'bun:test'

import { mod, setupKeyboardFixture } from '#vue-tests/helpers/editor/keyboard'
import { detectPlatform } from '@tanstack/hotkeys'

const { emulatePlatform, mountKeyboard, press } = setupKeyboardFixture()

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

  test('goes from Space to Space+Ctrl and back to the hand until Space is let go', () => {
    emulatePlatform('windows')
    const editor = mountKeyboard()
    press('KeyR')

    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
    press('ControlLeft', { ctrlKey: true })
    expect(editor.state.activeTool).toBe('ZOOM')
    press('ControlLeft', {}, 'keyup')
    expect(editor.state.activeTool).toBe('HAND')
    press('Space', { key: ' ' }, 'keyup')
    expect(editor.state.activeTool).toBe('RECTANGLE')
  })

  test('gives the tool back on macOS when ⌘ is let go after Space, whose keyup never comes', () => {
    emulatePlatform('mac')
    const editor = mountKeyboard()
    press('KeyR')

    press('Space', { key: ' ' })
    expect(editor.state.activeTool).toBe('HAND')
    press('MetaLeft', { metaKey: true })
    expect(editor.state.activeTool).toBe('ZOOM')
    press('MetaLeft', {}, 'keyup')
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
