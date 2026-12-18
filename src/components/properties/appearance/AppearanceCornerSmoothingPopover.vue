<script setup lang="ts">
import {
  PopoverClose,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
  SliderRoot,
  SliderThumb,
  SliderTrack
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { MIXED } from '@open-pencil/vue/controls/node-props'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import NumberField from '@/components/inputs/NumberField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useInlineSide } from '@/components/ui/direction/inline-side'
import LeftToRight from '@/components/ui/direction/LeftToRight.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { trackPosition } from '@/components/ui/slider/track'
import sliderTheme from '@/theme/input/slider'

/** The smoothing Figma marks "iOS" on its slider: 60%, the curve of Apple's app icons. */
const IOS_SMOOTHING_PERCENT = 60

const { percent, disabled = false } = defineProps<{
  /** The selection's smoothing from 0 to 100, or mixed across the selected layers. */
  percent: number | typeof MIXED
  disabled?: boolean
}>()
const emit = defineEmits<{
  update: [percent: number]
  commit: [percent: number, previous: number]
}>()

const panels = useMessages('panels')
const common = useMessages('common')
const startSide = useInlineSide('start')
const { open, portalActive } = useRetainedPopup()
const styles = usePopoverUI({
  content: 'w-60 max-w-[calc(100vw-1rem)]',
  header: 'flex items-center justify-between border-b border-border px-3 py-2',
  body: 'flex items-start gap-2 p-3'
})
const slider = tv(sliderTheme)

// A mixed selection puts the slider at 0, as Figma's does; the field says it is mixed.
const sliderPercent = computed(() => (percent === MIXED ? 0 : percent))
const markStyle = { left: trackPosition(IOS_SMOOTHING_PERCENT / 100) }
/**
 * Ends a slide or a key step as one undo step. A key step reports its commit before the value it
 * commits, so the value is applied here first; after a drag it is already applied.
 */
function commitSlider(values: number[]) {
  const value = values[0]
  if (value === undefined) return
  const previous = sliderPercent.value
  emit('update', value)
  emit('commit', value, previous)
}

const rangeStyle = computed(() => ({
  left: '0',
  right: `calc(100% - ${trackPosition(sliderPercent.value / 100)})`
}))
</script>

<template>
  <AppPopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <IconButton
        :label="panels.cornerSmoothing"
        :active="open"
        :disabled="disabled"
        data-property="corner-smoothing"
      >
        <icon-lucide-sliders-horizontal class="size-3" />
      </IconButton>
    </PopoverTrigger>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        :side="startSide"
        align="start"
        :side-offset="8"
        :aria-label="panels.cornerSmoothing"
        :class="styles.content"
      >
        <div :class="styles.header">
          <h3 class="text-xs font-semibold text-surface">{{ panels.cornerSmoothing }}</h3>
          <PopoverClose as-child>
            <AppButton :aria-label="common.close"><icon-lucide-x class="size-3.5" /></AppButton>
          </PopoverClose>
        </div>
        <div :class="styles.body">
          <div class="flex flex-1 flex-col items-stretch gap-1 pt-1.25">
            <!-- A row, so the slider keeps its height: a column would let it shrink to nothing. -->
            <div class="flex">
              <LeftToRight>
                <SliderRoot
                  :class="slider().root()"
                  :model-value="[sliderPercent]"
                  :min="0"
                  :max="100"
                  :step="1"
                  thumb-alignment="overflow"
                  @update:model-value="
                    (values) => values?.[0] !== undefined && emit('update', values[0])
                  "
                  @value-commit="commitSlider"
                >
                  <SliderTrack :class="slider().track()">
                    <span :class="slider().mark()" :style="markStyle" />
                    <span v-if="sliderPercent > 0" :class="slider().range()" :style="rangeStyle" />
                  </SliderTrack>
                  <SliderThumb
                    :class="slider({ adjusted: sliderPercent > 0 }).thumb()"
                    :aria-label="panels.cornerSmoothing"
                  />
                </SliderRoot>
              </LeftToRight>
            </div>
            <span class="relative h-3 text-2xs text-muted">
              <span class="absolute -translate-x-1/2" :style="markStyle">{{
                panels.cornerSmoothingIOS
              }}</span>
            </span>
          </div>
          <NumberField
            class="w-14 flex-none"
            suffix="%"
            :model-value="percent"
            :min="0"
            :max="100"
            :aria-label="panels.cornerSmoothing"
            @update:model-value="emit('update', $event)"
            @commit="(value: number, previous: number) => emit('commit', value, previous)"
          />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
