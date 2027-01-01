import { describe, expect, test } from 'bun:test'

import { ref, computed } from 'vue'

import type { EditorCommandId } from '@open-pencil/vue/editor/commands'

import { buildCanvasContextMenu, type CanvasMenuOptions } from '#vue/editor/menu-model/canvas'

/** The canvas menu's command ids for a selection that is an icon or not. */
function menuIds(isIcon: boolean) {
  const menu = buildCanvasContextMenu({
    commandMenuItem: (id: EditorCommandId) => ({ id, label: id }),
    otherPages: [],
    moveSelectionToPage: (pageId: string) => pageId,
    selection: {
      hasSelection: ref(true),
      isGroup: ref(false),
      isComponent: ref(false),
      isInstance: ref(false),
      isCodeComponent: ref(false),
      isIcon: ref(isIcon),
      canCreateComponentSet: ref(false),
      canCreateSlot: ref(false),
      canUngroup: ref(false),
      canAutoArrange: ref(false),
      canLayIsometric: ref(false),
      thumbnailAction: ref<'set' | 'restore' | null>(null)
    } as CanvasMenuOptions['selection'],
    t: { moveToPage: 'Move to page', autoArrange: 'Auto arrange', isometric: 'Isometric' }
  })
  return menu.flatMap((item) => (item.separator ? [] : [item.id]))
}

describe('canvas menu for icons', () => {
  test('offers Detach icon only for icons', () => {
    expect(menuIds(true)).toContain('selection.detachIcon')
    expect(menuIds(false)).not.toContain('selection.detachIcon')
  })
})

function selection(overrides: Partial<CanvasMenuOptions['selection']> = {}) {
  return {
    hasSelection: ref(true),
    isGroup: ref(false),
    isComponent: ref(false),
    isInstance: ref(false),
    isCodeComponent: ref(false),
    isIcon: ref(false),
    canCreateComponentSet: ref(false),
    canCreateSlot: ref(false),
    canUngroup: ref(false),
    canAutoArrange: ref(false),
    canLayIsometric: ref(false),
    thumbnailAction: ref<'set' | 'restore' | null>(null),
    ...overrides
  } as CanvasMenuOptions['selection']
}

function options(overrides: Partial<CanvasMenuOptions> = {}): CanvasMenuOptions {
  return {
    commandMenuItem(id: EditorCommandId) {
      return { id, label: id }
    },
    otherPages: [],
    moveSelectionToPage: (pageId: string) => pageId,
    selection: selection(),
    t: { moveToPage: 'Move to page', autoArrange: 'Auto arrange', isometric: 'Isometric' },
    ...overrides
  } as CanvasMenuOptions
}

function itemIds(menu: ReturnType<typeof buildCanvasContextMenu>) {
  return menu.map((item) => (item.separator ? '---' : (item.id ?? item.label)))
}

describe('buildCanvasContextMenu', () => {
  test('offers Ungroup only for a selection Ungroup takes apart', () => {
    const ids = (canUngroup: boolean) =>
      itemIds(
        buildCanvasContextMenu(
          options({ selection: selection({ canUngroup: computed(() => canUngroup) }) })
        )
      )
    expect(ids(true)).toContain('selection.ungroup')
    expect(ids(false)).not.toContain('selection.ungroup')
  })

  test('keeps the default selection menu in semantic groups', () => {
    expect(itemIds(buildCanvasContextMenu(options()))).toEqual([
      'selection.duplicate',
      'selection.delete',
      '---',
      'selection.bringForward',
      'selection.bringToFront',
      'selection.sendBackward',
      'selection.sendToBack',
      '---',
      'selection.group',
      'selection.frameSelection',
      'selection.wrapInAutoLayout',
      'selection.toggleMask',
      'selection.flatten',
      'selection.outlineStroke',
      'selection.removeFill',
      'selection.removeStroke',
      'selection.swapFillAndStroke',
      '---',
      'selection.createComponent',
      '---',
      'selection.toggleVisibility',
      'selection.toggleLock',
      '---',
      'selection.flipHorizontal',
      'selection.flipVertical'
    ])
  })

  test('offers the isometric faces only for layers that turn', () => {
    const menu = (canLayIsometric: boolean) =>
      buildCanvasContextMenu(
        options({ selection: selection({ canLayIsometric: computed(() => canLayIsometric) }) })
      )
    const item = menu(true).find((entry) => !entry.separator && entry.label === 'Isometric')
    expect(item && !item.separator && item.sub ? itemIds(item.sub) : []).toEqual([
      'selection.isometricTop',
      'selection.isometricLeft',
      'selection.isometricRight',
      '---',
      'selection.isometricFlat'
    ])
    expect(itemIds(menu(false))).not.toContain('Isometric')
  })

  test('shows instance actions only for instances', () => {
    expect(
      itemIds(
        buildCanvasContextMenu(
          options({ selection: selection({ isInstance: computed(() => true) }) })
        )
      )
    ).toContain('selection.detachInstance')
  })

  test('a code component detaches as an instance does, with no main component to go to', () => {
    const ids = itemIds(
      buildCanvasContextMenu(
        options({ selection: selection({ isCodeComponent: computed(() => true) }) })
      )
    )
    expect(ids).toContain('selection.detachInstance')
    expect(ids).not.toContain('selection.goToMainComponent')
  })

  test('offers Create slot for layers of a main component', () => {
    const ids = itemIds(
      buildCanvasContextMenu(
        options({ selection: selection({ canCreateSlot: computed(() => true) }) })
      )
    )
    expect(ids).toContain('selection.createSlot')
    expect(itemIds(buildCanvasContextMenu(options()))).not.toContain('selection.createSlot')
  })

  test('offers Set as thumbnail for a layer that can be one, and Restore on the chosen one', () => {
    const idsFor = (action: 'set' | 'restore' | null) =>
      itemIds(
        buildCanvasContextMenu(
          options({ selection: selection({ thumbnailAction: computed(() => action) }) })
        )
      )
    expect(idsFor('set')).toContain('selection.setAsThumbnail')
    expect(idsFor('set')).not.toContain('selection.restoreDefaultThumbnail')
    expect(idsFor('restore')).toContain('selection.restoreDefaultThumbnail')
    expect(idsFor('restore')).not.toContain('selection.setAsThumbnail')
    expect(idsFor(null)).not.toContain('selection.setAsThumbnail')
    expect(idsFor(null)).not.toContain('selection.restoreDefaultThumbnail')
  })

  test('offers Auto arrange for layers that can be arranged', () => {
    const menu = buildCanvasContextMenu(
      options({ selection: selection({ canAutoArrange: computed(() => true) }) })
    )
    const arrange = menu.at(-1)
    expect(arrange && !arrange.separator ? arrange.label : undefined).toBe('Auto arrange')
    expect(itemIds(arrange && !arrange.separator ? (arrange.sub ?? []) : [])).toEqual([
      'selection.arrangeSpread',
      'selection.arrangeCompact',
      'selection.arrangePack',
      '---',
      'selection.arrangeFlowDown',
      'selection.arrangeFlowRight',
      'selection.arrangeTreeDown',
      'selection.arrangeTreeRight',
      'selection.arrangeRadial',
      'selection.arrangeNetwork'
    ])
    expect(itemIds(buildCanvasContextMenu(options()))).not.toContain('Auto arrange')
  })

  test('does not emit empty leading or repeated separators', () => {
    const ids = itemIds(buildCanvasContextMenu(options({ otherPages: [] })))
    expect(ids[0]).not.toBe('---')
    expect(ids.at(-1)).not.toBe('---')
    expect(ids.join(',')).not.toContain('---,---')
  })
})
