import type { alertTheme, buttonTheme, inputTheme } from '@open-pencil/theme'

import type bindingFieldTheme from '@/theme/binding/field'
import type iconButtonTheme from '@/theme/button/icon-button'
import type collapsibleTheme from '@/theme/collapsible/collapsible'
import type rangeCalendarTheme from '@/theme/date/range-calendar'
import type dialogTheme from '@/theme/dialog/index'
import type bannerTheme from '@/theme/feedback/banner'
import type dropOverlayTheme from '@/theme/feedback/drop-overlay'
import type placeholderTheme from '@/theme/feedback/placeholder'
import type progressTheme from '@/theme/feedback/progress'
import type severityIconTheme from '@/theme/feedback/severity'
import type skeletonTheme from '@/theme/feedback/skeleton'
import type statusTheme from '@/theme/feedback/status'
import type toastTheme from '@/theme/feedback/toast'
import type copyFieldTheme from '@/theme/input/copy-field'
import type formFieldTheme from '@/theme/input/form-field'
import type inputGroupTheme from '@/theme/input/group'
import type presetNumberTheme from '@/theme/input/preset-number'
import type textareaTheme from '@/theme/input/textarea'
import type actionRowTheme from '@/theme/list/action-row'
import type sideListTheme from '@/theme/list/side-list'
import type menuTheme from '@/theme/menu/index'
import type popoverTheme from '@/theme/overlay/popover'
import type tooltipTheme from '@/theme/overlay/tooltip'
import type fillSwatchTheme from '@/theme/paint/fill-swatch'
import type fillSwatchTriggerTheme from '@/theme/paint/swatch-trigger'
import type panelDrillInTheme from '@/theme/panel/drill-in'
import type panelFieldGroupTheme from '@/theme/panel/field/group'
import type panelFieldTheme from '@/theme/panel/field/shell'
import type panelGridTheme from '@/theme/panel/grid'
import type panelHeaderTheme from '@/theme/panel/header'
import type panelItemRowTheme from '@/theme/panel/item-row'
import type panelSectionTheme from '@/theme/panel/section'
import type panelToolbarTheme from '@/theme/panel/toolbar'
import type appSelectTheme from '@/theme/select/app'
import type comboboxTheme from '@/theme/select/combobox'
import type selectFieldTriggerTheme from '@/theme/select/field-trigger'
import type pickerTheme from '@/theme/select/picker'
import type segmentedControlTheme from '@/theme/select/segmented-control'
import type selectTheme from '@/theme/select/select'
import type tableTheme from '@/theme/table/index'
import type tabsTheme from '@/theme/tabs/index'
import type checkboxCardTheme from '@/theme/toggle/checkbox-card'
import type switchTheme from '@/theme/toggle/switch'

import type { ComponentThemeOverride } from './types'

/**
 * The components a theme can restyle, by the name it uses for them: the shared families under
 * `src/components/ui`. Slot and variant names here are what themes are written against, so a
 * feature's own theme stays out and can change freely.
 */
export interface ThemedComponents {
  button: typeof buttonTheme
  iconButton: typeof iconButtonTheme
  input: typeof inputTheme
  textarea: typeof textareaTheme
  inputGroup: typeof inputGroupTheme
  formField: typeof formFieldTheme
  copyField: typeof copyFieldTheme
  presetNumber: typeof presetNumberTheme
  dialog: typeof dialogTheme
  menu: typeof menuTheme
  popover: typeof popoverTheme
  tooltip: typeof tooltipTheme
  selectParts: typeof selectTheme
  select: typeof appSelectTheme
  selectFieldTrigger: typeof selectFieldTriggerTheme
  tabs: typeof tabsTheme
  table: typeof tableTheme
  switch: typeof switchTheme
  checkboxCard: typeof checkboxCardTheme
  panelDrillIn: typeof panelDrillInTheme
  panelField: typeof panelFieldTheme
  panelFieldGroup: typeof panelFieldGroupTheme
  panelGrid: typeof panelGridTheme
  panelHeader: typeof panelHeaderTheme
  panelItemRow: typeof panelItemRowTheme
  panelSection: typeof panelSectionTheme
  panelToolbar: typeof panelToolbarTheme
  alert: typeof alertTheme
  banner: typeof bannerTheme
  toast: typeof toastTheme
  progress: typeof progressTheme
  severityIcon: typeof severityIconTheme
  skeleton: typeof skeletonTheme
  dropOverlay: typeof dropOverlayTheme
  placeholder: typeof placeholderTheme
  status: typeof statusTheme
  actionRow: typeof actionRowTheme
  sideList: typeof sideListTheme
  collapsible: typeof collapsibleTheme
  rangeCalendar: typeof rangeCalendarTheme
  fillSwatch: typeof fillSwatchTheme
  fillSwatchTrigger: typeof fillSwatchTriggerTheme
  bindingField: typeof bindingFieldTheme
  combobox: typeof comboboxTheme
  picker: typeof pickerTheme
  segmentedControl: typeof segmentedControlTheme
}

export type ThemedComponent = keyof ThemedComponents

export type ThemeOverrides = {
  [Name in ThemedComponent]?: ComponentThemeOverride<ThemedComponents[Name]>
}
