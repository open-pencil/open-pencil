<script setup lang="ts">
import { onScopeDispose, ref, useTemplateRef, watch } from 'vue'

import type { ComponentHost, ComponentMount } from '@open-pencil/code-components'
import { codeSlotPlaceholderId } from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import type { CodeComponentViewProps } from '@open-pencil/vue/canvas'

import { componentHostName, createNamedHost } from '@/app/code/components/host'

/**
 * A code component running live: mounted in a sandboxed frame that fills its layer's box, so it
 * keeps its own state and answers the pointer and keyboard as it would in a page. Its slot
 * content is a box of each slot layer's size, which the island draws the layer over.
 */
const { component, slots } = defineProps<CodeComponentViewProps>()

const frame = useTemplateRef<HTMLElement>('frame')
const failure = ref<string | null>(null)
/** The frame the component runs in, with the name of the host it is. */
let host: { name: string; frame: ComponentHost } | undefined
let mount: ComponentMount | undefined
/** The file mounted, by its name and text or its module: other props reach it as an update. */
let mounted = ''

const boxes = () => slots.map((box) => ({ ...box, id: codeSlotPlaceholderId(box.id) }))

async function show(container: HTMLElement) {
  try {
    const name = componentHostName(component)
    if (host?.name !== name) {
      // Another host's frame takes the place of this one, with whatever it had mounted.
      host?.frame.dispose()
      mount = undefined
      host = { name, frame: createNamedHost(name, { container }) }
    }
    const file = `${component.filename}\0${component.source}\0${component.module ?? ''}`
    if (mount && mounted === file) {
      await mount.update(component.props, boxes())
    } else {
      await mount?.unmount()
      mount = await host.frame.mount(component, component.props, boxes())
      mounted = file
    }
    failure.value = null
  } catch (error) {
    failure.value = errorMessage(error)
  }
}

watch(
  [frame, () => component, () => slots],
  ([container]) => {
    if (container) void show(container)
  },
  { immediate: true, flush: 'post' }
)
onScopeDispose(() => host?.frame.dispose())
</script>

<template>
  <div
    ref="frame"
    data-code-component-live
    style="position: absolute; inset: 0; pointer-events: auto"
  >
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
