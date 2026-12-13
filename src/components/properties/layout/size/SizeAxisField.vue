<script setup lang="ts">
import { SelectLabel, SelectSeparator } from 'reka-ui'

import { panelNumber } from '@open-pencil/core/geometry'
import type { RelativeBasis } from '@open-pencil/scene-graph'
import type { AxisSizing } from '@open-pencil/scene-graph/layout'
import type { SizeLimitProp } from '@open-pencil/vue/controls/layout'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'
import { useLayoutControlsContext } from '@open-pencil/vue/primitives/LayoutControls'

import type { SizeAxisFieldProps } from '@/components/properties/layout/size/types'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelectContent from '@/components/ui/select/AppSelectContent.vue'
import AppSelectItem from '@/components/ui/select/AppSelectItem.vue'
import AppSelectRoot from '@/components/ui/select/AppSelectRoot.vue'
import { useSelectUI } from '@/components/ui/select/select'
import SelectFieldTrigger from '@/components/ui/select/SelectFieldTrigger.vue'

type SizeSelectValue =
  | AxisSizing
  | `basis-${RelativeBasis}`
  | `add-${SizeLimitProp}`
  | `remove-${SizeLimitProp}`

const { axis, icon, label } = defineProps<SizeAxisFieldProps>()

const ctx = useLayoutControlsContext()
const { open: popupOpen, portalActive } = useRetainedPopup()
const panels = useMessages('panels')
const selectUI = useSelectUI()

const sizing = () => (axis === 'width' ? ctx.widthSizing : ctx.heightSizing)
const sizingOptions = () => (axis === 'width' ? ctx.widthSizingOptions : ctx.heightSizingOptions)
const sizingLabel = () => {
  if (sizing() === 'HUG') return panels.value.sizingHugShort
  if (sizing() === 'FILL') return panels.value.sizingFillShort
  return ''
}
/** The share a relative axis takes, which the field edits instead of the size. */
const relative = () => (axis === 'width' ? ctx.widthRelative : ctx.heightRelative)
/** A relative size reads as CSS writes it: `%` of the parent, `vw` or `vh` of the viewport. */
const relativeUnit = () => {
  if (relative()?.basis !== 'VIEWPORT') return '%'
  return axis === 'width' ? 'vw' : 'vh'
}
const basisItems = () =>
  ctx.relativeBases.map((basis) => ({
    basis,
    label:
      basis === 'VIEWPORT'
        ? panels.value.relativeBasisTopLevelFrame
        : panels.value.relativeBasisParent
  }))

function update(value: number) {
  if (relative()) ctx.updateRelativePercent(axis, value)
  else ctx.updateAxisSize(axis, value)
}
const limitItems = () =>
  axis === 'width'
    ? [
        {
          prop: 'minWidth' as const,
          addLabel: panels.value.addMinWidth,
          removeLabel: panels.value.removeMinWidth
        },
        {
          prop: 'maxWidth' as const,
          addLabel: panels.value.addMaxWidth,
          removeLabel: panels.value.removeMaxWidth
        }
      ]
    : [
        {
          prop: 'minHeight' as const,
          addLabel: panels.value.addMinHeight,
          removeLabel: panels.value.removeMinHeight
        },
        {
          prop: 'maxHeight' as const,
          addLabel: panels.value.addMaxHeight,
          removeLabel: panels.value.removeMaxHeight
        }
      ]

function handleSelect(value: SizeSelectValue) {
  if (value === 'FIXED' || value === 'HUG' || value === 'FILL' || value === 'RELATIVE') {
    ctx.setAxisSizing(axis, value)
    return
  }
  if (value === 'basis-PARENT' || value === 'basis-VIEWPORT') {
    ctx.setRelativeBasis(axis, value === 'basis-VIEWPORT' ? 'VIEWPORT' : 'PARENT')
    return
  }

  const [action, prop] = value.split('-') as ['add' | 'remove', SizeLimitProp]
  if (action === 'add') ctx.addSizeLimit(prop)
  else ctx.removeSizeLimit(prop)
}
</script>

<template>
  <Tip :label="label">
    <VariableNumberField
      :round="panelNumber"
      :icon="icon"
      :aria-label="label"
      :model-value="relative()?.percent ?? panelNumber(ctx.node[axis])"
      :suffix="relative() ? relativeUnit() : undefined"
      :units="relative() ? [relativeUnit()] : undefined"
      :min="0"
      :node-id="ctx.node.id"
      :binding-path="axis"
      :bindable="!relative()"
      @update:model-value="update($event)"
      @commit="(value: number, previous: number) => ctx.commitAxisSize(axis, value, previous)"
      @cancel="ctx.cancelPreview"
    >
      <template #menu>
        <AppSelectRoot
          v-model:open="popupOpen"
          :model-value="sizing()"
          @update:model-value="handleSelect($event as SizeSelectValue)"
        >
          <SelectFieldTrigger data-slot="sizing-trigger" :label="label" :text="sizingLabel()" />
          <AppSelectContent v-if="portalActive" align="end">
            <AppSelectItem
              v-for="option in sizingOptions()"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </AppSelectItem>
            <template v-if="relative() && basisItems().length > 1">
              <SelectSeparator :class="selectUI.separator" />
              <SelectLabel :class="selectUI.label">{{ panels.relativeBasisHeading }}</SelectLabel>
              <AppSelectItem
                v-for="item in basisItems()"
                :key="item.basis"
                :value="`basis-${item.basis}`"
                :checked="relative()?.basis === item.basis"
              >
                {{ item.label }}
              </AppSelectItem>
            </template>
            <SelectSeparator :class="selectUI.separator" />
            <AppSelectItem
              v-for="item in limitItems()"
              :key="item.prop"
              :value="`${ctx.node[item.prop] == null ? 'add' : 'remove'}-${item.prop}`"
            >
              {{ ctx.node[item.prop] == null ? item.addLabel : item.removeLabel }}
            </AppSelectItem>
          </AppSelectContent>
        </AppSelectRoot>
      </template>
    </VariableNumberField>
  </Tip>
</template>
