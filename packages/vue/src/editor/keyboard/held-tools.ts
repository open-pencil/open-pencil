import {
  detectPlatform,
  matchesKeyboardEvent,
  normalizeHotkey,
  parseHotkey,
  type HotkeyPlatform,
  type ParsedHotkeyChord
} from '@tanstack/hotkeys'
import { useEventListener } from '@vueuse/core'
import type { ComputedRef } from 'vue'

import { resolveEditorProfile, type Editor, type Tool } from '@open-pencil/core'

import { focusedIsland, isButtonActivation } from './focus'

function isModKeyCode(code: string, platform: HotkeyPlatform): boolean {
  return platform === 'mac'
    ? code === 'MetaLeft' || code === 'MetaRight'
    : code === 'ControlLeft' || code === 'ControlRight'
}

function isModStillHeld(event: KeyboardEvent, platform: HotkeyPlatform): boolean {
  return platform === 'mac' ? event.metaKey : event.ctrlKey
}

/**
 * The tool a key picks only while it is held: Space the hand, Mod+Space or Z the zoom. Z goes by
 * the letter typed, so it is the Z on every layout.
 */
function heldTool(
  event: KeyboardEvent,
  platform: HotkeyPlatform,
  modSpaceChord: ParsedHotkeyChord
): Tool | null {
  if (matchesKeyboardEvent(event, modSpaceChord, platform)) return 'ZOOM'
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  if (event.code === 'Space') return 'HAND'
  if (event.key.toLowerCase() === 'z') return 'ZOOM'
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
  const modSpaceChord = parseHotkey(normalizeHotkey('Mod+Space', platform), platform)
  let toolBefore: Tool | null = null
  /**
   * The physical key holding the tool. Its release is matched by it, not by the letter: with
   * Option down macOS types another character for the same key, as Ω for Z.
   */
  let heldCode: string | null = null
  /** Tracks whether Space is physically held, even if Hand was already the active tool. */
  let spaceHeld = false
  /** True when the Space hold began as plain Space (Hand), false when entered via Mod+Space. */
  let spaceEnteredAsHand = false

  function forgetToolBefore() {
    toolBefore = null
    heldCode = null
    spaceHeld = false
    spaceEnteredAsHand = false
  }

  function restoreTool() {
    if (toolBefore === null) {
      spaceHeld = false
      spaceEnteredAsHand = false
      return
    }
    store.setTool(toolBefore, { held: true })
    forgetToolBefore()
  }

  function canStartHold(event: KeyboardEvent): boolean {
    if (event.defaultPrevented) return false
    if (!active() || inputFocused.value || store.state.editingTextId || heldBack(event)) {
      return false
    }
    // A preview's controls take Space themselves, as a switch or a checkbox does.
    return resolveEditorProfile(store.state).shortcuts !== 'view' && !focusedIsland()
  }

  function switchHeldTool(tool: Tool): boolean {
    store.setTool(tool, { held: true })
    return store.state.activeTool === tool
  }

  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    // Pressing Mod while Space is already held switches Hand → Zoom (avoids macOS Spotlight on ⌘Space).
    if (spaceHeld && isModKeyCode(event.code, platform)) {
      if (!canStartHold(event)) return
      if (store.state.activeTool !== 'HAND') return
      const before = toolBefore ?? store.state.activeTool
      if (switchHeldTool('ZOOM') && toolBefore === null) {
        toolBefore = before
        heldCode = 'Space'
      }
      return
    }
    const isModSpace = matchesKeyboardEvent(event, modSpaceChord, platform)
    const tool = heldTool(event, platform, modSpaceChord)
    if (!tool || (!isModSpace && isButtonActivation(event))) return
    if (!canStartHold(event)) return
    event.preventDefault()
    if (event.code === 'Space' && !isModSpace) {
      spaceHeld = true
      spaceEnteredAsHand = true
    }
    if (toolBefore !== null || store.state.activeTool === tool) return
    const before = store.state.activeTool
    // Held: the pen's path continues once the key is let go, as in Figma.
    // A tool the document does not offer leaves the one before as it was.
    if (!switchHeldTool(tool)) return
    toolBefore = before
    heldCode = event.code
    if (isModSpace) {
      spaceHeld = true
      spaceEnteredAsHand = false
    }
  })

  useEventListener(window, 'keyup', (event: KeyboardEvent) => {
    if (heldCode === 'Space' && isModKeyCode(event.code, platform)) {
      if (isModStillHeld(event, platform)) return
      if (store.state.activeTool === 'ZOOM') {
        // macOS browsers drop Space's keyup while ⌘ is down, so Space may already be up by now.
        if (spaceEnteredAsHand && platform !== 'mac') store.setTool('HAND', { held: true })
        else restoreTool()
      }
      return
    }
    if (event.code === 'Space') {
      spaceHeld = false
      spaceEnteredAsHand = false
    }
    if (heldCode !== null && event.code === heldCode) restoreTool()
  })

  useEventListener(window, 'blur', restoreTool)

  /** A tool key pressed while one is held stays picked once the held key is let go. */
  return { forgetToolBefore }
}
