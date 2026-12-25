<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { StrokeCap } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import { connectorCapIcon } from '@/components/icons/connectors'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import type { AppSelectGroup } from '@/components/ui/select/select'
import theme from '@/theme/select/icon-option'

import { strokeCapIcon } from './icon'
import { useStrokeCapOptions } from './options'

/** Picks the cap at one end of a stroke or a connector, or at all its ends. */
const {
  cap,
  side,
  label,
  plain = false,
  iconOnly = false
} = defineProps<{
  /** Undefined when the selected layers' ends differ. */
  cap: StrokeCap | undefined
  side: 'start' | 'end'
  label: string
  /** Offers round and square caps, which a connector's ends do not take. */
  plain?: boolean
  /** Shows the chosen cap by its icon alone, where two fields share a row. */
  iconOnly?: boolean
}>()
const emit = defineEmits<{ select: [cap: StrokeCap] }>()

const panels = useMessages('panels')
const options = useStrokeCapOptions()
const styles = tv(theme)()
const groups = computed<AppSelectGroup<StrokeCap | ''>[]>(() =>
  plain
    ? [
        { options: [options.none.value, ...options.plain.value] },
        { options: options.strokeHeads.value }
      ]
    : [{ options: [options.none.value, ...options.heads.value] }]
)
const iconOf = (value: StrokeCap) => (plain ? strokeCapIcon : connectorCapIcon)(value, side)
</script>

<template>
  <AppSelect
    :model-value="cap ?? ''"
    :groups="groups"
    :label="label"
    :placeholder="panels.mixed"
    :ui="{ value: iconOnly && cap ? 'sr-only' : '' }"
    :placement="iconOnly ? 'below' : undefined"
    @update:model-value="$event && emit('select', $event)"
  >
    <template v-if="cap" #leading>
      <component :is="iconOf(cap)" :class="styles.leadingIcon()" />
    </template>
    <template #option="{ option }">
      <span :class="styles.option()">
        <component :is="iconOf(option.value)" v-if="option.value" :class="styles.optionIcon()" />
        {{ option.label }}
      </span>
    </template>
  </AppSelect>
</template>
