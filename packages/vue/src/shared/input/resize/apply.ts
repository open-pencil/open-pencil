import { difference, isEqual, omit } from 'es-toolkit'
import { toRaw } from 'vue'

import { resizedPathTextGlyphs, type Editor } from '@open-pencil/core'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { calibratePathTextLayout, reflowPathTextGlyphs } from '@open-pencil/core/text'
import type { SceneNode, DerivedTextGlyph, TextPathData } from '@open-pencil/scene-graph'
import {
  canvasDeltaInLayer,
  placeInResizedFrame,
  selectionPlacement,
  type LayerPlacement,
  type SelectionPlacement
} from '@open-pencil/scene-graph/coordinate'
import {
  cloneVectorNetwork,
  copyDerivedGlyphs,
  copyGeometryPaths,
  copyStrokes
} from '@open-pencil/scene-graph/copy'
import { overrideTarget, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  cloneInstanceOverrideState,
  type InstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'
import { recapturedAspectRatio } from '@open-pencil/scene-graph/layout'
import { SHAPE_ADDRESS } from '@open-pencil/scene-graph/motion'
import { FITTED_CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  computeConstrainedResizeChanges,
  scaledGeometryChanges,
  type ResizeSnapshot
} from '@open-pencil/scene-graph/resize'
import { markSourceFieldsEdited } from '@open-pencil/scene-graph/source-metadata'

import { draggedSizing, layerSizing } from '#vue/shared/input/resize/sizing'
import { layerSnapSource, resizedRect } from '#vue/shared/input/resize/snap'
import { optionalEditorState } from '#vue/shared/input/snap/resolve'
import type { DragResize } from '#vue/shared/input/types'

/**
 * Resize path-text glyphs without baking anisotropic scale into fontSize.
 * commandsBlob stays in font units; paint multiplies by fontSize then scaleX/Y.
 * Accumulating scaleX/Y (not fontSize *= avg) keeps non-uniform stretch correct
 * under rotation — see drawDerivedText transform order.
 */
/**
 * Figma resize semantics for imported text-on-path: constant font size,
 * text laid out again along the scaled path (resizedPathTextGlyphs). Used
 * instead of geometric glyph/silhouette scaling whenever the node still has
 * its layout path. Baked node-level silhouettes cannot follow re-placed
 * glyphs, so strokeGeometry is cleared — the renderer rebuilds silhouettes
 * per glyph — and stroke weight stays constant like the font size.
 */
function reflowedPathTextChanges(
  node: SceneNode | undefined,
  orig: Pick<ResizeSnapshot, 'textPathData' | 'textPathBox' | 'derivedTextGlyphs' | 'strokes'>,
  sx: number,
  sy: number
): Partial<SceneNode> | null {
  if (!orig.textPathData || !orig.textPathBox || !orig.derivedTextGlyphs?.length) return null
  const box = {
    x: orig.textPathBox.x * sx,
    y: orig.textPathBox.y * sy,
    width: orig.textPathBox.width * sx,
    height: orig.textPathBox.height * sy
  }
  const glyphs =
    (node && resizedPathTextGlyphs(node, orig.derivedTextGlyphs, orig.textPathBox, box)) ??
    movedPathTextGlyphs(orig.derivedTextGlyphs, orig.textPathData, orig.textPathBox, box)
  if (!glyphs) return null
  return {
    derivedTextGlyphs: glyphs,
    textPathBox: box,
    strokeGeometry: [],
    strokes: copyStrokes(orig.strokes)
  }
}

/** Without the font, the old glyphs move along the path, keeping their spacing. */
function movedPathTextGlyphs(
  glyphs: DerivedTextGlyph[],
  data: TextPathData,
  origBox: Rect,
  box: Rect
): DerivedTextGlyph[] | null {
  const layout = calibratePathTextLayout(glyphs, data, origBox)
  return layout ? reflowPathTextGlyphs(glyphs, data, layout, box) : null
}

/**
 * The ratio a drag keeps, as Figma's handles keep it: a locked layer keeps its own unless Control
 * frees it, and Shift keeps the ratio the drag started from.
 */
function keptAspectRatio(d: DragResize, shiftKey: boolean, ctrlKey: boolean): number | null {
  if (d.lockedAspectRatio !== null && !ctrlKey) return d.lockedAspectRatio
  const { width, height } = d.origRect
  return shiftKey && width > 0 && height > 0 ? width / height : null
}

/**
 * The layer's new box and transform for a pointer at (`cx`, `cy`). The handle works along the
 * layer's own axes, keeping the edges it leaves where they are on the canvas, as in Figma. Dragged
 * past the opposite edge, the layer comes out mirrored and lands where the pointer puts it;
 * otherwise its moving edges snap.
 */
function resizedPlacement(
  d: DragResize,
  placement: SelectionPlacement,
  cx: number,
  cy: number,
  shiftKey: boolean,
  editor: Editor,
  ctrlKey: boolean
): LayerPlacement {
  const { origRect } = d
  const aspect = keptAspectRatio(d, shiftKey, ctrlKey)
  // Control sets a lock aside even when Shift keeps the same ratio; the commit stores the size.
  d.freesLock = d.lockedAspectRatio !== null && ctrlKey
  const delta = canvasDeltaInLayer(placement, cx - d.startX, cy - d.startY)
  // Both sides move by the drag, about the middle; no edge snaps, since the other would miss.
  const reach = d.fromCenter ? 2 : 1
  const rect = resizedRect(
    d.handle,
    origRect,
    { x: delta.x * reach, y: delta.y * reach },
    aspect,
    layerSnapSource(d, editor),
    editor,
    ctrlKey || d.fromCenter === true
  )
  if (d.fromCenter) {
    rect.x = origRect.x + (origRect.width - rect.width) / 2
    rect.y = origRect.y + (origRect.height - rect.height) / 2
  }
  return placeInResizedFrame(placement, origRect, rect)
}

/** The angle, skew, and flips a layer had when the drag started. */
function startingTurn(d: DragResize): Turn | undefined {
  const node = d.origPlacement?.node
  return node && turnOf(node)
}

type Turn = Pick<SceneNode, 'rotation' | 'skew' | 'flipX' | 'flipY'>

function turnOf(node: Turn): Turn {
  return { rotation: node.rotation, skew: node.skew, flipX: node.flipX, flipY: node.flipY }
}

/** Whether the drag left the layer's box, angle, skew, and flips as it found them. */
export function changedNothing(d: DragResize, node: SceneNode | undefined): boolean {
  return (!d.appliedRect || sameRect(d.appliedRect, d.origRect)) && !turnDuring(d, node)
}

/** The angle, skew, and flips the drag changed on the layer, from and to, or null when it kept them. */
function turnDuring(
  d: DragResize,
  node: SceneNode | undefined
): { start: Turn; turn: Turn } | null {
  const start = startingTurn(d)
  if (!start || !node) return null
  const turn = turnOf(node)
  return isEqual(start, turn) ? null : { start, turn }
}

/**
 * A drag's shape track laid over the layer's tracks as they are now, which a collaborator may
 * have changed meanwhile: a resize changes only the shape track, and leaves the rest as they are.
 * Nothing for a layer with no shape track on either side.
 */
function withShapeTrack(
  current: SceneNode['keyframeTracks'],
  from: SceneNode['keyframeTracks']
): Partial<SceneNode> {
  if (!(SHAPE_ADDRESS in from) && !(SHAPE_ADDRESS in current)) return {}
  const rest = omit(current, [SHAPE_ADDRESS])
  const shape = from[SHAPE_ADDRESS] as SceneNode['keyframeTracks'][string] | undefined
  return { keyframeTracks: shape ? { ...rest, [SHAPE_ADDRESS]: shape } : rest }
}

/** The layer's box and its own geometry scaled from the drag's start to `newRect`. */
export function scaledChanges(d: DragResize, node: SceneNode, newRect: Rect): Partial<SceneNode> {
  // Back at its starting size, the layer takes back the geometry it started with, which an
  // earlier step of the drag scaled.
  if (newRect.width === d.origRect.width && newRect.height === d.origRect.height) {
    return { ...newRect, ...startingGeometry(d, node) }
  }
  const { keyframeTracks, ...scaled } = scaledGeometryChanges(
    {
      type: node.type,
      vectorNetwork: d.origVectorNetwork,
      fillGeometry: d.origFillGeometry,
      strokeGeometry: d.origStrokeGeometry,
      derivedTextGlyphs: d.origDerivedTextGlyphs,
      strokes: d.origStrokes,
      textPathData: d.origTextPathData,
      textPathBox: d.origTextPathBox,
      keyframeTracks: d.origKeyframeTracks
    },
    d.origRect.width,
    d.origRect.height,
    newRect.width,
    newRect.height
  )
  return {
    ...newRect,
    ...scaled,
    ...(keyframeTracks && withShapeTrack(node.keyframeTracks, keyframeTracks))
  }
}

/**
 * Re-apply the root resize to descendants through the constraint engine, then
 * layer path-text reflow on top: constrained children get their own before/after
 * box, and path text must re-place glyphs along its path rather than scale as a
 * blob (see reflowedPathTextChanges).
 */
function applyConstrainedChildren(
  d: DragResize,
  newRect: Pick<SceneNode, 'width' | 'height'>,
  editor: Editor
) {
  if (!d.origChildren || d.origRect.width <= 0 || d.origRect.height <= 0) return
  const changes = computeConstrainedResizeChanges(
    editor.graph,
    d.nodeId,
    d.origRect,
    newRect,
    d.origChildren
  )
  for (const [childId, childChanges] of changes) {
    const orig = d.origChildren.get(childId)
    if (orig && orig.width > 0 && orig.height > 0) {
      const width = childChanges.width ?? orig.width
      const height = childChanges.height ?? orig.height
      const reflow = reflowedPathTextChanges(
        editor.graph.getNode(childId),
        orig,
        width / orig.width,
        height / orig.height
      )
      if (reflow) Object.assign(childChanges, reflow)
    }
    if (childChanges.keyframeTracks) {
      const child = editor.graph.getNode(childId)
      Object.assign(
        childChanges,
        withShapeTrack(child?.keyframeTracks ?? {}, childChanges.keyframeTracks)
      )
    }
    editor.graph.updateNodePreview(childId, childChanges)
    editor.renderer?.invalidateVectorPath(childId)
  }
}

/** The layer's own geometry as the drag found it, its shape track over its tracks as they are. */
function startingGeometry(d: DragResize, node: SceneNode | undefined): Partial<SceneNode> {
  return {
    vectorNetwork: d.origVectorNetwork,
    fillGeometry: d.origFillGeometry,
    strokeGeometry: d.origStrokeGeometry,
    derivedTextGlyphs: d.origDerivedTextGlyphs,
    strokes: d.origStrokes,
    textPathData: d.origTextPathData,
    textPathBox: d.origTextPathBox,
    ...withShapeTrack(node?.keyframeTracks ?? {}, d.origKeyframeTracks)
  }
}

/** Control both frees a locked ratio and turns snapping off, as in Figma. */
export function applyResize(
  dragState: DragResize,
  cx: number,
  cy: number,
  shiftKey: boolean,
  editor: Editor,
  ctrlKey = false
) {
  // Drag state lives in Vue-reactive input state; nested arrays read through
  // it are reactive proxies. Writing those into the graph poisons it for
  // structuredClone consumers (export subgraph clone, undo snapshots) with
  // DataCloneError. Unwrap once — also keeps the drag hot path off proxies.
  const d = toRaw(dragState)
  const node = editor.graph.getNode(d.nodeId)
  if (!node) return
  d.origPlacement ??= selectionPlacement(node, editor.graph)
  const { rotation, skew, flipX, flipY, ...newRect } = resizedPlacement(
    d,
    d.origPlacement,
    cx,
    cy,
    shiftKey,
    editor,
    ctrlKey
  )
  const changes = { ...scaledChanges(d, node, newRect), rotation, skew, flipX, flipY }
  applyResizedRect(d, node, newRect, changes, editor)
  editor.requestRepaint()
}

/**
 * Previews a layer resized to `newRect`: its box and geometry (`changes`), its sizing, path text
 * and constrained children, laid out around it. The caller requests the repaint.
 */
export function applyResizedRect(
  d: DragResize,
  node: SceneNode,
  newRect: Rect,
  changes: Partial<SceneNode>,
  editor: Editor
) {
  d.appliedRect = { ...newRect }
  d.origSizing ??= layerSizing(node)
  d.appliedSizing = draggedSizing(editor.graph, node, d.origSizing, d.origRect, newRect)
  Object.assign(changes, d.appliedSizing)
  markResized(d, newRect, editor)
  if (d.origRect.width > 0 && d.origRect.height > 0) {
    const reflow = reflowedPathTextChanges(
      node,
      {
        textPathData: d.origTextPathData,
        textPathBox: d.origTextPathBox,
        derivedTextGlyphs: d.origDerivedTextGlyphs,
        strokes: d.origStrokes
      },
      newRect.width / d.origRect.width,
      newRect.height / d.origRect.height
    )
    if (reflow) Object.assign(changes, reflow)
  }
  editor.graph.updateNodePreview(d.nodeId, changes)
  if (changes.fillGeometry || changes.strokeGeometry || changes.vectorNetwork) {
    editor.renderer?.invalidateVectorPath(d.nodeId)
  }

  // Two passes around the layout run: the first sizes children so layout can
  // resolve HUG/FILL, the second re-applies against the settled boxes.
  applyConstrainedChildren(d, newRect, editor)
  editor.graph.runPreviewUpdates(() => computeAllLayouts(editor.graph, d.nodeId))
  applyConstrainedChildren(d, newRect, editor)
  editor.graph.runPreviewUpdates(() => computeAllLayouts(editor.graph, d.nodeId))
}

/**
 * Deep-copy geometry read back from a previewed node — preview values can
 * be reactivity-wrapped, and storing proxies breaks structuredClone snapshots
 * (delete/undo would throw DataCloneError).
 */
function snapshotResizeFinal(node: SceneNode, hadStrokeGeometry: boolean): Partial<SceneNode> {
  const final: Partial<SceneNode> = {
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height
  }
  if (node.vectorNetwork) final.vectorNetwork = cloneVectorNetwork(node.vectorNetwork)
  if (node.fillGeometry.length > 0) final.fillGeometry = copyGeometryPaths(node.fillGeometry)
  // Path-text reflow and a resize that redraws a stroke at its weight legitimately EMPTY
  // strokeGeometry — commit it so the pre-resize outlines don't resurrect. A node that had none
  // keeps the length guard: a spurious strokeGeometry key would clear its raw Figma payload.
  if (node.strokeGeometry.length > 0 || node.textPathBox || hadStrokeGeometry) {
    final.strokeGeometry = copyGeometryPaths(node.strokeGeometry)
  }
  if (node.derivedTextGlyphs?.length) {
    final.derivedTextGlyphs = copyDerivedGlyphs(node.derivedTextGlyphs)
  }
  if (node.textPathBox) final.textPathBox = { ...node.textPathBox }
  if (node.textPathData) final.textPathData = structuredClone(node.textPathData)
  if (node.strokes.length > 0) final.strokes = copyStrokes(node.strokes)
  // Shapes a track changes between scale with the path.
  if (SHAPE_ADDRESS in node.keyframeTracks) final.keyframeTracks = node.keyframeTracks
  return final
}

/**
 * Resize commits run inside preserveSourceMetadataDuring so the raw Figma
 * payload (vectorData, textPathStart, effects, ...) survives — but the
 * geometry-derived raw fields are now stale and export PREFERS them over
 * node values (rawSize would resurrect the pre-resize dimensions in the
 * exported file). Invalidate exactly those.
 */
function clearResizedRawGeometry(editor: Editor, nodeId: string): void {
  const node = editor.graph.getNode(nodeId)
  if (!node) return
  node.source.fig.rawSize = null
  node.source.fig.rawTransform = null
  const raw = node.source.fig.rawNodeFields
  delete raw.fillGeometry
  delete raw.strokeGeometry
  delete raw.strokeWeight
  // vectorData is dual-use: for VECTOR nodes it gates nodeForGeometryExport —
  // leaving it makes export pair stale raw vectorData with styleID-less
  // explicit paths (multi-color icons turn gray). For TEXT it is the
  // TEXT_PATH layout path and must survive or reflow dies.
  if (node.type !== 'TEXT') delete raw.vectorData
}

const RECT_FIELDS = ['x', 'y', 'width', 'height'] as const

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/**
 * Resizing keeps the raw payload a file gave the layer but not its size, so once the drag
 * changes the rect, layout lays out a resized frame from a .fig again, during the drag too,
 * instead of keeping the sizes it saved.
 */
function markResized(d: DragResize, rect: Rect, editor: Editor) {
  const node = editor.graph.getNode(d.nodeId)
  if (!node || d.markedFields || sameRect(rect, d.origRect)) return
  d.markedFields = difference(['width', 'height'], node.source.editedFields)
  markSourceFieldsEdited(node, ['width', 'height'])
}

/** A drag that ends where it began, or is cancelled, takes back its own marks and no one else's. */
function restoreEditedFields(d: DragResize, editor: Editor) {
  const node = editor.graph.getNode(d.nodeId)
  if (node && d.markedFields)
    node.source.editedFields = difference(node.source.editedFields, d.markedFields)
  d.markedFields = undefined
}

function restoreResizePreview(d: DragResize, editor: Editor) {
  editor.graph.updateNodePreview(d.nodeId, d.origRect)
  for (const [childId, orig] of d.origChildren ?? []) {
    editor.graph.updateNodePreview(childId, {
      x: orig.x,
      y: orig.y,
      width: orig.width,
      height: orig.height,
      flipX: orig.flipX,
      flipY: orig.flipY,
      vectorNetwork: orig.vectorNetwork,
      fillGeometry: orig.fillGeometry,
      strokeGeometry: orig.strokeGeometry,
      derivedTextGlyphs: orig.derivedTextGlyphs,
      strokes: orig.strokes,
      textPathData: orig.textPathData,
      textPathBox: orig.textPathBox,
      ...withShapeTrack(editor.graph.getNode(childId)?.keyframeTracks ?? {}, orig.keyframeTracks)
    })
  }
}

/** Puts a resize the pointer abandoned back where it started. */
export function cancelResizePreview(dragState: DragResize, editor: Editor) {
  const d = toRaw(dragState)
  optionalEditorState(editor)?.snapGuides.splice(0)
  restoreResizePreview(d, editor)
  // The preview scaled the layer's own geometry too, which a commit would have replaced.
  editor.graph.updateNodePreview(d.nodeId, startingGeometry(d, editor.graph.getNode(d.nodeId)))
  if (d.origSizing) editor.graph.updateNodePreview(d.nodeId, d.origSizing)
  const turn = startingTurn(d)
  if (turn) editor.graph.updateNodePreview(d.nodeId, turn)
  editor.renderer?.invalidateVectorPath(d.nodeId)
  restoreEditedFields(d, editor)
  editor.graph.runPreviewUpdates(() => computeAllLayouts(editor.graph, d.nodeId))
  editor.requestRender()
}

/**
 * Commits a resize as one undo step. Groups and booleans around the layer fit their children
 * again, as after a move, unless `fitGroups` is false because the caller fits them itself.
 */
export function commitResizePreview(
  dragState: DragResize,
  editor: Editor,
  { fitGroups = true }: { fitGroups?: boolean } = {}
) {
  // See applyResize — reactive drag state must not leak into graph writes.
  const d = toRaw(dragState)
  const node = editor.graph.getNode(d.nodeId)
  // A press that left the layer as it was records nothing, and leaves its imported geometry be.
  if (changedNothing(d, node)) {
    cancelResizePreview(d, editor)
    return
  }
  const parentId = node?.parentId
  // A section resized over layers takes in the ones it now covers, a lock that Control set aside
  // takes the new size, and an axis that stopped hugging or filling stays fixed, in one undo step.
  const adoptsLayers = node?.type === 'SECTION'
  const recaptured = node && d.freesLock ? recapturedAspectRatio(node, node.width, node.height) : {}
  const fixesSizing =
    d.origSizing !== undefined &&
    d.appliedSizing !== undefined &&
    !isEqual(d.origSizing, d.appliedSizing)
  // Only a layer inside a group or boolean has bounds around it to fit again.
  const parent = parentId ? editor.graph.getNode(parentId) : undefined
  const fitsGroups = fitGroups && parent !== undefined && FITTED_CONTAINER_TYPES.has(parent.type)
  // A layer dragged through itself comes out mirrored: its new angle and flips are their own step.
  const turned = turnDuring(d, node)
  if (!adoptsLayers && !recaptured.targetAspectRatio && !fixesSizing && !fitsGroups && !turned) {
    commitResizeGeometry(d, editor)
    return
  }
  editor.undo.runBatch('Resize', () => {
    // Recorded from the sizing the layer started with, so undo puts it back.
    if (fixesSizing && d.origSizing && d.appliedSizing) {
      editor.graph.updateNodePreview(d.nodeId, d.origSizing)
      editor.updateNodeWithUndo(d.nodeId, d.appliedSizing, 'Resize')
    }
    commitResizeGeometry(d, editor)
    if (turned) {
      editor.graph.updateNodePreview(d.nodeId, turned.start)
      editor.updateNodeWithUndo(d.nodeId, turned.turn, 'Resize')
    }
    if (recaptured.targetAspectRatio) editor.updateNodeWithUndo(d.nodeId, recaptured, 'Resize')
    if (adoptsLayers) editor.adoptCoveredLayers(d.nodeId)
    if (fitsGroups && parentId) editor.fitEnclosingGroups([parentId])
  })
}

/**
 * Runs a resize that moves layers by their constraints while recording only the box fields the
 * resize changed on the resized layer as an instance override: in Figma a layer inside an instance that its constraints
 * place keeps following the component, so a later component edit still reaches it.
 */
function keepingOnlyOwnOverrides(
  editor: Editor,
  nodeId: string,
  ownFields: readonly string[],
  placedIds: readonly string[],
  commit: () => void
) {
  const owners = new Map<string, InstanceOverrideState>()
  for (const id of [nodeId, ...placedIds]) {
    // Overrides are recorded on the outermost instance a layer sits in.
    const node = editor.graph.getNode(id)
    const owner = node && overrideTarget(editor.graph, node)?.owner
    if (owner && !owners.has(owner.id))
      owners.set(owner.id, cloneInstanceOverrideState(owner.instanceOverrides))
  }
  commit()
  for (const [id, state] of owners) editor.graph.updateNode(id, { instanceOverrides: state })
  if (owners.size > 0) recordInstanceOverride(editor.graph, nodeId, ownFields)
}

function commitResizeGeometry(d: DragResize, editor: Editor) {
  optionalEditorState(editor)?.snapGuides.splice(0)
  const node = editor.graph.getNode(d.nodeId)
  if (!node) return
  if (!d.appliedRect || sameRect(d.appliedRect, d.origRect)) restoreEditedFields(d, editor)
  const finalChanges = snapshotResizeFinal(node, d.origStrokeGeometry.length > 0)

  if (d.origChildren) {
    const finalChildren = new Map<string, Partial<SceneNode>>()
    for (const [childId, original] of d.origChildren) {
      const child = editor.graph.getNode(childId)
      if (!child) continue
      // Constraints turn a layer over when its frame shrinks it past zero.
      finalChildren.set(childId, {
        ...snapshotResizeFinal(child, original.strokeGeometry.length > 0),
        flipX: child.flipX,
        flipY: child.flipY
      })
    }
    restoreResizePreview(d, editor)
    // Resize is geometric — the raw Figma import payload (vectorData,
    // textPathStart, effects, ...) must survive or path-text reflow works
    // exactly once and export fidelity degrades.
    keepingOnlyOwnOverrides(
      editor,
      d.nodeId,
      RECT_FIELDS.filter((key) => finalChanges[key] !== d.origRect[key]),
      [...finalChildren.keys()],
      () => {
        editor.graph.preserveSourceMetadataDuring(() => {
          editor.updateNode(d.nodeId, finalChanges)
          for (const [childId, final] of finalChildren) {
            editor.updateNode(childId, final)
          }
        })
      }
    )
    clearResizedRawGeometry(editor, d.nodeId)
    for (const [childId] of finalChildren) clearResizedRawGeometry(editor, childId)
    editor.commitGroupResize(d.nodeId, d.origRect, d.origChildren)
    editor.requestRepaint()
  } else {
    editor.graph.updateNodePreview(d.nodeId, d.origRect)
    // See the group branch — raw import payload survives geometric commits.
    editor.graph.preserveSourceMetadataDuring(() => {
      editor.updateNode(d.nodeId, finalChanges)
    })
    clearResizedRawGeometry(editor, d.nodeId)
    const original: Parameters<typeof editor.commitResize>[1] = { ...d.origRect }
    if (d.origVectorNetwork || node.vectorNetwork) original.vectorNetwork = d.origVectorNetwork
    if (d.origFillGeometry.length > 0) original.fillGeometry = d.origFillGeometry
    if (d.origStrokeGeometry.length > 0) original.strokeGeometry = d.origStrokeGeometry
    if (d.origDerivedTextGlyphs?.length) original.derivedTextGlyphs = d.origDerivedTextGlyphs
    if (d.origStrokes.length > 0) original.strokes = d.origStrokes
    if (d.origTextPathData) original.textPathData = d.origTextPathData
    if (d.origTextPathBox) original.textPathBox = d.origTextPathBox
    if (SHAPE_ADDRESS in d.origKeyframeTracks) original.keyframeTracks = d.origKeyframeTracks
    editor.commitResize(d.nodeId, original)
  }
}
