import type { Component } from 'vue'

import type { ThemedComponent } from '@/components/ui/theming/components'

import ActionRowSpecimen from './ActionRowSpecimen.vue'
import AlertSpecimen from './AlertSpecimen.vue'
import BannerSpecimen from './BannerSpecimen.vue'
import BindingFieldSpecimen from './BindingFieldSpecimen.vue'
import ButtonSpecimen from './ButtonSpecimen.vue'
import CheckboxCardSpecimen from './CheckboxCardSpecimen.vue'
import CollapsibleSpecimen from './CollapsibleSpecimen.vue'
import ComboboxSpecimen from './ComboboxSpecimen.vue'
import CopyFieldSpecimen from './CopyFieldSpecimen.vue'
import DialogSpecimen from './DialogSpecimen.vue'
import DropOverlaySpecimen from './DropOverlaySpecimen.vue'
import FillSwatchSpecimen from './FillSwatchSpecimen.vue'
import FillSwatchTriggerSpecimen from './FillSwatchTriggerSpecimen.vue'
import FormFieldSpecimen from './FormFieldSpecimen.vue'
import IconButtonSpecimen from './IconButtonSpecimen.vue'
import InputGroupSpecimen from './InputGroupSpecimen.vue'
import InputSpecimen from './InputSpecimen.vue'
import MenuSpecimen from './MenuSpecimen.vue'
import PanelDrillInSpecimen from './PanelDrillInSpecimen.vue'
import PanelFieldGroupSpecimen from './PanelFieldGroupSpecimen.vue'
import PanelFieldSpecimen from './PanelFieldSpecimen.vue'
import PanelGridSpecimen from './PanelGridSpecimen.vue'
import PanelHeaderSpecimen from './PanelHeaderSpecimen.vue'
import PanelItemRowSpecimen from './PanelItemRowSpecimen.vue'
import PanelSectionSpecimen from './PanelSectionSpecimen.vue'
import PanelToolbarSpecimen from './PanelToolbarSpecimen.vue'
import PickerSpecimen from './PickerSpecimen.vue'
import PlaceholderSpecimen from './PlaceholderSpecimen.vue'
import PopoverSpecimen from './PopoverSpecimen.vue'
import PresetNumberSpecimen from './PresetNumberSpecimen.vue'
import ProgressSpecimen from './ProgressSpecimen.vue'
import RangeCalendarSpecimen from './RangeCalendarSpecimen.vue'
import SegmentedControlSpecimen from './SegmentedControlSpecimen.vue'
import SelectFieldTriggerSpecimen from './SelectFieldTriggerSpecimen.vue'
import SelectPartsSpecimen from './SelectPartsSpecimen.vue'
import SelectSpecimen from './SelectSpecimen.vue'
import SeverityIconSpecimen from './SeverityIconSpecimen.vue'
import SideListSpecimen from './SideListSpecimen.vue'
import SkeletonSpecimen from './SkeletonSpecimen.vue'
import StatusSpecimen from './StatusSpecimen.vue'
import SwitchSpecimen from './SwitchSpecimen.vue'
import TableSpecimen from './TableSpecimen.vue'
import TabsSpecimen from './TabsSpecimen.vue'
import TextareaSpecimen from './TextareaSpecimen.vue'
import ToastSpecimen from './ToastSpecimen.vue'
import TooltipSpecimen from './TooltipSpecimen.vue'

/**
 * Each component a theme can restyle in every variant and state, as the theme editor previews it.
 * Every themed component has one, so a component added to `ThemedComponents` needs a specimen.
 */
export const COMPONENT_SPECIMENS: Record<ThemedComponent, Component> = {
  button: ButtonSpecimen,
  iconButton: IconButtonSpecimen,
  input: InputSpecimen,
  textarea: TextareaSpecimen,
  inputGroup: InputGroupSpecimen,
  formField: FormFieldSpecimen,
  copyField: CopyFieldSpecimen,
  presetNumber: PresetNumberSpecimen,
  dialog: DialogSpecimen,
  menu: MenuSpecimen,
  popover: PopoverSpecimen,
  tooltip: TooltipSpecimen,
  selectParts: SelectPartsSpecimen,
  select: SelectSpecimen,
  selectFieldTrigger: SelectFieldTriggerSpecimen,
  tabs: TabsSpecimen,
  table: TableSpecimen,
  switch: SwitchSpecimen,
  checkboxCard: CheckboxCardSpecimen,
  panelDrillIn: PanelDrillInSpecimen,
  panelField: PanelFieldSpecimen,
  panelFieldGroup: PanelFieldGroupSpecimen,
  panelGrid: PanelGridSpecimen,
  panelHeader: PanelHeaderSpecimen,
  panelItemRow: PanelItemRowSpecimen,
  panelSection: PanelSectionSpecimen,
  panelToolbar: PanelToolbarSpecimen,
  alert: AlertSpecimen,
  banner: BannerSpecimen,
  toast: ToastSpecimen,
  progress: ProgressSpecimen,
  severityIcon: SeverityIconSpecimen,
  skeleton: SkeletonSpecimen,
  dropOverlay: DropOverlaySpecimen,
  placeholder: PlaceholderSpecimen,
  status: StatusSpecimen,
  actionRow: ActionRowSpecimen,
  sideList: SideListSpecimen,
  collapsible: CollapsibleSpecimen,
  rangeCalendar: RangeCalendarSpecimen,
  fillSwatch: FillSwatchSpecimen,
  fillSwatchTrigger: FillSwatchTriggerSpecimen,
  bindingField: BindingFieldSpecimen,
  combobox: ComboboxSpecimen,
  picker: PickerSpecimen,
  segmentedControl: SegmentedControlSpecimen
}
