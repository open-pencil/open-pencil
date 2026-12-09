<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  readPixelLayer,
  shownPixelLayer,
  spriteFrameAt,
  spriteFrameStart,
  type PixelCel
} from '@open-pencil/scene-graph/sprite'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'
import { layerIconFields } from '@open-pencil/vue/primitives/LayerTree'

import { nodeIcon } from '@/components/icons'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * A sprite's layers on the timeline, topmost first as a pixel-art editor lists them, each with a
 * bar per frame it has a cel in. A click on a frame shows it at the playhead and picks the layer.
 */
const { store, ui, frameId, sprite, scale, playhead, labels } = useMotionTimeline()
const styles = motionTimelineStyles()

interface SpriteRow {
  node: SceneNode
  depth: number
  group: boolean
  /** By frame; none for a group. */
  cels: ReadonlyMap<number, PixelCel>
}

const rows = useSceneComputed<SpriteRow[]>(() => {
  const spriteNode = frameId.value ? store.graph.getNode(frameId.value) : undefined
  const data = sprite.value
  if (!spriteNode || !data) return []
  const rows: SpriteRow[] = []
  const visit = (parentId: string, depth: number) => {
    for (const node of store.graph.getChildren(parentId).toReversed()) {
      const stored = readPixelLayer(node)
      if (!stored) continue
      // The shown frame's cel is the one the layer draws now, drawn on since it was stored.
      const layer = shownPixelLayer(spriteNode, data, node, stored)
      const group = layer.kind === 'GROUP'
      rows.push({ node, depth, group, cels: new Map(layer.cels.map((cel) => [cel.frame, cel])) })
      // A folded group's layers stay out of the list, as the layers panel folds them.
      if (group && !ui.collapsed.value.has(node.id)) visit(node.id, depth + 1)
    }
  }
  visit(spriteNode.id, 0)
  return rows
})

/** Each frame's span on the timeline, in seconds. */
const frames = computed(() => {
  const data = sprite.value
  if (!data) return []
  return data.frames.map((_, index) => ({
    index,
    start: spriteFrameStart(data, index),
    end: spriteFrameStart(data, index + 1)
  }))
})

const shown = computed(() => (sprite.value ? spriteFrameAt(sprite.value, playhead.time.value) : 0))

function show(row: SpriteRow, frame: number) {
  const data = sprite.value
  if (!data) return
  playhead.seek(spriteFrameStart(data, frame))
  store.select([row.node.id])
}

/** Folds or unfolds a group's layers, with the timeline's folded rows. */
function toggle(row: SpriteRow) {
  const collapsed = new Set(ui.collapsed.value)
  if (!collapsed.delete(row.node.id)) collapsed.add(row.node.id)
  ui.collapsed.value = collapsed
}

function frameLabel(row: SpriteRow, frame: number): string {
  const cel = row.cels.get(frame)
  const text = labels.messages.value
  if (cel?.link !== undefined) {
    return text.linkedFrame({ frame: String(frame + 1), source: String(cel.link + 1) })
  }
  return text.spriteFrame({ frame: String(frame + 1) })
}
</script>

<template>
  <div :class="styles.body()">
    <div :class="styles.tree()" role="list" :aria-label="labels.messages.value.spriteLayers">
      <div
        v-for="row in rows"
        :key="row.node.id"
        role="listitem"
        :class="styles.row()"
        :data-current="store.state.selectedIds.has(row.node.id) || undefined"
        :data-expanded="(row.group && !ui.collapsed.value.has(row.node.id)) || undefined"
      >
        <div
          :class="styles.head({ class: styles.layerHead() })"
          :style="{ paddingInlineStart: `calc(0.375rem + ${row.depth}rem)` }"
          @click="store.select([row.node.id])"
        >
          <button
            v-if="row.group"
            type="button"
            tabindex="-1"
            :class="styles.disclosure()"
            :aria-label="
              ui.collapsed.value.has(row.node.id)
                ? labels.messages.value.expandLayer
                : labels.messages.value.collapseLayer
            "
            @click.stop="toggle(row)"
          >
            <icon-lucide-chevron-right data-direction="reading" :class="styles.disclosureIcon()" />
          </button>
          <span v-else :class="styles.disclosure()" />
          <component :is="nodeIcon(layerIconFields(row.node))" :class="styles.layerIcon()" />
          <span :class="styles.name()">{{ row.node.name }}</span>
        </div>
        <div :class="styles.lane()" dir="ltr">
          <template v-if="!row.group">
            <button
              v-for="frame in frames"
              :key="frame.index"
              type="button"
              tabindex="-1"
              data-slot="preset"
              :class="row.cels.has(frame.index) ? styles.celBar() : styles.emptyCel()"
              :data-picked="frame.index === shown || undefined"
              :aria-label="frameLabel(row, frame.index)"
              :style="{
                left: `${scale.x(frame.start) + 1}px`,
                width: `${Math.max(4, scale.x(frame.end) - scale.x(frame.start) - 2)}px`
              }"
              @click="show(row, frame.index)"
            >
              <icon-lucide-link
                v-if="row.cels.get(frame.index)?.link !== undefined"
                :class="styles.linkedCel()"
                aria-hidden="true"
              />
            </button>
          </template>
        </div>
      </div>
      <div :class="styles.lanesOverlay()" dir="ltr" aria-hidden="true">
        <span
          :class="styles.playheadLine()"
          :style="{ left: `${scale.x(playhead.time.value)}px` }"
        />
      </div>
    </div>
  </div>
</template>
