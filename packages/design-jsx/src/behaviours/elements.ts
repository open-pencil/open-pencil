import type { BehaviourSpec } from '@open-pencil/scene-graph/behaviours'

import { node, type BaseProps, type InstanceProps, type TreeNode } from '../tree'
import { REKA_ELEMENTS, type BindingProp, type RekaNamespaces } from './index'

/** Props of a Reka element that draws its own layer: a frame's, plus the behaviour a root binds. */
export interface RekaProps extends BaseProps {
  modelValue?: BindingProp
  open?: BindingProp
  disabled?: BindingProp
  /** For a form control: the property that draws its value failing validation. */
  invalid?: BindingProp
  filled?: BindingProp
  /**
   * The variant property whose values draw rest, hover, pressed, focus, disabled, and, for a
   * form control, invalid.
   */
  states?: string
  /**
   * How state changes ease, in preview and code: the duration in seconds or `{ variable }`
   * naming a TIMING variable, and a CSS easing, an easing name, or `{ variable }`.
   */
  transition?: BehaviourSpec['transition']
  min?: number
  max?: number
  step?: number
  defaultValue?: number
  of?: never
}

/** Props of a group's item that names its component or set with `of`: an instance's. */
export type RekaInstanceProps = InstanceProps & { of: string }

type Child = TreeNode | string
export type RekaElement = (props?: RekaProps | RekaInstanceProps, ...children: Child[]) => TreeNode

/** One Reka namespace as element functions, such as `Switch.Root` and `Switch.Thumb`. */
function namespace<N extends keyof RekaNamespaces>(name: N) {
  const element =
    (part: string): RekaElement =>
    (props = {}, ...children) =>
      node(`${name}.${part}`, children.length > 0 ? { ...props, children } : props)
  return Object.fromEntries(
    Object.keys(REKA_ELEMENTS[name]).map((part) => [part, element(part)])
  ) as { [P in keyof RekaNamespaces[N]]: RekaElement }
}

export const Button = namespace('Button')
export const Toggle = namespace('Toggle')
export const Switch = namespace('Switch')
export const Checkbox = namespace('Checkbox')
export const RadioGroup = namespace('RadioGroup')
export const ToggleGroup = namespace('ToggleGroup')
export const Slider = namespace('Slider')
export const Progress = namespace('Progress')
export const Tabs = namespace('Tabs')
export const Collapsible = namespace('Collapsible')
export const Accordion = namespace('Accordion')
export const NumberField = namespace('NumberField')
export const TextField = namespace('TextField')
export const Textarea = namespace('Textarea')
export const Popover = namespace('Popover')
export const Tooltip = namespace('Tooltip')
export const HoverCard = namespace('HoverCard')
export const DropdownMenu = namespace('DropdownMenu')
export const Select = namespace('Select')
export const Dialog = namespace('Dialog')
