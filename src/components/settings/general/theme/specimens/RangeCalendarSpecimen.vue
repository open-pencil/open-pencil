<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppRangeCalendar from '@/components/ui/date/AppRangeCalendar.vue'
import type { DayRange } from '@/components/ui/date/range'

import SpecimenGroup from './SpecimenGroup.vue'

/** A fixed month, so the sample never moves: a chosen span, and days before the first allowed one. */
const RANGE: DayRange = { start: '2026-03-10', end: '2026-03-14' }
const FIRST_DAY = '2026-03-04'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="selection · unavailable · outside-view">
    <AppRangeCalendar :model-value="RANGE" :min="FIRST_DAY" :label="messages.themeSampleLabel" />
  </SpecimenGroup>
</template>
