<script setup lang="ts">
import type { useStrokeControls } from '@open-pencil/vue/controls/stroke'
import { useMessages } from '@open-pencil/vue/i18n'

import { useConnectorOptions } from '@/components/figjam/connector/options'
import { connectorCapIcon } from '@/components/icons/connectors'
import AppButton from '@/components/ui/button/AppButton.vue'
import LeftToRight from '@/components/ui/direction/LeftToRight.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const { endpoints } = defineProps<{
  endpoints: ReturnType<typeof useStrokeControls>['endpoints']
}>()
const { state } = endpoints
const panels = useMessages('panels')
const { capOptions } = useConnectorOptions()
const sides = ['start', 'end'] as const
</script>

<template>
  <LeftToRight v-if="state">
    <div class="mt-1 flex items-center gap-1.5">
      <AppSelect
        v-for="side in sides"
        :key="side"
        :model-value="state[side] ?? ''"
        :options="capOptions"
        :label="side === 'start' ? panels.connectorStart : panels.connectorEnd"
        :placeholder="panels.mixed"
        :data-property="`stroke-${side}-cap`"
        :ui="{
          trigger: side === 'start' ? 'w-22 flex-none' : 'flex-1',
          value: state[side] ? 'sr-only' : ''
        }"
        placement="below"
        @update:model-value="$event && endpoints.set(side, $event)"
      >
        <template #leading>
          <span v-if="state[side]" class="flex min-w-0 flex-1 items-center">
            <component
              :is="connectorCapIcon(state[side], side)"
              class="size-5"
              :class="{ 'order-last': side === 'end' }"
            />
            <span
              class="h-0.5 flex-1 scale-y-[0.625] bg-current"
              :class="side === 'start' ? '-ms-1' : '-me-1'"
            />
          </span>
        </template>
        <template #option="{ option }">
          <span class="flex items-center gap-2">
            <component
              v-if="option.value"
              :is="connectorCapIcon(option.value, side)"
              class="size-5"
            />
            {{ option.label }}
          </span>
        </template>
      </AppSelect>
      <Tip :label="panels.swapStrokeEndpoints" :disabled="!state.canSwap">
        <AppButton
          :aria-label="panels.swapStrokeEndpoints"
          :disabled="!state.canSwap"
          data-property="stroke-swap-endpoints"
          @click="endpoints.swap"
        >
          <icon-lucide-arrow-left-right data-direction="physical" class="size-3.5" />
        </AppButton>
      </Tip>
    </div>
  </LeftToRight>
</template>
