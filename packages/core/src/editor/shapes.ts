import type { NodeType, SceneNode } from '@open-pencil/scene-graph'
import { createShapeWithText } from '@open-pencil/scene-graph/generated'
import { defaultNodeName } from '@open-pencil/scene-graph/node-defaults'

import { prepareSlotEdits } from './components/slots'
import { recordEdit } from './history/edit'
import { adoptCoveredLayers } from './shapes/adopt'
import { layerTheme, newLayerDefaults } from './shapes/defaults'
import { createFramePresetActions } from './shapes/frame-presets'
import { createPenActions, type UpdateNodeWithUndo } from './shapes/pen/draw'
import { createPencilActions } from './shapes/pencil'
import { nextNumberedName } from './structure/rename'
import type { EditorContext } from './types'
import { offeredTool, READ_ONLY_TOOLS } from './views/profile'
export type { PenDragOptions } from './shapes/pen/draw'

/** Layers Figma numbers when drawn, as "Rectangle 1"; others keep their type's name. */
const NUMBERED_WHEN_DRAWN: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'SECTION',
  'RECTANGLE',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'STAR'
])

export function createShapeActions(ctx: EditorContext, updateNodeWithUndo: UpdateNodeWithUndo) {
  function drawnLayerName(type: NodeType, parentId: string): string {
    const base = defaultNodeName(type)
    return NUMBERED_WHEN_DRAWN.has(type) ? nextNumberedName(ctx.graph, parentId, base) : base
  }

  function createShape(
    type: NodeType,
    x: number,
    y: number,
    w: number,
    h: number,
    parentId?: string,
    name?: string
  ): string {
    const pid = parentId ?? ctx.state.currentPageId
    // Inside an instance only a slot takes new layers, and the instance claims it first.
    if (!prepareSlotEdits(ctx, [pid])) {
      throw new Error('Cannot add a layer to the locked part of an instance')
    }
    const overrides: Partial<SceneNode> = {
      ...newLayerDefaults(type, layerTheme(ctx.state)),
      x,
      y,
      width: w,
      height: h,
      name: name ?? drawnLayerName(type, pid)
    }
    // Callers finish the layer after this returns, each recording its own change, such as a
    // drawn size, or running this inside an edit of its own, as the pen does with its path.
    return recordEdit(ctx, { label: `Create ${type.toLowerCase()}`, selection: 'keep' }, () => {
      const node =
        type === 'SHAPE_WITH_TEXT'
          ? createShapeWithText(ctx.graph, pid, {
              ...overrides,
              shapeWithTextType: ctx.state.shapeWithTextKind
            })
          : ctx.graph.createNode(type, pid, overrides)
      return node.id
    })
  }

  const penActions = createPenActions(ctx, createShape, updateNodeWithUndo)
  const pencilActions = createPencilActions(ctx, createShape)
  const framePresetActions = createFramePresetActions(ctx, createShape)

  /**
   * Picks a tool. Another tool than the pen ends the path it is drawing and keeps what was drawn,
   * the hand too, as in Figma desktop 126. A tool `held` only while a key is down, as Space holds
   * the hand to pan, leaves the path to continue once it is let go. A tool that draws, where the
   * editor offers it, lets go of a rendered layer selected to be read, which would otherwise
   * refuse what it draws.
   */
  function setTool(tool: typeof ctx.state.activeTool, options?: { held?: boolean }) {
    if (ctx.state.penState && tool !== 'PEN' && !options?.held) penActions.penCommit(false)
    const draws = !READ_ONLY_TOOLS.has(tool) && offeredTool(ctx.state, tool) === tool
    if (ctx.state.inspecting && draws) ctx.setSelectedIds(new Set())
    ctx.setActiveTool(tool)
  }

  return {
    createShape,
    ...penActions,
    ...pencilActions,
    ...framePresetActions,
    adoptCoveredLayers: (containerId: string) => adoptCoveredLayers(ctx, containerId),
    setTool
  }
}
