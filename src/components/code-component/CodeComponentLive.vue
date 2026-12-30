<script setup lang="ts">
import { onScopeDispose, ref, useTemplateRef, watch } from 'vue'

import type { ComponentHost, ComponentMount } from '@open-pencil/code-components'
import type { HostWheel, SlotPlace } from '@open-pencil/code-components/schema'
import {
  codeComponentKey,
  codeSlotPlaceholderId,
  codeSlotPlaceholderLayer
} from '@open-pencil/scene-graph/code-components'
import { createMutex } from '@open-pencil/std/async'
import { errorMessage } from '@open-pencil/std/errors'
import type { CodeComponentViewProps } from '@open-pencil/vue/canvas'

import { componentHostName, createNamedHost } from '@/app/code/components/host'
import { useEditorStore } from '@/app/editor/active-store'

/**
 * A code component running live: mounted in a sandboxed frame that fills its layer's box, so it
 * keeps its own state and answers the pointer and keyboard as it would in a page. Its slot
 * content is a box of each slot layer's size, which the island draws the layer over wherever the
 * component shows it.
 */
const { component, slots, onSlotsPlaced } = defineProps<CodeComponentViewProps>()

const store = useEditorStore()
const frame = useTemplateRef<HTMLElement>('frame')
const failure = ref<string | null>(null)
/** The frame the component runs in, with the name of the host it is. */
let host: { name: string; frame: ComponentHost } | undefined
let mount: ComponentMount | undefined
/** The file mounted, by its name and text or its module: other props reach it as an update. */
let mounted = ''

const boxes = () => slots.map((box) => ({ ...box, id: codeSlotPlaceholderId(box.id) }))

/**
 * What the frame passes on from the component, which keeps the keys and wheel gestures over it
 * to itself: the wheel is given to `container` as the page's own event, so the island passes it
 * to the canvas. A frame whose page loaded again holds nothing, so the component is mounted in
 * it again.
 */
function frameEvents(container: HTMLElement) {
  return {
    // Escape the component left alone leaves preview, as it does pressed on the page.
    onEscape: () => void store.leaveCanvasView(),
    onWheel: (wheel: HostWheel) =>
      container.dispatchEvent(
        new WheelEvent('wheel', { ...wheel, bubbles: true, cancelable: true })
      ),
    onSlots: (places: SlotPlace[]) =>
      onSlotsPlaced?.(
        new Map(places.map(({ id, x, y }) => [codeSlotPlaceholderLayer(id) ?? id, { x, y }]))
      ),
    onReloaded: () => {
      mount = undefined
      mounted = ''
      void turns.run(() => show(container))
    }
  }
}

/** Shows the component as it is now; a change made while one is shown waits its turn. */
const turns = createMutex()
let disposed = false

async function show(container: HTMLElement) {
  if (disposed) return
  try {
    const name = componentHostName(component)
    if (host?.name !== name) {
      // Another host's frame takes the place of this one, with whatever it had mounted.
      host?.frame.dispose()
      mount = undefined
      mounted = ''
      host = { name, frame: createNamedHost(name, { container, ...frameEvents(container) }) }
    }
    const file = [component.filename, component.source, component.module, component.export].join(
      '\0'
    )
    if (mount && mounted === file) {
      await mount.update(component.props, boxes())
    } else {
      const previous = mount
      // Taken down whether or not the next one mounts, so a file that fails leaves none behind.
      mount = undefined
      mounted = ''
      await previous?.unmount()
      mount = await host.frame.mount(component, component.props, boxes())
      mounted = file
    }
    failure.value = null
  } catch (error) {
    failure.value = errorMessage(error)
  }
}

watch(
  // Its key, as the island makes both anew whenever it draws, also as slot content moves.
  [frame, () => codeComponentKey(component, slots)],
  ([container]) => {
    if (container) void turns.run(() => show(container))
  },
  { immediate: true, flush: 'post' }
)
onScopeDispose(() => {
  disposed = true
  host?.frame.dispose()
  onSlotsPlaced?.(undefined)
})
</script>

<template>
  <div ref="frame" data-code-component-live style="position: absolute; inset: 0">
    <p
      v-if="failure"
      style="
        position: absolute;
        inset: 0;
        margin: 0;
        padding: 8px;
        overflow: auto;
        font:
          12px/1.4 ui-monospace,
          monospace;
        color: #b42318;
        background: #fff5f5;
      "
    >
      {{ failure }}
    </p>
  </div>
</template>
