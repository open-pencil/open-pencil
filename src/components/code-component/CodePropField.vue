<script setup lang="ts">
import * as v from 'valibot'
import { ref, watch } from 'vue'

import type { CodePropControl } from '@open-pencil/scene-graph/code-components'
import { randomHex } from '@open-pencil/std/random'

import NumberField from '@/components/inputs/NumberField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/**
 * The value control of one prop of a code component, in the right column of its row, as an
 * instance property's is: text follows what is typed, one undo step for each visit to the field,
 * JSON commits on change or Enter, a number as any number field does, a boolean toggles. JSON
 * that does not parse is not committed, and JSON cleared takes the prop off, which leaves the
 * component its default.
 */
const { control } = defineProps<{ control: CodePropControl }>()
const emit = defineEmits<{ update: [value: unknown, coalesceKey?: string] }>()

const jsonSchema = v.pipe(v.string(), v.parseJson())

function text(value: unknown): string {
  if (control.kind === 'text') return typeof value === 'string' ? value : ''
  return value === undefined ? '' : JSON.stringify(value)
}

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
  emit('update', next, typingKey)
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
  submitted = draft.value
  emit('update', cleared ? undefined : parsed.output)
}
</script>

<template>
  <div v-if="control.kind === 'toggle'" class="flex">
    <AppSwitch
      :label="control.name"
      :model-value="control.value === true"
      :data-property="`code-prop-${control.name}`"
      @update:model-value="emit('update', $event)"
    />
  </div>
  <NumberField
    v-else-if="control.kind === 'number'"
    :model-value="typeof control.value === 'number' ? control.value : 0"
    :aria-label="control.name"
    :data-property="`code-prop-${control.name}`"
    @commit="emit('update', $event)"
  />
  <AppInput
    v-else
    v-model="draft"
    :aria-label="control.name"
    size="sm"
    tone="panel"
    :state="invalid ? 'invalid' : 'idle'"
    :ui="control.kind === 'json' ? { input: 'font-mono' } : undefined"
    :data-property="`code-prop-${control.name}`"
    @change="commit"
    @enter="commit"
  />
</template>
