import { uniq } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  instanceOverrideFields,
  overrideTarget,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import { styleDetachmentChanges } from '@open-pencil/scene-graph/shared-styles'
import { strokeLineChanges } from '@open-pencil/scene-graph/strokes'
import { regionFillChanges } from '@open-pencil/scene-graph/vector-network'

import {
  applyBoundVisibilityEdit,
  bindsVisibility
} from '#core/editor/components/authoring/visibility-edit'
import { recordEdit } from '#core/editor/history/edit'
import { createLayoutModeActions } from '#core/editor/layout-mode'
import { createNudgeActions } from '#core/editor/nudge'
import { refitContainers, refitGroupsAroundLayers } from '#core/editor/structure/group/bounds'
import { pathTextEditChanges } from '#core/editor/text/path-edit'
import type { EditorContext } from '#core/editor/types'
import { createVariableBindingActions } from '#core/editor/variables/bindings'
import { textAutoResizeChanges } from '#core/layout/text-auto-resize'
import { reconcileVariableLayouts } from '#core/layout/variables'

import { createNodePreviewActions } from './preview'

export function opacityFromBuffer(buffer: string): number {
  if (buffer === '0') return 1
  if (!/^\d+$/.test(buffer)) return 1
  const n = Number.parseInt(buffer, 10)
  if (!Number.isFinite(n)) return 1
  const percent = buffer.length === 1 ? n * 10 : n
  return Math.min(100, Math.max(0, percent)) / 100
}

/**
 * Fields that let layout size a layer: Fill, Hug, stretch, and its limits. Layout writes the size
 * it gives the layer into its width and height, which a Fixed axis then keeps, so a step that sets
 * one of these keeps the layer's size from before to give back on undo, as Figma does.
 */
const LAYOUT_SIZED_FIELDS = new Set<keyof SceneNode>([
  'layoutGrow',
  'layoutAlignSelf',
  'primaryAxisSizing',
  'counterAxisSizing',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight'
])

function undoneFields(changes: Partial<SceneNode>): (keyof SceneNode)[] {
  const keys = Object.keys(changes) as (keyof SceneNode)[]
  return keys.some((key) => LAYOUT_SIZED_FIELDS.has(key))
    ? uniq([...keys, 'width', 'height'] as const)
    : keys
}

function changesMoreThanModes(changes: Partial<SceneNode>): boolean {
  return Object.keys(changes).some((key) => key !== 'variableModes')
}

export function createNodeActions(ctx: EditorContext) {
  // Function declarations below are hoisted, so the preview can wrap updateNode here.
  const previewActions = createNodePreviewActions(ctx, updateNode)
  const layoutModeActions = createLayoutModeActions(ctx, previewActions.beginNodePreview)
  const nudgeActions = createNudgeActions(ctx)
  const variableBindingActions = createVariableBindingActions(ctx)

  function runChangedLayout(id: string, changes: Partial<SceneNode>) {
    // A layer's modes reach the layers inside it.
    if (changes.variableModes) reconcileVariableLayouts(ctx.graph, { subtrees: [id] })
    if (changes.visible !== undefined) refitGroupsAroundLayers(ctx, [id])
    if (changes.booleanOperation !== undefined) refitContainers(ctx, [id])
    if (changesMoreThanModes(changes)) {
      ctx.runLayoutForNode(id)
    }
  }

  /** `changes` with what they imply for the layer: detached styles, stroke lines, region fills, text. */
  function preparedChanges(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
    // Path-edit last so its reflowed glyphs win over auto-resize's glyph clear
    // (path text is textAutoResize NONE so they don't collide today).
    return styleDetachmentChanges(node, {
      ...changes,
      ...strokeLineChanges(node, changes),
      ...regionFillChanges(node, changes),
      ...textAutoResizeChanges(node, changes),
      ...pathTextEditChanges(node, changes)
    })
  }

  function updateNode(id: string, changes: Partial<SceneNode>) {
    const node = ctx.graph.getNode(id)
    if (!node) return
    const nextChanges = preparedChanges(node, changes)
    const overridden = instanceOverrideFields(node, nextChanges)
    ctx.graph.updateNode(id, nextChanges)
    recordInstanceOverride(ctx.graph, id, overridden)
    runChangedLayout(id, nextChanges)
  }

  function updateNodeWithUndo(id: string, changes: Partial<SceneNode>, label = 'Update') {
    const node = ctx.graph.getNode(id)
    if (!node) return
    // A layer a boolean property shows or hides sets the property too, in the same undo step.
    // It takes the value even where the layer already shows it, so the two agree.
    const visible = changes.visible
    if (visible !== undefined && bindsVisibility(node)) {
      ctx.undo.runBatch(label, () => {
        recordNodeUpdate(node, changes, label)
        applyBoundVisibilityEdit(ctx, id, visible)
      })
      return
    }
    recordNodeUpdate(node, changes, label)
  }

  function recordNodeUpdate(node: SceneNode, changes: Partial<SceneNode>, label: string) {
    const { id } = node
    const nextChanges = preparedChanges(node, changes)
    const overridden = instanceOverrideFields(node, nextChanges)
    function apply() {
      ctx.graph.updateNode(id, nextChanges)
      recordInstanceOverride(ctx.graph, id, overridden)
      runChangedLayout(id, nextChanges)
    }
    if ('rotation' in nextChanges) {
      recordEdit(ctx, { label, restoresSelection: true }, apply)
      ctx.requestRender()
      return
    }
    // Overrides are recorded on the outermost instance the layer sits in.
    const owner = overrideTarget(ctx.graph, node)?.owner
    const previousOverrides = owner
      ? cloneInstanceOverrideState(owner.instanceOverrides)
      : undefined
    const previous = pick(node, undoneFields(nextChanges)) as Partial<SceneNode>
    apply()
    ctx.undo.push({
      label,
      forward: apply,
      inverse: () => {
        ctx.graph.updateNode(id, previous)
        if (owner && previousOverrides)
          ctx.graph.updateNode(owner.id, {
            instanceOverrides: cloneInstanceOverrideState(previousOverrides)
          })
        runChangedLayout(id, nextChanges)
      }
    })
    ctx.requestRender()
  }

  function setOpacity(opacity: number, coalesceKey?: string) {
    if (!Number.isFinite(opacity)) return
    const clamped = Math.max(0, Math.min(1, opacity))
    const ids = [...ctx.state.selectedIds]
    if (ids.length === 0) return
    const targets = ids.map((id) => ctx.graph.getNode(id)).filter((n): n is SceneNode => n != null)
    const changed = targets.filter((t) => t.opacity !== clamped)
    if (changed.length === 0) return
    ctx.undo.runBatch(
      'Set opacity',
      () => {
        for (const target of changed) {
          updateNodeWithUndo(target.id, { opacity: clamped }, 'Set opacity')
        }
      },
      coalesceKey
    )
  }

  return {
    updateNode,
    ...previewActions,
    updateNodeWithUndo,
    setOpacity,
    ...layoutModeActions,
    ...variableBindingActions,
    ...nudgeActions
  }
}

/** The editor's node writes; an edit made through them leaves the shared styles it changes. */
export type NodeActions = ReturnType<typeof createNodeActions>
