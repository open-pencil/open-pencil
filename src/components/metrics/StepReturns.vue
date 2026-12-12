<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { PING_STEP_STARTS } from '@open-pencil/feedback/contract'

import { formatCount, formatPercent } from '@/app/metrics/format'
import { metricsStepReturnsTheme } from '@/theme/metrics/dashboard'

import type { StepEntries } from './types'

const metricsStepReturns = tv(metricsStepReturnsTheme)

/**
 * Retention over every install, from the anonymous pings: of the installs that had their first
 * day with a ping in the range, the share that reached their second, third, fifth, and ninth.
 * Entries in the range stand in for the cohort, which holds while installs arrive at a steady
 * pace; a short range reads low on later days, as its newest installs have had no time yet.
 */
const { entries } = defineProps<{ entries: StepEntries[] }>()

const ui = metricsStepReturns()
/** The steps shown, by their position in `PING_STEPS`: days 2, 3, 5, and 9. */
const STEPS = [1, 2, 3, 4] as const
const APP_NAMES: Record<string, string> = { desktop: 'Desktop', web: 'Web' }

const rows = computed(() =>
  entries.flatMap(({ app, entered }) => {
    const first = entered[0] ?? 0
    if (!first) return []
    return [
      {
        app: APP_NAMES[app] ?? app,
        first,
        reached: STEPS.map((step) => formatPercent((entered[step] ?? 0) / first))
      }
    ]
  })
)
</script>

<template>
  <div :class="ui.root()">
    <h4 :class="ui.heading()">All installs: days used</h4>
    <p :class="ui.note()">
      Of the installs that started in the range, the share that used the app on at least that many
      days, however far apart. Short ranges read low.
    </p>
    <table v-if="rows.length" :class="ui.table()">
      <thead>
        <tr :class="ui.row()">
          <th :class="ui.name()" scope="col">App</th>
          <th :class="ui.number()" scope="col">Started</th>
          <th v-for="step in STEPS" :key="step" :class="ui.number()" scope="col">
            {{ PING_STEP_STARTS[step] }}+ days
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.app" :class="ui.row()">
          <td :class="ui.name()">{{ row.app }}</td>
          <td :class="ui.number()">{{ formatCount(row.first) }}</td>
          <td v-for="(share, index) in row.reached" :key="index" :class="ui.number()">
            {{ share }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else :class="ui.note()">No install started in this range</p>
  </div>
</template>
