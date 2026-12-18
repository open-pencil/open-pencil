import type { ConnectorEndpoint, SceneNode } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  createConnector,
  layoutConnector,
  type ConnectorSide
} from '@open-pencil/scene-graph/connectors'
import { localTransformFromWorld } from '@open-pencil/scene-graph/coordinate'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import {
  connectorAttachment,
  quickAddTarget,
  type AttachModifiers,
  type ConnectorTarget
} from '#core/editor/connectors/attach'
import { recordEdit } from '#core/editor/history/edit'
import type { NodePreview } from '#core/editor/nodes/preview'
import { generatedTextRename } from '#core/editor/text/name'
import type { EditorContext } from '#core/editor/types'
import { pushCreatedSubtreesUndo } from '#core/editor/undo'
import { canQuickAddShape } from '#core/geometry/connectors'
import { createSceneGeometry, type SceneGeometry } from '#core/geometry/scene'

const QUICK_ADD_GAP = 80

function facingSides({ x, y }: Vector): [ConnectorSide, ConnectorSide] {
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? ['RIGHT', 'LEFT'] : ['LEFT', 'RIGHT']
  return y > 0 ? ['BOTTOM', 'TOP'] : ['TOP', 'BOTTOM']
}

/** A handle follows the layer's axes, but the router's magnets follow the page axes. */
function quickAddDirection(geometry: SceneGeometry, node: SceneNode, side: ConnectorSide) {
  const horizontal = node.width + QUICK_ADD_GAP
  const vertical = node.height + QUICK_ADD_GAP
  const delta = geometry.direction(
    node,
    {
      TOP: { x: 0, y: -vertical },
      RIGHT: { x: horizontal, y: 0 },
      BOTTOM: { x: 0, y: vertical },
      LEFT: { x: -horizontal, y: 0 }
    }[side]
  )
  const [start, end] = facingSides(delta)
  return { delta, start, end }
}

/** A connector being drawn: where it started, and the layer made once the pointer moved. */
interface ConnectorDraft {
  start: ConnectorEndpoint
  pageId: string
  connectorId: string | null
  previousSelection: Set<string>
  quickAddSide?: ConnectorSide
  closeEdit?: () => void
  /** Set once a click placed the start: the line then follows the pointer to the next click. */
  clicked: boolean
}

/**
 * The connector tool, as FigJam's draws: press on a layer or the canvas and drag to where the
 * connector ends, or click its start and then its end. Each end attaches to the layer under it by
 * the magnet its position picks, or stays free. A new connector has no start cap and an arrow at
 * its end, and the tool stays active.
 */
export function createConnectorDrawActions(ctx: EditorContext) {
  let draft: ConnectorDraft | null = null

  /** Copies a shape onto the page beside itself and joins the two in one undo step. */
  function quickAddConnectedShape(nodeId: string, side: ConnectorSide) {
    const node = ctx.graph.getNode(nodeId)
    if (!node || !canQuickAddShape(ctx.graph, node, ctx.state.currentPageId)) return null
    const geometry = createSceneGeometry(ctx.graph)
    const { delta, start, end } = quickAddDirection(geometry, node, side)
    const center = geometry.toWorld(node, { x: node.width / 2, y: node.height / 2 })
    const page = ctx.graph.getNode(ctx.state.currentPageId)
    if (!page) return null
    const placedWorld = Matrix.multiply(
      Matrix.translated(delta.x, delta.y),
      geometry.worldMatrix(node)
    )
    const placement = localTransformFromWorld(node, placedWorld, geometry.worldMatrix(page))
    if (!placement) return null
    const existing = quickAddTarget(ctx.graph, page.id, node.id, {
      x: center.x + delta.x,
      y: center.y + delta.y
    })
    return recordEdit(ctx, { label: 'Add connected shape', selection: 'restore' }, () => {
      const destination = existing ?? ctx.graph.cloneTree(node.id, page.id, placement)
      if (!destination) return null
      if (!existing) {
        const label = generatedFrameText(ctx.graph, destination)
        if (label) {
          ctx.graph.updateNode(label.id, { text: '', styleRuns: [] })
          const rename = generatedTextRename(ctx.graph, label.id, '')
          if (rename) ctx.graph.updateNode(rename.frameId, { name: rename.name })
          ctx.runLayoutForNode(destination.id)
        }
      }
      const connector = createConnector(ctx.graph, page.id, {
        start: boundEndpoint(node.id, start),
        end: boundEndpoint(destination.id, end),
        startCap: 'NONE',
        endCap: 'ARROW_LINES'
      })
      ctx.runLayoutForNode(connector.id)
      ctx.setSelectedIds(new Set([destination.id]))
      ctx.requestRender()
      return destination.id
    })
  }

  function setTarget(target: ConnectorTarget | null) {
    ctx.state.connectorTarget = target
    ctx.requestRepaint()
  }

  function attach(point: Vector, modifiers: AttachModifiers, connectorId?: string) {
    return connectorAttachment(ctx.graph, ctx.state.currentPageId, point, {
      zoom: ctx.state.zoom,
      connectorId,
      ...modifiers
    })
  }

  /** Outlines the layer a connector end at `point` would attach to; a clicked start follows. */
  function connectorHover(x: number, y: number, modifiers: AttachModifiers = {}) {
    if (draft?.clicked) connectorDrag(x, y, modifiers)
    else setTarget(attach({ x, y }, modifiers).target)
  }

  function begin(start: ConnectorEndpoint, quickAddSide?: ConnectorSide) {
    draft = {
      start,
      pageId: ctx.state.currentPageId,
      quickAddSide,
      connectorId: null,
      previousSelection: new Set(ctx.state.selectedIds),
      clicked: false
    }
  }

  /** A second press finishes the connector a click started. */
  function connectorBegin(x: number, y: number, modifiers: AttachModifiers = {}) {
    if (!draft) begin(attach({ x, y }, modifiers).endpoint)
  }

  /** A handle belongs to its selected shape even when another layer covers its edge. */
  function connectorBeginFromShape(nodeId: string, side: ConnectorSide) {
    const node = ctx.graph.getNode(nodeId)
    if (draft || !node || !canQuickAddShape(ctx.graph, node, ctx.state.currentPageId)) return false
    const { start } = quickAddDirection(createSceneGeometry(ctx.graph), node, side)
    begin(boundEndpoint(nodeId, start), side)
    return true
  }

  function connectorDrag(x: number, y: number, modifiers: AttachModifiers = {}) {
    if (!draft) return
    try {
      const { endpoint, target } = attach({ x, y }, modifiers, draft.connectorId ?? undefined)
      setTarget(target)
      drawTo(draft, endpoint)
      ctx.requestRender()
    } catch (error) {
      connectorCancel()
      throw error
    }
  }

  function drawTo(current: ConnectorDraft, endpoint: ConnectorEndpoint) {
    const graph = ctx.graph
    if (!current.connectorId) {
      // Pointer moves span tasks. Keep the draft's changes in history until release or cancellation.
      current.closeEdit = ctx.undo.openEdit()
      const connector = createConnector(graph, ctx.state.currentPageId, {
        start: current.start,
        end: endpoint,
        startCap: 'NONE',
        endCap: 'ARROW_LINES'
      })
      current.connectorId = connector.id
      // Lays out the label, which loads its font, as a placed sticky note's text does.
      ctx.runLayoutForNode(connector.id)
      ctx.setSelectedIds(new Set())
    } else {
      graph.updateNode(current.connectorId, { connectorEnd: endpoint })
      const connector = graph.getNode(current.connectorId)
      if (connector) layoutConnector(graph, connector)
    }
  }

  /**
   * Ends the connector at `point`. A release where the press was, with nothing drawn yet, leaves
   * the start waiting for a second click.
   */
  function connectorRelease(x: number, y: number, moved: boolean, modifiers: AttachModifiers = {}) {
    if (!draft) return
    if (!draft.connectorId && !moved && !draft.clicked) {
      const {
        start: { nodeId },
        quickAddSide
      } = draft
      if (quickAddSide && nodeId) {
        draft = null
        quickAddConnectedShape(nodeId, quickAddSide)
        return
      }
      draft.clicked = true
      return
    }
    connectorDrag(x, y, modifiers)
    const { connectorId, previousSelection, closeEdit } = draft
    draft = null
    setTarget(null)
    if (!connectorId || !ctx.graph.getNode(connectorId)) {
      closeEdit?.()
      ctx.undo.discardEdit()
      return
    }
    try {
      pushCreatedSubtreesUndo(ctx, 'Create connector', [connectorId], previousSelection)
    } finally {
      closeEdit?.()
    }
    ctx.setSelectedIds(new Set())
    ctx.requestRender()
  }

  function connectorCancel() {
    const current = draft
    if (!current && !ctx.state.connectorTarget) return
    draft = null
    setTarget(null)
    if (current?.closeEdit) {
      try {
        if (current.connectorId) ctx.graph.deleteNode(current.connectorId)
        if (current.pageId === ctx.state.currentPageId)
          ctx.setSelectedIds(current.previousSelection)
      } finally {
        current.closeEdit()
        ctx.undo.discardEdit()
      }
    }
    ctx.requestRender()
  }

  // Another tool leaves a connector a click started unfinished.
  ctx.onEditorEvent('tool:changed', connectorCancel)
  ctx.onEditorEvent('page:changed', connectorCancel)

  return {
    connectorHover,
    connectorBegin,
    connectorBeginFromShape,
    connectorDrag,
    connectorRelease,
    connectorCancel,
    quickAddConnectedShape
  }
}

type BeginNodePreview = (label?: string) => NodePreview

/**
 * Dragging an end of a selected connector, as Figma does: the end follows the pointer, attaches
 * to the layer under it by the magnet its position picks, or pinned or centred as the keys held
 * say, and the connector routes as it goes. One undo step puts the end back.
 */
export function createConnectorEndpointActions(
  ctx: EditorContext,
  beginNodePreview: BeginNodePreview,
  deleteNodes: (nodeIds: Iterable<string>) => void
) {
  let drag: {
    connectorId: string
    end: 'connectorStart' | 'connectorEnd'
    /** The layer the dragged end joined when the drag began. */
    joined: string | null
    preview: NodePreview
  } | null = null

  function connectorEndpointBegin(connectorId: string, end: 'connectorStart' | 'connectorEnd') {
    connectorEndpointCancel()
    const joined = ctx.graph.getNode(connectorId)?.[end]?.nodeId ?? null
    drag = { connectorId, end, joined, preview: beginNodePreview('Move connector end') }
  }

  function connectorEndpointDrag(x: number, y: number, modifiers: AttachModifiers = {}) {
    if (!drag) return
    const connector = ctx.graph.getNode(drag.connectorId)
    if (!connector) return
    const { endpoint, target } = connectorAttachment(
      ctx.graph,
      ctx.state.currentPageId,
      { x, y },
      {
        zoom: ctx.state.zoom,
        straight: connector.connectorLineType === 'STRAIGHT',
        connectorId: connector.id,
        ...modifiers
      }
    )
    ctx.state.connectorTarget = target
    drag.preview.update(connector.id, { [drag.end]: endpoint })
  }

  function connectorEndpointCommit() {
    const current = drag
    drag = null
    ctx.state.connectorTarget = null
    const connector = current ? ctx.graph.getNode(current.connectorId) : undefined
    const dropped = current && connector ? connector[current.end]?.nodeId : null
    const other = current?.end === 'connectorStart' ? 'connectorEnd' : 'connectorStart'
    if (
      current &&
      connector &&
      dropped &&
      dropped !== current.joined &&
      dropped === connector[other]?.nodeId
    ) {
      // FigJam deletes a connector whose end is dropped on the layer its other end joins.
      current.preview.cancel()
      deleteNodes([connector.id])
    } else {
      current?.preview.commit()
    }
    ctx.requestRender()
  }

  function connectorEndpointCancel() {
    const current = drag
    drag = null
    ctx.state.connectorTarget = null
    current?.preview.cancel()
    ctx.requestRender()
  }

  return {
    connectorEndpointBegin,
    connectorEndpointDrag,
    connectorEndpointCommit,
    connectorEndpointCancel
  }
}
