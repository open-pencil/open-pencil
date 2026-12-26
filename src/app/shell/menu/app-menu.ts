import { computed } from 'vue'
import type { Component } from 'vue'
import IconComponent from '~icons/lucide/component'
import IconDownload from '~icons/lucide/download'
import IconEye from '~icons/lucide/eye'
import IconFile from '~icons/lucide/file'
import IconFolderOpen from '~icons/lucide/folder-open'
import IconLayers from '~icons/lucide/layers-2'
import IconPencil from '~icons/lucide/pencil'
import IconRedo from '~icons/lucide/redo-2'
import IconSave from '~icons/lucide/save'
import IconSettings from '~icons/lucide/settings'
import IconType from '~icons/lucide/type'
import IconUndo from '~icons/lucide/undo-2'
import IconVariables from '~icons/lucide/variable'
import IconZoomIn from '~icons/lucide/zoom-in'
import IconZoomOut from '~icons/lucide/zoom-out'

import type { BuiltinIOFormatId } from '@open-pencil/core/io'
import { formatShortcutKeys, useEditorCommands } from '@open-pencil/vue/editor/commands'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages, useLocale } from '@open-pencil/vue/i18n'
import type {
  CommandPaletteGroup,
  CommandPaletteItem
} from '@open-pencil/vue/primitives/CommandPalette'

import { createPlaceMenuActions } from '@/app/document/io/place'
import { useEditorStore } from '@/app/editor/active-store'
import { openSettingsDialog } from '@/app/settings/dialog'
import {
  setCommentsOnCanvas,
  setDesignIssuesOnCanvas,
  setMinimapShown,
  setSnappingPreference
} from '@/app/settings/preferences/apply'
import { appPreferences } from '@/app/settings/preferences/store'
import { createSharedEditorMenuActions } from '@/app/shell/menu/actions/editor'
import { createSelectionMenuActions } from '@/app/shell/menu/actions/selection'
import { createTabMenuActions } from '@/app/shell/menu/actions/tabs'
import { visibleMenuEntries } from '@/app/shell/menu/entry'
import { menuFeatureAvailable } from '@/app/shell/menu/features'
import { createHelpMenuActions } from '@/app/shell/menu/help'
import { createSaveMenuActions } from '@/app/shell/menu/save-actions'
import { APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import type {
  AppMenuActionItem,
  AppMenuEntry,
  AppMenuFeature,
  AppMenuGroupSchema,
  AppMenuIcon
} from '@/app/shell/menu/schema'
import { appMenuShortcut, appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { useAppTheme } from '@/app/shell/theme'
import { toggleFullscreenWindow } from '@/app/shell/title-bar/fullscreen'

export interface AppMenuGroup {
  label: string
  paletteIcon?: Component
  items: MenuEntry[]
}

const APP_MENU_ICONS: Record<AppMenuIcon, Component> = {
  download: IconDownload,
  eye: IconEye,
  file: IconFile,
  'folder-open': IconFolderOpen,
  layers: IconLayers,
  pencil: IconPencil,
  redo: IconRedo,
  save: IconSave,
  settings: IconSettings,
  type: IconType,
  undo: IconUndo,
  variables: IconVariables,
  component: IconComponent,
  'zoom-in': IconZoomIn,
  'zoom-out': IconZoomOut
}

function isVisible(entry: { target?: string; feature?: AppMenuFeature }): boolean {
  return entry.target !== 'native' && menuFeatureAvailable(entry.feature)
}

function isSeparator(entry: AppMenuEntry): entry is Extract<AppMenuEntry, { type: 'separator' }> {
  return entry.type === 'separator'
}

export function useAppMenu() {
  const store = useEditorStore()
  const {
    commands,
    menuItem: commandMenuItem,
    otherPages,
    moveSelectionToPage
  } = useEditorCommands()
  const menu = useMessages('menu')
  const updates = useMessages('updates')
  const { locale, availableLocales, localeLabels, setLocale } = useLocale()
  const { theme, setTheme } = useAppTheme()
  const { isMobile } = useViewportKind()

  const translatedMenuItemLabels: Partial<Record<string, keyof typeof menu.value>> = {
    new: 'new',
    'new-board': 'newBoard',
    'new-tab': 'newTab',
    open: 'open',
    'open-url': 'openURL',
    place: 'place',
    'open-tour': 'openTour',
    diagnostics: 'diagnostics',
    'report-problem': 'reportProblem',
    'support-openpencil': 'supportOpenPencil',
    'help-docs': 'documentation',
    'help-shortcuts': 'keyboardShortcuts',
    'help-whats-new': 'whatsNew',
    'check-updates': 'checkUpdates',
    'help-community': 'community',
    'help-github': 'github',
    save: 'save',
    'save-as': 'saveAs',
    'save-to': 'saveTo',
    'save-version': 'saveToVersionHistory',
    'version-history': 'showVersionHistory',
    'export-selection': 'exportSelection',
    autosave: 'autosave',
    close: 'closeTab',
    'previous-tab': 'selectPreviousTab',
    'next-tab': 'selectNextTab',
    copy: 'copy',
    cut: 'cut',
    paste: 'paste',
    'paste-to-replace': 'pasteToReplace',
    'paste-as-layers': 'pasteAsLayers',
    'copy-properties': 'copyProperties',
    'paste-properties': 'pasteProperties',
    'selection.rename': 'renameSelection',
    find: 'find',
    'find-next': 'findNext',
    'find-previous': 'findPrevious',
    'find-and-replace': 'findAndReplace',
    'selection.moveToPage': 'moveToPage',
    'arrange-layout': 'autoArrange',
    isometric: 'isometric',
    language: 'language',
    preferences: 'preferences',
    settings: 'settings',
    variables: 'variables',
    components: 'components',
    'insert-icon': 'insertIcon',
    'view-rulers': 'rulers',
    'view-pixel-grid': 'pixelGrid',
    'view-multiplayer-cursors': 'multiplayerCursors',
    'view-design-issues': 'designIssues',
    'view-minimap': 'minimap',
    'view-comments': 'comments',
    'snap-geometry': 'snapToGeometry',
    'snap-objects': 'snapToObjects',
    'snap-pixel-grid': 'snapToPixelGrid',
    profiler: 'profiler',
    'toggle-ui': 'toggleUI',
    'toggle-preview': 'togglePreview',
    'toggle-fullscreen': 'toggleFullScreen',
    'toggle-frame-play': 'playSelectedFrame',
    'toggle-ai': 'toggleAIChat',
    theme: 'theme',
    'theme-light': 'themeLight',
    'theme-dark': 'themeDark',
    'theme-auto': 'themeAuto',
    'zoom-in': 'zoomIn',
    'zoom-out': 'zoomOut',
    'view-split-right': 'splitRight',
    'view-split-down': 'splitDown',
    'text.bold': 'bold',
    'text.italic': 'italic',
    'text.underline': 'underline',
    'text.link': 'addLink',
    'arrange.align-left': 'arrangeAlignLeft',
    'arrange.align-center': 'arrangeAlignCenter',
    'arrange.align-right': 'arrangeAlignRight',
    'arrange.align-top': 'arrangeAlignTop',
    'arrange.align-middle': 'arrangeAlignMiddle',
    'arrange.align-bottom': 'arrangeAlignBottom'
  }

  const languageMenu = computed<MenuEntry[]>(() =>
    availableLocales.map((code) => ({
      label: localeLabels[code],
      checked: locale.value === code,
      onCheckedChange: (checked: boolean) => {
        if (checked) setLocale(code)
      }
    }))
  )

  function exportSelection(format: BuiltinIOFormatId) {
    if (store.state.selectedIds.size > 0) void store.exportSelection(1, format)
  }

  const actions: Partial<Record<string, () => void>> = {
    ...createTabMenuActions(),
    ...createSaveMenuActions(),
    ...createPlaceMenuActions(),
    'export-selection': () => exportSelection('png'),
    ...createSelectionMenuActions(store),
    settings: openSettingsDialog,
    'toggle-fullscreen': toggleFullscreenWindow,
    ...createHelpMenuActions(updates),
    'export-png': () => exportSelection('png'),
    'export-svg': () => exportSelection('svg'),
    'export-pptx': () => exportSelection('pptx'),
    'export-drawio': () => exportSelection('drawio'),
    'export-fig': () => exportSelection('fig'),
    ...createSharedEditorMenuActions(setTheme, isMobile)
  }

  function itemAction(item: AppMenuActionItem): (() => void) | undefined {
    return actions[item.id]
  }

  function checked(item: AppMenuActionItem): boolean | undefined {
    switch (item.id) {
      case 'autosave':
        return store.state.autosaveEnabled
      case 'profiler':
        return store.renderer?.profiler.hudVisible ?? false
      case 'view-rulers':
        return store.state.showRulers
      case 'view-pixel-grid':
        return store.state.showPixelGrid !== false
      case 'view-multiplayer-cursors':
        return store.state.showRemoteCursors
      case 'view-design-issues':
        return appPreferences.value.designCheck.showOnCanvas
      case 'view-minimap':
        return appPreferences.value.navigation.showMinimap
      case 'view-comments':
        return appPreferences.value.comments.showOnCanvas
      case 'snap-geometry':
        return store.state.snappingPreferences.geometry
      case 'snap-objects':
        return store.state.snappingPreferences.objects
      case 'snap-pixel-grid':
        return store.state.snappingPreferences.pixelGrid
      case 'theme-light':
        return theme.value === 'light'
      case 'theme-dark':
        return theme.value === 'dark'
      case 'theme-auto':
        return theme.value === 'auto'
      default:
        return undefined
    }
  }

  function onCheckedChange(item: AppMenuActionItem): ((checked: boolean) => void) | undefined {
    switch (item.id) {
      case 'autosave':
        return (value: boolean) => {
          store.setAutosave(value)
        }
      case 'profiler':
        return () => store.toggleProfiler()
      case 'view-rulers':
        return (value: boolean) => {
          if (store.state.showRulers !== value) itemAction(item)?.()
        }
      case 'view-pixel-grid':
        return (value: boolean) => {
          if ((store.state.showPixelGrid !== false) !== value) itemAction(item)?.()
        }
      case 'view-multiplayer-cursors':
        return (value: boolean) => {
          if (store.state.showRemoteCursors !== value) itemAction(item)?.()
        }
      case 'view-design-issues':
        return (value: boolean) => setDesignIssuesOnCanvas(value)
      case 'view-minimap':
        return (value: boolean) => setMinimapShown(value)
      case 'view-comments':
        return (value: boolean) => setCommentsOnCanvas(value)
      case 'snap-geometry':
        return (value: boolean) => setSnappingPreference('geometry', value)
      case 'snap-objects':
        return (value: boolean) => setSnappingPreference('objects', value)
      case 'snap-pixel-grid':
        return (value: boolean) => setSnappingPreference('pixelGrid', value)
      case 'theme-light':
      case 'theme-dark':
      case 'theme-auto':
        return (value: boolean) => {
          if (value) itemAction(item)?.()
        }
      default:
        return undefined
    }
  }

  function disabled(item: AppMenuActionItem): boolean | undefined {
    switch (item.id) {
      case 'view-split-right':
      case 'view-split-down':
        return store.visiblePaneCount.value >= store.panes.maxVisiblePanes
      case 'copy-properties':
      case 'paste-properties':
        return store.state.selectedIds.size === 0
      default:
        return undefined
    }
  }

  function menuLabel(entry: AppMenuActionItem): string {
    const key = translatedMenuItemLabels[entry.id]
    return key ? menu.value[key] : entry.label
  }

  function resolvePalette(entry: AppMenuActionItem) {
    return entry.palette
      ? {
          ...entry.palette,
          label: entry.palette.label ? menu.value[entry.palette.label] : undefined,
          icon: entry.palette.icon ? APP_MENU_ICONS[entry.palette.icon] : undefined
        }
      : undefined
  }

  function buildEntry(entry: AppMenuEntry): MenuEntry | null {
    if (!isVisible(entry)) return null
    if (isSeparator(entry)) return { separator: true }

    if (entry.id === 'language') {
      return { label: menuLabel(entry), sub: languageMenu.value }
    }

    if (entry.id === 'selection.moveToPage') {
      if (otherPages.value.length === 0) return null
      const disabled = !commands['selection.moveToPage'].enabled.value
      return {
        label: menuLabel(entry),
        disabled,
        sub: otherPages.value.map((page) => ({
          label: page.name,
          disabled,
          action: () => moveSelectionToPage(page.id)
        }))
      }
    }

    if (entry.command) {
      const item = commandMenuItem(entry.command, appMenuShortcut(entry.id))
      if (entry.command === 'view.toggleGuides') {
        item.checked = store.state.showGuides !== false
        item.onCheckedChange = (value) => {
          if (value !== (store.state.showGuides !== false)) item.action?.()
        }
      }
      return {
        ...item,
        menuId: entry.id,
        palette: resolvePalette(entry),
        paletteShortcut: appMenuShortcut(entry.id)
      }
    }

    return {
      menuId: entry.id,
      label: menuLabel(entry),
      palette: resolvePalette(entry),
      paletteShortcut: entry.shortcut,
      shortcut: appMenuShortcutLabel(entry.id),
      action: itemAction(entry),
      disabled: disabled(entry),
      checked: checked(entry),
      onCheckedChange: onCheckedChange(entry),
      sub: entry.sub ? visibleMenuEntries(entry.sub.map(buildEntry)) : undefined
    }
  }

  function groupLabel(group: AppMenuGroupSchema): string {
    const key = group.label.toLowerCase()
    return key in menu.value ? menu.value[key as keyof typeof menu.value] : group.label
  }

  function buildGroup(group: AppMenuGroupSchema): AppMenuGroup | null {
    if (!isVisible(group)) return null
    return {
      label: groupLabel(group),
      paletteIcon: group.paletteIcon ? APP_MENU_ICONS[group.paletteIcon] : undefined,
      items: visibleMenuEntries(group.items.map(buildEntry))
    }
  }

  function paletteEntries(
    entry: MenuEntry,
    category: string,
    fallbackIcon?: Component
  ): CommandPaletteItem[] {
    if ('separator' in entry) return []
    if (!entry.menuId)
      return entry.sub?.flatMap((child) => paletteEntries(child, category, fallbackIcon)) ?? []

    const item: CommandPaletteItem = {
      id: entry.menuId,
      label: entry.palette?.label ?? entry.label,
      icon: entry.palette?.icon ?? fallbackIcon,
      shortcut: entry.paletteShortcut
        ? { keys: formatShortcutKeys(entry.paletteShortcut) }
        : undefined,
      description: entry.palette?.description,
      keywords: entry.palette?.keywords,
      disabled: entry.disabled,
      onSelect:
        entry.action ??
        (entry.onCheckedChange ? () => entry.onCheckedChange?.(!entry.checked) : undefined)
    }
    const children =
      entry.sub?.flatMap((child) => paletteEntries(child, category, fallbackIcon)) ?? []
    return [item, ...children]
  }

  const topMenus = computed<AppMenuGroup[]>(() =>
    APP_MENU_SCHEMA.map(buildGroup).filter((group): group is AppMenuGroup => group !== null)
  )

  const commandGroups = computed<CommandPaletteGroup[]>(() =>
    topMenus.value.map((group) => ({
      id: group.label.toLowerCase(),
      label: group.label,
      items: group.items.flatMap((entry) => paletteEntries(entry, group.label, group.paletteIcon))
    }))
  )

  return { topMenus, commandGroups }
}
