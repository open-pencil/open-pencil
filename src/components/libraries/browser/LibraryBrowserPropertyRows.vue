<script setup lang="ts">
import { useEditor } from '@open-pencil/vue'
import { useComponentProperties } from '@open-pencil/vue/controls/component-props'

import ComponentPropertyControl from '@/components/component-props/ComponentPropertyControl.vue'
import ComponentPropertyRow from '@/components/component-props/ComponentPropertyRow.vue'

/** The playground instance's property controls, editing the editor provided above. */
const { instanceId } = defineProps<{ instanceId: string }>()
const editor = useEditor()
const { controls, setValue, setTextValue, flush } = useComponentProperties(() => {
  const instance = editor.graph.getNode(instanceId)
  return instance ? [instance] : []
})
</script>

<template>
  <div class="flex flex-col gap-1" data-test-id="library-browser-properties">
    <ComponentPropertyRow v-for="control in controls" :key="control.id" :name="control.name">
      <ComponentPropertyControl
        :control="control"
        @set="setValue"
        @text="setTextValue"
        @flush="flush"
      />
    </ComponentPropertyRow>
  </div>
</template>
