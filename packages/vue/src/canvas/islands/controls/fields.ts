import { compact } from 'es-toolkit/array'
import {
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldRoot
} from 'reka-ui'
import { h, type VNode } from 'vue'

import {
  booleanOf,
  INPUT_RESET,
  type ControlModel,
  type ControlRole
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { findLayerByPath, numberSettings } from '@open-pencil/scene-graph/behaviours'

import type { ElementOverride, IslandRenderContext } from '#vue/canvas/islands/render'
import { TEXT_INPUTS } from '#vue/canvas/islands/state'

import { disabled, interaction, stateOf } from './shared'

type Base = (override?: ElementOverride) => VNode

/** Layers fields draw as inputs, which paint no element they hold, such as a shadow carrier. */
export function fieldInputLayers(
  graph: SceneGraph,
  rootId: string,
  roles: ReadonlyMap<string, ControlRole>
): Set<string> {
  const inputs = [...roles].map(([path, role]) =>
    role.type === 'text' && TEXT_INPUTS.has(role.control.kind)
      ? findLayerByPath(graph, rootId, path)?.id
      : undefined
  )
  return new Set(compact(inputs))
}

/** A text field, textarea, or number field: its root shows focus and drives its look. */
export function fieldRoot(island: IslandRenderContext, control: ControlModel, base: Base): VNode {
  const state = stateOf(island, control)
  const props = interaction(state, true)
  if (control.kind !== 'numberField') return base({ props })
  const settings = numberSettings(control.behaviour, 'value')
  return h(
    NumberFieldRoot,
    {
      asChild: true,
      modelValue: state.number,
      // A cleared field reports no number; the value it had stays.
      'onUpdate:modelValue': (value: number | undefined) => {
        if (value !== undefined && Number.isFinite(value)) state.number = value
      },
      min: settings?.min,
      max: settings?.max,
      step: settings?.step,
      disabled: disabled(island, control)
    },
    { default: () => base({ props }) }
  )
}

/** The text layer of a field, as the input it is, or a number field's stepper part. */
export function fieldRole(
  island: IslandRenderContext,
  role: ControlRole,
  base: Base
): VNode | undefined {
  if (role.type === 'part' && role.control.kind === 'numberField') {
    const stepper = role.part === 'increment' ? NumberFieldIncrement : NumberFieldDecrement
    return h(
      stepper,
      { asChild: true },
      { default: () => base({ tag: 'button', props: { type: 'button' } }) }
    )
  }
  if (role.type !== 'text') return undefined
  const { control, valueId } = role
  const state = stateOf(island, control)
  const off = disabled(island, control)
  if (control.kind === 'numberField')
    return h(
      NumberFieldInput,
      { asChild: true },
      {
        default: () =>
          base({ tag: 'input', style: INPUT_RESET, props: { disabled: off }, children: () => [] })
      }
    )
  const text = Object.hasOwn(control.texts, valueId) ? control.texts[valueId] : undefined
  const placeholder = booleanOf(control, 'filled') ? text?.designed : undefined
  return base({
    tag: control.kind === 'textarea' ? 'textarea' : 'input',
    style: INPUT_RESET,
    props: {
      value: state.texts[valueId] ?? '',
      placeholder,
      disabled: off,
      onInput: (event: Event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
          state.texts[valueId] = event.target.value
      }
    },
    children: () => []
  })
}
