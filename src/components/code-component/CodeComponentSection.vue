<script setup lang="ts">
import { computed } from 'vue'

import { codePropControls, readCodeComponent } from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import { setCodeInstanceProp } from '@/app/code/components/instances'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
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
    </div>
  </PanelSection>
</template>
