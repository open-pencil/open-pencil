<script setup lang="ts">
import { computed, h, shallowReactive, shallowRef, useTemplateRef, watch } from 'vue'

import {
  DESIGNED_VARIANTS,
  liveTimelineTime,
  playStateResolver,
  previewSeconds,
  previewTimelineTime,
  variantStates,
  type FollowedAction,
  type LiveInputs,
  type PreviewMotion
} from '@open-pencil/core'
import { DEFAULT_FONT_FAMILY } from '@open-pencil/core/constants'
import { maskImage, savedTextElement, vectorElement } from '@open-pencil/core/io'
import { autoLineHeight } from '@open-pencil/core/layout'
import {
  controlRoles,
  sceneNodeToDesignDocument,
  screenWithScrolling
} from '@open-pencil/dom-css/export'
import { findLayerByPath, layerPath } from '@open-pencil/scene-graph/behaviours'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import type { LinkAction } from '@open-pencil/scene-graph/interactions'
import {
  easingSeconds,
  resolveMotion,
  type ResolvedMotion
} from '@open-pencil/scene-graph/variables'

import { useEditor } from '#vue/editor/context'
import { useEditorEvent } from '#vue/editor/events/use'

import { useCodeComponentView, type CodeSlotPlaces } from './code-components'
import { fieldInputLayers } from './controls/fields'
import { DIALOG_BACKDROP, dialogOpen } from './controls/overlays'
import { islandExtent, reaches } from './extent'
import { useLayerFades } from './flow/matched'
import { useScrollMemory, useScrollTo } from './flow/scrolling'
import { usePlayInteractions } from './interactions'
import { islandModel } from './model'
import { renderNode } from './render'
import { createIslandSession, type IslandSession, type ScrollPlaces } from './session'
import { useShadowContainer } from './shadow'
import { atRest, createIslandState, instanceStates, type ControlState } from './state'
import { useIslandTimeline } from './timeline'
import {
  changeTransitions,
  islandTransitions,
  screenTransition,
  transitionEasing,
  useIslandMotion
} from './transition'

/**
 * One live island: a top-level layer that holds controls, rendered as DOM in its own shadow
 * root, with each control running as its Reka UI component. The design's variants draw the
 * controls' states; the document never changes.
 */
const {
  rootId,
  revision,
  tokens,
  faded,
  view,
  area,
  clock,
  session = createIslandSession(),
  scrolls,
  change = null,
  inert = false,
  leaving = false,
  follow,
  letGo
} = defineProps<{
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
  /** The clock its timeline runs on where the canvas has none for it, as for a screen a link showed. */
  clock?: PreviewMotion
  /** What the screens of a prototype share; an island on its own keeps its own. */
  session?: IslandSession
  /** How far the screen's parts are scrolled, kept for when it is shown again. */
  scrolls?: ScrollPlaces
  /**
   * How the layers two screens share move from one to the other, while `rootId` changes from the
   * first to the second; the ones only one of them has fade.
   */
  change?: ResolvedMotion | null
  /** Whether something over the island has the pointer. */
  inert?: boolean
  /** Whether another screen is taking its place, so nothing on it leads anywhere any more. */
  leaving?: boolean
  /** Goes where a layer, in `element`, leads; without it links lead nowhere. */
  follow?: (
    action: FollowedAction,
    layer: { id: string; element: Element },
    heldBy: string | null
  ) => void
  /** The hover or press an overlay stayed open for is over. */
  letGo?: (heldBy: string) => void
}>()
const emit = defineEmits<{
  /** A click no layer took, where layers in `container` at `hotspots` would have. */
  missed: [container: HTMLElement, hotspots: string[]]
}>()
const editor = useEditor()
const codeComponentView = useCodeComponentView()
const slotPlaces = shallowReactive(new Map<string, CodeSlotPlaces>())

const container = useShadowContainer(useTemplateRef<HTMLElement>('host'), [tokens])

// The variants "Change to" interactions brought the island's instances to.
const variants = computed({
  get: () => session.variants.value,
  set: (next) => (session.variants.value = next)
})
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
const timeline = useIslandTimeline(() => {
  if (clock) return previewTimelineTime(editor.graph, rootId, clock, previewSeconds())
  return view
    ? liveTimelineTime(editor.graph, view, rootId)
    : (editor.presentationTime() ?? liveTimelineTime(editor.graph, editor.state, rootId))
})
const controlTransitions = computed(() =>
  islandTransitions(model.value.graph, rootId, controls.value.values())
)
/** The controls' state, kept in the session for the screens that show the same controls. */
function heldState(held?: ReadonlyMap<string, ControlState>) {
  const next = createIslandState(controls.value, held)
  for (const [path, control] of next) session.controls.set(path, control)
  return next
}
const state = shallowRef(heldState(atRest(session.controls)))
watch(
  // One string, as a new array would count as a change at every edit of the document, and an
  // island playing beside an edited canvas would lose what its controls were set to.
  [
    () =>
      [rootId, revision, ...[...controls.value].flatMap(([path, { kind }]) => [path, kind])].join(
        '\n'
      ),
    () => session
  ],
  ([, now], [, before]) => {
    // A screen whose link starts its components over shares nothing with the one before.
    const held = now === before ? new Map([...now.controls, ...state.value]) : atRest(now.controls)
    state.value = heldState(held)
  }
)
// Declared after, so starting again holds nothing.
watch(
  () => revision,
  () => {
    variants.value = DESIGNED_VARIANTS
    session.controls.clear()
    state.value = heldState()
  }
)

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
/** Whether it plays as a screen, rather than as a control or code component placed on its own. */
const isScreen = computed(
  () =>
    follow !== undefined &&
    !roles.value.has('') &&
    shownLayers.value.getNode(rootId)?.type !== 'COMPONENT_RENDER'
)
const extent = computed(() => islandExtent(shownLayers.value, rootId))
const scrollTo = useScrollTo(() => [scrolls, leaving])
const elementAt = (path: string) =>
  container.value?.querySelector(`[data-layer="${CSS.escape(path)}"]`)

/** Scrolls to a layer of this screen; one of another is not in view to scroll to. */
function scrollToLayer({ targetId, scrollOffset, transition }: LinkAction, from: string) {
  const graph = shownLayers.value
  if (targetId === null || !graph.isWithin(targetId, rootId)) return
  const element = elementAt(layerPath(graph, rootId, targetId))
  const plays = motion.value && transition && resolveMotion(graph, transition, from)
  if (element) scrollTo(element, scrollOffset ?? { x: 0, y: 0 }, plays || null)
}

useScrollMemory(container, () => scrolls)
useLayerFades(
  container,
  () => rootId,
  () =>
    change && {
      seconds: easingSeconds(change.easing, change.duration),
      easing: transitionEasing(change)
    }
)
usePlayInteractions(container, {
  variants,
  rootId: () => rootId,
  revision: () => revision,
  shown: () => shownLayers.value,
  controlled: (path) => controls.value.has(path),
  away: () => leaving || (area !== undefined && !reaches(extent.value, area())),
  inert: () => inert,
  links: follow && {
    graph: () => editor.graph,
    follow: (action, path, heldBy) => {
      const layer = findLayerByPath(shownLayers.value, rootId, path)
      const element = elementAt(path)
      if (!layer || !element || leaving) return
      if (action.type === 'LINK' && action.navigation === 'SCROLL_TO')
        scrollToLayer(action, layer.id)
      else follow(action, { id: layer.id, element }, heldBy)
    },
    letGo: (heldBy) => letGo?.(heldBy)
  },
  missed: (hotspots) => {
    if (container.value && hotspots.length > 0) emit('missed', container.value, hotspots)
  }
})
const transitions = computed(() =>
  motion.value
    ? new Map([
        // While a screen gives way to another, all its layers move with it.
        ...(change ? [['', screenTransition(change)] as const] : []),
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
  return {
    graph,
    root: isScreen.value && root?.type === 'element' ? screenWithScrolling(root) : root
  }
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
