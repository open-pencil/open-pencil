import { defineComponentUI } from '@/components/ui/theming'
import drillInTheme from '@/theme/panel/drill-in'
import fieldGroupTheme from '@/theme/panel/field/group'
import fieldTheme from '@/theme/panel/field/shell'
import gridTheme from '@/theme/panel/grid'
import headerTheme from '@/theme/panel/header'
import itemRowTheme from '@/theme/panel/item-row'
import sectionTheme from '@/theme/panel/section'
import toolbarTheme from '@/theme/panel/toolbar'

export const usePanelDrillInUI = defineComponentUI('panelDrillIn', drillInTheme)
export const usePanelFieldUI = defineComponentUI('panelField', fieldTheme)
export const usePanelFieldGroupUI = defineComponentUI('panelFieldGroup', fieldGroupTheme)
export const usePanelGridUI = defineComponentUI('panelGrid', gridTheme)
export const usePanelHeaderUI = defineComponentUI('panelHeader', headerTheme)
export const usePanelItemRowUI = defineComponentUI('panelItemRow', itemRowTheme)
export const usePanelSectionUI = defineComponentUI('panelSection', sectionTheme)
export const usePanelToolbarUI = defineComponentUI('panelToolbar', toolbarTheme)
