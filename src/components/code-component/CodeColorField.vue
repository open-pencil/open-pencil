<script setup lang="ts">
import { computed } from 'vue'

import type { CodePropControl } from '@open-pencil/scene-graph/code-components'
import { colorToHex8 } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { randomHex } from '@open-pencil/std/random'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import {
  colorPropVariables,
  shownColorProp,
  variableColorPropValue
} from '@/app/code/components/props/color'
import { useEditorStore } from '@/app/editor/active-store'
import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import { VariablePicker } from '@/components/ui/binding'

/**
 * The control of a prop that holds a colour: a colour field as a fill's is, with the variable
 * button at its end. A picked colour is given to the component as CSS with its opacity, a variable as its custom
 * property, and one visit to the picker is one undo step.
 */
const { control, nodeId, apply } = defineProps<{
  control: CodePropControl
  /** The layer the prop is of, whose variable modes say what colour a variable has. */
  nodeId: string
  apply: (value: unknown, coalesceKey?: string) => Promise<void>
}>()

const store = useEditorStore()
const variables = useMessages('variables/panel')

const shown = useSceneComputed(() => shownColorProp(store.graph, nodeId, control.value))
const items = useSceneComputed(() => colorPropVariables(store.graph, nodeId))
const label = computed(() => control.label ?? control.name)
/** The undo step a visit to the picker joins; a hex typed in the field is a step of its own. */
let pickingKey: string | undefined

function setPicking(open: boolean) {
  pickingKey = open ? `code-prop:${randomHex(8)}` : undefined
}

function pick(color: Color) {
  void apply(colorToHex8(color), pickingKey)
}

function bind(variableId: string) {
  const value = variableColorPropValue(store.graph, nodeId, variableId)
  if (value !== undefined) void apply(value)
}
</script>

<template>
  <ColorInput
    :color="shown.color"
    editable
    :unset="control.value === undefined"
    :aria-label="label"
    :data-property="`code-prop-${control.name}`"
    @update="pick"
    @open-change="setPicking"
  >
    <template #binding>
      <VariablePicker
        :items="items"
        :selected="shown.variableId"
        :state="shown.variableId ? 'bound' : 'unbound'"
        :trigger-label="`${label}: ${variables.useVariable}`"
        :search-placeholder="variables.searchVariables"
        :empty-label="variables.noMatchingVariables"
        :detach-label="variables.detachVariable"
        @select="bind"
        @detach="void apply(colorToHex8(shown.color))"
      />
    </template>
  </ColorInput>
</template>
