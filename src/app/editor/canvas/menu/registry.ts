import type { HotkeyChord } from '@tanstack/hotkeys'

import type { TestId } from '@open-pencil/vue/testing'

import { appMenuShortcut } from '@/app/shell/menu/shortcut'

export type CanvasContextActionId =
  | 'copy-as-text'
  | 'copy-as-svg'
  | 'copy-as-png'
  | 'copy-as-jsx'
  | 'copy-as-markdown'
  | 'copy-node-id'
  | 'copy-xpath'
  | 'copy-properties'
  | 'paste-properties'

export type CanvasContextLabelKey =
  | 'copyAsText'
  | 'copyAsSVG'
  | 'copyAsPNG'
  | 'copyAsJSX'
  | 'copyAsMarkdown'
  | 'copyNodeId'
  | 'copyXPath'
  | 'copyProperties'
  | 'pasteProperties'

export type CanvasContextActionMeta = {
  id: CanvasContextActionId
  labelKey: CanvasContextLabelKey
  shortcut?: HotkeyChord
  testId?: TestId
}

export const CANVAS_COPY_AS_GROUP_TEST_ID = 'context-copy-paste-as' satisfies TestId
export const CANVAS_VECTORIZE_TEST_ID = 'context-vectorize' satisfies TestId
export const COPY_AS_PNG_SHORTCUT: HotkeyChord = 'Mod+Shift+C'

export const CANVAS_COPY_AS_ACTIONS = [
  { id: 'copy-as-text', labelKey: 'copyAsText' },
  { id: 'copy-as-svg', labelKey: 'copyAsSVG', testId: 'context-copy-as-svg' },
  { id: 'copy-as-png', labelKey: 'copyAsPNG', shortcut: COPY_AS_PNG_SHORTCUT },
  { id: 'copy-as-jsx', labelKey: 'copyAsJSX', testId: 'context-copy-as-jsx' },
  { id: 'copy-as-markdown', labelKey: 'copyAsMarkdown', testId: 'context-copy-as-markdown' },
  { id: 'copy-node-id', labelKey: 'copyNodeId' },
  { id: 'copy-xpath', labelKey: 'copyXPath' }
] satisfies CanvasContextActionMeta[]

/** Figma lists these under Copy/Paste as, after the copy formats. */
export const CANVAS_PROPERTIES_ACTIONS = [
  {
    id: 'copy-properties',
    labelKey: 'copyProperties',
    shortcut: appMenuShortcut('copy-properties'),
    testId: 'context-copy-properties'
  },
  {
    id: 'paste-properties',
    labelKey: 'pasteProperties',
    shortcut: appMenuShortcut('paste-properties'),
    testId: 'context-paste-properties'
  }
] satisfies CanvasContextActionMeta[]
