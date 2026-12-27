import type { SnappingPreferences } from '@open-pencil/core'

import { titleLayoutOf, type FrameHeaderLayout } from '@/app/editor/frame-header/layout'
import { getTabsSnapshot } from '@/app/tabs'

import {
  syncNativeCommentsMenu,
  syncNativeDesignIssuesMenu,
  syncNativeMinimapMenu,
  syncNativeSnappingMenu
} from './native-menu'
import {
  appPreferences,
  updateCommentPreferences,
  updateDesignCheckPreferences,
  updateFrameHeader,
  updateNavigationPreferences,
  updateSnappingPreferences,
  type DesignCheckPreset
} from './store'

export function setSnappingPreference(
  preference: keyof SnappingPreferences,
  enabled: boolean
): void {
  applySnappingPreferences({ [preference]: enabled })
}

/** Stores snapping changes and pushes them to every open editor and the native menu. */
export function applySnappingPreferences(changes: Partial<SnappingPreferences>): void {
  updateSnappingPreferences(changes)
  const snapping = appPreferences.value.editing.snapping
  for (const tab of getTabsSnapshot()) {
    tab.store.state.snappingPreferences = { ...snapping }
  }
  void syncNativeSnappingMenu(snapping).catch((error: unknown) => {
    console.error('[Settings] Failed to synchronize native snapping preferences:', error)
  })
}

/** Stores what frame titles show and pushes it to every open editor. */
export function applyFrameHeader(layout: FrameHeaderLayout): void {
  updateFrameHeader(layout)
  const titleLayout = titleLayoutOf(layout)
  for (const tab of getTabsSnapshot()) {
    tab.store.state.titleLayout = titleLayout
    tab.store.requestRepaint()
  }
}

export function setDesignIssuesOnCanvas(showOnCanvas: boolean): void {
  updateDesignCheckPreferences({ showOnCanvas })
  void syncNativeDesignIssuesMenu(showOnCanvas).catch((error: unknown) => {
    console.error('[Settings] Failed to synchronize the native design issues menu:', error)
  })
}

export function setDesignCheckPreset(preset: DesignCheckPreset): void {
  updateDesignCheckPreferences({ preset })
}

export function turnOffDesignCheckRule(ruleId: string): void {
  const disabledRules = new Set(appPreferences.value.designCheck.disabledRules)
  disabledRules.add(ruleId)
  updateDesignCheckPreferences({ disabledRules: [...disabledRules] })
}

export function turnOnDesignCheckRules(): void {
  updateDesignCheckPreferences({ disabledRules: [] })
}

/** View → Comments: pins outside the Comment tool, here and in the native menu. */
export function setCommentsOnCanvas(showOnCanvas: boolean): void {
  updateCommentPreferences({ showOnCanvas })
  void syncNativeCommentsMenu(showOnCanvas).catch((error: unknown) => {
    console.error('[Settings] Failed to synchronize the native comments menu:', error)
  })
}

/** View → Minimap: an overview of the page in each canvas's corner, here and in the native menu. */
export function setMinimapShown(showMinimap: boolean): void {
  updateNavigationPreferences({ showMinimap })
  void syncNativeMinimapMenu(showMinimap).catch((error: unknown) => {
    console.error('[Settings] Failed to synchronize the native minimap menu:', error)
  })
}
