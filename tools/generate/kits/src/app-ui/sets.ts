/**
 * OpenPencil's interface components as sets of variants: each set's rows, the interaction states
 * its columns draw, and how one variant is drawn from the app's own component, with the marks
 * the page gives it on its root.
 */
import { cartesianProduct } from 'es-toolkit/array'
import { capitalize } from 'es-toolkit/string'
import { h, type Component, type VNodeChild } from 'vue'

import type { KitBehaviour, KitCell, KitMarks, KitModules, KitState } from '../kit'

/** The interaction states a control draws, in the columns of its set. */
export const STATES: readonly KitState[] = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']
const OFF_ON = ['Off', 'On'] as const

/** One row of a set: its label, the variant properties it draws, and the props that draw them. */
export interface KitRow {
  label: string
  properties: Record<string, string>
  props: Record<string, unknown>
}

/** Props for the root of a variant or an instance, as the page marks it. */
export type RootMarks = Record<string, unknown>

export interface AppSet {
  name: string
  rows: KitRow[]
  /** The interaction states each row draws, one cell each; none for a set that draws none. */
  states?: readonly KitState[]
  cell: KitCell
  /** The control its variants are, bound by property names, and the Reka element it is. */
  behaviour?: KitBehaviour
  element?: string
  /** One variant, or an instance of one, with `root` on its root and `marks` for its parts. */
  draw: (row: KitRow, root: RootMarks, marks: KitMarks) => VNodeChild
}

export interface AppPage {
  /** The page's name, and its title. */
  title: string
  description: string
  sets: AppSet[]
}

/** Every combination of the values given for each property, as rows, labelled in order. */
function rows(
  axes: Record<string, readonly string[]>,
  props: (values: Record<string, string>) => Record<string, unknown>
): KitRow[] {
  const properties = Object.keys(axes)
  const combinations = cartesianProduct(...Object.values(axes)).map((combination) =>
    Object.fromEntries(combination.map((value, index) => [properties[index], value]))
  )
  return combinations.map((values) => ({
    label: Object.values(values).map(capitalize).join(' · '),
    properties: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [capitalize(key), capitalize(value)])
    ),
    props: props(values)
  }))
}

/** A control's checked or open value, bound to its On and Off variants of `property`. */
const binary = (property: string, value: string, withStates = true): KitBehaviour => ({
  values: { [value]: { property, on: 'On', off: 'Off' } },
  ...(withStates ? { states: 'State' } : {})
})

function component(modules: KitModules, module: string, name = 'default'): Component {
  const found = modules[module]?.[name]
  if (!found || typeof found !== 'object') throw new Error(`The kit has no ${module} ${name}`)
  return found
}

// The values each component's theme declares, in `packages/theme` and `src/theme`.
const BUTTON = {
  color: ['neutral', 'primary', 'error'],
  variant: ['solid', 'outline', 'soft', 'subtle', 'ghost', 'link'],
  size: ['xs', 'sm', 'md', 'lg']
} as const
const ALERT_TONES = ['info', 'success', 'warning', 'error'] as const
const CONTROL_SIZES = ['xs', 'sm', 'md', 'lg'] as const
const DIALOG_SIZES = ['sm', 'md', 'lg'] as const
const ALIGNMENTS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' }
]

export function appPages(modules: KitModules): AppPage[] {
  const Button = component(modules, 'button')
  const Input = component(modules, 'input')
  const Alert = component(modules, 'alert')
  const Checkbox = component(modules, 'checkbox')
  const Switch = component(modules, 'switch')
  const TabsRoot = component(modules, 'tabs-root')
  const TabsList = component(modules, 'tabs-list')
  const TabsTrigger = component(modules, 'tabs-trigger')
  const TabsContent = component(modules, 'tabs-content')
  const Collapsible = component(modules, 'collapsible')
  const Select = component(modules, 'select')
  const Dialog = component(modules, 'dialog')

  const tabs = ['Design', 'Prototype', 'Code']

  return [
    {
      title: 'Button',
      description: 'An action in a panel, dialog, or toolbar, in a colour, a variant, and a size.',
      sets: [
        {
          name: 'Button',
          rows: rows(BUTTON, (values) => values),
          states: STATES,
          cell: { width: 136, height: 52 },
          behaviour: { states: 'State' },
          element: 'Button.Root',
          draw: (row, root) => h(Button, { ...row.props, ...root }, () => 'Button')
        }
      ]
    },
    {
      title: 'Input',
      description: 'A text field, empty with its placeholder or filled, in each size.',
      sets: [
        {
          name: 'Input',
          rows: rows(
            { size: CONTROL_SIZES, filled: OFF_ON.map((value) => value.toLowerCase()) },
            (values) => values
          ),
          states: STATES,
          cell: { width: 216, height: 52 },
          behaviour: {
            values: { value: 'Value', filled: { property: 'Filled', on: 'On', off: 'Off' } },
            states: 'State'
          },
          element: 'TextField.Root',
          draw: (row, root, marks) =>
            h(Input, {
              size: row.props.size,
              // Written as the markup's value, which a drawn field shows; a page never edits it.
              modelValue: row.props.filled === 'on' ? 'Frame 1' : '',
              placeholder: 'Frame 1',
              readonly: true,
              class: 'w-48',
              ...root,
              ...marks.text('Value')
            })
        }
      ]
    },
    {
      title: 'Alert',
      description: 'What just happened, or what went wrong, in one of four tones.',
      sets: [
        {
          name: 'Alert',
          rows: rows({ tone: ALERT_TONES }, (values) => values),
          cell: { width: 360, height: 96 },
          draw: (row, root) =>
            h(Alert, {
              tone: row.props.tone,
              heading: 'Fonts are missing',
              description: 'Two families fall back to Inter until they load.',
              class: 'w-80',
              ...root
            })
        }
      ]
    },
    {
      title: 'Checkbox',
      description: 'An option turned on or off, in every state.',
      sets: [
        {
          name: 'Checkbox',
          rows: rows({ checked: OFF_ON }, (values) => ({ modelValue: values.checked === 'On' })),
          states: STATES,
          cell: { width: 96, height: 40 },
          behaviour: binary('Checked', 'value'),
          draw: (row, root) => h(Checkbox, { ...row.props, ariaLabel: 'Checkbox', ...root })
        }
      ]
    },
    {
      title: 'Switch',
      description: 'A setting turned on or off, in every state.',
      sets: [
        {
          name: 'Switch',
          rows: rows({ checked: OFF_ON }, (values) => ({ modelValue: values.checked === 'On' })),
          states: STATES,
          cell: { width: 96, height: 40 },
          behaviour: binary('Checked', 'value'),
          draw: (row, root) => h(Switch, { ...row.props, label: 'Switch', ...root })
        }
      ]
    },
    {
      title: 'Tabs',
      description: 'Panels chosen by their tabs, and a tab on its own, chosen or not.',
      sets: [
        {
          name: 'Tab',
          rows: rows({ selected: OFF_ON }, (values) => ({ selected: values.selected === 'On' })),
          states: STATES,
          cell: { width: 112, height: 40 },
          // A tab is chosen by the tabs it is in, so each variant has tabs of its own that draw
          // no box, and is a `Tabs.Tab`, a trigger with a chosen look of its own.
          behaviour: binary('Selected', 'value'),
          element: 'Tabs.Tab',
          draw: (row, root) =>
            h(
              TabsRoot,
              { modelValue: row.props.selected ? 'tab' : 'other', class: 'contents' },
              () =>
                h(TabsList, { label: 'Tab', class: 'contents' }, () =>
                  h(TabsTrigger, { value: 'tab', ...root }, () => tabs[0])
                )
            )
        },
        {
          name: 'Tabs',
          rows: [{ label: 'Default', properties: { Type: 'Default' }, props: {} }],
          cell: { width: 360, height: 120 },
          behaviour: {},
          draw: (_, root, marks) =>
            h(TabsRoot, { modelValue: tabs[0], class: 'w-80', ...root }, () => [
              h(TabsList, { label: 'Mode' }, () =>
                tabs.map((tab, index) =>
                  h(
                    TabsTrigger,
                    {
                      key: tab,
                      value: tab,
                      ...marks.instance('Tab', {
                        Selected: index === 0 ? 'On' : 'Off',
                        State: 'Default'
                      })
                    },
                    () => tab
                  )
                )
              ),
              ...tabs.map((tab) =>
                h(
                  TabsContent,
                  { key: tab, value: tab, class: 'p-3 text-xs text-muted' },
                  () => `${tab} settings`
                )
              )
            ])
        }
      ]
    },
    {
      title: 'Collapsible',
      description: 'A section that opens to show what it holds.',
      sets: [
        {
          name: 'Collapsible',
          rows: rows({ open: OFF_ON }, (values) => ({ open: values.open === 'On' })),
          cell: { width: 280, height: 120 },
          behaviour: binary('Open', 'open', false),
          draw: (row, root) =>
            h(
              Collapsible,
              { open: row.props.open, label: 'Layout', class: 'w-64', ...root },
              {
                label: () => 'Layout',
                default: () => h('div', { class: 'p-2 text-xs text-muted' }, 'Auto layout, gap 8')
              }
            )
        }
      ]
    },
    {
      title: 'Select',
      description: 'A choice among options, closed, in each size and state.',
      sets: [
        {
          name: 'Select',
          rows: rows({ size: CONTROL_SIZES }, (values) => values),
          states: STATES,
          cell: { width: 176, height: 52 },
          draw: (row, root) =>
            h(Select, {
              size: row.props.size,
              modelValue: 'center',
              options: ALIGNMENTS,
              label: 'Alignment',
              class: 'w-40',
              ...root
            })
        }
      ]
    },
    {
      title: 'Dialog',
      description: 'A dialog drawn open, without the backdrop around it, in each size.',
      sets: [
        {
          name: 'Dialog',
          rows: rows({ size: DIALOG_SIZES }, (values) => values),
          cell: { width: 800, height: 240 },
          draw: (row, root) =>
            h(
              Dialog,
              {
                open: true,
                size: row.props.size,
                heading: 'Publish library',
                description: 'Files that use it update when they open.',
                closeLabel: 'Close',
                ...root
              },
              {
                default: () => h('p', { class: 'text-xs text-muted' }, '12 components, 4 styles'),
                footer: () => [
                  h(Button, { variant: 'ghost' }, () => 'Cancel'),
                  h(Button, { variant: 'solid', color: 'primary' }, () => 'Publish')
                ]
              }
            )
        }
      ]
    }
  ]
}
