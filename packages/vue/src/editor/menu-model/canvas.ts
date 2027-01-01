import { appendAll } from '@open-pencil/std/arrays'

import type { EditorCommandId } from '#vue/editor/commands/types'
import type { useEditorCommands } from '#vue/editor/commands/use'
import type { MenuActionNode, MenuEntry, MenuSeparatorNode } from '#vue/editor/menu-model/types'
import type { useSelectionState } from '#vue/editor/selection-state/use'

type CommandMenuItem = ReturnType<typeof useEditorCommands>['menuItem']
type SelectionState = ReturnType<typeof useSelectionState>

type CanvasMenuCommand =
  | EditorCommandId
  | 'selection.componentAction'
  | 'selection.componentSetAction'
  | 'selection.instanceActions'
  | 'selection.iconActions'
  | 'selection.ungroupWhenAvailable'
  | 'selection.moveToPageWhenAvailable'
  | 'selection.arrangeWhenAvailable'
  | 'selection.isometricWhenAvailable'
  | 'selection.thumbnailWhenAvailable'

type CanvasMenuGroup = readonly CanvasMenuCommand[]

type CanvasMenuTranslations = {
  moveToPage: string
  autoArrange: string
  isometric: string
}

export type CanvasMenuOptions = {
  commandMenuItem: CommandMenuItem
  otherPages: ReturnType<typeof useEditorCommands>['otherPages']['value']
  moveSelectionToPage: ReturnType<typeof useEditorCommands>['moveSelectionToPage']
  selection: SelectionState
  t: CanvasMenuTranslations
}

const CANVAS_MENU_GROUPS = [
  ['selection.duplicate', 'selection.delete'],
  [
    'selection.moveToPageWhenAvailable',
    'selection.bringForward',
    'selection.bringToFront',
    'selection.sendBackward',
    'selection.sendToBack'
  ],
  [
    'selection.group',
    'selection.frameSelection',
    'selection.ungroupWhenAvailable',
    'selection.wrapInAutoLayout',
    'selection.toggleMask',
    'selection.flatten',
    'selection.outlineStroke',
    'selection.removeFill',
    'selection.removeStroke',
    'selection.swapFillAndStroke'
  ],
  [
    'selection.componentAction',
    'selection.componentSetAction',
    'selection.instanceActions',
    'selection.iconActions'
  ],
  ['selection.toggleVisibility', 'selection.toggleLock'],
  ['selection.flipHorizontal', 'selection.flipVertical', 'selection.isometricWhenAvailable'],
  ['selection.thumbnailWhenAvailable'],
  ['selection.arrangeWhenAvailable']
] satisfies readonly CanvasMenuGroup[]

function separator(): MenuSeparatorNode {
  return { separator: true }
}

function moveToPageItem({ otherPages, moveSelectionToPage, selection, t }: CanvasMenuOptions) {
  if (!selection.hasSelection.value || otherPages.length === 0) return []
  const sub = otherPages.map((page) => ({
    label: page.name,
    action: () => moveSelectionToPage(page.id)
  }))
  return [{ label: t.moveToPage, sub } satisfies MenuActionNode]
}

/** The Auto Arrange layouts, in the groups every arrange menu shows them in. */
export const AUTO_ARRANGE_GROUPS = [
  ['selection.arrangeSpread', 'selection.arrangeCompact', 'selection.arrangePack'],
  [
    'selection.arrangeFlowDown',
    'selection.arrangeFlowRight',
    'selection.arrangeTreeDown',
    'selection.arrangeTreeRight',
    'selection.arrangeRadial',
    'selection.arrangeNetwork'
  ]
] satisfies readonly (readonly EditorCommandId[])[]

function arrangeItem({ commandMenuItem, selection, t }: CanvasMenuOptions): MenuEntry[] {
  if (!selection.canAutoArrange.value) return []
  const sub = AUTO_ARRANGE_GROUPS.flatMap((group, index) => [
    ...(index > 0 ? [separator()] : []),
    ...group.map((command) => commandMenuItem(command))
  ])
  return [{ label: t.autoArrange, sub } satisfies MenuActionNode]
}

function isometricItem({ commandMenuItem, selection, t }: CanvasMenuOptions): MenuEntry[] {
  if (!selection.canLayIsometric.value) return []
  const sub = [
    commandMenuItem('selection.isometricTop'),
    commandMenuItem('selection.isometricLeft'),
    commandMenuItem('selection.isometricRight'),
    separator(),
    commandMenuItem('selection.isometricFlat')
  ]
  return [{ label: t.isometric, sub } satisfies MenuActionNode]
}

function componentItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return [
    selection.isComponent.value
      ? commandMenuItem('selection.createInstance')
      : commandMenuItem('selection.createComponent'),
    ...(selection.canCreateSlot.value ? [commandMenuItem('selection.createSlot')] : [])
  ]
}

function componentSetItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return selection.canCreateComponentSet.value
    ? [commandMenuItem('selection.createComponentSet')]
    : []
}

function instanceItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  // A code instance detaches as an instance does, and has no main component to go to.
  if (selection.isCodeComponent.value) return [commandMenuItem('selection.detachInstance')]
  return selection.isInstance.value
    ? [commandMenuItem('selection.goToMainComponent'), commandMenuItem('selection.detachInstance')]
    : []
}

function iconItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return selection.isIcon.value ? [commandMenuItem('selection.detachIcon')] : []
}

/** Set as thumbnail on a layer that can be one, or Restore default thumbnail on the one that is. */
function thumbnailItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  switch (selection.thumbnailAction.value) {
    case 'set':
      return [commandMenuItem('selection.setAsThumbnail')]
    case 'restore':
      return [commandMenuItem('selection.restoreDefaultThumbnail')]
    default:
      return []
  }
}

function conditionalCommand(command: CanvasMenuCommand, options: CanvasMenuOptions): MenuEntry[] {
  switch (command) {
    case 'selection.moveToPageWhenAvailable':
      return moveToPageItem(options)
    case 'selection.isometricWhenAvailable':
      return isometricItem(options)
    case 'selection.arrangeWhenAvailable':
      return arrangeItem(options)
    case 'selection.componentAction':
      return componentItems(options)
    case 'selection.componentSetAction':
      return componentSetItems(options)
    case 'selection.instanceActions':
      return instanceItems(options)
    case 'selection.iconActions':
      return iconItems(options)
    case 'selection.thumbnailWhenAvailable':
      return thumbnailItems(options)
    case 'selection.ungroupWhenAvailable':
      return options.selection.canUngroup.value
        ? [options.commandMenuItem('selection.ungroup')]
        : []
    default:
      return [options.commandMenuItem(command)]
  }
}

export function buildCanvasContextMenu(options: CanvasMenuOptions): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const group of CANVAS_MENU_GROUPS) {
    const groupEntries = group.flatMap((command) => conditionalCommand(command, options))
    if (groupEntries.length === 0) continue
    if (entries.length > 0) entries.push(separator())
    appendAll(entries, groupEntries)
  }
  return entries
}
