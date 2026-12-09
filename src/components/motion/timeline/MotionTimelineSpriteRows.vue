<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  readPixelLayer,
  spriteFrameAt,
  spriteFrameStart,
  type PixelCel
} from '@open-pencil/scene-graph/sprite'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { nodeIcon } from '@/components/icons'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * A sprite's layers on the timeline, topmost first as a pixel-art editor lists them, each with a
 * bar per frame it has a cel in. A click on a frame shows it at the playhead and picks the layer.
 */
const { store, frameId, sprite, scale, playhead, labels } = useMotionTimeline()
const styles = motionTimelineStyles()

interface SpriteRow {
  node: SceneNode
  depth: number
  group: boolean
  /** By frame; none for a group. */
  cels: ReadonlyMap<number, PixelCel>
}

const rows = useSceneComputed<SpriteRow[]>(() => {
  const id = frameId.value
  if (!id) return []
  const rows: SpriteRow[] = []
  const visit = (parentId: string, depth: number) => {
    for (const node of store.graph.getChildren(parentId).toReversed()) {
      const layer = readPixelLayer(node)
      if (!layer) continue
      rows.push({
        node,
        depth,
        group: layer.kind === 'GROUP',
        cels: new Map(layer.cels.map((cel) => [cel.frame, cel]))
      })
      if (layer.kind === 'GROUP') visit(node.id, depth + 1)
    }
  }
  visit(id, 0)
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
      >
        <div
          :class="styles.head({ class: styles.layerHead() })"
          :style="{ paddingInlineStart: `${row.depth * 0.75}rem` }"
          @click="store.select([row.node.id])"
        >
          <component :is="nodeIcon(row.node)" :class="styles.layerIcon()" />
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
