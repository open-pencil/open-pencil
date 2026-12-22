<script setup lang="ts">
import { matchesKeyboardEvent } from '@tanstack/hotkeys'
import { useEventListener, watchImmediate } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'

import {
  clampNumberValue,
  evaluateNumberExpression,
  normalizeNumberValue,
  stepNumberValue
} from '#vue/controls/number-expression'
import type { NumberExpressionError } from '#vue/controls/number-expression'
import { useOverlayOpen } from '#vue/lifecycle/overlays'
import { useRetainedActivity } from '#vue/lifecycle/retention/context'
import { useOptionalBindableValue } from '#vue/primitives/BindableValue/context'
import { provideNumberField } from '#vue/primitives/NumberField/context'
import type {
  NumberFieldActions,
  NumberFieldEditPolicy,
  NumberFieldMutationSource,
  NumberFieldRootAttrs,
  NumberFieldRootEmits,
  NumberFieldRootProps,
  NumberFieldRootSlots,
  NumberFieldSlotProps,
  NumberFieldState,
  NumberFieldStateAttrs
} from '#vue/primitives/NumberField/types'
import { inputValue } from '#vue/shared/dom-events'

const {
  modelValue,
  min = -Infinity,
  max = Infinity,
  step = 1,
  sensitivity = 1,
  inheritBinding = true,
  placeholder = 'Mixed',
  ariaLabel,
  disabled: disabledProp = false,
  bound: boundProp = false,
  editPolicy = 'editable',
  units = [],
  round
} = defineProps<NumberFieldRootProps>()
const emit = defineEmits<NumberFieldRootEmits>()
defineSlots<NumberFieldRootSlots>()

const retainedActivity = useRetainedActivity()
const enclosingBinding = useOptionalBindableValue<number>()
const binding = inheritBinding ? enclosingBinding : undefined
const editing = ref(false)
const scrubbing = ref(false)
/** The Escape that cancelled a drag is still down, and its key repeats are not the canvas's. */
const escapeHeld = ref(false)
// The canvas captures Escape on the window before a drag can install its listener.
useOverlayOpen(() => scrubbing.value || escapeHeld.value)
const draftValue = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const invalidReason = ref<NumberExpressionError | null>(null)
const workingValue = ref(0)

const isMixed = computed(() => binding?.state.value === 'mixed' || typeof modelValue === 'symbol')
const numericValue = computed(() => {
  const resolved = binding?.resolvedValue.value
  if (binding?.state.value === 'bound' && typeof resolved === 'number') {
    return round ? round(resolved) : resolved
  }
  return typeof modelValue === 'number' ? modelValue : 0
})
const displayValue = computed(() => {
  if (binding?.state.value === 'unresolved') return '—'
  return isMixed.value ? '' : String(normalizeNumberValue(numericValue.value))
})
const disabled = computed(() => disabledProp)
const bound = computed(() =>
  binding ? binding.state.value === 'bound' || binding.state.value === 'unresolved' : boundProp
)
const effectiveEditPolicy = computed<NumberFieldEditPolicy>(() => {
  if (!binding) return editPolicy
  if (binding.policy.value === 'readonly-when-bound') return 'readonly'
  if (binding.policy.value === 'detach-on-edit') return 'detach-on-edit'
  return 'editable'
})
const minValue = computed(() => min)
const maxValue = computed(() => max)
const stepValue = computed(() => (Number.isFinite(step) && step > 0 ? step : 1))
const ariaLabelValue = computed(() => ariaLabel)

let interactionStartValue = 0
let interactionStartedMixed = false
let mutationRequested = false
let stopMove: (() => void) | undefined
let stopUp: (() => void) | undefined
let stopCancel: (() => void) | undefined
let stopLost: (() => void) | undefined
let stopEscape: (() => void) | undefined
let stopEscapeHold: (() => void) | undefined
let scrubTarget: Element | undefined
let scrubPointerId: number | undefined

function canMutate(): boolean {
  if (binding?.state.value === 'unresolved') return false
  return !disabled.value && !(bound.value && effectiveEditPolicy.value === 'readonly')
}

function requestMutation(source: NumberFieldMutationSource): boolean {
  if (mutationRequested) return true
  if (!canMutate()) return false
  if (binding && !binding.actions.beginMutation(source)) return false
  if (!binding && bound.value && effectiveEditPolicy.value === 'detach-on-edit') {
    emit('detach-request', source)
  }
  mutationRequested = true
  return true
}

function beginInteraction() {
  interactionStartValue = numericValue.value
  interactionStartedMixed = isMixed.value
  workingValue.value = numericValue.value
  mutationRequested = false
  invalidReason.value = null
}

/** Shows `value` live, in the unit typed after it when there is one. */
function updateValue(value: number, unit?: string) {
  const normalized = normalizeNumberValue(clampNumberValue(value, min, max))
  workingValue.value = normalized
  if (binding?.actions.applyValue(normalized)) return
  if (modelValue !== normalized || unit) emit('update:modelValue', normalized, unit)
}

function restoreInteractionValue() {
  if (!mutationRequested) return
  if (workingValue.value !== interactionStartValue || interactionStartedMixed !== isMixed.value) {
    workingValue.value = interactionStartValue
    if (!binding?.actions.applyValue(interactionStartValue)) {
      emit('update:modelValue', interactionStartValue)
    }
  }
}

function finishCommit(value: number, unit?: string) {
  // A field left as it began sends nothing: a bound field begins from the variable's value, which
  // can differ from the value it was given (a scaled binding, a fractional size shown rounded).
  const untouched =
    !mutationRequested && !interactionStartedMixed && !unit && value === interactionStartValue
  if (!untouched) updateValue(value, unit)
  editing.value = false
  if (
    mutationRequested ||
    workingValue.value !== interactionStartValue ||
    interactionStartedMixed
  ) {
    emit('commit', workingValue.value, interactionStartValue, unit)
  }
  binding?.actions.commitMutation()
}

function startEdit() {
  if (editing.value || !canMutate()) return
  beginInteraction()
  draftValue.value = interactionStartedMixed ? '' : String(interactionStartValue)
  editing.value = true
  void nextTick(() => {
    inputRef.value?.focus()
    inputRef.value?.select()
  })
}

function setDraft(value: string) {
  if (value !== draftValue.value && !requestMutation('edit')) return
  draftValue.value = value
  const absoluteNumber = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(value)
  const number = Number(value)
  if (absoluteNumber && Number.isFinite(number)) updateValue(number)
}

function onInput(event: Event) {
  setDraft(inputValue(event))
}

/** The typed expression without a unit from `units` it ends with, and that unit. */
function splitUnit(expression: string): { value: string; unit?: string } {
  const source = expression.trim()
  const unit = [...units]
    .sort((a, b) => b.length - a.length)
    .find((candidate) => source.toLowerCase().endsWith(candidate.toLowerCase()))
  return unit ? { value: source.slice(0, -unit.length), unit } : { value: source }
}

function commitEdit() {
  if (!editing.value) return
  const expression = draftValue.value
  const { value, unit } = splitUnit(expression)
  const result = evaluateNumberExpression(value, {
    current: interactionStartValue,
    max,
    mixed: interactionStartedMixed
  })
  if (!result.ok) {
    invalidReason.value = result.error
    restoreInteractionValue()
    editing.value = false
    binding?.actions.cancelMutation()
    emit('cancel')
    emit('invalid', expression, result.error)
    return
  }
  finishCommit(result.value, unit)
}

function cancelEdit() {
  if (!editing.value) return
  restoreInteractionValue()
  invalidReason.value = null
  editing.value = false
  binding?.actions.cancelMutation()
  emit('cancel')
}

function stopScrubListeners() {
  stopMove?.()
  stopUp?.()
  stopCancel?.()
  stopLost?.()
  stopEscape?.()
  stopMove = undefined
  stopUp = undefined
  stopCancel = undefined
  stopLost = undefined
  stopEscape = undefined
  if (scrubTarget && scrubPointerId != null && scrubTarget.hasPointerCapture(scrubPointerId)) {
    scrubTarget.releasePointerCapture(scrubPointerId)
  }
  scrubTarget = undefined
  scrubPointerId = undefined
  if (typeof document !== 'undefined') document.body.style.cursor = ''
}

function releaseEscape() {
  stopEscapeHold?.()
  stopEscapeHold = undefined
  escapeHeld.value = false
}

/** Keeps the key repeats of the Escape that cancelled a drag from closing or deselecting anything. */
function holdEscape() {
  releaseEscape()
  escapeHeld.value = true
  const stops = [
    useEventListener(
      'keydown',
      (key: KeyboardEvent) => {
        if (key.code !== 'Escape' || !key.repeat) return
        key.preventDefault()
        key.stopPropagation()
      },
      { capture: true }
    ),
    useEventListener(
      'keyup',
      (key: KeyboardEvent) => {
        if (key.code === 'Escape') releaseEscape()
      },
      { capture: true }
    ),
    useEventListener('blur', releaseEscape)
  ]
  stopEscapeHold = () => {
    for (const stop of stops) stop()
  }
}

function startScrub(event: PointerEvent) {
  // One pointer scrubs at a time; another's press leaves it alone.
  if (scrubPointerId != null || !canMutate()) return
  event.preventDefault()
  beginInteraction()

  const startX = event.clientX
  let lastX = startX
  const startValue = numericValue.value
  let accumulated = startValue
  let hasMoved = false
  const target = event.currentTarget instanceof Element ? event.currentTarget : undefined
  scrubTarget = target
  scrubPointerId = event.pointerId
  target?.setPointerCapture(event.pointerId)
  const listenerTarget = target ?? document

  stopMove = useEventListener(listenerTarget, 'pointermove', (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== event.pointerId) return
    const dx = moveEvent.clientX - lastX
    lastX = moveEvent.clientX
    if (!hasMoved && Math.abs(moveEvent.clientX - startX) > 2) {
      if (!requestMutation('scrub')) return
      hasMoved = true
      scrubbing.value = true
      document.body.style.cursor = 'ew-resize'
    }
    if (!hasMoved) return
    accumulated += dx * stepValue.value * sensitivity
    // Pointer movement is fractional on high-density screens; the value moves in whole steps.
    const steps = Math.round((accumulated - startValue) / stepValue.value)
    updateValue(startValue + steps * stepValue.value)
  })

  const finish = (cancelled: boolean) => {
    stopScrubListeners()
    scrubbing.value = false
    if (cancelled) {
      restoreInteractionValue()
      binding?.actions.cancelMutation()
      emit('cancel')
      return
    }
    if (!hasMoved) {
      startEdit()
      return
    }
    emit('commit', workingValue.value, interactionStartValue)
    binding?.actions.commitMutation()
  }

  stopUp = useEventListener(listenerTarget, 'pointerup', (upEvent: PointerEvent) => {
    if (upEvent.pointerId === event.pointerId) finish(false)
  })
  stopCancel = useEventListener(listenerTarget, 'pointercancel', (cancelEvent: PointerEvent) => {
    if (cancelEvent.pointerId === event.pointerId) finish(true)
  })
  // The pointer has capture but the input need not have focus.
  stopEscape = useEventListener(
    'keydown',
    (key: KeyboardEvent) => {
      if (!hasMoved || !matchesKeyboardEvent(key, 'Escape')) return
      key.preventDefault()
      key.stopPropagation()
      holdEscape()
      finish(true)
    },
    { capture: true }
  )
  // Taken away before the release, as Escape in a picker does, the scrub puts its value back:
  // the release may land elsewhere and never reach the field. The document hears it too when
  // the field was removed meanwhile.
  stopLost = useEventListener(document, 'lostpointercapture', (lostEvent: PointerEvent) => {
    if (lostEvent.pointerId === event.pointerId) finish(true)
  })
}

function stepValueFromKeyboard(event: KeyboardEvent) {
  if (event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return false
  if (!editing.value) beginInteraction()
  if (!requestMutation('step')) return true
  event.preventDefault()

  // A unit typed after the value stays on it, for the commit to report.
  const draft = editing.value ? splitUnit(draftValue.value) : undefined
  const draftResult = draft
    ? evaluateNumberExpression(draft.value, {
        current: interactionStartValue,
        max,
        mixed: interactionStartedMixed
      })
    : undefined
  const base = draftResult?.ok ? draftResult.value : workingValue.value
  const next = stepNumberValue(
    base,
    event.code === 'ArrowUp' ? 1 : -1,
    stepValue.value,
    event,
    min,
    max
  )
  updateValue(next, draft?.unit)
  draftValue.value = `${next}${draft?.unit ?? ''}`

  if (!editing.value) {
    emit('commit', next, interactionStartValue)
    binding?.actions.commitMutation()
  }
  return true
}

function onKeydown(event: KeyboardEvent) {
  if (stepValueFromKeyboard(event)) return
  if (event.code === 'Enter') {
    event.preventDefault()
    commitEdit()
  } else if (event.code === 'Escape') {
    event.preventDefault()
    cancelEdit()
  }
}

const state = computed<NumberFieldState>(() => ({
  editing: editing.value,
  scrubbing: scrubbing.value,
  mixed: isMixed.value,
  disabled: disabled.value,
  bound: bound.value
}))

const stateAttrs = computed<NumberFieldStateAttrs>(() => ({
  'data-editing': editing.value ? '' : undefined,
  'data-scrubbing': scrubbing.value ? '' : undefined,
  'data-mixed': isMixed.value ? '' : undefined,
  'data-disabled': disabled.value ? '' : undefined,
  'data-bound': bound.value ? '' : undefined
}))

const rootTabindex = computed<0 | -1 | undefined>(() => {
  if (editing.value) return undefined
  return disabled.value ? -1 : 0
})

const rootAttrs = computed<NumberFieldRootAttrs>(() => ({
  ...stateAttrs.value,
  role: editing.value ? undefined : 'spinbutton',
  tabindex: rootTabindex.value,
  'aria-valuenow':
    editing.value || isMixed.value || binding?.state.value === 'unresolved'
      ? undefined
      : numericValue.value,
  'aria-readonly': binding?.state.value === 'unresolved' ? true : undefined,
  'aria-valuemin': !editing.value && Number.isFinite(min) ? min : undefined,
  'aria-valuemax': !editing.value && Number.isFinite(max) ? max : undefined,
  'aria-disabled': !editing.value && disabled.value ? 'true' : undefined,
  'aria-label': editing.value ? undefined : ariaLabel,
  onFocus: startEdit,
  onKeydown
}))

const actions: NumberFieldActions = {
  startScrub,
  startEdit,
  cancelEdit,
  commitEdit,
  setDraft,
  input: onInput,
  keydown: onKeydown
}

const slotProps = computed<NumberFieldSlotProps>(() => ({
  modelValue,
  displayValue: displayValue.value,
  draftValue: draftValue.value,
  isMixed: isMixed.value,
  placeholder,
  ...state.value,
  state: state.value,
  attrs: rootAttrs.value,
  actions
}))

provideNumberField({
  modelValue: computed(() => modelValue),
  numericValue,
  displayValue,
  draftValue,
  isMixed,
  editing,
  scrubbing,
  disabled,
  bound,
  min: minValue,
  max: maxValue,
  step: stepValue,
  ariaLabel: ariaLabelValue,
  inputRef,
  state,
  stateAttrs,
  rootAttrs,
  slotProps,
  actions,
  invalidReason
})

watch(editing, (value) => emit('editing-change', value))
watch(
  () => modelValue,
  (value) => {
    if (!editing.value && !scrubbing.value && typeof value === 'number') workingValue.value = value
  },
  { immediate: true }
)

function cancelDetachedInteraction() {
  stopScrubListeners()
  releaseEscape()
  if (editing.value || scrubbing.value) {
    restoreInteractionValue()
    editing.value = false
    scrubbing.value = false
    binding?.actions.cancelMutation()
    emit('cancel')
  }
}

// Cancel before KeepAlive moves a focused input: detachment can synchronously
// fire blur, which must not commit the draft before onDeactivated runs.
watchImmediate(
  () => retainedActivity?.value ?? true,
  (active) => {
    if (!active) cancelDetachedInteraction()
  },
  { flush: 'sync' }
)
onBeforeUnmount(cancelDetachedInteraction)
onDeactivated(cancelDetachedInteraction)
</script>

<template>
  <slot v-bind="slotProps" />
</template>
