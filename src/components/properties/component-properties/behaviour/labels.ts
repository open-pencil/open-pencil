import { computed } from 'vue'

import type {
  BehaviourKind,
  InteractionState,
  ListingPart
} from '@open-pencil/scene-graph/behaviours'
import { useMessages } from '@open-pencil/vue/i18n'

/** Translated names of behaviour kinds, values, parts, and interaction states. */
export function useBehaviourLabels() {
  const behaviours = useMessages('panels/behaviours')
  return computed(() => {
    const p = behaviours.value
    const kinds: Record<BehaviourKind, { label: string; description: string }> = {
      button: { label: p.behaviourButton, description: p.behaviourButtonDescription },
      textField: { label: p.behaviourTextField, description: p.behaviourTextFieldDescription },
      textarea: { label: p.behaviourTextarea, description: p.behaviourTextareaDescription },
      numberField: {
        label: p.behaviourNumberField,
        description: p.behaviourNumberFieldDescription
      },
      toggle: { label: p.behaviourToggle, description: p.behaviourToggleDescription },
      switch: { label: p.behaviourSwitch, description: p.behaviourSwitchDescription },
      checkbox: { label: p.behaviourCheckbox, description: p.behaviourCheckboxDescription },
      radio: { label: p.behaviourRadio, description: p.behaviourRadioDescription },
      radioGroup: { label: p.behaviourRadioGroup, description: p.behaviourRadioGroupDescription },
      toggleGroup: {
        label: p.behaviourToggleGroup,
        description: p.behaviourToggleGroupDescription
      },
      slider: { label: p.behaviourSlider, description: p.behaviourSliderDescription },
      progress: { label: p.behaviourProgress, description: p.behaviourProgressDescription },
      tabs: { label: p.behaviourTabs, description: p.behaviourTabsDescription },
      tab: { label: p.behaviourTab, description: p.behaviourTabDescription },
      collapsible: {
        label: p.behaviourCollapsible,
        description: p.behaviourCollapsibleDescription
      },
      accordion: { label: p.behaviourAccordion, description: p.behaviourAccordionDescription },
      popover: { label: p.behaviourPopover, description: p.behaviourPopoverDescription },
      tooltip: { label: p.behaviourTooltip, description: p.behaviourTooltipDescription },
      hoverCard: { label: p.behaviourHoverCard, description: p.behaviourHoverCardDescription },
      dropdownMenu: {
        label: p.behaviourDropdownMenu,
        description: p.behaviourDropdownMenuDescription
      },
      select: { label: p.behaviourSelect, description: p.behaviourSelectDescription },
      dialog: { label: p.behaviourDialog, description: p.behaviourDialogDescription }
    }
    const values: Record<string, string> = {
      value: p.behaviourValue,
      open: p.behaviourOpen,
      filled: p.behaviourFilled,
      text: p.behaviourText,
      disabled: p.behaviourDisabled,
      invalid: p.behaviourInvalid
    }
    const parts: Record<string, string> = {
      track: p.behaviourTrack,
      thumb: p.behaviourThumb,
      range: p.behaviourRange,
      indicator: p.behaviourIndicator,
      list: p.behaviourList,
      trigger: p.behaviourTrigger,
      content: p.behaviourContent,
      panels: p.behaviourPanels,
      title: p.behaviourTitle,
      description: p.behaviourDescription,
      viewport: p.behaviourViewport,
      items: p.behaviourItems,
      increment: p.behaviourIncrement,
      decrement: p.behaviourDecrement
    }
    const states: Record<InteractionState, string> = {
      rest: p.behaviourStateRest,
      hover: p.behaviourStateHover,
      pressed: p.behaviourStatePressed,
      focus: p.behaviourStateFocus,
      disabled: p.behaviourStateDisabled,
      invalid: p.behaviourStateInvalid
    }
    /** What a control's main value is called, which code calls its `value`. */
    const mainValue: Partial<Record<BehaviourKind, string>> = {
      switch: p.behaviourChecked,
      checkbox: p.behaviourChecked,
      radio: p.behaviourChecked,
      toggle: p.behaviourPressed,
      tab: p.behaviourSelected,
      textField: p.behaviourText,
      textarea: p.behaviourText
    }
    const listingRoles: Record<ListingPart | 'item', string> = {
      item: p.listingItem,
      group: p.listingGroup,
      label: p.listingLabel,
      separator: p.listingSeparator
    }
    return {
      state: (state: InteractionState) => states[state],
      listingRole: (role: ListingPart | 'item') => listingRoles[role],
      /** A value's name for this kind of control. */
      valueOf: (kind: BehaviourKind, id: string) =>
        (id === 'value' ? mainValue[kind] : undefined) ??
        (Object.hasOwn(values, id) ? values[id] : id),
      kind: (kind: BehaviourKind) => kinds[kind],
      part: (id: string) => parts[id] ?? id
    }
  })
}
