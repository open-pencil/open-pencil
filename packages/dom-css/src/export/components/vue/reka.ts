import type { GeneratedKind } from '../model'

/** The Reka UI components a kind renders, by part, and the prop its model binds. */
export const REKA: Record<
  GeneratedKind,
  { parts: Record<string, string>; model?: 'modelValue' | 'open' }
> = {
  button: { parts: {} },
  switch: { parts: { root: 'SwitchRoot', thumb: 'SwitchThumb' }, model: 'modelValue' },
  checkbox: {
    parts: { root: 'CheckboxRoot', indicator: 'CheckboxIndicator' },
    model: 'modelValue'
  },
  toggle: { parts: { root: 'Toggle' }, model: 'modelValue' },
  collapsible: {
    parts: {
      root: 'CollapsibleRoot',
      trigger: 'CollapsibleTrigger',
      content: 'CollapsibleContent'
    },
    model: 'open'
  },
  tabs: {
    parts: { root: 'TabsRoot', list: 'TabsList', trigger: 'TabsTrigger', content: 'TabsContent' },
    model: 'modelValue'
  },
  radioGroup: { parts: { root: 'RadioGroupRoot' }, model: 'modelValue' },
  toggleGroup: { parts: { root: 'ToggleGroupRoot' }, model: 'modelValue' },
  accordion: { parts: { root: 'AccordionRoot' }, model: 'modelValue' },
  radioGroupItem: { parts: { root: 'RadioGroupItem', indicator: 'RadioGroupIndicator' } },
  toggleGroupItem: { parts: { root: 'ToggleGroupItem' } },
  accordionItem: {
    parts: {
      root: 'AccordionItem',
      header: 'AccordionHeader',
      trigger: 'AccordionTrigger',
      content: 'AccordionContent'
    }
  },
  slider: {
    parts: { root: 'SliderRoot', track: 'SliderTrack', range: 'SliderRange', thumb: 'SliderThumb' },
    model: 'modelValue'
  },
  progress: {
    parts: { root: 'ProgressRoot', indicator: 'ProgressIndicator' },
    model: 'modelValue'
  },
  numberField: {
    parts: {
      root: 'NumberFieldRoot',
      increment: 'NumberFieldIncrement',
      decrement: 'NumberFieldDecrement'
    },
    model: 'modelValue'
  },
  // An overlay's root and trigger are the design's own elements inside Reka's renderless root
  // and trigger (`overlays.ts`); its content is Reka's, and a select's trigger is too.
  popover: { parts: { content: 'PopoverContent' }, model: 'open' },
  tooltip: { parts: { content: 'TooltipContent' }, model: 'open' },
  hoverCard: { parts: { content: 'HoverCardContent' }, model: 'open' },
  dropdownMenu: {
    parts: {
      content: 'DropdownMenuContent',
      item: 'DropdownMenuItem',
      group: 'DropdownMenuGroup',
      label: 'DropdownMenuLabel',
      separator: 'DropdownMenuSeparator'
    },
    model: 'open'
  },
  select: {
    parts: {
      trigger: 'SelectTrigger',
      content: 'SelectContent',
      viewport: 'SelectViewport',
      item: 'SelectItem',
      group: 'SelectGroup',
      label: 'SelectLabel',
      separator: 'SelectSeparator'
    },
    model: 'open'
  },
  dialog: { parts: { content: 'DialogContent' }, model: 'open' },
  // Reka has no text field; the root is the design's own element around a native input.
  textField: { parts: {} },
  textarea: { parts: {} },
  // A component without a behaviour is the design's own elements.
  plain: { parts: {} }
}
