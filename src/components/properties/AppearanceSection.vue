<script setup lang="ts">
import type { BlendMode } from '@open-pencil/scene-graph'
import { POINT_COUNT_RANGE } from '@open-pencil/scene-graph/polygon'
import { MIXED } from '@open-pencil/vue/controls/node-props'
import { useVariableModes } from '@open-pencil/vue/controls/variable-modes'
import { useMessages } from '@open-pencil/vue/i18n'
import { AppearanceControlsRoot } from '@open-pencil/vue/primitives/AppearanceControls'

import NumberField from '@/components/inputs/NumberField.vue'
import { useBlendModeGroups } from '@/components/properties/blend-mode/use'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import AppearanceCornerSmoothingField from './appearance/AppearanceCornerSmoothingField.vue'
import VariableBoundRow from './binding/VariableBoundRow.vue'
import PropertyBoundField from './component-properties/PropertyBoundField.vue'
import VariableModeMenu from './variable-modes/VariableModeMenu.vue'
import VariableModeRows from './variable-modes/VariableModeRows.vue'
import VisibilityControl from './visibility/VisibilityControl.vue'

const panels = useMessages('panels')
const variableModes = useVariableModes()
type BlendModeSelectValue = BlendMode | 'MIXED'

const baseBlendModeGroups = useBlendModeGroups(true)

function blendModeGroups(value: BlendMode | typeof MIXED) {
  return value === MIXED
    ? [
        { options: [{ value: 'MIXED' as const, label: panels.value.mixed }] },
        ...baseBlendModeGroups.value
      ]
    : baseBlendModeGroups.value
}
</script>

<template>
  <AppearanceControlsRoot
    v-slot="{
      node,
      isMulti,
      active,
      hasCornerRadius,
      cornerRadiusDisabled,
      splitsCorners,
      hasPointCount,
      hasStarRatio,
      pointCount,
      starRatioPercent,
      showIndependentCorners,
      cornerRadiusValue,
      cornerRadiusBindingPaths,
      cornerSmoothingPercent,
      opacityPercent,
      blendModeValue,
      visibilityState,
      actions
    }"
  >
    <PanelSection v-if="active" :label="panels.appearance">
      <template #actions>
        <VariableModeMenu :choices="variableModes.choices.value" @set="variableModes.setMode" />
        <VisibilityControl
          :node-id="node && !isMulti ? node.id : undefined"
          :visibility="visibilityState"
          @toggle="actions.toggleVisibility"
        />
      </template>
      <PropertyBoundField field="VISIBLE" />
      <VariableBoundRow
        v-if="node && !isMulti"
        :node-id="node.id"
        field="VISIBLE"
        :label="panels.layerVisibility"
      />

      <!-- Every row shares two equal columns and the button column at its end, as Figma's do,
           so fields line up whichever rows a selection shows. -->
      <PanelGrid :columns="2">
        <PanelFieldGroup :label="panels.blendMode">
          <AppSelect
            :model-value="blendModeValue === MIXED ? 'MIXED' : blendModeValue"
            class="w-full"
            :label="panels.blendMode"
            :groups="blendModeGroups(blendModeValue)"
            @update:model-value="
              (value: BlendModeSelectValue) => value !== 'MIXED' && actions.setBlendMode(value)
            "
          />
        </PanelFieldGroup>

        <PanelFieldGroup :label="panels.opacity">
          <VariableNumberField
            v-if="node && !isMulti"
            suffix="%"
            :aria-label="panels.opacity"
            :model-value="opacityPercent"
            :min="0"
            :max="100"
            :node-id="node.id"
            binding-path="opacity"
            @update:model-value="actions.updateProp('opacity', $event / 100)"
            @commit="(v: number, p: number) => actions.commitProp('opacity', v / 100, p / 100)"
            @cancel="actions.cancelProp('opacity')"
          >
            <template #icon>
              <icon-lucide-blend class="size-3" />
            </template>
          </VariableNumberField>
          <NumberField
            v-else
            suffix="%"
            data-property="opacity"
            :aria-label="panels.opacity"
            :model-value="opacityPercent"
            :min="0"
            :max="100"
            @update:model-value="actions.updateProp('opacity', $event / 100)"
            @commit="(v: number, p: number) => actions.commitProp('opacity', v / 100, p / 100)"
            @cancel="actions.cancelProp('opacity')"
          >
            <template #icon>
              <icon-lucide-blend class="size-3" />
            </template>
          </NumberField>
        </PanelFieldGroup>
        <template #actions />
      </PanelGrid>

      <PanelGrid v-if="hasCornerRadius && !showIndependentCorners" :columns="2" class="mt-1.5">
        <PanelFieldGroup :label="panels.radius">
          <VariableNumberField
            v-if="node && !isMulti"
            :aria-label="panels.radius"
            :model-value="cornerRadiusValue"
            :min="0"
            :node-id="node.id"
            binding-path="cornerRadius"
            :binding-paths="cornerRadiusBindingPaths"
            @update:model-value="actions.updateUniformRadius"
            @commit="actions.commitUniformRadius"
            @cancel="actions.cancelUniformRadius"
          >
            <template #icon>
              <icon-lucide-square-round-corner class="size-3" />
            </template>
          </VariableNumberField>
          <NumberField
            v-else
            data-property="cornerRadius"
            :aria-label="panels.radius"
            :model-value="cornerRadiusValue"
            :disabled="cornerRadiusDisabled"
            :min="0"
            @update:model-value="actions.updateUniformRadius"
            @commit="actions.commitUniformRadius"
            @cancel="actions.cancelUniformRadius"
          >
            <template #icon>
              <icon-lucide-square-round-corner class="size-3" />
            </template>
          </NumberField>
        </PanelFieldGroup>
        <!-- Smoothing beside the radius, as Opacity sits beside Blend mode. Figma hides it in a
             popover behind split corners, where it went unseen. -->
        <AppearanceCornerSmoothingField
          :percent="cornerSmoothingPercent"
          :disabled="cornerRadiusDisabled"
          @update="actions.updateCornerProp('cornerSmoothing', $event / 100)"
          @commit="(v, p) => actions.commitCornerProp('cornerSmoothing', v / 100, p / 100)"
          @cancel="actions.cancelCornerProp('cornerSmoothing')"
        />
        <template #actions>
          <IconButton
            v-if="splitsCorners"
            :label="panels.independentCornerRadii"
            size="xs"
            :active="showIndependentCorners"
            :disabled="cornerRadiusDisabled"
            @click="actions.toggleIndependentCorners"
          >
            <icon-lucide-square-round-corner class="size-3" />
          </IconButton>
        </template>
      </PanelGrid>

      <PanelFieldGroup
        v-else-if="hasCornerRadius && !isMulti && node"
        :label="panels.radius"
        class="mt-1.5"
      >
        <PanelGrid :columns="2" class="[&>[data-slot=actions]]:self-start" data-corner-grid>
          <VariableNumberField
            :aria-label="panels.topLeftRadius"
            :model-value="node.topLeftRadius"
            :min="0"
            :node-id="node.id"
            binding-path="topLeftRadius"
            @update:model-value="actions.updateCornerProp('topLeftRadius', $event)"
            @commit="(v: number, p: number) => actions.commitCornerProp('topLeftRadius', v, p)"
            @cancel="actions.cancelCornerProp('topLeftRadius')"
          >
            <template #icon><icon-tabler-radius-top-left class="size-3" /></template>
          </VariableNumberField>
          <VariableNumberField
            :aria-label="panels.topRightRadius"
            :model-value="node.topRightRadius"
            :min="0"
            :node-id="node.id"
            binding-path="topRightRadius"
            @update:model-value="actions.updateCornerProp('topRightRadius', $event)"
            @commit="(v: number, p: number) => actions.commitCornerProp('topRightRadius', v, p)"
            @cancel="actions.cancelCornerProp('topRightRadius')"
          >
            <template #icon><icon-tabler-radius-top-right class="size-3" /></template>
          </VariableNumberField>
          <VariableNumberField
            :aria-label="panels.bottomLeftRadius"
            :model-value="node.bottomLeftRadius"
            :min="0"
            :node-id="node.id"
            binding-path="bottomLeftRadius"
            @update:model-value="actions.updateCornerProp('bottomLeftRadius', $event)"
            @commit="(v: number, p: number) => actions.commitCornerProp('bottomLeftRadius', v, p)"
            @cancel="actions.cancelCornerProp('bottomLeftRadius')"
          >
            <template #icon><icon-tabler-radius-bottom-left class="size-3" /></template>
          </VariableNumberField>
          <VariableNumberField
            :aria-label="panels.bottomRightRadius"
            :model-value="node.bottomRightRadius"
            :min="0"
            :node-id="node.id"
            binding-path="bottomRightRadius"
            @update:model-value="actions.updateCornerProp('bottomRightRadius', $event)"
            @commit="(v: number, p: number) => actions.commitCornerProp('bottomRightRadius', v, p)"
            @cancel="actions.cancelCornerProp('bottomRightRadius')"
          >
            <template #icon><icon-tabler-radius-bottom-right class="size-3" /></template>
          </VariableNumberField>
          <!-- Under the split corners, in the column the radius takes. -->
          <AppearanceCornerSmoothingField
            :percent="cornerSmoothingPercent"
            @update="actions.updateCornerProp('cornerSmoothing', $event / 100)"
            @commit="(v, p) => actions.commitCornerProp('cornerSmoothing', v / 100, p / 100)"
            @cancel="actions.cancelCornerProp('cornerSmoothing')"
          />
          <template #actions>
            <IconButton
              :label="panels.independentCornerRadii"
              size="xs"
              active
              @click="actions.toggleIndependentCorners"
            >
              <icon-lucide-square-round-corner class="size-3" />
            </IconButton>
          </template>
        </PanelGrid>
      </PanelFieldGroup>

      <PanelGrid v-if="hasPointCount" :columns="2" class="mt-1.5">
        <PanelFieldGroup :label="panels.pointCount">
          <NumberField
            :model-value="pointCount"
            :min="POINT_COUNT_RANGE.min"
            :max="POINT_COUNT_RANGE.max"
            :aria-label="panels.pointCount"
            data-property="pointCount"
            @update:model-value="actions.updateProp('pointCount', Math.round($event))"
            @commit="(v: number, p: number) => actions.commitProp('pointCount', Math.round(v), p)"
            @cancel="actions.cancelProp('pointCount')"
          >
            <template #icon>
              <icon-lucide-asterisk class="size-3" />
            </template>
          </NumberField>
        </PanelFieldGroup>
        <PanelFieldGroup v-if="hasStarRatio" :label="panels.starRatio">
          <NumberField
            suffix="%"
            :model-value="starRatioPercent"
            :min="0"
            :max="100"
            :step="0.1"
            :aria-label="panels.starRatio"
            data-property="starInnerRadius"
            @update:model-value="actions.updateProp('starInnerRadius', $event / 100)"
            @commit="
              (v: number, p: number) => actions.commitProp('starInnerRadius', v / 100, p / 100)
            "
            @cancel="actions.cancelProp('starInnerRadius')"
          >
            <template #icon>
              <icon-lucide-star class="size-3" />
            </template>
          </NumberField>
        </PanelFieldGroup>
        <template #actions />
      </PanelGrid>

      <VariableModeRows :choices="variableModes.applied.value" @set="variableModes.setMode" />
    </PanelSection>
  </AppearanceControlsRoot>
</template>
