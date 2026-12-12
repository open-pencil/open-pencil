import { mapValues } from 'es-toolkit'
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import type {
  GridTrack,
  LayoutAlign,
  LayoutCounterAlign,
  NumericNodeProperty,
  RelativeBasis,
  RelativeSize,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'
import {
  aspectRatioLockEditable,
  axisSizing,
  axisSizingOptions,
  axisSizingUpdates,
  enforcedAspectRatio,
  layoutSizingOptions,
  lockedAspectRatioTarget,
  MAX_LAYOUT_LENGTH,
  MAX_RELATIVE_PERCENT,
  relativeSizeError,
  relativeSizeOf,
  relativeSizeUpdates,
  sizeKeepingAspectRatio,
  type AxisSizing,
  type LayoutSizingAxis
} from '@open-pencil/scene-graph/layout'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  constrainedGeometryChanges,
  createResizeSnapshot,
  type ResizeSnapshot
} from '@open-pencil/scene-graph/resize'

import { useNodePreview } from '#vue/controls/node-preview/use'
import { usePanelSize } from '#vue/controls/panel-size/use'
import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import type { MessagesOf } from '#vue/i18n'

export type AlignCell = { primary: LayoutAlign; counter: LayoutCounterAlign }

type GridTrackProp = 'gridTemplateColumns' | 'gridTemplateRows'

type LayoutPanelStrings = {
  sizingFixed: string
  sizingHug: string
  sizingFill: string
  sizingRelative: string
}

export type LayoutAxis = 'width' | 'height'
export type SizeLimitProp = 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight'

type ValueRef<T> = { readonly value: T }

export const ALIGN_HORIZONTAL: AlignCell[] = [
  { primary: 'MIN', counter: 'MIN' },
  { primary: 'CENTER', counter: 'MIN' },
  { primary: 'MAX', counter: 'MIN' },
  { primary: 'MIN', counter: 'CENTER' },
  { primary: 'CENTER', counter: 'CENTER' },
  { primary: 'MAX', counter: 'CENTER' },
  { primary: 'MIN', counter: 'MAX' },
  { primary: 'CENTER', counter: 'MAX' },
  { primary: 'MAX', counter: 'MAX' }
]

export const ALIGN_VERTICAL: AlignCell[] = [
  { primary: 'MIN', counter: 'MIN' },
  { primary: 'MIN', counter: 'CENTER' },
  { primary: 'MIN', counter: 'MAX' },
  { primary: 'CENTER', counter: 'MIN' },
  { primary: 'CENTER', counter: 'CENTER' },
  { primary: 'CENTER', counter: 'MAX' },
  { primary: 'MAX', counter: 'MIN' },
  { primary: 'MAX', counter: 'CENTER' },
  { primary: 'MAX', counter: 'MAX' }
]

export function createLayoutSelectionState(editor: Editor, panels: Ref<MessagesOf<'panels'>>) {
  const { node } = useSelectedNodeState(editor)
  const layoutDirection = computed<SceneNode['layoutDirection']>(
    () => node.value?.layoutDirection ?? 'AUTO'
  )
  const sizingState = createLayoutSizingState(editor, node, panels)
  const gapAuto = computed(() => node.value?.primaryAxisAlign === 'SPACE_BETWEEN')
  const alignGrid = computed(() =>
    node.value?.layoutMode === 'VERTICAL' ? ALIGN_VERTICAL : ALIGN_HORIZONTAL
  )

  return { node, layoutDirection, gapAuto, alignGrid, ...sizingState }
}

export function createTrackSizingOptions(panels: MessagesOf<'panels'>) {
  return [
    { value: 'FR' as const, label: panels.sizingFillFr },
    { value: 'FIXED' as const, label: panels.sizingFixedPx },
    { value: 'AUTO' as const, label: panels.auto }
  ]
}

export function trackLabel(track: GridTrack): string {
  if (track.sizing === 'FR') return `${track.value}fr`
  if (track.sizing === 'FIXED') return `${track.value}px`
  return 'Auto'
}

export function createGridTrackActions(editor: Editor, node: ComputedRef<SceneNode | null>) {
  function updateGridTrack(prop: GridTrackProp, index: number, updates: Partial<GridTrack>) {
    if (!node.value) return
    const tracks = [...node.value[prop]]
    tracks[index] = { ...tracks[index], ...updates }
    editor.updateNodeWithUndo(node.value.id, { [prop]: tracks }, 'Change grid track')
  }

  function addTrack(prop: GridTrackProp) {
    if (!node.value) return
    editor.updateNodeWithUndo(
      node.value.id,
      { [prop]: [...node.value[prop], { sizing: 'FR' as const, value: 1 }] },
      'Add grid track'
    )
  }

  function removeTrack(prop: GridTrackProp, index: number) {
    if (!node.value) return
    editor.updateNodeWithUndo(
      node.value.id,
      { [prop]: node.value[prop].filter((_: GridTrack, i: number) => i !== index) },
      'Remove grid track'
    )
  }

  return { updateGridTrack, addTrack, removeTrack }
}

export function createPaddingActions(editor: Editor, node: ComputedRef<SceneNode | null>) {
  const showIndividualPadding = ref(false)
  const preview = useNodePreview(editor)

  const hasUniformPadding = computed(() => {
    const n = node.value
    if (!n) return true
    return (
      n.paddingTop === n.paddingRight &&
      n.paddingRight === n.paddingBottom &&
      n.paddingBottom === n.paddingLeft
    )
  })

  const hasSymmetricPadding = computed(() => {
    const n = node.value
    if (!n) return true
    return n.paddingLeft === n.paddingRight && n.paddingTop === n.paddingBottom
  })

  function setHorizontalPadding(v: number) {
    if (!node.value) return
    preview.update(
      [node.value.id],
      { paddingLeft: v, paddingRight: v },
      'Change horizontal padding'
    )
  }

  function commitHorizontalPadding(_value: number, _previous: number) {
    preview.commit()
  }

  function setVerticalPadding(v: number) {
    if (!node.value) return
    preview.update([node.value.id], { paddingTop: v, paddingBottom: v }, 'Change vertical padding')
  }

  function commitVerticalPadding(_value: number, _previous: number) {
    preview.commit()
  }

  function toggleIndividualPadding() {
    showIndividualPadding.value = !showIndividualPadding.value
  }

  return {
    cancelPaddingPreview: preview.cancel,
    showIndividualPadding,
    hasUniformPadding,
    hasSymmetricPadding,
    setHorizontalPadding,
    commitHorizontalPadding,
    setVerticalPadding,
    commitVerticalPadding,
    toggleIndividualPadding
  }
}

function sizingAxis(axis: LayoutAxis): LayoutSizingAxis {
  return axis === 'width' ? 'HORIZONTAL' : 'VERTICAL'
}

/**
 * The fields that size the node along `axis` as `sizing`. Relative takes the parent as its
 * basis where the node has one, else the viewport, unless `basis` names one.
 */
export function axisSizingPatchForNode(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutAxis,
  sizing: AxisSizing,
  basis: RelativeBasis = relativeSizeError(graph, node, 'PARENT') ? 'VIEWPORT' : 'PARENT'
): Partial<SceneNode> {
  return axisSizingUpdates(graph, node, sizingAxis(axis), sizing, basis)
}

export function createLayoutActions({
  editor,
  node
}: {
  editor: Editor
  node: ComputedRef<SceneNode | null>
}) {
  const preview = useNodePreview(editor)
  const panelSize = usePanelSize(editor)

  function updateProp(key: NumericNodeProperty, value: number) {
    if (node.value) preview.update([node.value.id], { [key]: value }, `Change ${key}`)
  }

  function updateSizeLimit(prop: SizeLimitProp, value: number) {
    if (!node.value) return
    preview.update([node.value.id], { [prop]: value }, `Change ${prop}`)
  }

  function setSizeLimitToCurrent(prop: SizeLimitProp) {
    const n = node.value
    if (!n) return
    const value = prop === 'minWidth' || prop === 'maxWidth' ? n.width : n.height
    editor.updateNodeWithUndo(n.id, { [prop]: Math.round(value) }, `Set ${prop}`)
  }

  function commitSizeLimit(_prop: SizeLimitProp, _value: number, _previous: number) {
    preview.commit()
  }

  function addSizeLimit(prop: SizeLimitProp) {
    const n = node.value
    if (!n) return
    const fallback = prop === 'minWidth' || prop === 'maxWidth' ? n.width : n.height
    editor.updateNodeWithUndo(n.id, { [prop]: Math.round(fallback) }, `Add ${prop}`)
  }

  function removeSizeLimit(prop: SizeLimitProp) {
    if (!node.value) return
    editor.updateNodeWithUndo(node.value.id, { [prop]: null }, `Remove ${prop}`)
  }

  function commitProp(_key: NumericNodeProperty, _value: number, _previous: number) {
    preview.commit()
  }

  function setAxisSizing(axis: LayoutAxis, sizing: AxisSizing) {
    const n = node.value
    if (!n) return
    editor.updateNodeWithUndo(
      n.id,
      axisSizingPatchForNode(editor.graph, n, axis, sizing),
      `Set ${axis} sizing`
    )
  }

  /** Measure a relative size against the parent or the viewport, keeping the layer's size. */
  function setRelativeBasis(axis: LayoutAxis, basis: RelativeBasis) {
    const n = node.value
    if (!n) return
    editor.updateNodeWithUndo(
      n.id,
      axisSizingPatchForNode(editor.graph, n, axis, 'RELATIVE', basis),
      `Set ${axis} relative to ${basis === 'VIEWPORT' ? 'viewport' : 'parent'}`
    )
  }

  /** Where a share's edit began: the layer, its own geometry, and the layers inside, which follow. */
  let relativeEdit: {
    id: string
    root: ResizeSnapshot
    inside: ReadonlyMap<string, ResizeSnapshot>
  } | null = null

  /**
   * Preview a relative size's share as it is typed or scrubbed; `commitAxisSize` keeps it. The
   * layer's own paths scale, and the layers inside follow their constraints, from where the edit
   * began, in the same preview, as a typed size moves them.
   */
  function updateRelativePercent(axis: LayoutAxis, percent: number) {
    const n = node.value
    const current = n && relativeSizeOf(n, sizingAxis(axis))
    if (!n || !current) return
    if (relativeEdit?.id !== n.id) {
      relativeEdit = {
        id: n.id,
        root: createResizeSnapshot(n),
        inside: collectResizeDescendants(editor.graph, n.id) ?? new Map()
      }
    }
    const { root, inside } = relativeEdit
    const before = { width: root.width, height: root.height }
    const share = Math.min(Math.max(percent, 0), MAX_RELATIVE_PERCENT)
    const size: RelativeSize = { percent: share, basis: current.basis }
    const shared = relativeSizeUpdates(editor.graph, n, sizingAxis(axis), size)
    // A locked layer keeps its ratio, as a typed size does, unless its other side is a share of
    // its own, as layout keeps it.
    const other = axis === 'width' ? 'height' : 'width'
    const ratio = relativeSizeOf(n, sizingAxis(other)) ? null : enforcedAspectRatio(n)
    const length = shared[axis] ?? before[axis]
    const kept = ratio === null ? { [axis]: length } : sizeKeepingAspectRatio(ratio, axis, length)
    const sized = mapValues(kept, (value) => Math.min(value, MAX_LAYOUT_LENGTH))
    const after = { ...before, ...sized }
    const updates = {
      ...shared,
      ...sized,
      ...constrainedGeometryChanges(root, editor.graph.getNode(n.id) ?? n, after)
    }
    const placed =
      inside.size > 0
        ? computeConstrainedResizeChanges(editor.graph, n.id, before, after, inside)
        : new Map<string, Partial<SceneNode>>()
    preview.update(
      [n.id, ...inside.keys()],
      (id) => (id === n.id ? updates : (placed.get(id) ?? {})),
      `Change ${axis}`
    )
  }

  function fixedAxisPatch(n: SceneNode, axis: LayoutAxis): Partial<SceneNode> {
    return axisSizingForNode(editor.graph, n, axis) === 'FIXED'
      ? {}
      : axisSizingPatchForNode(editor.graph, n, axis, 'FIXED')
  }

  // A locked layer keeps its ratio as either side is typed, as in Figma.
  function updateAxisSize(axis: LayoutAxis, value: number) {
    const n = node.value
    if (!n) return
    const ratio = enforcedAspectRatio(n)
    const size: Partial<Pick<SceneNode, LayoutAxis>> =
      ratio === null ? { [axis]: value } : sizeKeepingAspectRatio(ratio, axis, value)
    panelSize.update([n], size, () => {
      // A layer with nothing inside also leaves Hug or Fill on the axes it sets.
      const axes: LayoutAxis[] = ratio === null ? [axis] : ['width', 'height']
      const patch = Object.assign({}, ...axes.map((each) => fixedAxisPatch(n, each)), size)
      preview.update([n.id], patch, `Change ${axis}`)
    })
  }

  function toggleAspectRatioLock() {
    const n = node.value
    if (!n || !aspectRatioLockEditable(editor.graph, n)) return
    const locked = n.targetAspectRatio !== null
    editor.updateNodeWithUndo(
      n.id,
      { targetAspectRatio: locked ? null : lockedAspectRatioTarget(n.width, n.height) },
      'Toggle aspect ratio lock'
    )
  }

  function commitAxisSize(_axis: LayoutAxis, _value: number, _previous: number) {
    relativeEdit = null
    panelSize.commit()
    preview.commit()
  }

  function cancelPreview() {
    relativeEdit = null
    panelSize.cancel()
    preview.cancel()
  }

  function setAlignment(primary: LayoutAlign, counter: LayoutCounterAlign) {
    if (!node.value) return
    editor.updateNodeWithUndo(
      node.value.id,
      { primaryAxisAlign: primary, counterAxisAlign: counter },
      'Change alignment'
    )
  }

  function setGapAuto(enabled: boolean) {
    const n = node.value
    if (!n) return
    editor.updateNodeWithUndo(
      n.id,
      { primaryAxisAlign: enabled ? 'SPACE_BETWEEN' : 'MIN' },
      enabled ? 'Set gap to auto' : 'Set gap to fixed'
    )
  }

  function setLayoutDirection(direction: SceneNode['layoutDirection']) {
    if (!node.value) return
    editor.updateNodeWithUndo(
      node.value.id,
      { layoutDirection: direction },
      'Change layout direction'
    )
  }

  return {
    cancelPreview,
    updateProp,
    updateSizeLimit,
    setSizeLimitToCurrent,
    commitSizeLimit,
    addSizeLimit,
    removeSizeLimit,
    commitProp,
    setAxisSizing,
    setRelativeBasis,
    updateRelativePercent,
    updateAxisSize,
    commitAxisSize,
    toggleAspectRatioLock,
    setAlignment,
    setGapAuto,
    setLayoutDirection
  }
}

export function axisSizingForNode(
  graph: SceneGraph,
  node: SceneNode | null,
  axis: LayoutAxis
): AxisSizing {
  return node ? axisSizing(graph, node, sizingAxis(axis)) : 'FIXED'
}

export function sizingOptionsForNode(
  graph: SceneGraph,
  node: SceneNode | null,
  labels: Partial<Record<AxisSizing, string>> = {}
): { value: AxisSizing; label: string }[] {
  const allowed = node ? layoutSizingOptions(graph, node) : []
  // A node outside auto-layout still shows its fixed size.
  const figma = allowed.length > 0 ? allowed : (['FIXED'] as const)
  const values = node ? axisSizingOptions(graph, node, figma) : [...figma]
  const fallback: Record<AxisSizing, string> = {
    FIXED: 'Fixed',
    HUG: 'Hug',
    FILL: 'Fill',
    RELATIVE: 'Relative'
  }
  return values.map((value) => ({ value, label: labels[value] ?? fallback[value] }))
}

export function createLayoutSizingState(
  editor: Editor,
  node: ComputedRef<SceneNode | null>,
  panels: ValueRef<LayoutPanelStrings>
) {
  const isInAutoLayout = computed(() => {
    const n = node.value
    if (!n?.parentId) return false
    const parent = editor.getNode(n.parentId)
    return parent ? parent.layoutMode !== 'NONE' : false
  })

  const isGrid = computed(() => node.value?.layoutMode === 'GRID')
  const isFlex = computed(
    () => node.value?.layoutMode === 'HORIZONTAL' || node.value?.layoutMode === 'VERTICAL'
  )
  const widthSizing = computed(() => axisSizingForNode(editor.graph, node.value, 'width'))
  const heightSizing = computed(() => axisSizingForNode(editor.graph, node.value, 'height'))

  function sizingOptions() {
    return sizingOptionsForNode(editor.graph, node.value, {
      FIXED: panels.value.sizingFixed,
      HUG: panels.value.sizingHug,
      FILL: panels.value.sizingFill,
      RELATIVE: panels.value.sizingRelative
    })
  }

  const widthRelative = computed(() => node.value?.relativeWidth ?? null)
  const heightRelative = computed(() => node.value?.relativeHeight ?? null)
  /** Whether each basis a relative size can take applies to the node. */
  const relativeBases = computed(() => {
    const n = node.value
    if (!n) return []
    return (['PARENT', 'VIEWPORT'] as const).filter(
      (basis) => relativeSizeError(editor.graph, n, basis) === undefined
    )
  })
  const widthSizingOptions = computed(sizingOptions)
  const heightSizingOptions = computed(sizingOptions)
  const aspectRatioLocked = computed(() => node.value?.targetAspectRatio != null)
  const aspectRatioLockable = computed(() => {
    const n = node.value
    return !!n && aspectRatioLockEditable(editor.graph, n)
  })

  return {
    isInAutoLayout,
    aspectRatioLocked,
    aspectRatioLockable,
    isGrid,
    isFlex,
    widthSizing,
    heightSizing,
    widthSizingOptions,
    heightSizingOptions,
    widthRelative,
    heightRelative,
    relativeBases
  }
}
