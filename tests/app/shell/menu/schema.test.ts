import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { computed } from 'vue'

import { appendAll } from '@open-pencil/std/arrays'

import { nativeCommandEnabled } from '@/app/shell/menu/editor'
import { menuFeatureAvailable } from '@/app/shell/menu/features'
import { APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import type { AppMenuEntry } from '@/app/shell/menu/schema'
import { closeTab, getActiveTabId, openNewFileTab, switchTab } from '@/app/tabs'

function actionItems(entries: readonly AppMenuEntry[]): AppMenuEntry[] {
  const result: AppMenuEntry[] = []
  for (const entry of entries) {
    if ('type' in entry && entry.type === 'separator') continue
    result.push(entry)
    if (entry.sub) appendAll(result, actionItems(entry.sub))
  }
  return result
}

describe('APP_MENU_SCHEMA', () => {
  test('does not duplicate shortcuts for command-backed entries', () => {
    const duplicated = APP_MENU_SCHEMA.flatMap((group) =>
      actionItems(group.items).filter(
        (entry) => !('type' in entry) && entry.command && entry.shortcut
      )
    )

    expect(duplicated).toEqual([])
  })

  test('exposes every menu-backed editor command to shared dispatch', () => {
    const commandIds = actionItems(
      APP_MENU_SCHEMA.flatMap<AppMenuEntry>((group) => group.items)
    ).flatMap((entry) => {
      if ('type' in entry || !entry.command) return []
      return [entry.command]
    })

    expect(commandIds).toContain('selection.frameSelection')
    expect(commandIds).toContain('selection.toggleMask')
    expect(commandIds).toContain('selection.toggleVisibility')
    expect(commandIds).toContain('selection.toggleLock')
    expect(commandIds).toContain('selection.flipHorizontal')
    expect(commandIds).toContain('selection.flipVertical')
    expect(commandIds).toContain('selection.createInstance')
    expect(commandIds).toContain('selection.goToMainComponent')
    expect(commandIds).toContain('selection.moveToPage')
  })

  test('marks route-neutral native actions for shell dispatch', () => {
    const shellEntries = actionItems(
      APP_MENU_SCHEMA.flatMap<AppMenuEntry>((group) => group.items)
    ).filter((entry) => !('type' in entry) && entry.handler === 'shell')

    expect(shellEntries.map((entry) => ('type' in entry ? '' : entry.id))).toEqual([
      'settings',
      'view-minimap',
      'view-design-issues',
      'theme-light',
      'theme-dark',
      'theme-auto',
      'snap-geometry',
      'snap-objects',
      'snap-pixel-grid',
      'help-docs',
      'help-shortcuts',
      'help-whats-new',
      'open-tour',
      'check-updates',
      'report-problem',
      'diagnostics',
      'help-community',
      'help-github',
      'support-openpencil'
    ])
  })

  // As in Figma, files are browsed on Home and in a New tab, so the File menu creates and saves.
  test('starts documents and saves to places from the File menu', () => {
    const fileMenu = APP_MENU_SCHEMA.find((group) => group.label === 'File')
    const ids = (fileMenu ? actionItems(fileMenu.items) : []).map((entry) =>
      'type' in entry ? '' : entry.id
    )

    expect(ids.slice(0, 4)).toEqual(['new', 'new-board', 'new-tab', 'open'])
    expect(ids).not.toContain('browse-files')
    expect(ids).toContain('save-to')
    expect(ids).not.toContain('save-to-cloud')
  })

  // Last on every platform, as each one expects; getting help is never a File command.
  test('ends with a Help menu holding guides, updates, reporting, and the community', () => {
    const help = APP_MENU_SCHEMA.at(-1)
    const ids = (help ? actionItems(help.items) : []).map((entry) =>
      'type' in entry ? '' : entry.id
    )

    expect(help?.label).toBe('Help')
    expect(help?.feature).toBeUndefined()
    expect(ids).toEqual([
      'help-docs',
      'help-shortcuts',
      'help-whats-new',
      'open-tour',
      'check-updates',
      'report-problem',
      'diagnostics',
      'help-community',
      'help-github',
      'support-openpencil'
    ])
    const fileMenu = APP_MENU_SCHEMA.find((group) => group.label === 'File')
    const fileIds = (fileMenu ? actionItems(fileMenu.items) : []).map((entry) =>
      'type' in entry ? '' : entry.id
    )
    for (const id of ids) expect(fileIds).not.toContain(id)
    // Only where the app installs its own updates; macOS keeps it in the application menu.
    expect(
      help?.items.find((entry) => 'id' in entry && entry.id === 'check-updates')
    ).toMatchObject({
      feature: 'self-update'
    })
  })

  test('exposes recent files through the native File menu', () => {
    const fileMenu = APP_MENU_SCHEMA.find((group) => group.label === 'File')
    const entries = fileMenu ? actionItems(fileMenu.items) : []

    expect(entries).toContainEqual(
      expect.objectContaining({ id: 'open-recent', label: 'Open Recent', target: 'native' })
    )
  })

  // Home and a New tab hold no document: the menus keep what starts, opens, and switches
  // documents, and the app's own settings, and leave out what edits or shows one.
  test('shows only document-free menus and items while no document is in front', async () => {
    const previous = getActiveTabId()
    const tab = openNewFileTab()
    const shownIds = (items: readonly AppMenuEntry[], fieldFocused = false) =>
      items.flatMap((entry) =>
        entry.type === 'separator' || !menuFeatureAvailable(entry.feature, fieldFocused)
          ? []
          : [entry.id]
      )
    const shown = new Map(
      APP_MENU_SCHEMA.filter((group) => menuFeatureAvailable(group.feature)).map((group) => [
        group.label,
        shownIds(group.items)
      ])
    )
    const edit = APP_MENU_SCHEMA.find((group) => group.label === 'Edit')
    const editingSearch = shownIds(edit?.items ?? [], true)
    await closeTab(tab.id)
    switchTab(previous)

    expect([...shown.keys()]).toEqual(['File', 'Edit', 'View', 'Help'])
    expect(shown.get('File')).toEqual(expect.arrayContaining(['new', 'open', 'settings']))
    expect(shown.get('Edit')).toEqual(expect.arrayContaining(['copy', 'cut', 'paste']))
    expect(editingSearch).toEqual(['copy', 'cut', 'paste', 'selection.selectAll'])
    const shownAnywhere = [...shown.values()].flat()
    for (const id of [
      'save',
      'export-selection',
      'edit.undo',
      'selection.selectAll',
      'view.zoomFit'
    ]) {
      expect(shownAnywhere).not.toContain(id)
    }
  })

  test('a focused field enables Select All even when the canvas is empty', () => {
    const enabled = computed(() => false)
    const selectAll = { id: 'selection.selectAll', enabled } as const

    expect(nativeCommandEnabled(selectAll, false)).toBe(false)
    expect(nativeCommandEnabled(selectAll, true)).toBe(true)
    expect(nativeCommandEnabled({ id: 'selection.selectInverse', enabled }, true)).toBe(false)
  })

  test('keeps move-to-page destination selection in the browser menu', () => {
    const objectMenu = APP_MENU_SCHEMA.find((group) => group.label === 'Object')
    const entries = objectMenu ? actionItems(objectMenu.items) : []
    const moveEntries = entries.filter(
      (entry) => !('type' in entry) && entry.id.startsWith('selection.moveToPage')
    )

    expect(moveEntries).toEqual([
      expect.objectContaining({ id: 'selection.moveToPage', target: 'browser' })
    ])
  })
})
