<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { Sparkline } from 'vccs'
import { computed, ref } from 'vue'

import { minOf } from '@open-pencil/std/arrays'

import { formatChange, formatCount, formatDay } from '@/app/metrics/format'
import { metricsTileTheme } from '@/theme/metrics/dashboard'

import type { TrendDay } from './types'

const metricsTile = tv(metricsTileTheme)

/**
 * A headline number, how it changed over the chosen days, and a bar for each of those days.
 * Every tile gets a slot for each full day of the range, so bars line up by day across tiles;
 * hovering one reads its day and value in place of the detail. A number nothing has recorded
 * yet shows as a dash.
 */
const { label, value, change, detail, trend } = defineProps<{
  label: string
  value: number | null
  change?: number
  detail?: string
  trend?: TrendDay[]
}>()

const ui = metricsTile()
const activeIndex = ref<number | null>(null)
const hovered = computed(() =>
  activeIndex.value === null ? undefined : trend?.at(activeIndex.value)
)
const hasTrend = computed(() => trend?.some((day) => day.value !== null) ?? false)
// Bars start at zero, or lower when a day lost some, as stars can.
const lowest = computed(() =>
  minOf([0, ...(trend ?? []).flatMap((day) => (day.value === null ? [] : [day.value]))])
)
const direction = computed(() => {
  if (!change) return 'flat'
  return change > 0 ? 'up' : 'down'
})
</script>

<template>
  <div :class="ui.root()">
    <span :class="ui.label()">{{ label }}</span>
    <span :class="ui.value()">{{ value === null ? '—' : formatCount(value) }}</span>
    <span v-if="hovered" :class="ui.detail()">
      <span>{{ formatDay(hovered.day) }}:</span>
      <span :class="ui.reading()">
        {{ hovered.value === null ? 'not recorded' : formatCount(hovered.value) }}
      </span>
    </span>
    <span v-else :class="ui.detail()">
      <span v-if="change !== undefined" :class="ui.change()" :data-direction="direction">
        {{ formatChange(change) }}
      </span>
      <span v-if="detail">{{ detail }}</span>
    </span>
    <Sparkline
      v-if="trend && hasTrend"
      v-model:active-index="activeIndex"
      :class="ui.trend()"
      :data="trend"
      data-key="value"
      name-key="day"
      type="bar"
      :height="32"
      :min="lowest"
      :is-animation-active="false"
      :value-formatter="formatCount"
      :title="`${label}, ${trend.length} days`"
    />
  </div>
</template>
