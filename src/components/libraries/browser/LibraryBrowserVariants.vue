<script setup lang="ts">
import { useTemplateRef } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { focusStyles } from '@open-pencil/theme'

import type { VariantMatrix } from '@/app/libraries'

import LibraryBrowserCanvas from './LibraryBrowserCanvas.vue'
import type { LibraryPlayground } from './useLibraryBrowser'
import { useVariantGrid, VARIANT_CELL_ATTRIBUTE } from './useVariantGrid'

/**
 * Every variant of the selected set, laid out by its properties when they form rows and columns,
 * drawn live on one canvas under the cells that choose them.
 */
const { playground, matrix, variants } = defineProps<{
  playground: LibraryPlayground
  matrix: VariantMatrix | null
  variants: SceneNode[]
}>()
const emit = defineEmits<{ chooseVariant: [variant: SceneNode] }>()

const scroller = useTemplateRef<HTMLElement>('scroller')
const grid = useVariantGrid(
  () => playground,
  () => variants,
  scroller
)

/** A variant's cell: its outline shows where it is, and which the playground shows. */
const cellClass = [
  'flex size-28 cursor-pointer rounded-lg outline-1 -outline-offset-1 outline-border/40 hover:outline-border data-[active]:outline-2 data-[active]:outline-accent',
  focusStyles.ring
]
/**
 * Labels stay put over the canvas as the cells scroll under them, on the panel's color, which
 * runs unbroken along the top and the start, so no cell shows between them. Column labels sit
 * above row labels, and the corner above both.
 */
const columnLabelClass =
  'sticky top-0 z-20 bg-panel px-1 pt-4 pb-1 text-center text-2xs font-semibold text-muted'
const rowLabelClass =
  'sticky inset-s-0 z-10 flex items-center self-stretch bg-panel ps-6 pe-3 text-xs text-surface'

function isCurrent(variant: SceneNode) {
  void playground.editor.state.sceneVersion
  return playground.preview.graph.getNode(playground.preview.instanceId)?.componentId === variant.id
}
</script>

<template>
  <div data-test-id="library-browser-variants" class="relative min-h-0 flex-1">
    <LibraryBrowserCanvas
      v-if="grid.editor.value"
      :key="playground.key"
      class="absolute inset-0"
      aria-hidden="true"
      :editor="grid.editor.value"
      @ready="grid.onReady"
    />
    <div ref="scroller" class="absolute inset-0 overflow-auto" @scroll="grid.scroll">
      <div
        v-if="matrix"
        class="grid w-max items-center pe-6 pb-6"
        :style="{ gridTemplateColumns: `auto repeat(${matrix.columns.length}, auto)` }"
      >
        <span :class="[columnLabelClass, 'inset-s-0 z-30 ps-6 text-start']">
          {{ matrix.rowLabel }}
        </span>
        <span v-for="column in matrix.columns" :key="column" :class="columnLabelClass">
          {{ column }}
        </span>
        <template v-for="(row, rowIndex) in matrix.rows" :key="rowIndex">
          <span :class="rowLabelClass">{{ row.label }}</span>
          <div v-for="(cell, index) in row.cells" :key="index" class="p-1">
            <button
              v-if="cell"
              type="button"
              data-test-id="library-browser-variant"
              :[VARIANT_CELL_ATTRIBUTE]="cell.id"
              :data-active="isCurrent(cell) || undefined"
              :aria-label="`${row.label} ${matrix.columns[index]}`.trim()"
              :class="cellClass"
              @click="emit('chooseVariant', cell)"
            />
          </div>
        </template>
      </div>
      <div v-else class="flex flex-wrap gap-3 p-6">
        <div v-for="variant in variants" :key="variant.id" class="flex w-28 flex-col gap-1">
          <button
            type="button"
            data-test-id="library-browser-variant"
            :[VARIANT_CELL_ATTRIBUTE]="variant.id"
            :data-active="isCurrent(variant) || undefined"
            :aria-label="variant.name"
            :class="cellClass"
            @click="emit('chooseVariant', variant)"
          />
          <span class="truncate rounded bg-panel px-1 text-center text-2xs text-muted">
            {{ variant.name }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
