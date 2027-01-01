import {
  createDefaultEditorState,
  type EditorState,
  type SwitchPageOptions
} from '@open-pencil/core'
import type { ColorProfile } from '@open-pencil/scene-graph'

import { titleLayoutOf } from '@/app/editor/frame-header/layout'
import type { EditorPreparation, EditorPreparationHandle } from '@/app/editor/preparation/types'
import { appPreferences } from '@/app/settings/preferences/store'
import { resolvedAppTheme } from '@/app/shell/theme'

export function createInitialAppEditorState(pageId: string): AppEditorState {
  return {
    ...createDefaultEditorState(pageId),
    // New pages and sections take their colors from the interface theme, as in Figma.
    theme: resolvedAppTheme.value,
    snappingPreferences: { ...appPreferences.value.editing.snapping },
    titleLayout: titleLayoutOf(appPreferences.value.frameHeader),
    showUI: true,
    showRulers: true,
    showRemoteCursors: true,
    activeRibbonTab: 'panels',
    panelMode: 'design',
    actionToast: null,
    mobileDrawerSnap: 'closed',
    autosaveEnabled: false,
    roomKeepsEdits: false,
    cursorCanvasX: null,
    cursorCanvasY: null,
    renameSelectionOpen: false,
    variablesOpen: false,
    statusesOpen: false,
    iconPickerOpen: false,
    renameNodeId: null,
    preparation: null,
    canvasPresentation: null,
    documentColorSpace: 'srgb'
  }
}

export type AppEditorState = EditorState & {
  showUI: boolean
  showRulers: boolean
  showRemoteCursors: boolean
  activeRibbonTab: 'panels' | 'code' | 'ai'
  panelMode: 'layers' | 'design'
  actionToast: string | null
  mobileDrawerSnap: 'closed' | 'half' | 'full'
  autosaveEnabled: boolean
  /**
   * Set while the document's Cloud room holds this tab's edits: the relay keeps every one, so the
   * tab saves a checkpoint now and then and closes without asking.
   */
  roomKeepsEdits: boolean
  cursorCanvasX: number | null
  cursorCanvasY: number | null
  renameSelectionOpen: boolean
  /** The variables dialog, opened from the Design panel, the View menu, or the palette. */
  variablesOpen: boolean
  /** The statuses dialog, opened from the Status section, the canvas menu, or the page panel. */
  statusesOpen: boolean
  /** The icon picker, opened from the toolbar, the Object menu, or the palette. */
  iconPickerOpen: boolean
  renameNodeId: string | null
  preparation: EditorPreparation | null
  /** Color space the canvas is presenting, reported by the surface. */
  canvasPresentation: ColorProfile | null
  /** Mirror of the document's color space, kept reactive for UI. */
  documentColorSpace: ColorProfile
}

/** How the app switches pages: inside a preparation, with the loader up until the page is shown. */
export interface AppSwitchPageOptions {
  /**
   * The preparation the switch belongs to, such as a document opening; else it starts its own.
   * A page that cannot be shown fails it as `render-failed`, and the switch still resolves, since
   * the page is already in.
   */
  preparation?: EditorPreparationHandle
  /**
   * Runs once the page is committed and before its first frame counts as shown, such as
   * fitting the viewport, so what appears is drawn where it will stay.
   */
  beforePresentation?: () => void | Promise<void>
  /** When provided, a link waits only while its document is shown. */
  presentationWhile?: () => boolean
  onProgress?: SwitchPageOptions['onProgress']
}

export type AppSwitchPage = (pageId: string, options?: AppSwitchPageOptions) => Promise<void>
