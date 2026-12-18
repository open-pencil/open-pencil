<script setup lang="ts">
import { SelectLabel, SelectSeparator } from 'reka-ui'

import { panelNumber } from '@open-pencil/core/geometry'
import { inheritsInstanceSize } from '@open-pencil/scene-graph/slots'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import type { SizeAxisFieldProps } from '@/components/properties/layout/size/types'
import { useSizeAxisField } from '@/components/properties/layout/size/use'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelectContent from '@/components/ui/select/AppSelectContent.vue'
import AppSelectItem from '@/components/ui/select/AppSelectItem.vue'
import AppSelectRoot from '@/components/ui/select/AppSelectRoot.vue'
import { useSelectUI } from '@/components/ui/select/select'
import SelectFieldTrigger from '@/components/ui/select/SelectFieldTrigger.vue'

const { axis, icon, label } = defineProps<SizeAxisFieldProps>()

const { open: popupOpen, portalActive } = useRetainedPopup()
const panels = useMessages('panels')
const selectUI = useSelectUI()
const {
  ctx,
  sizing,
  sizingLabel,
  relative,
  relativeUnit,
  sizingItems,
  basisItems,
  limitItems,
  select,
  update
} = useSizeAxisField(() => axis)
</script>

<template>
  <Tip :label="label">
    <VariableNumberField
      :round="panelNumber"
      :icon="icon"
      :aria-label="label"
      :model-value="panelNumber(relative?.percent ?? ctx.node[axis])"
      :disabled="inheritsInstanceSize(ctx.editor.graph, ctx.node)"
      :suffix="relative ? relativeUnit : undefined"
      :units="relative ? [relativeUnit] : undefined"
      :min="0"
      :node-id="ctx.node.id"
      :binding-path="axis"
      :bindable="!relative"
      @update:model-value="update($event)"
      @commit="(value: number, previous: number) => ctx.commitAxisSize(axis, value, previous)"
      @cancel="ctx.cancelPreview"
    >
      <template #menu>
        <AppSelectRoot v-model:open="popupOpen" :model-value="sizing" @update:model-value="select">
          <SelectFieldTrigger data-slot="sizing-trigger" :label="label" :text="sizingLabel" />
          <AppSelectContent v-if="portalActive" align="end">
            <AppSelectItem v-for="item in sizingItems" :key="item.value" :value="item.value">
              {{ item.label }}
            </AppSelectItem>
            <template v-if="basisItems.length > 0">
              <SelectSeparator :class="selectUI.separator" />
              <SelectLabel :class="selectUI.label">{{ panels.relativeBasisHeading }}</SelectLabel>
              <AppSelectItem
                v-for="item in basisItems"
                :key="item.value"
                :value="item.value"
                :checked="item.checked"
              >
                {{ item.label }}
              </AppSelectItem>
            </template>
            <SelectSeparator :class="selectUI.separator" />
            <AppSelectItem v-for="item in limitItems" :key="item.value" :value="item.value">
              {{ item.label }}
            </AppSelectItem>
          </AppSelectContent>
        </AppSelectRoot>
      </template>
    </VariableNumberField>
  </Tip>
</template>
