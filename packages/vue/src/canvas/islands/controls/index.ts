import {
  AccordionContent,
  AccordionHeader,
  AccordionItem,
  AccordionRoot,
  AccordionTrigger,
  CheckboxRoot,
  CollapsibleContent,
  CollapsibleRoot,
  CollapsibleTrigger,
  ProgressIndicator,
  ProgressRoot,
  RadioGroupItem,
  RadioGroupRoot,
  SliderRange,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  SwitchRoot,
  SwitchThumb,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
  Toggle,
  ToggleGroupItem,
  ToggleGroupRoot
} from 'reka-ui'
import { h, type Component, type VNode } from 'vue'

import { groupOf, type ControlRole, type DesignElement } from '@open-pencil/dom-css/export'
import { isOverlayKind, numberSettings } from '@open-pencil/scene-graph/behaviours'

import type { ElementOverride, IslandRenderContext } from '#vue/canvas/islands/render'

import { fieldRole, fieldRoot } from './fields'
import { overlayListing, overlayOption, overlayPart, overlayRoot } from './overlays'
import { chooseItem, disabled, interaction, stateOf, type RoleContext } from './shared'

/** Wrap an element in a Reka part that renders through it. */
function asChild(component: Component, props: Record<string, unknown>, child: () => VNode): VNode {
  return h(component, { asChild: true, ...props }, { default: () => child() })
}

const ON_OFF: Record<string, Component> = { switch: SwitchRoot, toggle: Toggle }

function root({ island, role, base }: RoleContext<Extract<ControlRole, { type: 'root' }>>): VNode {
  const { control } = role
  if (isOverlayKind(control.kind)) return overlayRoot(island, control, base)
  const state = stateOf(island, control)
  const off = disabled(island, control)
  const pointer = interaction(state)
  const bound = (valueId: string) => ({
    modelValue: state.booleans[valueId] ?? false,
    'onUpdate:modelValue': (value: boolean) => (state.booleans[valueId] = value),
    disabled: off
  })
  const button = (props: Record<string, unknown> = {}) =>
    base({ tag: 'button', props: { type: 'button', ...pointer, ...props } })
  switch (control.kind) {
    case 'button':
      return button({ disabled: off })
    case 'switch':
    case 'toggle':
      return asChild(ON_OFF[control.kind], bound('value'), button)
    case 'checkbox':
      return asChild(CheckboxRoot, bound('value'), button)
    case 'radio':
      return button({
        role: 'radio',
        'aria-checked': state.booleans.value ?? false,
        disabled: off,
        onClick: () => (state.booleans.value = true)
      })
    case 'radioGroup':
    case 'toggleGroup':
    case 'accordion':
      return groupRoot(island, role.control, base)
    case 'slider':
    case 'progress':
    case 'tabs':
    case 'collapsible':
      return valueRoot(island, control, base)
    case 'textField':
    case 'textarea':
    case 'numberField':
      return fieldRoot(island, control, base)
  }
  return base()
}

/** A control that holds a number, a choice, or an open state rather than on and off. */
function valueRoot(
  island: IslandRenderContext,
  control: RoleContext['role']['control'],
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, control)
  const off = disabled(island, control)
  const settings = numberSettings(control.behaviour, 'value')
  if (control.kind === 'slider')
    return asChild(
      SliderRoot,
      {
        modelValue: [state.number],
        'onUpdate:modelValue': (value: number[] | undefined) =>
          (state.number = value?.[0] ?? state.number),
        min: settings?.min,
        max: settings?.max,
        step: settings?.step,
        disabled: off
      },
      () => base({ props: interaction(state) })
    )
  if (control.kind === 'progress')
    return asChild(ProgressRoot, { modelValue: state.number, max: settings?.max }, () => base())
  if (control.kind === 'tabs')
    return asChild(
      TabsRoot,
      {
        modelValue: state.choice,
        // Tabs that are instances show whether they are the chosen one, as group items do.
        'onUpdate:modelValue': (value: string | number) =>
          chooseItem(island, control, String(value))
      },
      () => base()
    )
  return asChild(
    CollapsibleRoot,
    {
      open: state.booleans.open ?? false,
      'onUpdate:open': (value: boolean) => (state.booleans.open = value),
      disabled: off
    },
    () => base({ props: interaction(state) })
  )
}

function groupRoot(
  island: IslandRenderContext,
  group: RoleContext['role']['control'],
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, group)
  const choose = (value: unknown) =>
    chooseItem(
      island,
      group,
      typeof value === 'string' || typeof value === 'number' ? String(value) : ''
    )
  if (group.kind === 'radioGroup')
    return asChild(
      RadioGroupRoot,
      {
        modelValue: state.choice,
        'onUpdate:modelValue': choose,
        disabled: disabled(island, group)
      },
      () => base()
    )
  if (group.kind === 'toggleGroup')
    return asChild(
      ToggleGroupRoot,
      { type: 'single', modelValue: state.choice, 'onUpdate:modelValue': choose },
      () => base()
    )
  return asChild(
    AccordionRoot,
    { type: 'single', collapsible: true, modelValue: state.choice, 'onUpdate:modelValue': choose },
    () => base()
  )
}

/** An item of a group: a radio, a toggle, or a collapsible inside an accordion. */
function item({ island, role, base }: RoleContext<Extract<ControlRole, { type: 'item' }>>): VNode {
  const state = stateOf(island, role.control)
  const value = String(role.index)
  const pointer = interaction(state)
  const button = () => base({ tag: 'button', props: { type: 'button', ...pointer } })
  if (role.group.kind === 'radioGroup') return asChild(RadioGroupItem, { value }, button)
  if (role.group.kind === 'toggleGroup') return asChild(ToggleGroupItem, { value }, button)
  return asChild(AccordionItem, { value }, () => base({ props: pointer }))
}

/** Parts the slider and progress components position themselves. */
const SLIDER_PARTS: Record<string, { component: Component; omit: readonly string[] }> = {
  track: { component: SliderTrack, omit: [] },
  range: { component: SliderRange, omit: ['left', 'width'] },
  thumb: { component: SliderThumb, omit: ['left', 'transform'] }
}

function part({
  island,
  role,
  element,
  base
}: RoleContext<Extract<ControlRole, { type: 'part' }>>): VNode {
  const { control } = role
  if (isOverlayKind(control.kind)) return overlayPart(island, role, element, base)
  const sliderPart = control.kind === 'slider' ? SLIDER_PARTS[role.part] : undefined
  if (sliderPart) return asChild(sliderPart.component, {}, () => base({ omit: sliderPart.omit }))
  if (control.kind === 'switch' && role.part === 'thumb')
    return asChild(SwitchThumb, {}, () => base())
  if (control.kind === 'progress' && role.part === 'indicator') {
    const settings = numberSettings(control.behaviour, 'value')
    const span = settings ? settings.max - settings.min : 0
    const ratio = settings && span > 0 ? (stateOf(island, control).number - settings.min) / span : 0
    return asChild(ProgressIndicator, {}, () =>
      base({ style: { width: `${Math.min(1, Math.max(0, ratio)) * 100}%` } })
    )
  }
  if (control.kind === 'tabs' && role.part === 'list') return asChild(TabsList, {}, () => base())
  if (control.kind === 'collapsible') return disclosurePart(island, role, base)
  return fieldRole(island, role, base) ?? base()
}

/**
 * A collapsible's header, trigger, and content, or an accordion item's when it is one. An item's
 * trigger is in a heading: the header the design draws, or one of its own where it draws none.
 */
function disclosurePart(
  island: IslandRenderContext,
  role: Extract<ControlRole, { type: 'part' }>,
  base: RoleContext['base']
): VNode {
  const inAccordion = groupOf(island.roles, role.control)?.kind === 'accordion'
  // Reka's header takes its child's element, so the drawn header is the heading itself.
  if (role.part === 'header')
    return inAccordion ? asChild(AccordionHeader, {}, () => base({ tag: 'h3' })) : base()
  if (role.part === 'trigger') {
    const trigger = () => base({ tag: 'button', props: { type: 'button' } })
    if (!inAccordion) return asChild(CollapsibleTrigger, {}, trigger)
    const triggered = () => asChild(AccordionTrigger, {}, trigger)
    return 'header' in role.control.parts ? triggered() : asChild(AccordionHeader, {}, triggered)
  }
  if (role.part === 'content')
    return asChild(inAccordion ? AccordionContent : CollapsibleContent, {}, () => base())
  return base()
}

/**
 * A tab trigger. A tab with the tab behaviour takes hover, press, and focus as its own states
 * and is disabled while its disabled value is on or it is drawn disabled, so it cannot be
 * chosen, as Reka's TabsTrigger is.
 */
function trigger(
  island: IslandRenderContext,
  role: Extract<ControlRole, { type: 'trigger' }>,
  base: RoleContext['base']
): VNode {
  const tab = role.tab
  const props = tab ? interaction(stateOf(island, tab)) : {}
  return asChild(
    TabsTrigger,
    { value: String(role.index), disabled: tab ? disabled(island, tab) : false },
    () => base({ tag: 'button', props: { type: 'button', ...props } })
  )
}

/** Render a layer with the role it has for the controls of its island. */
export function wrapRole(
  island: IslandRenderContext,
  role: ControlRole,
  element: DesignElement,
  base: (override?: ElementOverride) => VNode
): VNode {
  switch (role.type) {
    case 'root':
      return root({ island, role, element, base })
    case 'item':
      return item({ island, role, element, base })
    case 'part':
      return part({ island, role, element, base })
    case 'trigger':
      return trigger(island, role, base)
    case 'panel':
      return asChild(TabsContent, { value: String(role.index) }, () => base())
    case 'option':
      return overlayOption(island, role, base)
    case 'listing':
      return overlayListing(role, base)
    case 'text':
      // A select's trigger shows the value chosen in it, as its label.
      if (role.control.kind === 'select')
        return base({ children: () => [stateOf(island, role.control).texts[role.valueId] ?? ''] })
      return fieldRole(island, role, base) ?? base()
  }
  return base()
}
