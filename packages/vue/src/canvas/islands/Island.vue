<script setup lang="ts">
import { computed, h, shallowRef, useTemplateRef, watch } from 'vue'

import { resolvePlayState } from '@open-pencil/core'
import { vectorElement } from '@open-pencil/core/io'
import { autoLineHeight } from '@open-pencil/core/layout'
import { controlRoles, sceneNodeToDesignDocument } from '@open-pencil/dom-css/export'

import { useEditor } from '#vue/editor/context'

import { useCodeComponentView } from './code-components'
import { fieldInputLayers } from './controls/fields'
import { DIALOG_BACKDROP, dialogOpen } from './controls/overlays'
import { islandModel } from './model'
import { renderNode } from './render'
import { useShadowContainer } from './shadow'
import { createIslandState, instanceStates } from './state'
import { useIslandTimeline } from './timeline'
import { islandTransitions, useIslandMotion } from './transition'

/**
 * One live island: a top-level layer that holds controls, rendered as DOM in its own shadow
 * root, with each control running as its Reka UI component. The design's variants draw the
 * controls' states; the document never changes.
 */
const { rootId, revision, tokens, faded } = defineProps<{
  rootId: string
  /** Changing it starts every control again as designed. */
  revision: number
  /** The document's variables as custom properties, shared by every island of the canvas. */
  tokens: CSSStyleSheet
  /**
   * Layers kept where they are but not shown, as a presentation keeps a layer whose build has
   * not brought it on, or has taken it off, without moving what is around it.
   */
  faded?: ReadonlySet<string>
}>()
const editor = useEditor()
const codeComponentView = useCodeComponentView()

const container = useShadowContainer(useTemplateRef<HTMLElement>('host'), [tokens])

// Controls the overlays' open content holds included, which may be drawn only open.
const model = computed(() => {
  void editor.state.sceneVersion
  return islandModel(editor.graph, rootId)
})
const controls = computed(() => model.value.controls)
const roles = computed(() => controlRoles(controls.value))
const motion = useIslandMotion()
// The frame whose timeline the island's layers play on: its top-level frame on the page.
const timelineFrame = computed(
  () =>
    editor.graph.closest(
      rootId,
      (node) => editor.graph.getNode(node.parentId ?? '')?.type === 'CANVAS'
    )?.id ?? rootId
)
// A presented slide's timeline, or preview's, plays the island's layers at the moment the canvas
// draws.
const timeline = useIslandTimeline(
  () => editor.presentationTime() ?? editor.playTimelineTime(timelineFrame.value)
)
const transitions = computed(() =>
  motion.value ? islandTransitions(model.value.graph, rootId, controls.value.values()) : new Map()
)
const state = shallowRef(createIslandState(controls.value))
watch(
  () => [rootId, revision, [...controls.value.keys()].join('\n')],
  () => (state.value = createIslandState(controls.value))
)

const projection = computed(() => {
  void editor.state.sceneVersion
  const graph = resolvePlayState(editor.graph, rootId, instanceStates(controls.value, state.value))
  const transformedIslandRoot = new Set([rootId])
  // The island is laid where the layer is, so the layer is not placed in its parent again.
  const [root] = sceneNodeToDesignDocument(graph, rootId, {
    placeRoots: false,
    ownStackingContexts: transformedIslandRoot,
    plainShadowLayers: fieldInputLayers(graph, rootId, roles.value),
    vectorElement,
    canvasMetrics: { autoLineHeight }
  }).children
  return { graph, root }
})

/**
 * The backdrop an open dialog lays over the island's frame, and only it, under the dialog's
 * content, which takes a layer above it.
 */
function Backdrop() {
  return dialogOpen(controls.value.values(), state.value, {
    graph: projection.value.graph,
    rootId
  })
    ? h('div', {
        'data-island-backdrop': '',
        style: { position: 'absolute', inset: '0', pointerEvents: 'auto', ...DIALOG_BACKDROP }
      })
    : null
}

/** The island's layers, rendered from the projection of their current states. */
function Layers() {
  const { graph, root } = projection.value
  return root
    ? renderNode(
        {
          graph,
          rootId,
          controls: controls.value,
          roles: roles.value,
          state: state.value,
          transitions: transitions.value,
          hidden: faded,
          timeline,
          codeComponentView,
          revision
        },
        root,
        ''
      )
    : null
}
</script>

<template>
  <div ref="host" :data-island="rootId">
    <Teleport v-if="container" :to="container">
      <Layers />
      <Backdrop />
    </Teleport>
  </div>
</template>
