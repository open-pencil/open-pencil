import { describe, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session'
import { appShortcuts } from '@/app/shell/keyboard/registry'

const noop = () => undefined

function shortcuts() {
  return appShortcuts({
    store: createEditorStore(),
    actions: {
      toggleUI: noop,
      togglePlay: noop,
      toggleAI: noop,
      exportSelectionPNG: noop,
      place: noop,
      openComponents: noop
    },
    openFileDialog: noop,
    closeActiveTab: noop,
    createTab: noop,
    openNewFileTab: noop,
    switchAdjacentTab: noop
  })
}

describe('app shortcuts', () => {
  test('registers global document keys and app actions from menu items', () => {
    const registered = shortcuts()
    for (const id of ['save', 'save-as']) {
      expect(registered.find((shortcut) => shortcut.id === id)?.global).toBe(true)
    }
    expect(registered.find((shortcut) => shortcut.id === 'place')?.keys).toBe('Mod+Alt+Shift+P')
    expect(registered.find((shortcut) => shortcut.id === 'components')?.keys).toBe('Shift+I')
  })
})
