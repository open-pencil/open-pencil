<script setup lang="ts">
import * as v from 'valibot'
import { computed, ref, watch } from 'vue'

import type { CodePropControl } from '@open-pencil/scene-graph/code-components'
import { randomHex } from '@open-pencil/std/random'

import NumberField from '@/components/inputs/NumberField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import CodeColorField from './CodeColorField.vue'

/**
 * The value control of one prop of a code component, in the right column of its row, as an
 * instance property's is: one whose type names its values picks among them, text follows what is
 * typed, one undo step for each visit to the field, JSON commits on change or Enter, a number as
 * any number field does, a boolean toggles. JSON that does not parse is not committed, and JSON
 * cleared takes the prop off, which leaves the component its default.
 */
const { control, nodeId, apply } = defineProps<{
  control: CodePropControl
  /** The layer the prop is of. */
  nodeId: string
  /** Sets the prop and draws the component with it; it settles once that is done or has failed. */
  apply: (value: unknown, coalesceKey?: string) => Promise<void>
}>()

const jsonSchema = v.pipe(v.string(), v.parseJson())

/** The values a select picks from, each by its place among them: they may be of several types. */
const choices = computed(() =>
  (control.options ?? []).map((option, index) => {
    const written = String(option)
    const labels = control.optionLabels
    // An option may be named as something every object has, such as `toString`.
    const named = labels && Object.hasOwn(labels, written)
    return { value: index, label: named ? labels[written] : written }
  })
)
/** The place of the prop's value among its options; none for a value that is not one of them. */
const chosen = computed(() => {
  const options: readonly unknown[] = control.options ?? []
  return options.indexOf(control.value)
})

function text(value: unknown): string {
  if (control.kind === 'text') return typeof value === 'string' ? value : ''
  return value === undefined ? '' : JSON.stringify(value)
}

/** What the control is called where it has no visible name of its own. */
const label = computed(() => control.label ?? control.name)

const draft = ref(text(control.value))
const invalid = ref(false)
/** What was typed and is not drawn yet, oldest first. */
let typed: string[] = []
/** The JSON committed and not drawn yet, which Enter and then leaving the field commit once. */
let submitted: string | undefined
/** The undo step this visit's typing joins. */
let typingKey = `code-prop:${randomHex(8)}`
// By its text: an array or object is read anew with every change to the scene.
watch(
  () => text(control.value),
  (next) => {
    // A render of what was typed comes back after more was typed, which stays in the field.
    // The newest of what was typed renders, so what was typed before it never will.
    const drawn = typed.lastIndexOf(next)
    typed = drawn === -1 ? [] : typed.slice(drawn + 1)
    submitted = undefined
    if (drawn !== -1) return
    draft.value = next
    invalid.value = false
  }
)
watch(draft, (next) => {
  if (control.kind !== 'text' || next === (typed.at(-1) ?? text(control.value))) return
  typed.push(next)
  void apply(next, typingKey)
})

/** Leaving the field, or Enter, ends the step its typing made. */
function endTyping() {
  typingKey = `code-prop:${randomHex(8)}`
}

function commit() {
  if (control.kind === 'text') {
    endTyping()
    return
  }
  if (draft.value === text(control.value)) {
    invalid.value = false
    return
  }
  if (draft.value === submitted) return
  const cleared = draft.value.trim() === ''
  const parsed = v.safeParse(jsonSchema, draft.value)
  invalid.value = !cleared && !parsed.success
  if (!cleared && !parsed.success) return
  const sent = draft.value
  submitted = sent
  // One that failed left the prop as it was, so the same JSON may be committed again.
  void apply(cleared ? undefined : parsed.output).finally(() => {
    if (submitted === sent) submitted = undefined
  })
}
</script>

<template>
  <div v-if="control.kind === 'toggle'" class="flex">
    <AppSwitch
      :label="label"
      :model-value="control.value === true"
      :data-property="`code-prop-${control.name}`"
      @update:model-value="void apply($event)"
    />
  </div>
  <AppSelect
    v-else-if="control.kind === 'select'"
    :label="label"
    :model-value="chosen"
    :options="choices"
    :placeholder="control.value === undefined ? '' : JSON.stringify(control.value)"
    :data-property="`code-prop-${control.name}`"
    @update:model-value="void apply(control.options?.[$event])"
  />
  <CodeColorField
    v-else-if="control.kind === 'color'"
    :control="control"
    :node-id="nodeId"
    :apply="apply"
  />
  <NumberField
    v-else-if="control.kind === 'number'"
    :model-value="typeof control.value === 'number' ? control.value : 0"
    :min="control.min"
    :max="control.max"
    :step="control.step"
    :suffix="control.unit"
    :aria-label="label"
    :data-property="`code-prop-${control.name}`"
    @commit="void apply($event)"
  />
  <AppInput
    v-else
    v-model="draft"
    :aria-label="label"
    size="sm"
    tone="panel"
    :placeholder="control.placeholder"
    :state="invalid ? 'invalid' : 'idle'"
    :ui="control.kind === 'json' ? { input: 'font-mono' } : undefined"
    :data-property="`code-prop-${control.name}`"
    @change="commit"
    @enter="commit"
  />
</template>
