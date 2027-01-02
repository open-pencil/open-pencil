import { invoke } from '@tauri-apps/api/core'
import { useActiveElement } from '@vueuse/core'
import { computed, watch, type ComputedRef } from 'vue'

import { isAbortError } from '@open-pencil/std/errors'
import {
  useEditorCommands,
  type EditorCommand,
  type EditorCommandId
} from '@open-pencil/vue/editor/commands'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'

import { createPlaceMenuActions } from '@/app/document/io/place'
import { useEditorStore } from '@/app/editor/active-store'
import { clearRecentFiles, forgetRecentFile, recentLocalFileAt } from '@/app/recent-files'
import { runFocusedCommand, textFieldFocused } from '@/app/shell/commands/focused'
import { createSharedEditorMenuActions } from '@/app/shell/menu/actions/editor'
import { createSelectionMenuActions } from '@/app/shell/menu/actions/selection'
import { createTabMenuActions } from '@/app/shell/menu/actions/tabs'
import { watchNativeMenuFeatures } from '@/app/shell/menu/features'
import { openFileFromPath } from '@/app/shell/menu/files'
import { useNativeMenuEvents } from '@/app/shell/menu/native-events'
import { OPEN_RECENT_EVENT_PREFIX, watchRecentFilesMenu } from '@/app/shell/menu/recent-files'
import { createSaveMenuActions } from '@/app/shell/menu/save-actions'
import { APP_MENU_SCHEMA, type AppMenuEntry } from '@/app/shell/menu/schema'
import { SHELL_MENU_IDS } from '@/app/shell/menu/shell'
import { useAppTheme } from '@/app/shell/theme'
import { showsDocument } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

function commandMenuIds(entries: readonly AppMenuEntry[]): EditorCommandId[] {
  return entries.flatMap((entry) => {
    if (entry.type === 'separator') return []
    return [...(entry.command ? [entry.command] : []), ...commandMenuIds(entry.sub ?? [])]
  })
}

const store = useEditorStore()
const COMMAND_MENU_IDS = new Set<EditorCommandId>(
  APP_MENU_SCHEMA.flatMap((group) => commandMenuIds(group.items))
)

/** The focused field can select its text even when the canvas has nothing to select. */
export function nativeCommandEnabled(
  command: Pick<EditorCommand, 'id' | 'enabled'>,
  fieldFocused: boolean
): boolean {
  return (fieldFocused && command.id === 'selection.selectAll') || command.enabled.value
}

/**
 * Greys out the desktop menu's command items while their command is unavailable, such as Group
 * with nothing selected, as the browser menu does. Item ids are their command ids.
 */
function watchNativeMenuDisabled(
  commands: Record<EditorCommandId, EditorCommand>,
  selectField: ComputedRef<boolean>
) {
  // A joined key, so the watcher fires when the set changes rather than on every recompute.
  const disabled = computed(() =>
    [...COMMAND_MENU_IDS]
      .filter((id) => !nativeCommandEnabled(commands[id], selectField.value))
      .sort()
      .join('\n')
  )
  watch(
    disabled,
    (key) => {
      const ids = key ? key.split('\n') : []
      invoke('set_native_menu_disabled', { ids }).catch((error: unknown) => {
        console.warn('[Menu] Failed to update the native menu', error)
      })
    },
    { immediate: true }
  )
}

export function useEditorMenu() {
  if (!isTauri()) return

  // Home and New tabs have no canvas to select, but their search field still needs Cmd+A.
  const active = useActiveElement({ deep: false, triggerOnRemoval: true })
  const selectField = computed(() => !showsDocument() && textFieldFocused(active.value))
  watchRecentFilesMenu()
  watchNativeMenuFeatures(selectField)

  const { setTheme } = useAppTheme()
  const { isMobile } = useViewportKind()
  const { commands, runCommand } = useEditorCommands()
  watchNativeMenuDisabled(commands, selectField)

  const actions: Partial<Record<string, () => void>> = {
    ...createTabMenuActions(),
    ...createSaveMenuActions(),
    ...createPlaceMenuActions(),
    'export-selection': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'png')
    },
    'export-png': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'png')
    },
    'export-svg': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'svg')
    },
    'export-pptx': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'pptx')
    },
    'export-drawio': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'drawio')
    },
    'export-fig': () => {
      if (store.state.selectedIds.size > 0) void store.exportSelection(1, 'fig')
    },
    autosave: () => {
      store.setAutosave(!store.state.autosaveEnabled)
    },
    ...createSelectionMenuActions(store),
    ...createSharedEditorMenuActions(setTheme, isMobile)
  }

  useNativeMenuEvents((id) => {
    if (id === 'clear-recent-files') {
      void clearRecentFiles()
      return
    }
    if (id.startsWith(OPEN_RECENT_EVENT_PREFIX)) {
      const index = Number(id.slice(OPEN_RECENT_EVENT_PREFIX.length))
      const path = Number.isInteger(index) ? recentLocalFileAt(index) : null
      if (path) {
        void openFileFromPath(path, { askAgain: true }).catch((error) => {
          if (isAbortError(error)) return
          forgetRecentFile(path)
          console.warn('[Recent files] Failed to open file', error)
        })
      }
      return
    }
    if (SHELL_MENU_IDS.has(id)) return
    if (id === 'selection.selectAll' && !showsDocument() && !textFieldFocused()) return
    if (COMMAND_MENU_IDS.has(id as EditorCommandId)) {
      runFocusedCommand(store, runCommand, id as EditorCommandId)
      return
    }
    actions[id]?.()
  })
}
