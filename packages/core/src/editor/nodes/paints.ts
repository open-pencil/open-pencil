import { omit } from 'es-toolkit/object'

import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { newStrokeGeometry } from '@open-pencil/scene-graph/node-defaults'
import {
  nodeFillSource,
  textRunFillBindingMetadata,
  type NodeFillSource
} from '@open-pencil/scene-graph/paints'
import { listBindingsAfterEdit } from '@open-pencil/scene-graph/variables'

import type { createTextSelectionStyle } from '#core/editor/text/selection-style'
import type { EditorContext } from '#core/editor/types'
import { layerTextStyleChanges } from '#core/text/character/style'

type PaintList = 'fills' | 'strokes'
type UpdateNodeWithUndo = (id: string, changes: Partial<SceneNode>, label?: string) => void
type RunTextEditStep = (change: () => void) => void
type TextSelectionStyle = ReturnType<typeof createTextSelectionStyle>

const STROKE_GEOMETRY_FIELDS = [
  'weight',
  'align',
  'cap',
  'join',
  'dashPattern'
] as const satisfies readonly (keyof Stroke)[]

function fillFromStroke(stroke: Stroke): Fill {
  return omit(stroke, STROKE_GEOMETRY_FIELDS)
}

function strokeFromFill(node: SceneNode, fill: Fill, source: Stroke | undefined): Stroke {
  const geometry = source ? { weight: source.weight, align: source.align } : newStrokeGeometry(node)
  const next: Stroke = { ...fill, ...geometry }
  next.cap = source?.cap ?? node.strokeCap
  next.join = source?.join ?? node.strokeJoin
  const dashPattern = source?.dashPattern ?? node.dashPattern
  if (dashPattern.length > 0) next.dashPattern = [...dashPattern]
  return next
}

function swapPaintBindings<Value>(
  bindings: Readonly<Partial<Record<string, Value>>>,
  fillBindings: Readonly<Partial<Record<string, Value>>> = bindings
): Record<string, Value> {
  const swapped: Record<string, Value> = {}
  for (const [field, value] of Object.entries(bindings)) {
    if (value === undefined) continue
    if (field.startsWith('strokes/')) {
      swapped[`fills/${field.slice('strokes/'.length)}`] = value
    } else if (!field.startsWith('fills/')) {
      swapped[field] = value
    }
  }
  for (const [field, value] of Object.entries(fillBindings)) {
    if (value !== undefined && field.startsWith('fills/')) {
      swapped[`strokes/${field.slice('fills/'.length)}`] = value
    }
  }
  return swapped
}

export function createTextSelectionPaintActions(
  ctx: EditorContext,
  updateLayerWithUndo: UpdateNodeWithUndo,
  textSelectionStyle: TextSelectionStyle,
  runTextEditStep: RunTextEditStep
) {
  const updateNodeWithUndo = (id: string, changes: Partial<SceneNode>, label = 'Update') =>
    textSelectionStyle.updateNodeWithUndo(id, changes, (target, next) =>
      updateLayerWithUndo(target, next, label)
    )

  function selectedRange(node: SceneNode): [number, number] | null {
    return ctx.state.editingTextId === node.id
      ? (ctx.getTextEditor()?.getSelectionRange() ?? null)
      : null
  }

  function selectedFillSource(node: SceneNode): NodeFillSource {
    const range = selectedRange(node)
    if (range) {
      const style = textSelectionStyle.selectionStyle(node)
      return {
        fills: style?.fills ?? node.fills,
        ...textRunFillBindingMetadata(node, range[0])
      }
    }
    return nodeFillSource(ctx.graph, node)
  }

  function selectedPaints(node: SceneNode, list: PaintList): Fill[] | Stroke[] {
    return list === 'strokes' ? node.strokes : selectedFillSource(node).fills
  }

  function paintLayerChanges(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
    if (ctx.state.editingTextId === node.id && !selectedRange(node)) {
      return layerTextStyleChanges(node, changes)
    }
    return textSelectionStyle.layerChanges(node.id, changes)
  }

  function selectedNodesWith(list: PaintList): SceneNode[] {
    return [...ctx.state.selectedIds].flatMap((id) => {
      const node = ctx.graph.getNode(id)
      return node && selectedPaints(node, list).length > 0 ? [node] : []
    })
  }

  function removeSelectedPaints(list: PaintList, label: string) {
    const targets = selectedNodesWith(list)
    if (targets.length === 0) return
    if (ctx.state.editingTextId) runTextEditStep(() => undefined)
    ctx.undo.runBatch(label, () => {
      for (const node of targets) {
        updateNodeWithUndo(
          node.id,
          paintLayerChanges(node, {
            [list]: [],
            boundVariables: listBindingsAfterEdit(node.boundVariables, list, []),
            variableBindingScales: listBindingsAfterEdit(node.variableBindingScales, list, [])
          }),
          label
        )
      }
    })
  }

  function swapSelectedFillsAndStrokes() {
    const targets = selectedNodesWith('fills')
    const ids = new Set(targets.map((node) => node.id))
    for (const node of selectedNodesWith('strokes')) {
      if (!ids.has(node.id)) targets.push(node)
    }
    if (targets.length === 0) return
    if (ctx.state.editingTextId) runTextEditStep(() => undefined)
    ctx.undo.runBatch('Swap fill and stroke', () => {
      for (const node of targets) {
        const fillSource = selectedFillSource(node)
        updateNodeWithUndo(
          node.id,
          paintLayerChanges(node, {
            fills: node.strokes.map(fillFromStroke),
            strokes: fillSource.fills.map((fill, index) =>
              strokeFromFill(node, fill, node.strokes[index])
            ),
            boundVariables: swapPaintBindings(node.boundVariables, fillSource.boundVariables),
            variableBindingScales: swapPaintBindings(
              node.variableBindingScales,
              fillSource.variableBindingScales
            )
          }),
          'Swap fill and stroke'
        )
      }
    })
  }

  return {
    updateNodeWithUndo,
    removeSelectedFills: () => removeSelectedPaints('fills', 'Remove fills'),
    removeSelectedStrokes: () => removeSelectedPaints('strokes', 'Remove strokes'),
    swapSelectedFillsAndStrokes
  }
}
