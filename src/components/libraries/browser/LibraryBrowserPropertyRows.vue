<script setup lang="ts">
import { useEditor } from '@open-pencil/vue'
import { useComponentProperties } from '@open-pencil/vue/controls/component-props'
import { useSlotProperties } from '@open-pencil/vue/controls/slots'

import ComponentPropertyControl from '@/components/component-props/ComponentPropertyControl.vue'
import ComponentPropertyRow from '@/components/component-props/ComponentPropertyRow.vue'
import SlotPropertyRow from '@/components/component-props/slot/SlotPropertyRow.vue'
import LibraryNodePreview from '@/components/libraries/LibraryNodePreview.vue'

/** The playground instance's property controls, editing the editor provided above. */
const { instanceId } = defineProps<{ instanceId: string }>()
const editor = useEditor()
const instance = () => editor.graph.getNode(instanceId)
const { controls, setValue, setTextValue, flush } = useComponentProperties(() => {
  const node = instance()
  return node ? [node] : []
})
const slotProperties = useSlotProperties(instance)
const slots = slotProperties.slots
/** Thumbnail edge in the Add instances list, matching the picker's 32px tile. */
const SLOT_THUMBNAIL_SIZE = 32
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
    <SlotPropertyRow
      v-for="slot in slots"
      :key="slot.id"
      :name="slot.name"
      :modified="slot.modified"
      :item-count="slot.itemCount"
      :limits="slot.limits"
      :options="slotProperties.options(slot.id)"
      :preferred-only="slot.preferredOnly"
      :can-select-layers="false"
      @add="slotProperties.add(slot.frameId, $event)"
      @reset="slotProperties.reset(slot.frameId)"
      @delete-contents="slotProperties.clear(slot.frameId)"
    >
      <template #thumbnail="{ id }">
        <LibraryNodePreview
          :graph="editor.graph"
          :node-id="id"
          alt=""
          :size="SLOT_THUMBNAIL_SIZE"
        />
      </template>
    </SlotPropertyRow>
  </div>
</template>
