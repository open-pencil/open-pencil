import type { Ref } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'

import { toggleChatPanel } from '@/app/ai/chat/panel'
import { useEditorStore } from '@/app/editor/active-store'
import {
  copySelectionProperties,
  pasteClipboardProperties
} from '@/app/editor/clipboard/properties'
import { openFindFromMenu } from '@/app/editor/find/open'
import { requestTextLink } from '@/app/editor/text-link'
import { openVariablesDialog } from '@/app/editor/tokens/dialog'
import { openLibraryBrowser } from '@/app/libraries/browser/request'
import {
  setCommentsOnCanvas,
  setDesignIssuesOnCanvas,
  setMinimapShown,
  setSnappingPreference
} from '@/app/settings/preferences/apply'
import { appPreferences } from '@/app/settings/preferences/store'
import { onCanvasSelection } from '@/app/shell/commands/focused'

type TextFormatUpdates = {
  fontWeight?: number
  italic?: boolean
  textDecoration?: 'NONE' | 'UNDERLINE'
}

const store = useEditorStore()

export function alignSelected(
  axis: 'horizontal' | 'vertical',
  align: 'min' | 'center' | 'max'
): void {
  store.alignNodes([...store.state.selectedIds], axis, align)
}

export function updateSelectedText(updates: TextFormatUpdates): void {
  for (const node of store.selectedNodes.value) {
    if (node.type === 'TEXT') store.updateNodeWithUndo(node.id, updates, 'Format text')
  }
}

export function selectedTextNode(): SceneNode | undefined {
  return store.selectedNodes.value.find((item) => item.type === 'TEXT')
}

export function toggleSelectedTextBold(): void {
  const node = selectedTextNode()
  updateSelectedText({
    fontWeight: node && node.fontWeight >= 700 ? 400 : 700
  })
}

export function toggleSelectedTextItalic(): void {
  const node = selectedTextNode()
  updateSelectedText({ italic: node ? !node.italic : true })
}

export function toggleSelectedTextUnderline(): void {
  const node = selectedTextNode()
  updateSelectedText({
    textDecoration: node?.textDecoration === 'UNDERLINE' ? 'NONE' : 'UNDERLINE'
  })
}

export function createSharedEditorMenuActions(
  setTheme: (theme: 'light' | 'dark' | 'auto') => void,
  isMobile: Ref<boolean>
) {
  return {
    'copy-properties': onCanvasSelection(() => void copySelectionProperties(store)),
    'paste-properties': onCanvasSelection(() => void pasteClipboardProperties(store)),
    find: () => openFindFromMenu(store),
    'find-next': () => void store.find.step(1),
    'find-previous': () => void store.find.step(-1),
    'find-and-replace': () => void store.find.open({ replace: true }),
    'zoom-in': () => store.applyZoom(-100, window.innerWidth / 2, window.innerHeight / 2),
    'zoom-out': () => store.applyZoom(100, window.innerWidth / 2, window.innerHeight / 2),
    'view-split-right': () => store.splitPane(store.activePaneId.value, 'horizontal'),
    'view-split-down': () => store.splitPane(store.activePaneId.value, 'vertical'),
    'view-rulers': () => {
      store.state.showRulers = !store.state.showRulers
      store.requestRepaint()
    },
    'view-pixel-grid': () => {
      store.state.showPixelGrid = store.state.showPixelGrid === false
      store.requestRepaint()
    },
    'view-multiplayer-cursors': () => {
      store.state.showRemoteCursors = !store.state.showRemoteCursors
      store.requestRepaint()
    },
    'view-design-issues': () =>
      setDesignIssuesOnCanvas(!appPreferences.value.designCheck.showOnCanvas),
    'view-minimap': () => setMinimapShown(!appPreferences.value.navigation.showMinimap),
    'view-comments': () => setCommentsOnCanvas(!appPreferences.value.comments.showOnCanvas),
    'snap-geometry': () =>
      setSnappingPreference('geometry', !store.state.snappingPreferences.geometry),
    'snap-objects': () =>
      setSnappingPreference('objects', !store.state.snappingPreferences.objects),
    'snap-pixel-grid': () =>
      setSnappingPreference('pixelGrid', !store.state.snappingPreferences.pixelGrid),
    'toggle-ui': () => {
      store.state.showUI = !store.state.showUI
    },
    'toggle-preview': () => store.togglePlay(),
    'preview-full-screen': () => store.startFullScreenPreview(),
    // Play from a title's ▶, for the keyboard and the command palette: the selected frame, or
    // stopping it while it plays.
    'toggle-frame-play': () => {
      const [frameId] = store.state.selectedIds
      if (!frameId) return
      if (store.framePlay(frameId).state !== null) store.stopFrame(frameId)
      else store.playFrame(frameId)
    },
    'toggle-ai': () => toggleChatPanel(store, isMobile.value),
    'insert-icon': () => {
      store.state.iconPickerOpen = true
    },
    variables: () => openVariablesDialog(store),
    components: () => openLibraryBrowser(),
    'theme-light': () => setTheme('light'),
    'theme-dark': () => setTheme('dark'),
    'theme-auto': () => setTheme('auto'),
    'text.bold': onCanvasSelection(toggleSelectedTextBold),
    'text.italic': onCanvasSelection(toggleSelectedTextItalic),
    'text.underline': onCanvasSelection(toggleSelectedTextUnderline),
    'text.link': onCanvasSelection(requestTextLink),
    'arrange.align-left': onCanvasSelection(() => alignSelected('horizontal', 'min')),
    'arrange.align-center': onCanvasSelection(() => alignSelected('horizontal', 'center')),
    'arrange.align-right': onCanvasSelection(() => alignSelected('horizontal', 'max')),
    'arrange.align-top': onCanvasSelection(() => alignSelected('vertical', 'min')),
    'arrange.align-middle': onCanvasSelection(() => alignSelected('vertical', 'center')),
    'arrange.align-bottom': onCanvasSelection(() => alignSelected('vertical', 'max'))
  }
}
