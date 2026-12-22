<script setup lang="ts">
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, shallowRef } from 'vue'

import { colorToHex, contrastRatio, parseColor } from '@open-pencil/scene-graph/color'
import { BLACK, WHITE } from '@open-pencil/scene-graph/constants'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { provideColorSpace } from '@open-pencil/vue/controls/color-model'
import { useMessages } from '@open-pencil/vue/i18n'
import type { PickerCancelCause } from '@open-pencil/vue/primitives/ColorPicker'

import { accentPreference } from '@/app/shell/accent'
import {
  ACCENT_PRESET_COLORS,
  accentBaseColor,
  DEFAULT_ACCENT_PRESET
} from '@/app/shell/accent/palette'
import { ACCENT_PRESETS, type AccentPreference, type AccentPreset } from '@/app/shell/accent/schema'
import { SYSTEM_ACCENT_AVAILABLE, systemAccentColor } from '@/app/shell/accent/system'
import { activeTheme } from '@/app/shell/theme'
import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/settings/accent'

const messages = useMessages('settings')
// The accent is an interface color, sRGB whatever profile the open document has.
provideColorSpace('srgb')
const styles = tv(theme)()

const presetLabels = computed<Record<AccentPreset, string>>(() => ({
  blue: messages.value.accentBlue,
  purple: messages.value.accentPurple,
  pink: messages.value.accentPink,
  red: messages.value.accentRed,
  orange: messages.value.accentOrange,
  yellow: messages.value.accentYellow,
  green: messages.value.accentGreen,
  graphite: messages.value.accentGraphite
}))

/**
 * The value the swatches show as chosen: a preset's name, `system`, or none for a custom one. A
 * browser has no system swatch, and its system accent is the default, so that one shows chosen.
 */
const SYSTEM = 'system'
const THEME = 'theme'
const selectedPreset = computed(() => {
  const preference = accentPreference.value
  if (preference.kind === 'theme') return THEME
  if (preference.kind === 'preset') return preference.preset
  if (preference.kind !== 'system') return undefined
  return SYSTEM_ACCENT_AVAILABLE ? SYSTEM : DEFAULT_ACCENT_PRESET
})
/** The theme's swatch shows the accent the theme in effect picked. */
const themeColor = computed(() => parseColor(activeTheme.value.accent))
const themeSwatchStyle = computed(() => glyphStyle(themeColor.value))
/** The system swatch shows the accent it follows, the default one where the desktop sets none. */
const systemColor = computed(() => accentBaseColor({ kind: 'system' }, systemAccentColor.value))
/** Its display glyph in white or black, whichever stands out more on a light or dark accent. */
const systemSwatchStyle = computed(() => glyphStyle(systemColor.value))

/** A swatch of `color` whose glyph is white or black, whichever stands out on it. */
function glyphStyle(color: Color) {
  return {
    background: colorToHex(color),
    color: colorToHex(contrastRatio(WHITE, color) >= contrastRatio(BLACK, color) ? WHITE : BLACK)
  }
}
const custom = computed(() => accentPreference.value.kind === 'custom')
const customBackground = computed(() =>
  accentPreference.value.kind === 'custom' ? accentPreference.value.color : undefined
)
const customColor = computed(() =>
  accentBaseColor(accentPreference.value, systemAccentColor.value, themeColor.value)
)

function selectPreset(value: unknown): void {
  if (value === THEME) {
    accentPreference.value = { kind: 'theme' }
    return
  }
  if (value === SYSTEM) {
    accentPreference.value = { kind: 'system' }
    return
  }
  const preset = ACCENT_PRESETS.find((candidate) => candidate === value)
  if (preset) accentPreference.value = { kind: 'preset', preset }
}

/** The accent before the custom picker opened, restored when Escape closes it. */
const beforeEdit = shallowRef<AccentPreference | null>(null)
/** The accent as the last finished change left it, a preset or a custom colour. */
const settled = shallowRef<AccentPreference | null>(null)

function onPickerOpenChange(open: boolean): void {
  beforeEdit.value = open ? { ...accentPreference.value } : null
  settled.value = beforeEdit.value
}

function onCustomColor(color: Color): void {
  accentPreference.value = { kind: 'custom', color: colorToHex(color) }
}

function onCommit(): void {
  settled.value = { ...accentPreference.value }
}

/**
 * A press put back returns to the accent the last finished change left, so a preset stays a
 * preset; Escape closing the picker returns to the accent it opened with.
 */
function onCancel(cause: PickerCancelCause): void {
  const restore = cause === 'escape' ? beforeEdit.value : settled.value
  if (restore) accentPreference.value = restore
}
</script>

<template>
  <div :class="styles.root()" data-test-id="settings-accent">
    <RadioGroupRoot
      :model-value="selectedPreset"
      :aria-label="messages.accentColor"
      orientation="horizontal"
      :class="styles.presets()"
      @update:model-value="selectPreset"
    >
      <Tip as-child :label="messages.accentFromTheme">
        <RadioGroupItem
          :value="THEME"
          :aria-label="messages.accentFromTheme"
          data-test-id="settings-accent-theme"
          :class="[styles.swatch(), styles.system()]"
          :style="themeSwatchStyle"
        >
          <icon-lucide-palette :class="styles.systemIcon()" aria-hidden="true" />
        </RadioGroupItem>
      </Tip>
      <Tip v-if="SYSTEM_ACCENT_AVAILABLE" as-child :label="messages.accentSystem">
        <RadioGroupItem
          :value="SYSTEM"
          :aria-label="messages.accentSystem"
          data-test-id="settings-accent-system"
          :class="[styles.swatch(), styles.system()]"
          :style="systemSwatchStyle"
        >
          <icon-lucide-monitor :class="styles.systemIcon()" aria-hidden="true" />
        </RadioGroupItem>
      </Tip>
      <Tip v-for="preset in ACCENT_PRESETS" :key="preset" as-child :label="presetLabels[preset]">
        <RadioGroupItem
          :value="preset"
          :aria-label="presetLabels[preset]"
          :data-test-id="`settings-accent-${preset}`"
          :class="styles.swatch()"
          :style="{ background: ACCENT_PRESET_COLORS[preset] }"
        />
      </Tip>
    </RadioGroupRoot>

    <Tip :label="messages.accentCustom">
      <ColorPicker
        :color="customColor"
        :eyedropper="false"
        escape-reverts
        @update="onCustomColor"
        @open-change="onPickerOpenChange"
        @commit="onCommit"
        @cancel="onCancel"
      >
        <template #trigger>
          <button
            type="button"
            :aria-label="messages.accentCustom"
            :aria-pressed="custom"
            :data-active="custom"
            data-test-id="settings-accent-custom"
            :class="styles.custom()"
            :style="{ background: customBackground }"
          />
        </template>
      </ColorPicker>
    </Tip>
  </div>
</template>
