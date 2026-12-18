<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { colorToHexRaw, tryParseColor } from '@open-pencil/scene-graph/color'
import {
  meshCell,
  MESH_GRID_MAX,
  MESH_GRID_MIN,
  resampleMesh,
  withMeshColor,
  withMeshCurveReset,
  withMeshPositionReset,
  type MeshGradient
} from '@open-pencil/scene-graph/mesh'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { useMessages } from '@open-pencil/vue/i18n'
import { inputValue } from '@open-pencil/vue/shared/dom-events'

import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import PaintField from '@/components/inputs/PaintField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'
import { solidFill } from '@/components/ui/paint/swatch-trigger'
import fillPickerTheme from '@/theme/fill-picker'

/**
 * Edits a mesh gradient paint as the gradient editor edits stops: its grid size and handle
 * mirroring above, then its points, a swatch each laid out as the grid, and the selected point's
 * colour. Points and handles move on the canvas, where the selected point is the same one.
 */
const { mesh } = defineProps<{ mesh: MeshGradient }>()
const emit = defineEmits<{ update: [mesh: MeshGradient] }>()
/** The selected point, shared with the canvas. */
const point = defineModel<number | null>('point', { default: null })
/** Whether dragging a handle on the canvas turns the one across the point with it. */
const mirror = defineModel<boolean>('mirror', { default: true })
const panels = useMessages('panels')
const fillPicker = tv(fillPickerTheme)

/** A grid size as typed or scrubbed: a whole number of points, within what the control offers. */
function gridSize(value: number) {
  return Math.min(MESH_GRID_MAX, Math.max(MESH_GRID_MIN, Math.round(value)))
}

/** Resizing keeps the mesh's look; the first point is selected, as the old one may be gone. */
function resize(columns: number, rows: number) {
  const next = { columns: gridSize(columns), rows: gridSize(rows) }
  if (next.columns === mesh.columns && next.rows === mesh.rows) return
  point.value = 0
  emit('update', resampleMesh(mesh, next.columns, next.rows))
}

/** A point is always selected, as a gradient always has an active stop. */
const selected = computed(() =>
  point.value !== null && point.value < mesh.colors.length ? point.value : 0
)
const selectedColor = computed(() => mesh.colors[selected.value])

function pointLabel(index: number) {
  const { column, row } = meshCell(mesh, index)
  return panels.value.meshPoint({ column: column + 1, row: row + 1 })
}

function setColor(color: Color) {
  emit('update', withMeshColor(mesh, selected.value, color))
}

/**
 * A typed hex sets the colour and keeps its opacity, as a gradient stop's does; one that is not a
 * colour puts the field back.
 */
function setHex(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const parsed = tryParseColor(`#${inputValue(event)}`)
  if (parsed) setColor({ ...parsed, a: selectedColor.value.a })
  else input.value = colorToHexRaw(selectedColor.value)
}
</script>

<template>
  <div data-test-id="mesh-fill-picker">
    <!-- As the image picker's framing row: the grid's size, and its one action at the end. -->
    <div class="mb-2 flex items-center gap-1.5">
      <div class="w-16 flex-none">
        <NumberField
          :model-value="mesh.columns"
          :min="MESH_GRID_MIN"
          :max="MESH_GRID_MAX"
          :aria-label="panels.meshColumns"
          data-test-id="mesh-columns"
          @update:model-value="resize($event, mesh.rows)"
          @commit="(value: number) => resize(value, mesh.rows)"
        >
          <template #icon>
            <icon-lucide-columns-3 class="size-3" />
          </template>
        </NumberField>
      </div>
      <div class="w-16 flex-none">
        <NumberField
          :model-value="mesh.rows"
          :min="MESH_GRID_MIN"
          :max="MESH_GRID_MAX"
          :aria-label="panels.meshRows"
          data-test-id="mesh-rows"
          @update:model-value="resize(mesh.columns, $event)"
          @commit="(value: number) => resize(mesh.columns, value)"
        >
          <template #icon>
            <icon-lucide-rows-3 class="size-3" />
          </template>
        </NumberField>
      </div>
      <Tip :label="panels.meshMirrorHandles">
        <IconButton
          class="ms-auto"
          :label="panels.meshMirrorHandles"
          :data-active="mirror || undefined"
          :aria-pressed="mirror"
          data-test-id="mesh-mirror"
          @click="mirror = !mirror"
        >
          <icon-lucide-flip-horizontal-2 class="size-3.5" />
        </IconButton>
      </Tip>
    </div>

    <!-- As the gradient editor's stops: a heading with the selected one's actions, then the list. -->
    <div class="mb-1 flex items-center">
      <span class="text-2xs text-muted">{{ panels.meshPoints }}</span>
      <span class="ms-auto" />
      <Tip :label="panels.meshResetPosition">
        <IconButton
          :label="panels.meshResetPosition"
          data-test-id="mesh-reset-position"
          @click="emit('update', withMeshPositionReset(mesh, selected))"
        >
          <icon-lucide-locate-fixed class="size-3" />
        </IconButton>
      </Tip>
      <Tip :label="panels.meshResetCurve">
        <IconButton
          :label="panels.meshResetCurve"
          data-test-id="mesh-reset-curve"
          @click="emit('update', withMeshCurveReset(mesh, selected))"
        >
          <icon-lucide-spline class="size-3" />
        </IconButton>
      </Tip>
    </div>
    <!-- The swatches lie as the points do, so the grid reads like the layer. -->
    <div
      dir="ltr"
      class="mb-2 grid gap-1"
      :style="{ gridTemplateColumns: `repeat(${mesh.columns}, 1.25rem)` }"
      data-test-id="mesh-points"
    >
      <FillSwatchTrigger
        v-for="(color, index) in mesh.colors"
        :key="index"
        size="md"
        :fill="solidFill(color)"
        :label="pointLabel(index)"
        :ui="{ root: fillPicker({ active: index === selected }).meshPoint() }"
        :aria-pressed="index === selected"
        :data-active="index === selected || undefined"
        @click="point = index"
      />
    </div>
    <PaintField
      :opacity="selectedColor.a"
      :opacity-label="panels.opacity"
      @update:opacity="setColor({ ...selectedColor, a: $event })"
    >
      <!-- As a stop's colour, a point's opens a picker of its own beside this one. -->
      <template #preview>
        <ColorPicker :color="selectedColor" @update="setColor" />
      </template>
      <template #value>
        <input
          class="min-w-0 flex-1 border-none bg-transparent font-mono text-2xs text-surface outline-none"
          :value="colorToHexRaw(selectedColor)"
          :aria-label="panels.meshPointColor"
          maxlength="6"
          @change="setHex"
        />
      </template>
    </PaintField>
  </div>
</template>
