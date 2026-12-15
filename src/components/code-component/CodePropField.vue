<script setup lang="ts">
import * as v from 'valibot'
import { ref, watch } from 'vue'

import type { CodePropControl } from '@open-pencil/scene-graph/code-components'

import NumberField from '@/components/inputs/NumberField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/**
 * One prop of a code component, edited as its kind: text and JSON commit on change or Enter, a
 * number as any number field does, a boolean toggles. JSON that does not parse is not committed.
 */
const { control } = defineProps<{ control: CodePropControl }>()
const emit = defineEmits<{ update: [value: unknown] }>()

const jsonSchema = v.pipe(v.string(), v.parseJson())

function text(value: unknown): string {
  if (control.kind === 'text') return typeof value === 'string' ? value : ''
  return value === undefined ? '' : JSON.stringify(value)
}

const draft = ref(text(control.value))
const invalid = ref(false)
// By its text: an array or object is read anew with every change to the scene.
watch(
  () => text(control.value),
  (next) => {
    draft.value = next
    invalid.value = false
  }
)

function commit() {
  if (draft.value === text(control.value)) return
  if (control.kind === 'text') {
    emit('update', draft.value)
    return
  }
  const parsed = v.safeParse(jsonSchema, draft.value)
  invalid.value = !parsed.success
  if (parsed.success) emit('update', parsed.output)
}
</script>

<template>
  <AppSwitch
    v-if="control.kind === 'toggle'"
    :label="control.name"
    :model-value="control.value === true"
    :data-property="`code-prop-${control.name}`"
    @update:model-value="emit('update', $event)"
  />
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
