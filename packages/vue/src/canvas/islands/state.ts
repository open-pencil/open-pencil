import { reactive } from 'vue'

import type { InstanceState } from '@open-pencil/core'
import { booleanOf, type ControlModel } from '@open-pencil/dom-css/export'
import { numberSettings, type InteractionState } from '@open-pencil/scene-graph/behaviours'

/** What one control of an island holds while it runs. */
export interface ControlState {
  kind: ControlModel['kind']
  booleans: Partial<Record<string, boolean>>
  /** The chosen tab, radio, toggle, or accordion item, as its index; '' when none is. */
  choice: string
  number: number
  texts: Partial<Record<string, string>>
  hovered: boolean
  pressed: boolean
  /** Whether the control shows focus: from the keyboard, or always for a text field. */
  focused: boolean
}

export const TEXT_INPUTS: ReadonlySet<string> = new Set(['textField', 'textarea', 'numberField'])

function initialChoice(control: ControlModel): string {
  if (control.kind === 'tabs') {
    // The tab drawn selected, at its place among the triggers; else the first, as Reka starts.
    const tab = control.items.find((item) => booleanOf(item, 'value')?.designed)
    const index = tab ? control.triggers.indexOf(tab.path) : -1
    return String(Math.max(index, 0))
  }
  const index = control.items.findIndex((item) => {
    const value = booleanOf(item, 'value') ?? booleanOf(item, 'open')
    return value?.designed ?? false
  })
  if (index !== -1) return String(index)
  // A radio group always has one radio on; other groups may have none.
  return control.kind === 'radioGroup' ? '0' : ''
}

function initialTexts(control: ControlModel): Record<string, string> {
  const filled = booleanOf(control, 'filled')
  const placeholder = !!filled && !filled.designed
  return Object.fromEntries(
    Object.entries(control.texts).map(([valueId, text]) => [
      valueId,
      placeholder ? '' : text.designed
    ])
  )
}

/** A control as it starts: as its instance is drawn. */
function initialState(control: ControlModel): ControlState {
  return {
    kind: control.kind,
    booleans: Object.fromEntries(
      Object.entries(control.booleans).map(([valueId, model]) => [valueId, model.designed])
    ),
    choice: initialChoice(control),
    number: numberSettings(control.behaviour, 'value')?.default ?? 0,
    texts: initialTexts(control),
    hovered: false,
    pressed: false,
    focused: false
  }
}

/**
 * The island's controls as they start: each as its instance is drawn, or as `held` has it when it
 * was there already.
 */
export function createIslandState(
  controls: ReadonlyMap<string, ControlModel>,
  held?: ReadonlyMap<string, ControlState>
) {
  return reactive(
    new Map(
      [...controls.values()].map((control): [string, ControlState] => {
        const state = held?.get(control.path)
        return [control.path, state?.kind === control.kind ? state : initialState(control)]
      })
    )
  )
}

/** What `held` keeps of controls while none of them has the pointer or focus. */
export function atRest(held: ReadonlyMap<string, ControlState>): Map<string, ControlState> {
  return new Map(
    [...held].map(([path, state]) => [
      path,
      { ...state, hovered: false, pressed: false, focused: false }
    ])
  )
}

export type IslandState = ReturnType<typeof createIslandState>

/** Whether a control is disabled: its disabled value is on, or it is drawn disabled. */
export function isDisabled(control: ControlModel, state: ControlState | undefined): boolean {
  return !!state?.booleans.disabled || !!control.states?.designedDisabled
}

/** Whether a control is invalid: its invalid value is on, or it is drawn invalid. */
function isInvalid(control: ControlModel, state: ControlState): boolean {
  return !!state.booleans.invalid || !!control.states?.designedInvalid
}

/**
 * The state a control's states property shows: disabled, then invalid, which the pointer and
 * focus leave as it is, then the interactions. A disabled control the property draws no
 * disabled value for shows its invalid value, if any, or its rest value, never an interaction.
 * Focus the property draws shows over hover, as a focused field keeps its ring under the
 * pointer; a button only counts as focused from the keyboard, so a click does not leave it
 * showing focus.
 */
function interactionState(control: ControlModel, state: ControlState): InteractionState {
  const values = control.states?.values
  const disabled = isDisabled(control, state)
  if (disabled && values?.disabled !== undefined) return 'disabled'
  if (isInvalid(control, state) && values?.invalid !== undefined) return 'invalid'
  if (disabled) return 'rest'
  if (state.pressed) return 'pressed'
  if (state.focused && values?.focus !== undefined) return 'focus'
  if (state.hovered) return 'hover'
  if (state.focused) return 'focus'
  return 'rest'
}

/** The text field's Filled value follows whether it holds text. */
function filled(control: ControlModel, state: ControlState): ControlState['booleans'] {
  if (!TEXT_INPUTS.has(control.kind) || !booleanOf(control, 'filled')) return state.booleans
  return { ...state.booleans, filled: (state.texts.value ?? '') !== '' }
}

function instanceState(control: ControlModel, state: ControlState): InstanceState {
  const variants: Record<string, string> = {}
  const properties: Record<string, string> = {}
  for (const [valueId, on] of Object.entries(filled(control, state))) {
    const model = booleanOf(control, valueId)
    if (!model || on === undefined) continue
    if (model.definition.type === 'BOOLEAN') properties[model.definition.id] = String(on)
    else {
      const value = on ? model.on : model.off
      if (value) variants[model.definition.name] = value
    }
  }
  const prefer: Record<string, string> = {}
  if (control.states) {
    const value = control.states.values[interactionState(control, state)] ?? control.states.rest
    if (value) prefer[control.states.name] = value
  }
  return { variants, prefer, properties, reveal: control.reveal }
}

/** How an overlay is shown open, as it is drawn otherwise. */
export function openState(control: ControlModel): InstanceState {
  const state = initialState(control)
  return instanceState(control, { ...state, booleans: { ...state.booleans, open: true } })
}

/** How each instance of the island is shown, by layer path, for `resolvePlayState`. */
export function instanceStates(
  controls: ReadonlyMap<string, ControlModel>,
  state: IslandState
): Map<string, InstanceState> {
  const states = new Map<string, InstanceState>()
  for (const control of controls.values()) {
    const current = state.get(control.path)
    if (current) states.set(control.path, instanceState(control, current))
  }
  return states
}
