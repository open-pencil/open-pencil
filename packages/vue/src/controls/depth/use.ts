import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  NO_PERSPECTIVE,
  sceneOrNone,
  takesScene3d,
  takesTransform3d,
  transformOriginOrCentre,
  type FixedOrderTransform3d,
  type Scene3d,
  type TransformOrigin,
  type TransformOriginAxis
} from '@open-pencil/scene-graph/transform3d'

import { useNodePreview } from '#vue/controls/node-preview/use'
import { MIXED, useNodeProps, type MixedValue } from '#vue/controls/node-props/use'
import { useEditor } from '#vue/editor/context'

/** A number of a 3D transform: a turn about an axis in degrees, or how near the layer comes. */
export type TurnField = 'rotateX' | 'rotateY' | 'rotateZ' | 'translateZ'

/** What Figma's Add menu starts a transform and a perspective from. */
const NEW_TRANSFORM: FixedOrderTransform3d = {
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
  backfaceVisible: true,
  visible: true
}
const NEW_PERSPECTIVE = 360

const MIDDLE: TransformOriginAxis = { unit: 'PERCENT', value: 50 }

/** The value every one has, or MIXED where they differ. */
function shared<T>(values: readonly T[]): MixedValue<T> | undefined {
  const first = values.at(0)
  return values.every((value) => value === first) ? first : MIXED
}

/**
 * The selection's 3D transform and the perspective its layers are seen in, and the actions that
 * add, edit, hide, and remove them. Number fields preview while they are scrubbed and record one
 * step when they commit.
 */
export function useDepthControls() {
  const editor = useEditor()
  const { nodes } = useNodeProps()
  const preview = useNodePreview(editor)

  const turned = computed(() => nodes.value.flatMap(({ transform3d }) => transform3d ?? []))
  const scenes = computed(() =>
    nodes.value.flatMap(({ scene3d }) =>
      scene3d && (scene3d.perspective >= 0 || scene3d.preserve3d) ? scene3d : []
    )
  )
  const seen = computed(() => scenes.value.filter(({ perspective }) => perspective >= 0))
  const every = (takes: (node: SceneNode) => boolean) =>
    nodes.value.length > 0 && nodes.value.every(takes)
  const canTurn = computed(() => every(takesTransform3d))
  const canHoldPerspective = computed(() => every(takesScene3d))

  function preview3d(change: (node: SceneNode) => Partial<SceneNode>) {
    preview.update(
      nodes.value.map(({ id }) => id),
      (id) => {
        const node = editor.graph.getNode(id)
        return node ? change(node) : {}
      },
      'Change 3D transform'
    )
  }

  function apply(change: (node: SceneNode) => Partial<SceneNode>) {
    preview3d(change)
    preview.commit()
  }

  /** The transform to edit: a layer without one, or with one only its file can say, starts over. */
  const editable = ({ transform3d }: SceneNode): FixedOrderTransform3d =>
    transform3d?.type === 'FIXED_ORDER' ? transform3d : NEW_TRANSFORM

  function turn(field: TurnField) {
    return computed<MixedValue<number>>(
      () =>
        shared(
          turned.value.map((transform) => (transform.type === 'FIXED_ORDER' ? transform[field] : 0))
        ) ?? 0
    )
  }

  function originAxis(axis: 'x' | 'y') {
    const axes = computed(() => nodes.value.map((node) => node.transformOrigin?.[axis] ?? MIDDLE))
    return {
      value: computed<MixedValue<number>>(() => shared(axes.value.map(({ value }) => value)) ?? 50),
      /** The unit the layers share; percent where they differ. */
      unit: computed(() => (axes.value.every(({ unit }) => unit === 'PIXELS') ? 'px' : '%'))
    }
  }
  const origin = { x: originAxis('x'), y: originAxis('y') }

  function previewOrigin(axis: 'x' | 'y', value: number, unit: string = origin[axis].unit.value) {
    preview3d(({ transformOrigin }) => {
      const next: TransformOrigin = { ...(transformOrigin ?? { x: MIDDLE, y: MIDDLE }) }
      next[axis] = { unit: unit === 'px' ? 'PIXELS' : 'PERCENT', value }
      return { transformOrigin: transformOriginOrCentre(next) }
    })
  }

  function withScene(changes: Partial<Scene3d>) {
    return ({ scene3d }: SceneNode): Partial<SceneNode> => {
      const base: Scene3d = scene3d ?? {
        perspective: NO_PERSPECTIVE,
        perspectiveOrigin: null,
        preserve3d: false,
        visible: true
      }
      return { scene3d: sceneOrNone({ ...base, ...changes }) }
    }
  }

  return {
    canTurn,
    canHoldPerspective,
    /** Whether any selected layer has a transform. */
    hasTransform: computed(() => turned.value.length > 0),
    /** Whether any gives its layers a perspective or a space to share. */
    hasScene: computed(() => scenes.value.length > 0),
    hasPerspective: computed(() => seen.value.length > 0),
    /** Whether a transform is in an order the fields cannot show, as imported CSS can be. */
    isFreeform: computed(() => turned.value.some(({ type }) => type === 'FREEFORM')),
    turns: {
      rotateX: turn('rotateX'),
      rotateY: turn('rotateY'),
      rotateZ: turn('rotateZ'),
      translateZ: turn('translateZ')
    },
    origin,
    perspective: computed<MixedValue<number>>(
      () => shared(seen.value.map(({ perspective }) => perspective)) ?? NEW_PERSPECTIVE
    ),
    transformVisible: computed(() => turned.value.some(({ visible }) => visible)),
    perspectiveVisible: computed(() => scenes.value.some(({ visible }) => visible)),
    /** Whether the layers in every one cover one another by depth. */
    preserve3d: computed(() => scenes.value.every(({ preserve3d }) => preserve3d)),
    backfaceVisible: computed(() => turned.value.every(({ backfaceVisible }) => backfaceVisible)),

    addTransform: () => apply(({ transform3d }) => ({ transform3d: transform3d ?? NEW_TRANSFORM })),
    /** Puts the layers back in the plane, with fields to turn them by. */
    resetTransform: () => apply(() => ({ transform3d: NEW_TRANSFORM })),
    removeTransform: () => apply(() => ({ transform3d: null })),
    setTransformVisible: (visible: boolean) =>
      apply(({ transform3d }) => ({ transform3d: transform3d && { ...transform3d, visible } })),
    setBackfaceVisible: (backfaceVisible: boolean) =>
      apply(({ transform3d }) => ({
        transform3d: transform3d && { ...transform3d, backfaceVisible }
      })),
    previewTurn: (field: TurnField, value: number) =>
      preview3d((node) => ({ transform3d: { ...editable(node), [field]: value } })),
    previewOrigin,

    addPerspective: () => apply(withScene({ perspective: NEW_PERSPECTIVE, visible: true })),
    removePerspective: () =>
      apply(withScene({ perspective: NO_PERSPECTIVE, preserve3d: false, visible: true })),
    setPreserve3d: (preserve3d: boolean) => apply(withScene({ preserve3d })),
    setPerspectiveVisible: (visible: boolean) => apply(withScene({ visible })),
    previewPerspective: (perspective: number) => preview3d(withScene({ perspective })),

    commit: preview.commit,
    cancel: preview.cancel
  }
}

export type DepthControls = ReturnType<typeof useDepthControls>
