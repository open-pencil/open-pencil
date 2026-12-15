<script setup lang="ts">
import { onScopeDispose, ref, useTemplateRef, watch } from 'vue'

import type { ComponentHost, ComponentMount } from '@open-pencil/code-components'
import { codeSlotPlaceholderId } from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import type { CodeComponentViewProps } from '@open-pencil/vue/canvas'

import { createBuiltInHost } from '@/app/code/components/host'

/**
 * A code component running live: mounted in a sandboxed frame that fills its layer's box, so it
 * keeps its own state and answers the pointer and keyboard as it would in a page. Its slot
 * content is a box of each slot layer's size, which the island draws the layer over.
 */
const { component, slots } = defineProps<CodeComponentViewProps>()

const frame = useTemplateRef<HTMLElement>('frame')
const failure = ref<string | null>(null)
let host: ComponentHost | undefined
let mount: ComponentMount | undefined
/** The file mounted, by its name and text: other props reach it as an update. */
let mounted = ''

const boxes = () => slots.map((box) => ({ ...box, id: codeSlotPlaceholderId(box.id) }))

async function show(container: HTMLElement) {
  try {
    host ??= createBuiltInHost({ container })
    const file = `${component.filename}\0${component.source}`
    if (mount && mounted === file) {
      await mount.update(component.props, boxes())
    } else {
      await mount?.unmount()
      mount = await host.mount(component, component.props, boxes())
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
onScopeDispose(() => host?.dispose())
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
