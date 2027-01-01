<script setup lang="ts">
import type { DepthControls, TurnField } from '@open-pencil/vue/controls/depth'
import { useMessages } from '@open-pencil/vue/i18n'

import NumberField from '@/components/inputs/NumberField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'

import type { DepthEffect } from './depth'
import DepthEffectRow from './DepthEffectRow.vue'

/** The selection's 3D transform and perspective with their settings, as Figma lays them out. */
const { depth } = defineProps<{ depth: DepthControls }>()
/** The row whose settings are open. */
const expanded = defineModel<DepthEffect | null>('expanded', { required: true })

const panels = useMessages('panels')
const messages = useMessages('panels/depth')

const ROTATIONS = [
  { axis: 'X', field: 'rotateX', label: 'rotationX' },
  { axis: 'Y', field: 'rotateY', label: 'rotationY' },
  { axis: 'Z', field: 'rotateZ', label: 'rotationZ' }
] as const satisfies ReadonlyArray<{ axis: string; field: TurnField; label: string }>
const ORIGINS = [
  { axis: 'x', label: 'originX' },
  { axis: 'y', label: 'originY' }
] as const

function toggle(effect: DepthEffect) {
  expanded.value = expanded.value === effect ? null : effect
}

function commitOrigin(axis: 'x' | 'y', value: number, unit?: string) {
  // A typed unit comes with the commit alone, so it is previewed first.
  if (unit) depth.previewOrigin(axis, value, unit)
  depth.commit()
}
</script>

<template>
  <DepthEffectRow
    v-if="depth.hasTransform.value"
    data-property="transform-3d"
    :label="messages.transform"
    :visible="depth.transformVisible.value"
    :expanded="expanded === 'transform'"
    @toggle="toggle('transform')"
    @visibility="depth.setTransformVisible"
    @remove="depth.removeTransform"
  >
    <template #icon><icon-lucide-rotate-3d class="size-3 text-muted" /></template>
    <template v-if="depth.isFreeform.value">
      <p class="text-2xs text-muted">{{ messages.imported }}</p>
      <AppButton @click="depth.resetTransform">{{ messages.reset }}</AppButton>
    </template>
    <template v-else>
      <PanelFieldGroup :label="panels.rotation">
        <PanelGrid :columns="3">
          <NumberField
            v-for="{ axis, field, label } in ROTATIONS"
            :key="field"
            :icon="axis"
            suffix="°"
            :inherit-binding="false"
            :aria-label="messages[label]"
            :model-value="depth.turns[field].value"
            :data-property="field"
            @update:model-value="depth.previewTurn(field, $event)"
            @commit="depth.commit"
            @cancel="depth.cancel"
          />
        </PanelGrid>
      </PanelFieldGroup>
      <PanelFieldGroup :label="messages.origin">
        <PanelGrid :columns="2">
          <NumberField
            v-for="{ axis, label } in ORIGINS"
            :key="axis"
            :icon="axis.toUpperCase()"
            :suffix="depth.origin[axis].unit.value"
            :units="['%', 'px']"
            :inherit-binding="false"
            :aria-label="messages[label]"
            :model-value="depth.origin[axis].value.value"
            :data-property="label"
            @update:model-value="depth.previewOrigin(axis, $event)"
            @commit="(value, _previous, unit) => commitOrigin(axis, value, unit)"
            @cancel="depth.cancel"
          />
        </PanelGrid>
      </PanelFieldGroup>
      <PanelFieldGroup :label="messages.depth">
        <PanelGrid :columns="2">
          <NumberField
            :inherit-binding="false"
            :aria-label="messages.depth"
            :model-value="depth.turns.translateZ.value"
            data-property="translateZ"
            @update:model-value="depth.previewTurn('translateZ', $event)"
            @commit="depth.commit"
            @cancel="depth.cancel"
          >
            <template #icon><icon-lucide-move-diagonal class="size-3" /></template>
          </NumberField>
        </PanelGrid>
      </PanelFieldGroup>
    </template>
    <label class="flex cursor-pointer items-center gap-2 text-xs text-surface">
      <AppCheckbox
        :model-value="depth.backfaceVisible.value"
        :ariaLabel="messages.showBack"
        data-property="backface"
        @update:model-value="depth.setBackfaceVisible($event === true)"
      />
      {{ messages.showBack }}
    </label>
  </DepthEffectRow>
  <DepthEffectRow
    v-if="depth.hasScene.value"
    data-property="perspective-3d"
    :label="messages.perspective"
    :visible="depth.perspectiveVisible.value"
    :expanded="expanded === 'perspective'"
    @toggle="toggle('perspective')"
    @visibility="depth.setPerspectiveVisible"
    @remove="depth.removePerspective"
  >
    <template #icon><icon-lucide-scan-eye class="size-3 text-muted" /></template>
    <PanelGrid v-if="depth.hasPerspective.value" :columns="2">
      <NumberField
        :inherit-binding="false"
        :aria-label="messages.perspective"
        :model-value="depth.perspective.value"
        :min="0"
        data-property="perspective"
        @update:model-value="depth.previewPerspective"
        @commit="depth.commit"
        @cancel="depth.cancel"
      >
        <template #icon><icon-lucide-scan-eye class="size-3" /></template>
      </NumberField>
    </PanelGrid>
    <label class="flex cursor-pointer items-center gap-2 text-xs text-surface">
      <AppCheckbox
        :model-value="depth.preserve3d.value"
        :ariaLabel="messages.preserve"
        data-property="preserve-3d"
        @update:model-value="depth.setPreserve3d($event === true)"
      />
      {{ messages.preserve }}
    </label>
  </DepthEffectRow>
</template>
