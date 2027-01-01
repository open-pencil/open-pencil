<script setup lang="ts">
import { computed, h, shallowReactive, shallowRef, useTemplateRef, watch } from 'vue'

import {
  DESIGNED_VARIANTS,
  liveTimelineTime,
  playStateResolver,
  variantStates,
  type LiveInputs
} from '@open-pencil/core'
import { DEFAULT_FONT_FAMILY } from '@open-pencil/core/constants'
import { maskImage, savedTextElement, vectorElement } from '@open-pencil/core/io'
import { autoLineHeight } from '@open-pencil/core/layout'
import { controlRoles, sceneNodeToDesignDocument } from '@open-pencil/dom-css/export'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'

import { useEditor } from '#vue/editor/context'
import { useEditorEvent } from '#vue/editor/events/use'

import { useCodeComponentView, type CodeSlotPlaces } from './code-components'
import { fieldInputLayers } from './controls/fields'
import { DIALOG_BACKDROP, dialogOpen } from './controls/overlays'
import { islandExtent, reaches } from './extent'
import { usePlayInteractions } from './interactions'
import { islandModel } from './model'
import { renderNode } from './render'
import { useShadowContainer } from './shadow'
import { createIslandState, instanceStates } from './state'
import { useIslandTimeline } from './timeline'
import { changeTransitions, islandTransitions, useIslandMotion } from './transition'

/**
 * One live island: a top-level layer that holds controls, rendered as DOM in its own shadow
 * root, with each control running as its Reka UI component. The design's variants draw the
 * controls' states; the document never changes.
 */
const { rootId, revision, tokens, faded, view, area } = defineProps<{
  rootId: string
  /** The canvas the island lies over, whose own clock its timeline follows; a presentation's if unset. */
  view?: LiveInputs
  /** Changing it starts every control again as designed. */
  revision: number
  /** The document's variables as custom properties, shared by every island of the canvas. */
  tokens: CSSStyleSheet
  /**
   * Layers kept where they are but not shown, as a presentation keeps a layer whose build has
   * not brought it on, or has taken it off, without moving what is around it.
   */
  faded?: ReadonlySet<string>
  /**
   * The part of the page near the view, outside which nothing waits; everywhere if unset. A
   * function, so that panning does not render the island again.
   */
  area?: () => VisualBounds
}>()
const editor = useEditor()
const codeComponentView = useCodeComponentView()
const slotPlaces = shallowReactive(new Map<string, CodeSlotPlaces>())

const container = useShadowContainer(useTemplateRef<HTMLElement>('host'), [tokens])

// The variants "Change to" interactions brought the island's instances to.
const variants = shallowRef(DESIGNED_VARIANTS)
const changed = computed(() => variantStates(variants.value))
const showStates = computed(() => {
  void editor.state.sceneVersion
  return playStateResolver(editor.graph, rootId)
})
// Controls the overlays' open content holds included, which may be drawn only open, and those
// only the variant an interaction changed to holds.
const model = computed(() => {
  void editor.state.sceneVersion
  return islandModel(editor.graph, rootId, changed.value, showStates.value)
})
const controls = computed(() => model.value.controls)
const roles = computed(() => controlRoles(controls.value))
const motion = useIslandMotion()
// A presented slide's timeline, preview's, or the one the island plays on in place, plays its
// layers at the moment the canvas draws.
const timeline = useIslandTimeline((frameId = rootId) =>
  view
    ? liveTimelineTime(editor.graph, view, frameId)
    : (editor.presentationTime() ?? liveTimelineTime(editor.graph, editor.state, frameId))
)
const controlTransitions = computed(() =>
  islandTransitions(model.value.graph, rootId, controls.value.values())
)
const state = shallowRef(createIslandState(controls.value))
watch(
  // One string, as a new array would count as a change at every edit of the document, and an
  // island playing beside an edited canvas would lose what its controls were set to.
  () =>
    [rootId, revision, ...[...controls.value].flatMap(([path, { kind }]) => [path, kind])].join(
      '\n'
    ),
  () => (state.value = createIslandState(controls.value, state.value))
)
// Declared after, so starting again holds nothing.
watch([() => rootId, () => revision], () => {
  variants.value = DESIGNED_VARIANTS
  state.value = createIslandState(controls.value)
})

// Text whose font arrives is set in it, where its saved outlines stood in.
const fontsLoaded = shallowRef(0)
useEditorEvent('font:loaded', () => fontsLoaded.value++)

const shownLayers = computed(() => {
  // Without controls, the layers their search was made in are already the ones shown.
  if (controls.value.size === 0 && changed.value.size > 0) return model.value.graph
  return showStates.value(
    new Map([...changed.value, ...instanceStates(controls.value, state.value)])
  )
})
const extent = computed(() => islandExtent(shownLayers.value, rootId))
usePlayInteractions(container, {
  variants,
  rootId: () => rootId,
  revision: () => revision,
  shown: () => shownLayers.value,
  controlled: (path) => controls.value.has(path),
  away: () => area !== undefined && !reaches(extent.value, area())
})
const transitions = computed(() =>
  motion.value
    ? new Map([
        ...controlTransitions.value,
        ...changeTransitions(shownLayers.value, rootId, variants.value)
      ])
    : new Map()
)
const projection = computed(() => {
  void fontsLoaded.value
  const graph = shownLayers.value
  const inputs = fieldInputLayers(graph, rootId, roles.value)
  const transformedIslandRoot = new Set([rootId])
  // The island is laid where the layer is, so the layer is not placed in its parent again.
  const [root] = sceneNodeToDesignDocument(graph, rootId, {
    placeRoots: false,
    ownStackingContexts: transformedIslandRoot,
    plainShadowLayers: inputs,
    vectorElement,
    maskImage,
    // A field is typed in, so its text is always set.
    textElement: (layers, node) => (inputs.has(node.id) ? null : savedTextElement(layers, node)),
    canvasMetrics: { autoLineHeight, substituteFamily: DEFAULT_FONT_FAMILY }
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
        style: { position: 'absolute', inset: '0', pointerEvents: 'inherit', ...DIALOG_BACKDROP }
      })
    : null
}

const styles = new Map<string, Record<string, string | undefined>>()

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
          styles,
          timeline,
          codeComponentView,
          slotPlaces,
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
