<script setup lang="ts">
import { platform } from '@tauri-apps/plugin-os'
import { useDevicePixelRatio, useElementBounding, useWindowFocus } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { onBeforeUnmount, shallowRef, watchEffect, type StyleValue } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { windowState } from '@/app/shell/title-bar'
import {
  closeWindow,
  maximizeHovered,
  minimizeWindow,
  setMaximizeButtonBounds,
  SNAP_LAYOUTS,
  toggleMaximizeWindow
} from '@/app/shell/title-bar/controls'
import type { WindowButton } from '@/app/shell/title-bar/layout'
import windowControlsTheme from '@/theme/tabs/window-controls'

/** The buttons to draw, in order, as the system lays them out on this side of the tab bar. */
const { buttons, side } = defineProps<{ buttons: WindowButton[]; side: 'left' | 'right' }>()

const menu = useMessages('menu')
const look = platform() === 'windows' ? 'windows' : 'linux'
const styles = tv(windowControlsTheme)
const base = styles({ look, side })
// GNOME's title buttons fade while their window is in the background.
const focused = useWindowFocus()

/**
 * Windows 11's caption buttons are 46 px wide with 10 px Segoe glyphs at any interface scale;
 * Segoe Fluent Icons ships with Windows 11 and Segoe MDL2 Assets with Windows 10.
 */
const WINDOWS_BUTTON: StyleValue = { width: '46px' }
const WINDOWS_GLYPH: StyleValue = {
  fontFamily: '"Segoe Fluent Icons", "Segoe MDL2 Assets"',
  fontSize: '10px'
}
const WINDOWS_GLYPHS = { minimize: '', maximize: '', restore: '', close: '' }

// Windows' snap layouts need the maximize button's place in the window (`controls.ts`).
const maximizeButton = shallowRef<HTMLElement | null>(null)
function setMaximizeButton(element: unknown): void {
  maximizeButton.value = element instanceof HTMLElement ? element : null
}
const bounds = useElementBounding(maximizeButton)
const { pixelRatio } = useDevicePixelRatio()
if (SNAP_LAYOUTS) {
  watchEffect(() => {
    const ratio = pixelRatio.value
    const width = Math.round(bounds.width.value * ratio)
    setMaximizeButtonBounds(
      width > 0
        ? {
            x: Math.round(bounds.left.value * ratio),
            y: Math.round(bounds.top.value * ratio),
            width,
            height: Math.round(bounds.height.value * ratio)
          }
        : null
    )
  })
  onBeforeUnmount(() => setMaximizeButtonBounds(null))
}
</script>

<template>
  <div
    data-slot="window-controls"
    data-tauri-drag-region="false"
    :data-backdrop="!focused || undefined"
    :class="base.root()"
  >
    <div dir="ltr" :class="base.buttons()">
      <template v-for="button in buttons" :key="button">
        <button
          v-if="button === 'minimize'"
          type="button"
          tabindex="-1"
          data-test-id="window-minimize"
          :aria-label="menu.minimizeWindow"
          :class="base.button()"
          :style="look === 'windows' ? WINDOWS_BUTTON : undefined"
          @click="minimizeWindow"
        >
          <span v-if="look === 'windows'" aria-hidden="true" :style="WINDOWS_GLYPH">{{
            WINDOWS_GLYPHS.minimize
          }}</span>
          <icon-lucide-minus v-else :class="base.icon()" />
        </button>
        <button
          v-else-if="button === 'maximize'"
          :ref="setMaximizeButton"
          type="button"
          tabindex="-1"
          data-test-id="window-maximize"
          :aria-label="windowState.maximized ? menu.restoreWindow : menu.maximizeWindow"
          :data-hovered="maximizeHovered || undefined"
          :class="base.button()"
          :style="look === 'windows' ? WINDOWS_BUTTON : undefined"
          @click="toggleMaximizeWindow"
        >
          <span v-if="look === 'windows'" aria-hidden="true" :style="WINDOWS_GLYPH">{{
            windowState.maximized ? WINDOWS_GLYPHS.restore : WINDOWS_GLYPHS.maximize
          }}</span>
          <icon-lucide-copy v-else-if="windowState.maximized" :class="base.icon()" />
          <icon-lucide-square v-else :class="base.icon()" />
        </button>
        <button
          v-else
          type="button"
          tabindex="-1"
          data-test-id="window-close"
          :aria-label="menu.closeWindow"
          :class="styles({ look, side, danger: look === 'windows' }).button()"
          :style="look === 'windows' ? WINDOWS_BUTTON : undefined"
          @click="closeWindow"
        >
          <span v-if="look === 'windows'" aria-hidden="true" :style="WINDOWS_GLYPH">{{
            WINDOWS_GLYPHS.close
          }}</span>
          <icon-lucide-x v-else :class="base.icon()" />
        </button>
      </template>
    </div>
  </div>
</template>
