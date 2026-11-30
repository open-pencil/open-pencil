<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { colorToHexRaw, parseColor } from '@open-pencil/scene-graph/color'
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
import { useColorCSS } from '@open-pencil/vue/controls/color-model'
import { useMessages } from '@open-pencil/vue/i18n'
import { inputValue } from '@open-pencil/vue/shared/dom-events'

import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import PaintField from '@/components/inputs/PaintField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import fillPickerTheme from '@/theme/fill-picker'

/**
 * Edits a mesh gradient paint: its grid size, a swatch per point laid out as the grid, and the
 * selected point's colour. Points and handles move on the canvas, where the selected point is
 * the same one.
 */
const { mesh } = defineProps<{ mesh: MeshGradient }>()
const emit = defineEmits<{ update: [mesh: MeshGradient] }>()
/** The selected point, shared with the canvas. */
const point = defineModel<number | null>('point', { default: null })
/** Whether dragging a handle on the canvas turns the one across the point with it. */
const mirror = defineModel<boolean>('mirror', { default: true })
const panels = useMessages('panels')
const fillPicker = tv(fillPickerTheme)
const colorCSS = useColorCSS()

const sizes = computed(() =>
  Array.from({ length: MESH_GRID_MAX - MESH_GRID_MIN + 1 }, (_, at) => {
    const size = MESH_GRID_MIN + at
    return { value: size, label: String(size) }
  })
)

/** Resizing keeps the mesh's look; the selected point goes, as its place may not exist. */
function resize(columns: number, rows: number) {
  if (columns === mesh.columns && rows === mesh.rows) return
  point.value = null
  emit('update', resampleMesh(mesh, columns, rows))
}

const selected = computed(() =>
  point.value !== null && point.value < mesh.colors.length ? point.value : null
)
const selectedColor = computed(() => (selected.value === null ? null : mesh.colors[selected.value]))

function pointLabel(index: number) {
  const { column, row } = meshCell(mesh, index)
  return panels.value.meshPoint({ column: column + 1, row: row + 1 })
}

function setColor(color: Color) {
  if (selected.value !== null) emit('update', withMeshColor(mesh, selected.value, color))
}

/** A typed hex sets the colour and keeps its opacity, as a gradient stop's does. */
function setHex(hex: string) {
  if (selectedColor.value) setColor({ ...parseColor(`#${hex}`), a: selectedColor.value.a })
}
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="mesh-fill-picker">
    <PanelGrid :columns="2">
      <PanelFieldGroup :label="panels.meshColumns">
        <AppSelect
          :model-value="mesh.columns"
          :options="sizes"
          :label="panels.meshColumns"
          data-test-id="mesh-columns"
          @update:model-value="resize(Number($event), mesh.rows)"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.meshRows">
        <AppSelect
          :model-value="mesh.rows"
          :options="sizes"
          :label="panels.meshRows"
          data-test-id="mesh-rows"
          @update:model-value="resize(mesh.columns, Number($event))"
        />
      </PanelFieldGroup>
    </PanelGrid>

    <div>
      <div class="mb-1 flex items-center justify-between">
        <span class="text-2xs text-muted">{{ panels.meshPoints }}</span>
        <Tip :label="panels.meshMirrorHandles">
          <IconButton
            :label="panels.meshMirrorHandles"
            :data-active="mirror || undefined"
            :aria-pressed="mirror"
            data-test-id="mesh-mirror"
            @click="mirror = !mirror"
          >
            <icon-lucide-flip-horizontal-2 class="size-3" />
          </IconButton>
        </Tip>
      </div>
      <!-- The swatches lie as the points do, so the grid reads like the layer. -->
      <div
        dir="ltr"
        class="grid gap-1"
        :style="{ gridTemplateColumns: `repeat(${mesh.columns}, 1.25rem)` }"
        data-test-id="mesh-points"
      >
        <button
          v-for="(color, index) in mesh.colors"
          :key="index"
          type="button"
          :class="fillPicker({ active: index === selected }).meshPoint()"
          :style="{ background: colorCSS(color) }"
          :aria-label="pointLabel(index)"
          :aria-pressed="index === selected"
          :data-active="index === selected || undefined"
          @click="point = index === selected ? null : index"
        />
      </div>
    </div>

    <div v-if="selected !== null && selectedColor" class="flex flex-col gap-1.5">
      <PaintField
        :opacity="selectedColor.a"
        :opacity-label="panels.opacity"
        @update:opacity="setColor({ ...selectedColor, a: $event })"
      >
        <template #preview>
          <ColorPicker :color="selectedColor" @update="setColor" />
        </template>
        <template #value>
          <input
            class="min-w-0 flex-1 border-none bg-transparent font-mono text-2xs text-surface outline-none"
            :value="colorToHexRaw(selectedColor)"
            :aria-label="panels.meshPointColor"
            maxlength="6"
            @change="setHex(inputValue($event))"
          />
        </template>
      </PaintField>
      <div class="flex gap-1">
        <AppButton
          variant="ghost"
          size="sm"
          data-test-id="mesh-reset-position"
          @click="emit('update', withMeshPositionReset(mesh, selected))"
        >
          {{ panels.meshResetPosition }}
        </AppButton>
        <AppButton
          variant="ghost"
          size="sm"
          data-test-id="mesh-reset-curve"
          @click="emit('update', withMeshCurveReset(mesh, selected))"
        >
          {{ panels.meshResetCurve }}
        </AppButton>
      </div>
    </div>
  </div>
</template>
