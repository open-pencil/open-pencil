/**
 * How shadcn/ui's props read as the variants of the kit's sets, which the page draws its sets
 * with and the kit's examples mark their instances with, so both name a variant alike.
 */
import type { KitInstance, KitInstances, KitState } from '../kit'

export const STATES: KitState[] = ['Default', 'Hover', 'Focus', 'Disabled']
export const OFF_ON = ['Off', 'On'] as const

/** shadcn's prop values as the variants' values read: `sm` is Small, `ghost` is Ghost. */
const NAMES: Record<string, string> = { sm: 'Small', lg: 'Large' }
export const named = (value: string) => NAMES[value] ?? `${value[0].toUpperCase()}${value.slice(1)}`

export const BUTTON_STYLES = ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link']
export const BUTTON_SIZES = ['default', 'sm', 'lg']
export const TOGGLE_STYLES = ['default', 'outline']
export const BADGE_STYLES = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link']
export const AVATAR_SIZES = ['sm', 'default', 'lg']
export const ALERT_STYLES = ['default', 'destructive']
export const ITEM_STYLES = ['default', 'outline', 'muted']
/** The spinner's sizes as shadcn's examples draw it, by the classes that size it. */
export const SPINNER_SIZES = [
  ['Small', 'size-4'],
  ['Medium', 'size-6'],
  ['Large', 'size-8']
] as const

type Props = Record<string, unknown>

/** A prop that is one of `values`, or `fallback` when the use leaves it out; null otherwise. */
function oneOf(props: Props, prop: string, values: readonly string[], fallback = 'default') {
  const value = props[prop] ?? fallback
  return typeof value === 'string' && values.includes(value) ? value : null
}

/** The state a use is drawn in: Disabled when it is disabled, else at rest. */
const state = (props: Props): KitState => (props.disabled === true ? 'Disabled' : 'Default')

/** Whether a use is on: checked or pressed, as a value or as it starts. */
const on = (props: Props, value: string, initial: string) =>
  (props[value] ?? props[initial]) === true ? 'On' : 'Off'

/** Whether a field holds text, as it starts or as it is given: Filled, else its placeholder shows. */
const filled = (props: Props) => ((props.value ?? props.defaultValue) ? 'On' : 'Off')

/** A use the set draws no variant of: invalid, or composed with a child of its own. */
const unlike = (props: Props) => props['aria-invalid'] === true || props.asChild === true

/** How many thumbs a slider draws: one per value it holds or starts with. */
function thumbs(props: Props): number {
  const values = props.value ?? props.defaultValue
  return Array.isArray(values) ? values.length : 1
}

function instance(of: string, variant: Record<string, string> | null): KitInstance | null {
  return variant ? { of, variant } : null
}

export const INSTANCES: KitInstances = {
  button: {
    Button: (props) => {
      const style = oneOf(props, 'variant', BUTTON_STYLES)
      const size = oneOf(props, 'size', BUTTON_SIZES)
      if (!style || !size || unlike(props)) return null
      return instance('Button', { Variant: named(style), Size: named(size), State: state(props) })
    }
  },
  badge: {
    Badge: (props) => {
      const style = oneOf(props, 'variant', BADGE_STYLES)
      return style && !unlike(props) ? instance('Badge', { Variant: named(style) }) : null
    }
  },
  switch: {
    Switch: (props) =>
      oneOf(props, 'size', ['default']) && !unlike(props)
        ? instance('Switch', {
            Checked: on(props, 'checked', 'defaultChecked'),
            State: state(props)
          })
        : null
  },
  checkbox: {
    Checkbox: (props) =>
      unlike(props)
        ? null
        : instance('Checkbox', {
            Checked: on(props, 'checked', 'defaultChecked'),
            State: state(props)
          })
  },
  toggle: {
    Toggle: (props) => {
      const style = oneOf(props, 'variant', TOGGLE_STYLES)
      if (!style || !oneOf(props, 'size', ['default']) || unlike(props)) return null
      return instance('Toggle', {
        Variant: named(style),
        Pressed: on(props, 'pressed', 'defaultPressed'),
        State: state(props)
      })
    }
  },
  input: {
    Input: (props) =>
      oneOf(props, 'type', ['text', 'email', 'password', 'search'], 'text') && !unlike(props)
        ? instance('Input', { Filled: filled(props), State: state(props) })
        : null
  },
  textarea: {
    Textarea: (props) =>
      unlike(props) ? null : instance('Textarea', { Filled: filled(props), State: state(props) })
  },
  // A group's item is on as the group's value says, which its rendered `data-state` shows.
  'radio-group': {
    RadioGroupItem: (props) =>
      unlike(props)
        ? null
        : {
            of: 'Radio',
            variant: {
              Checked: { attribute: 'data-state', values: { checked: 'On', unchecked: 'Off' } },
              State: state(props)
            }
          }
  },
  'toggle-group': {
    ToggleGroupItem: (props) =>
      unlike(props)
        ? null
        : {
            of: 'Toggle Group Item',
            variant: {
              Pressed: { attribute: 'data-state', values: { on: 'On', off: 'Off' } },
              State: state(props)
            }
          }
  },
  // A tab is chosen as its rendered `data-state` says. An accordion's item draws a border as
  // its place in the accordion does, which a use cannot tell, so examples' items stay layers.
  tabs: {
    TabsTrigger: (props) =>
      unlike(props)
        ? null
        : {
            of: 'Tab',
            variant: {
              Selected: { attribute: 'data-state', values: { active: 'On', inactive: 'Off' } },
              State: state(props)
            }
          }
  },
  // A horizontal slider with one thumb and a progress bar are the sets' variants, whatever value
  // they hold, which their behaviours keep; a range, more thumbs, or a vertical one stays layers.
  slider: {
    Slider: (props) =>
      unlike(props) || thumbs(props) !== 1 || props.orientation === 'vertical'
        ? null
        : instance('Slider', { State: state(props) })
  },
  progress: { Progress: () => instance('Progress', { Type: 'Default' }) },
  label: { Label: () => instance('Label', { Type: 'Default' }) },
  kbd: { Kbd: () => instance('Kbd', { Type: 'Default' }) },
  avatar: {
    Avatar: (props) => {
      const size = oneOf(props, 'size', AVATAR_SIZES)
      return size ? instance('Avatar', { Size: named(size) }) : null
    }
  },
  alert: {
    Alert: (props) => {
      const style = oneOf(props, 'variant', ALERT_STYLES)
      return style ? instance('Alert', { Variant: named(style) }) : null
    }
  }
}
