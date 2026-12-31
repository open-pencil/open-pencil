<script setup lang="ts">
import { computed } from 'vue'

import {
  codePropControls,
  codeSlotRows,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import {
  addCodeSlotFrame,
  clearCodeSlot,
  resetCodeInstanceProps,
  setCodeInstanceProp
} from '@/app/code/components/instances/edit'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import ComponentPropertyRow from '@/components/component-props/ComponentPropertyRow.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import CodePropField from './CodePropField.vue'
import CodeSlotRow from './CodeSlotRow.vue'

/**
 * A selected code component's props and slots, laid out as an instance's component properties
 * are: each prop edited by the type the component declares, each slot with the layers that are
 * its content. A change renders the component again and replaces its layers.
 */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')
const code = useMessages('code')
const componentSectionUI = { title: 'text-component' }

/** The layer's component, props and slots, read again as the scene changes: it changes in place. */
const component = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return node ? readCodeComponent(node) : null
})
const controls = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return node ? codePropControls(node) : []
})
const slots = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return node ? codeSlotRows(store.graph, node) : []
})
/** Whether some prop is set that the component would render without. */
const resettable = computed(() =>
  controls.value.some((control) => control.set && !control.required)
)

/** Runs a change that renders the component again; one that fails says why. */
async function rendering(change: Promise<void>) {
  try {
    await change
  } catch (error) {
    toast.error(errorMessage(error))
  }
}
</script>

<template>
  <PanelSection
    v-if="component && (controls.length > 0 || slots.length > 0)"
    :label="panels.componentProperties"
    :ui="componentSectionUI"
    data-test-id="code-component"
  >
    <template v-if="resettable" #actions>
      <IconButton
        :label="code.componentResetProps"
        data-test-id="code-props-reset"
        @click="void rendering(resetCodeInstanceProps(store, nodeId))"
      >
        <icon-lucide-rotate-ccw class="size-3.5" />
      </IconButton>
    </template>
    <div class="flex flex-col gap-1">
      <ComponentPropertyRow
        v-for="control in controls"
        :key="control.name"
        :name="control.label ?? control.name"
        :description="control.description"
      >
        <CodePropField
          :control="control"
          :node-id="nodeId"
          :apply="
            (value, coalesceKey) =>
              rendering(setCodeInstanceProp(store, nodeId, control.name, value, coalesceKey))
          "
        />
      </ComponentPropertyRow>
      <CodeSlotRow
        v-for="slot in slots"
        :key="slot.slot"
        :name="slot.slot"
        :item-count="slot.layerIds.length"
        @add="addCodeSlotFrame(store, nodeId, slot.slot)"
        @select-layers="store.select(slot.layerIds)"
        @delete-contents="clearCodeSlot(store, nodeId, slot.slot)"
      />
    </div>
  </PanelSection>
</template>
