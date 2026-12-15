<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'vccs'
import { computed } from 'vue'

import { formatCount, formatPercent } from '@/app/metrics/format'
import { pooledRetention } from '@/app/metrics/retention'
import type { RetentionCohort } from '@/app/metrics/retention'
import { metricsRetentionTheme } from '@/theme/metrics/dashboard'

const metricsRetention = tv(metricsRetentionTheme)

/**
 * How many installs come back: Day 1, 7, and 30 as numbers, then the whole curve. A day no first
 * day in the range is old enough for asks for a range that starts earlier.
 */
const { cohorts } = defineProps<{ cohorts: RetentionCohort[] }>()

const ui = metricsRetention()
const points = computed(() =>
  pooledRetention(cohorts).map((point) => ({
    ...point,
    label: point.day === 0 ? 'First day' : `+${point.day}d`
  }))
)
const HEADLINE_DAYS = [1, 7, 30]
const headline = computed(() =>
  HEADLINE_DAYS.map((day) => {
    const point = points.value.find((candidate) => candidate.day === day)
    return point
      ? { day, value: formatPercent(point.share), empty: false }
      : { day, value: 'needs an earlier start', empty: true }
  })
)
const formatShare = (value: unknown) => (typeof value === 'number' ? formatPercent(value) : '')
// The tooltip hands each row back untyped, so the install count is read through a guard.
const installsOf = (row: unknown) =>
  typeof row === 'object' && row !== null && 'installs' in row && typeof row.installs === 'number'
    ? row.installs
    : 0
const tooltipValue = (value: unknown, _name: unknown, item: { payload?: unknown }) =>
  `${formatShare(value)} of ${formatCount(installsOf(item.payload))} installs`
</script>

<template>
  <div :class="ui.root()">
    <h4 :class="ui.heading()">Installs sharing stats: back N days later</h4>
    <p :class="ui.note()">
      Of the installs first seen in the range, the share that used the app exactly that many days
      after their first day. Only the installs that share stats.
    </p>
    <dl :class="ui.stats()">
      <div v-for="stat in headline" :key="stat.day" :class="ui.stat()">
        <dt :class="ui.statLabel()">
          {{ stat.day === 1 ? '1 day later' : `${stat.day} days later` }}
        </dt>
        <dd :class="ui.statValue()" :data-empty="stat.empty">{{ stat.value }}</dd>
      </div>
    </dl>
    <LineChart
      :data="points"
      :height="180"
      :margin="{ top: 8, right: 8, bottom: 0, left: 0 }"
      :is-animation-active="false"
      class="text-2xs"
      title="Share of installs that came back, by days since first seen"
    >
      <CartesianGrid :vertical="false" />
      <XAxis data-key="label" :tick-line="false" :axis-line="false" :tick-margin="8" />
      <YAxis
        :width="40"
        :domain="[0, 1]"
        :ticks="[0, 0.25, 0.5, 0.75, 1]"
        :tick-line="false"
        :axis-line="false"
        :tick-formatter="formatShare"
      />
      <Tooltip :formatter="tooltipValue" />
      <Line
        data-key="share"
        name="Came back"
        type="monotone"
        stroke="var(--color-chart-1)"
        :stroke-width="2"
        :dot="{ r: 4, fill: 'var(--color-chart-1)', stroke: 'var(--color-panel)', strokeWidth: 2 }"
      />
    </LineChart>
  </div>
</template>
