<script setup lang="ts">
import type { LottieLeftOut } from '@open-pencil/scene-graph/lottie'
import { useLottie } from '@open-pencil/vue/controls/lottie'
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

const panels = useMessages('panels')
const { lottie, duration, modified, canReset, reset, detach } = useLottie()

/** The message naming each thing the import can leave out. */
const LEFT_OUT_MESSAGES = {
  mask: 'lottieLeftOutMask',
  matte: 'lottieLeftOutMatte',
  effect: 'lottieLeftOutEffect',
  text: 'lottieLeftOutText',
  'missing-image': 'lottieLeftOutMissingImage',
  'layer-kind': 'lottieLeftOutLayerKind',
  'time-remap': 'lottieLeftOutTimeRemap',
  'shape-morph': 'lottieLeftOutShapeMorph',
  skew: 'lottieLeftOutSkew',
  trim: 'lottieLeftOutTrim',
  'trim-offset': 'lottieLeftOutTrimOffset',
  gradient: 'lottieLeftOutGradient',
  repeater: 'lottieLeftOutRepeater',
  'merged-path': 'lottieLeftOutMergedPath',
  'rounded-corners': 'lottieLeftOutRoundedCorners',
  'offset-path': 'lottieLeftOutOffsetPath',
  'zig-zag': 'lottieLeftOutZigZag',
  twist: 'lottieLeftOutTwist',
  'pucker-bloat': 'lottieLeftOutPuckerBloat'
} as const satisfies Record<LottieLeftOut, string>

/** A length of time as the panel shows it, to a hundredth of a second at most. */
const seconds = (value: number) => String(Math.round(value * 100) / 100)
</script>

<template>
  <PanelSection v-if="lottie" :label="panels.lottie">
    <template #actions>
      <span v-if="modified" class="me-1 text-2xs text-muted" data-property="lottie-modified">
        {{ panels.lottieModified }}
      </span>
      <IconButton v-if="modified && canReset" :label="panels.resetLottie" @click="reset">
        <icon-lucide-rotate-ccw class="size-3.5" />
      </IconButton>
      <IconButton :label="panels.detachLottie" @click="detach">
        <icon-lucide-unlink class="size-3.5" />
      </IconButton>
    </template>
    <p class="text-xs text-surface" data-property="lottie-timing">
      {{ panels.lottieTiming({ duration: seconds(duration), frameRate: lottie.frameRate }) }}
    </p>
    <template v-if="lottie.leftOut?.length">
      <p class="mt-1.5 text-2xs text-muted">{{ panels.lottieLeftOut }}</p>
      <ul class="mt-0.5 text-2xs text-surface" data-property="lottie-left-out">
        <li v-for="feature in lottie.leftOut" :key="feature">
          {{ panels[LEFT_OUT_MESSAGES[feature]] }}
        </li>
      </ul>
    </template>
  </PanelSection>
</template>
