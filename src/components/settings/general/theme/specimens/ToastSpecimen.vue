<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import type { ProgressAmount } from '@/components/ui/feedback/progress'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import { useToastUI, type ToastProgressState } from '@/components/ui/feedback/toast'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

/** How far along each progress state's sample is; unmeasured work has no value. */
const AMOUNTS: Record<ToastProgressState, ProgressAmount | null> = {
  none: null,
  determinate: { value: 3, max: 5 },
  indeterminate: {}
}
const SEVERITIES = ['warning', 'error'] as const

/**
 * Toasts drawn in place from their own classes: a real toast lives in the toast region and closes
 * on a timer, so the samples are its parts with the controls it would hold.
 */
const messages = useMessages('settings')
const common = useMessages('common')
const plain = useToastUI({ variants: { trailing: false } }).classes
const trailing = useToastUI({ variants: { trailing: true } }).classes
const progress = variantValues<ToastProgressState>(THEMED_COMPONENTS.toast, 'progress').map(
  (state) => ({
    state,
    amount: AMOUNTS[state],
    classes: useToastUI({ variants: { progress: state } }).classes
  })
)
</script>

<template>
  <SpecimenGroup label="trailing: false" layout="column">
    <div :class="plain.root">
      <div :class="plain.content">
        <p :class="plain.message">
          {{ messages.themeSampleText }}<span :class="plain.count">×3</span>
        </p>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="trailing: true" layout="column">
    <div :class="trailing.root">
      <div :class="trailing.content">
        <p :class="trailing.message">{{ messages.themeSampleText }}</p>
      </div>
      <AppButton color="primary" variant="soft" :class="trailing.action">{{
        messages.themeSampleAction
      }}</AppButton>
    </div>
    <div v-for="severity in SEVERITIES" :key="severity" :class="trailing.root">
      <SeverityIcon :severity="severity" :class="trailing.icon" />
      <div :class="trailing.content">
        <p :class="trailing.message">{{ messages.themeSampleText }}</p>
      </div>
      <div :class="trailing.controls">
        <IconButton size="sm" :label="common.copy"
          ><icon-lucide-copy class="size-3.5"
        /></IconButton>
        <IconButton size="sm" :label="common.close"><icon-lucide-x class="size-3.5" /></IconButton>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="progress" layout="column">
    <div v-for="{ state, amount, classes } in progress" :key="state" :class="classes.root">
      <icon-lucide-loader-2 v-if="amount" :class="classes.icon" />
      <div :class="classes.content">
        <p :class="classes.message">{{ state }}</p>
        <AppProgress
          v-if="amount"
          :amount="amount"
          :label="messages.themeSampleValue"
          :class="classes.progress"
        />
      </div>
    </div>
  </SpecimenGroup>
</template>
