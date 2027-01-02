import type { HotkeyChord } from '@tanstack/hotkeys'

import type { EditorCommandId } from '@open-pencil/vue/editor/commands'

export type AppMenuTarget = 'all' | 'browser' | 'native'

export type AppMenuIcon =
  | 'download'
  | 'eye'
  | 'file'
  | 'folder-open'
  | 'layers'
  | 'pencil'
  | 'redo'
  | 'save'
  | 'settings'
  | 'type'
  | 'variables'
  | 'component'
  | 'undo'
  | 'zoom-in'
  | 'zoom-out'

export type AppMenuPaletteLabel =
  | 'exportSelectionAsPNG'
  | 'exportSelectionAsSVG'
  | 'exportSelectionAsPPTX'
  | 'exportSelectionAsDrawIO'
  | 'exportSelectionAsFig'

export interface AppMenuPaletteMetadata {
  icon?: AppMenuIcon
  label?: AppMenuPaletteLabel
  description?: string
  keywords?: string[]
}

export type AppMenuHandler = 'editor' | 'shell'

/**
 * A feature an item or a whole menu waits for: it shows only while the feature is available
 * (`./features`). `document`: the tab in front holds a document, not Home or a New tab;
 * `document-or-field`: a document or, in the native menu, a focused text field;
 * `local-file`: that document is backed by a file on disk; `cloud-document`: it is kept by a
 * Cloud server; `donation`: the build names a donation page, from the repository's `.github/FUNDING.yml`;
 * `self-update`: the desktop app installs its own updates, not a package manager or store;
 * `minimap`: the document in front offers a minimap, as a deck, moved slide by slide, does not;
 * `rulers`: the document in front shows rulers, as a FigJam board does not.
 */
export type AppMenuFeature =
  | 'document'
  | 'document-or-field'
  | 'local-file'
  | 'cloud-document'
  | 'donation'
  | 'self-update'
  | 'minimap'
  | 'rulers'

export interface AppMenuActionItem {
  type?: 'item'
  id: string
  label: string
  /** The item's shortcut (`formatShortcut`): its label, key, and native accelerator. */
  shortcut?: HotkeyChord
  command?: EditorCommandId
  checkbox?: boolean
  target?: AppMenuTarget
  handler?: AppMenuHandler
  feature?: AppMenuFeature
  palette?: AppMenuPaletteMetadata
  sub?: AppMenuEntry[]
}

export interface AppMenuSeparatorItem {
  type: 'separator'
  target?: AppMenuTarget
}

export type AppMenuEntry = AppMenuActionItem | AppMenuSeparatorItem

export interface AppMenuGroupSchema {
  label: string
  target?: AppMenuTarget
  feature?: AppMenuFeature
  paletteIcon?: AppMenuIcon
  items: AppMenuEntry[]
}
