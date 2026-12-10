<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'
import { focusStyles } from '@open-pencil/theme'

import type { VariantMatrix } from '@/app/libraries'
import LibraryNodePreview from '@/components/libraries/LibraryNodePreview.vue'
import { ASSET_GRID_THUMBNAIL_SIZE } from '@/constants'

import type { LibraryBrowserStage, LibraryPlayground } from './useLibraryBrowser'

/** Pixel density the playground draws at, so it stays sharp on high-density screens. */
const PLAYGROUND_SCALE = 2

/** The selected component as it is now, or all its variants laid out by their properties. */
const { playground, stage, matrix } = defineProps<{
  playground: LibraryPlayground
  stage: LibraryBrowserStage
  matrix: VariantMatrix | null
}>()
const emit = defineEmits<{ chooseVariant: [variant: SceneNode] }>()

function isCurrent(variant: SceneNode) {
  void playground.editor.state.sceneVersion
  return playground.preview.graph.getNode(playground.preview.instanceId)?.componentId === variant.id
}
</script>

<template>
  <div
    v-if="stage === 'playground' || !matrix"
    data-test-id="library-browser-playground"
    class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-10"
  >
    <LibraryNodePreview
      :graph="playground.preview.graph"
      :node-id="playground.preview.instanceId"
      :alt="playground.root.name"
      :scale="PLAYGROUND_SCALE"
      :version="playground.editor.state.sceneVersion"
    />
  </div>
  <div v-else data-test-id="library-browser-variants" class="min-h-0 flex-1 overflow-auto p-6">
    <div
      class="grid w-max items-center gap-2"
      :style="{ gridTemplateColumns: `auto repeat(${matrix.columns.length}, auto)` }"
    >
      <span class="text-2xs font-semibold text-muted">{{ matrix.rowLabel }}</span>
      <span
        v-for="column in matrix.columns"
        :key="column"
        class="text-center text-2xs font-semibold text-muted"
      >
        {{ column }}
      </span>
      <template v-for="row in matrix.rows" :key="row.label">
        <span class="pe-2 text-xs text-surface">{{ row.label }}</span>
        <template v-for="(cell, index) in row.cells" :key="index">
          <button
            v-if="cell"
            type="button"
            data-test-id="library-browser-variant"
            :data-active="isCurrent(cell) || undefined"
            :aria-label="`${row.label} ${matrix.columns[index]}`.trim()"
            :class="[
              'flex size-28 cursor-pointer items-center justify-center rounded p-1.5 hover:bg-hover data-[active]:bg-hover',
              focusStyles.ring
            ]"
            @click="emit('chooseVariant', cell)"
          >
            <LibraryNodePreview
              :graph="playground.preview.graph"
              :node-id="cell.id"
              :alt="cell.name"
              :size="ASSET_GRID_THUMBNAIL_SIZE"
            />
          </button>
          <span v-else />
        </template>
      </template>
    </div>
  </div>
</template>
