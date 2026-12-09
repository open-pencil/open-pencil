<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { isSprite, readSprite, spriteOf, type SpriteColor } from '@open-pencil/scene-graph/sprite'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import PaintField from '@/components/inputs/PaintField.vue'
import PaintValue from '@/components/properties/paint/PaintValue.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'
import { solidFill } from '@/components/ui/paint/swatch-trigger'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import spriteSectionTheme from '@/theme/sprite/section'

/**
 * The color the pixel tools draw in, and the palette of the sprite they draw in: the one holding
 * the selected layer, or with nothing selected the first on the page. Its frames are on the
 * timeline under the canvas.
 */
const store = useEditorStore()
const panels = useMessages('panels')
const ui = tv(spriteSectionTheme)()

function firstSprite(parentId: string): SceneNode | undefined {
  for (const node of store.graph.getChildren(parentId)) {
    if (isSprite(node)) return node
    const inside = firstSprite(node.id)
    if (inside) return inside
  }
  return undefined
}

const spriteNode = useSceneComputed(() => {
  const selected = store.getSelectedNodes().at(0)
  // A selection outside any sprite is not drawn into, so the section stays away.
  if (selected) return spriteOf(store.graph, selected.id)
  return firstSprite(store.state.currentPageId)
})
const sprite = useSceneComputed(() => (spriteNode.value ? readSprite(spriteNode.value) : undefined))

const color = computed(() => store.state.pixelColor)
const fill = computed(() => solidFill(color.value))

function fromSpriteColor({ r, g, b, a }: SpriteColor): Color {
  return { r: r / 255, g: g / 255, b: b / 255, a: a / 255 }
}

function isCurrent(entry: SpriteColor): boolean {
  const current = color.value
  return [
    entry.r - current.r * 255,
    entry.g - current.g * 255,
    entry.b - current.b * 255,
    entry.a - current.a * 255
  ].every((difference) => Math.abs(difference) < 0.5)
}
</script>

<template>
  <PanelSection v-if="sprite" :label="panels.sprite" data-test-id="sprite-section">
    <PaintField
      :opacity="color.a"
      :opacity-label="panels.opacity"
      @update:opacity="(alpha: number) => store.setPixelColor({ ...color, a: alpha })"
    >
      <template #preview>
        <ColorPicker :color="color" @update="store.setPixelColor">
          <template #trigger>
            <FillSwatchTrigger :fill="fill" :label="panels.pixelColor" />
          </template>
        </ColorPicker>
      </template>
      <template #value>
        <PaintValue :color="color" :label="panels.pixelColor" @update="store.setPixelColor" />
      </template>
    </PaintField>
    <div
      v-if="sprite.palette.length > 0"
      :class="ui.palette()"
      :aria-label="panels.palette"
      role="group"
    >
      <Tip v-for="(entry, index) in sprite.palette" :key="index" :label="entry.name ?? `#${index}`">
        <button
          type="button"
          :class="ui.swatch()"
          :style="{
            backgroundColor: `rgb(${entry.color.r} ${entry.color.g} ${entry.color.b} / ${entry.color.a / 255})`
          }"
          :aria-label="entry.name ?? `#${index}`"
          :data-current="isCurrent(entry.color) || undefined"
          @click="store.setPixelColor(fromSpriteColor(entry.color))"
        />
      </Tip>
    </div>
  </PanelSection>
</template>
