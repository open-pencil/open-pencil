import { detectPlatform, type HotkeyPlatform } from '@tanstack/hotkeys'
import { useEventListener } from '@vueuse/core'
import type { ComputedRef } from 'vue'

import { resolveEditorProfile, type Editor, type Tool } from '@open-pencil/core'

import { focusedIsland, isButtonActivation } from './focus'

function isModHeld(event: KeyboardEvent, platform: HotkeyPlatform): boolean {
  return platform === 'mac' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

function isModKeyCode(code: string, platform: HotkeyPlatform): boolean {
  return platform === 'mac'
    ? code === 'MetaLeft' || code === 'MetaRight'
    : code === 'ControlLeft' || code === 'ControlRight'
}

/**
 * The tool a key picks only while it is held: Space the hand, Mod+Space or Z the zoom. Z goes by
 * the letter typed, so it is the Z on every layout.
 */
function heldTool(event: KeyboardEvent, platform: HotkeyPlatform): Tool | null {
  if (event.code === 'Space') {
    if (isModHeld(event, platform)) return 'ZOOM'
    if (event.metaKey || event.ctrlKey || event.altKey) return null
    return 'HAND'
  }
  if (event.key.toLowerCase() === 'z') {
    if (event.metaKey || event.ctrlKey || event.altKey) return null
    return 'ZOOM'
  }
  return null
}

/**
 * Binds the keys that pick a tool while held and give back the one before once let go. One is
 * held at a time; the tool a key picks meanwhile stays. `heldBack` says when a key may not start a
 * hold, as while a dialog or menu is open; letting go still ends one.
 */
export function bindHeldTools(
  inputFocused: ComputedRef<boolean>,
  store: Editor,
  active: () => boolean = () => true,
  heldBack: (event: KeyboardEvent) => boolean = () => false
) {
  const platform = detectPlatform()
  let toolBefore: Tool | null = null
  /**
   * The physical key holding the tool. Its release is matched by it, not by the letter: with
   * Option down macOS types another character for the same key, as Ω for Z.
   */
  let heldCode: string | null = null

  function forgetToolBefore() {
    toolBefore = null
    heldCode = null
  }

  function restoreTool() {
    if (toolBefore === null) return
    store.setTool(toolBefore, { held: true })
    forgetToolBefore()
  }

  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    // Pressing Mod while Space is already held switches Hand → Zoom (avoids macOS Spotlight on ⌘Space).
    if (heldCode === 'Space' && isModKeyCode(event.code, platform)) {
      if (store.state.activeTool === 'HAND') store.setTool('ZOOM', { held: true })
      return
    }
    const tool = heldTool(event, platform)
    if (!tool || (!isModHeld(event, platform) && isButtonActivation(event))) return
    if (!active() || inputFocused.value || store.state.editingTextId || heldBack(event)) return
    // A preview's controls take Space themselves, as a switch or a checkbox does.
    if (resolveEditorProfile(store.state).shortcuts === 'view' || focusedIsland()) return
    event.preventDefault()
    if (toolBefore !== null || store.state.activeTool === tool) return
    const before = store.state.activeTool
    // Held: the pen's path continues once the key is let go, as in Figma.
    store.setTool(tool, { held: true })
    // A tool the document does not offer leaves the one before as it was.
    if (store.state.activeTool !== tool) return
    toolBefore = before
    heldCode = event.code
  })

  useEventListener(window, 'keyup', (event: KeyboardEvent) => {
    if (heldCode === 'Space' && isModKeyCode(event.code, platform)) {
      if (store.state.activeTool === 'ZOOM') store.setTool('HAND', { held: true })
      return
    }
    if (heldCode !== null && event.code === heldCode) restoreTool()
  })

  useEventListener(window, 'blur', restoreTool)

  /** A tool key pressed while one is held stays picked once the held key is let go. */
  return { forgetToolBefore }
}
