<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import { fileComponents } from '@/app/libraries/browser/tree'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

const emit = defineEmits<{ openBrowser: [] }>()

const editor = useEditorStore()
const componentCount = useSceneComputed(() => {
  void editor.state.sceneVersion
  return fileComponents(editor.graph).length
})
const hasComponents = computed(() => componentCount.value > 0)
const messages = useMessages('panels/libraries/browser')
</script>

<template>
  <PanelSection :label="messages.title" :empty="!hasComponents" data-test-id="components-section">
    <template #actions>
      <IconButton
        :label="messages.openBrowser"
        data-test-id="components-section-open"
        @click="emit('openBrowser')"
      >
        <icon-lucide-square-arrow-out-up-right class="size-3.5" />
      </IconButton>
    </template>
    <div class="mt-1 text-2xs text-muted">
      {{ hasComponents ? messages.componentCount(componentCount) : messages.noComponents }}
    </div>
  </PanelSection>
</template>
