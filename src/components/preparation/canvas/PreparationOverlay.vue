<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { ProgressRoot } from 'reka-ui'
import { computed, ref } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import type { EditorPreparation } from '@/app/editor/preparation/types'
import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import { preparationLabel, preparationPercent } from '@/components/preparation/presentation'

const { preparation } = defineProps<{ preparation: EditorPreparation }>()
const files = useMessages('files')
const common = useMessages('common')
const { locale } = useLocale()
const label = computed(() =>
  preparation.kind === 'storage-open' && preparation.phase === 'reading' && preparation.progress
    ? common.value.downloading
    : preparationLabel(preparation, files.value)
)
const progressValue = computed(() => preparationPercent(preparation.progress))
const amount = computed(() => {
  const p = preparation.progress
  if (!p || p.total <= 0) return ''
  if (p.unit !== 'bytes') return `${p.completed} / ${p.total}`
  const divisor = p.total >= 1e6 ? 1e6 : p.total >= 1e3 ? 1e3 : 1
  const formatter = new Intl.NumberFormat(locale.value, {
    style: 'unit',
    unit: divisor === 1e6 ? 'megabyte' : divisor === 1e3 ? 'kilobyte' : 'byte',
    maximumFractionDigits: 1
  })
  return [p.completed, p.total].map((n) => formatter.format(n / divisor)).join(' / ')
})
const now = ref(performance.now())
useIntervalFn(() => {
  now.value = performance.now()
}, 1000)
const elapsed = computed(() => {
  const seconds = Math.max(0, Math.floor((now.value - preparation.startedAt) / 1000))
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
})
</script>

<template>
  <Transition leave-active-class="transition-opacity duration-300" leave-to-class="opacity-0">
    <div
      data-test-id="canvas-loading"
      role="status"
      aria-live="polite"
      :aria-label="label"
      class="absolute inset-0 z-50 flex items-center justify-center bg-canvas p-5"
    >
      <div class="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <BrandMark variant="app-icon" :appearance="resolvedAppTheme" decorative class="size-12" />
        <div class="w-full space-y-1">
          <p
            v-if="preparation.subject"
            class="truncate text-base font-semibold text-surface"
            :title="preparation.subject"
          >
            {{ preparation.subject }}
          </p>
          <p
            v-if="preparation.detail && preparation.detail !== preparation.subject"
            class="truncate text-xs text-surface/65"
          >
            {{ preparation.detail }}
          </p>
        </div>
        <div class="w-full space-y-2 tabular-nums">
          <div class="flex items-center justify-between gap-2 text-sm font-medium text-surface">
            <span>{{ label }}</span>
            <span v-if="progressValue !== null">{{ progressValue }}%</span>
          </div>
          <ProgressRoot
            :model-value="progressValue"
            :aria-label="label"
            class="h-2 w-full overflow-hidden rounded-full bg-surface/10"
          >
            <div
              v-if="progressValue === null"
              class="h-full w-2/5 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-primary motion-reduce:animate-none"
            />
            <div
              v-else
              class="h-full w-full origin-left rounded-full bg-primary transition-transform duration-150 motion-reduce:transition-none"
              :style="{ transform: `scaleX(${progressValue / 100})` }"
            />
          </ProgressRoot>
          <div
            class="flex items-center justify-between gap-2 text-xs text-surface/70"
            aria-live="off"
          >
            <span>{{ amount }}</span>
            <span class="inline-flex items-center gap-1" role="timer"
              ><icon-lucide-clock class="size-3" />{{ elapsed }}</span
            >
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>
