import { alertTheme, buttonTheme, inputTheme } from '@open-pencil/theme'

import bindingFieldTheme from '@/theme/binding/field'
import iconButtonTheme from '@/theme/button/icon-button'
import collapsibleTheme from '@/theme/collapsible/collapsible'
import rangeCalendarTheme from '@/theme/date/range-calendar'
import dialogTheme from '@/theme/dialog/index'
import bannerTheme from '@/theme/feedback/banner'
import dropOverlayTheme from '@/theme/feedback/drop-overlay'
import placeholderTheme from '@/theme/feedback/placeholder'
import progressTheme from '@/theme/feedback/progress'
import severityIconTheme from '@/theme/feedback/severity'
import skeletonTheme from '@/theme/feedback/skeleton'
import statusTheme from '@/theme/feedback/status'
import toastTheme from '@/theme/feedback/toast'
import copyFieldTheme from '@/theme/input/copy-field'
import formFieldTheme from '@/theme/input/form-field'
import inputGroupTheme from '@/theme/input/group'
import presetNumberTheme from '@/theme/input/preset-number'
import textareaTheme from '@/theme/input/textarea'
import actionRowTheme from '@/theme/list/action-row'
import sideListTheme from '@/theme/list/side-list'
import menuTheme from '@/theme/menu/index'
import popoverTheme from '@/theme/overlay/popover'
import tooltipTheme from '@/theme/overlay/tooltip'
import fillSwatchTheme from '@/theme/paint/fill-swatch'
import fillSwatchTriggerTheme from '@/theme/paint/swatch-trigger'
import panelDrillInTheme from '@/theme/panel/drill-in'
import panelFieldGroupTheme from '@/theme/panel/field/group'
import panelFieldTheme from '@/theme/panel/field/shell'
import panelGridTheme from '@/theme/panel/grid'
import panelHeaderTheme from '@/theme/panel/header'
import panelItemRowTheme from '@/theme/panel/item-row'
import panelSectionTheme from '@/theme/panel/section'
import panelToolbarTheme from '@/theme/panel/toolbar'
import appSelectTheme from '@/theme/select/app'
import comboboxTheme from '@/theme/select/combobox'
import selectFieldTriggerTheme from '@/theme/select/field-trigger'
import pickerTheme from '@/theme/select/picker'
import segmentedControlTheme from '@/theme/select/segmented-control'
import selectTheme from '@/theme/select/select'
import tableTheme from '@/theme/table/index'
import tabsTheme from '@/theme/tabs/index'
import checkboxCardTheme from '@/theme/toggle/checkbox-card'
import switchTheme from '@/theme/toggle/switch'

import type { ComponentThemeOverride } from './types'

/**
 * The components a theme can restyle, by the name it uses for them: the shared families under
 * `src/components/ui`. Slot and variant names here are what themes are written against, so a
 * feature's own theme stays out and can change freely.
 */
export const THEMED_COMPONENTS = {
  button: buttonTheme,
  iconButton: iconButtonTheme,
  input: inputTheme,
  textarea: textareaTheme,
  inputGroup: inputGroupTheme,
  formField: formFieldTheme,
  copyField: copyFieldTheme,
  presetNumber: presetNumberTheme,
  dialog: dialogTheme,
  menu: menuTheme,
  popover: popoverTheme,
  tooltip: tooltipTheme,
  selectParts: selectTheme,
  select: appSelectTheme,
  selectFieldTrigger: selectFieldTriggerTheme,
  tabs: tabsTheme,
  table: tableTheme,
  switch: switchTheme,
  checkboxCard: checkboxCardTheme,
  panelDrillIn: panelDrillInTheme,
  panelField: panelFieldTheme,
  panelFieldGroup: panelFieldGroupTheme,
  panelGrid: panelGridTheme,
  panelHeader: panelHeaderTheme,
  panelItemRow: panelItemRowTheme,
  panelSection: panelSectionTheme,
  panelToolbar: panelToolbarTheme,
  alert: alertTheme,
  banner: bannerTheme,
  toast: toastTheme,
  progress: progressTheme,
  severityIcon: severityIconTheme,
  skeleton: skeletonTheme,
  dropOverlay: dropOverlayTheme,
  placeholder: placeholderTheme,
  status: statusTheme,
  actionRow: actionRowTheme,
  sideList: sideListTheme,
  collapsible: collapsibleTheme,
  rangeCalendar: rangeCalendarTheme,
  fillSwatch: fillSwatchTheme,
  fillSwatchTrigger: fillSwatchTriggerTheme,
  bindingField: bindingFieldTheme,
  combobox: comboboxTheme,
  picker: pickerTheme,
  segmentedControl: segmentedControlTheme
} as const

export type ThemedComponents = typeof THEMED_COMPONENTS

export type ThemedComponent = keyof ThemedComponents

export type ThemeOverrides = {
  [Name in ThemedComponent]?: ComponentThemeOverride<ThemedComponents[Name]>
}
