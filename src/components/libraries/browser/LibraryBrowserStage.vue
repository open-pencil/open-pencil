<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'
import { focusStyles } from '@open-pencil/theme'

import type { VariantMatrix } from '@/app/libraries'
import LibraryNodePreview from '@/components/libraries/LibraryNodePreview.vue'
import { ASSET_GRID_THUMBNAIL_SIZE } from '@/constants'

import type { LibraryBrowserStage, LibraryPlayground } from './useLibraryBrowser'

/** The playground shows a component twice its size, drawn sharp for high-density screens. */
const PLAYGROUND_ZOOM = 2
const PLAYGROUND_SCALE = 4

/** The selected component as it is now, or all its variants laid out by their properties. */
/** `color` is the page the component was designed on, which it is drawn over. */
const { playground, stage, matrix, variants, color } = defineProps<{
  playground: LibraryPlayground
  stage: LibraryBrowserStage
  matrix: VariantMatrix | null
  variants: SceneNode[]
  color?: string
}>()
const emit = defineEmits<{ chooseVariant: [variant: SceneNode] }>()

/** A variant's tile, on the page colour, outlined while the playground shows it. */
const cellClass = [
  'flex size-28 cursor-pointer items-center justify-center rounded-lg bg-canvas p-1.5 outline-offset-2 hover:outline-1 hover:outline-border data-[active]:outline-2 data-[active]:outline-accent',
  focusStyles.ring
]

function isCurrent(variant: SceneNode) {
  void playground.editor.state.sceneVersion
  return playground.preview.graph.getNode(playground.preview.instanceId)?.componentId === variant.id
}
</script>

<template>
  <div
    v-if="stage === 'playground' || variants.length === 0"
    data-test-id="library-browser-playground"
    class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-10"
    :style="color ? { backgroundColor: color } : undefined"
  >
    <LibraryNodePreview
      :graph="playground.preview.graph"
      :node-id="playground.preview.instanceId"
      :alt="playground.root.name"
      :scale="PLAYGROUND_SCALE"
      :zoom="PLAYGROUND_ZOOM"
      :version="playground.editor.state.sceneVersion"
    />
  </div>
  <div v-else data-test-id="library-browser-variants" class="min-h-0 flex-1 overflow-auto p-6">
    <div
      v-if="matrix"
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
      <template v-for="(row, rowIndex) in matrix.rows" :key="rowIndex">
        <span class="pe-2 text-xs text-surface">{{ row.label }}</span>
        <template v-for="(cell, index) in row.cells" :key="index">
          <button
            v-if="cell"
            type="button"
            data-test-id="library-browser-variant"
            :data-active="isCurrent(cell) || undefined"
            :aria-label="`${row.label} ${matrix.columns[index]}`.trim()"
            :class="cellClass"
            :style="color ? { backgroundColor: color } : undefined"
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
    <div v-else class="flex flex-wrap gap-3">
      <div v-for="variant in variants" :key="variant.id" class="flex w-28 flex-col gap-1">
        <button
          type="button"
          data-test-id="library-browser-variant"
          :data-active="isCurrent(variant) || undefined"
          :aria-label="variant.name"
          :class="cellClass"
          :style="color ? { backgroundColor: color } : undefined"
          @click="emit('chooseVariant', variant)"
        >
          <LibraryNodePreview
            :graph="playground.preview.graph"
            :node-id="variant.id"
            :alt="variant.name"
            :size="ASSET_GRID_THUMBNAIL_SIZE"
          />
        </button>
        <span class="truncate text-center text-2xs text-muted">{{ variant.name }}</span>
      </div>
    </div>
  </div>
</template>
