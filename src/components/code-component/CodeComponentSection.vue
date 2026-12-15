<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  codePropControls,
  codeSlotBoxes,
  DEFAULT_CODE_SLOT,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import { addCodeSlotFrame, setCodeInstanceProp } from '@/app/code/components/instances'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import CodePropField from './CodePropField.vue'

/**
 * A selected code component's props, each edited by the type the component declares; a change
 * renders the component again and replaces its layers.
 */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')

/** The layer is changed in place, so each reading follows the scene's version, not the layer. */
function readNode() {
  void store.state.sceneVersion
  return store.graph.getNode(nodeId)
}
const component = computed(() => {
  const node = readNode()
  return node ? readCodeComponent(node) : null
})
const controls = computed(() => {
  const node = readNode()
  return node ? codePropControls(node) : []
})

/** The layers that are the component's slot content, each with the slot it goes to. */
const slotLayers = computed(() => {
  readNode()
  return codeSlotBoxes(store.graph, nodeId).map((box) => ({
    ...box,
    name: store.graph.getNode(box.id)?.name ?? ''
  }))
})

/** The slot a new frame goes to; the default one while this is empty. */
const slotName = ref('')

function addSlotFrame() {
  addCodeSlotFrame(store, nodeId, slotName.value.trim() || DEFAULT_CODE_SLOT)
  slotName.value = ''
}

/** Renders with the prop set, or without it for `undefined`; a component that fails says why. */
async function setProp(name: string, value: unknown) {
  try {
    await setCodeInstanceProp(store, nodeId, name, value)
  } catch (error) {
    toast.error(errorMessage(error))
  }
}
</script>

<template>
  <PanelSection v-if="component" :label="panels.codeComponent" data-test-id="code-component">
    <div class="flex flex-col gap-1.5">
      <span class="truncate text-xs text-muted" data-test-id="code-component-file">
        {{ component.filename }}
      </span>
      <p v-if="controls.length === 0" class="text-xs text-muted">
        {{ panels.codeComponentNoProps }}
      </p>
      <PanelFieldGroup v-for="control in controls" :key="control.name" :label="control.name">
        <div class="flex min-w-0 items-center gap-1">
          <div class="min-w-0 flex-1">
            <CodePropField :control="control" @update="void setProp(control.name, $event)" />
          </div>
          <IconButton
            v-if="control.set && !control.required"
            :label="panels.codeComponentResetProp"
            :data-test-id="`code-prop-reset-${control.name}`"
            @click="void setProp(control.name, undefined)"
          >
            <icon-lucide-rotate-ccw class="size-3" />
          </IconButton>
        </div>
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.codeComponentSlots">
        <PanelItemRow
          v-for="layer in slotLayers"
          :key="layer.id"
          data-test-id="code-slot-layer"
          @click="store.select([layer.id])"
        >
          <icon-lucide-frame class="size-3.5 shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-xs">{{ layer.name }}</span>
          <span class="shrink-0 text-2xs text-muted">{{ layer.slot }}</span>
        </PanelItemRow>
        <div class="flex min-w-0 items-center gap-1">
          <AppInput
            v-model="slotName"
            class="min-w-0 flex-1"
            size="sm"
            tone="panel"
            :aria-label="panels.codeComponentSlotName"
            :placeholder="DEFAULT_CODE_SLOT"
            data-test-id="code-slot-name"
            @enter="addSlotFrame"
          />
          <IconButton
            :label="panels.codeComponentAddSlotFrame"
            data-test-id="code-slot-add"
            @click="addSlotFrame"
          >
            <icon-lucide-plus class="size-3.5" />
          </IconButton>
        </div>
      </PanelFieldGroup>
    </div>
  </PanelSection>
</template>
