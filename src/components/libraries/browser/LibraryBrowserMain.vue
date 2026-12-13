<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'

import type { VariantMatrix } from '@/app/libraries'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import LibraryBrowserStage from './LibraryBrowserStage.vue'
import type { LibraryBrowserStage as Stage, LibraryPlayground } from './useLibraryBrowser'

/** The stage with the selected component, or what stands in for it while there is none. */
defineProps<{
  playground: LibraryPlayground | null
  stage: Stage
  matrix: VariantMatrix | null
  variants: SceneNode[]
  color?: string
  emptyLabel: string
  busy: boolean
}>()
const emit = defineEmits<{ chooseVariant: [variant: SceneNode] }>()
</script>

<template>
  <main class="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <LibraryBrowserStage
      v-if="playground"
      :playground="playground"
      :stage="stage"
      :matrix="matrix"
      :variants="variants"
      :color="color"
      @choose-variant="emit('chooseVariant', $event)"
    />
    <AppPlaceholder v-else data-test-id="library-browser-empty" :label="emptyLabel" class="flex-1">
      <template #icon>
        <icon-lucide-loader-2 v-if="busy" class="size-5 animate-spin motion-reduce:animate-none" />
        <icon-lucide-component v-else class="size-5" />
      </template>
    </AppPlaceholder>
  </main>
</template>
