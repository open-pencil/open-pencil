import type { SceneNode } from '@open-pencil/scene-graph'

// Not the format's barrel: the editor always loads this file, and the exporter is loaded on demand.
import {
  applyTokenImport,
  styleNodeProps,
  styleNodeType,
  type TokenImportResult,
  type TokenImportTarget
} from '#core/io/formats/design-tokens/apply'
import type { TokenImportPlan } from '#core/io/formats/design-tokens/plan'

import { recordEdit } from './history/edit'
import type { NodeActions } from './nodes/actions'
import type { EditorContext } from './types'
import type { createVariableActions } from './variables/actions'

type VariableActions = ReturnType<typeof createVariableActions>
export function createDesignTokenActions(
  ctx: EditorContext,
  variables: VariableActions,
  nodes: NodeActions
) {
  /** A new style node, which redo makes again with the same ids so layers stay attached. */
  function addStyle(
    style: Parameters<TokenImportTarget['addStyle']>[0],
    fields: Partial<SceneNode>
  ) {
    const node = record('Add style', () =>
      ctx.graph.createNode(
        styleNodeType(style),
        ctx.state.currentPageId,
        styleNodeProps(style, fields, crypto.randomUUID())
      )
    )
    ctx.requestRender()
    return node
  }

  /** Records what `run` adds as an undo step of its own, leaving the selection be. */
  function record<T>(label: string, run: () => T): T {
    return recordEdit(ctx, { label, selection: 'keep' }, run)
  }

  /** The import's changes made through the editor's actions, each one undoable. */
  const target: Omit<TokenImportTarget, 'graph'> = {
    // The graph registers what it creates, so creating is the edit recorded.
    addCollection: (name) => {
      const collection = record('Add collection', () => ctx.graph.createCollection(name))
      ctx.requestRefresh()
      return collection
    },
    addMode: (collectionId, name) => variables.addMode(collectionId, name),
    renameMode: (collectionId, modeId, name) => variables.renameMode(collectionId, modeId, name),
    setDefaultMode: (collectionId, modeId) => variables.setDefaultMode(collectionId, modeId),
    setModeCondition: (collectionId, modeId, condition) =>
      variables.setModeCondition(collectionId, modeId, condition),
    setModeAttribute: (collectionId, name) => variables.setModeAttribute(collectionId, name),
    addVariable: (planned, collectionId) => {
      const variable = record('Add variable', () =>
        ctx.graph.createVariable(planned.name, planned.type, collectionId)
      )
      ctx.requestRefresh()
      return variable
    },
    setValue: (variableId, modeId, value) =>
      variables.updateVariableValue(variableId, modeId, value),
    setTokenFields: (variableId, fields) => variables.updateVariableToken(variableId, fields),
    addStyle,
    updateNode: (nodeId, changes) => nodes.updateNodeWithUndo(nodeId, changes, 'Update style'),
    bindVariable: (nodeId, field, variableId) => nodes.bindVariable(nodeId, field, variableId),
    unbindVariable: (nodeId, field) => nodes.unbindVariable(nodeId, field)
  }

  /** Applies an import plan as one undo step; nothing is deleted. */
  function importDesignTokens(plan: TokenImportPlan): TokenImportResult {
    return ctx.undo.runBatch('Import design tokens', () => {
      const result = applyTokenImport({ ...target, graph: ctx.graph }, plan)
      ctx.requestRender()
      return result
    })
  }

  return { importDesignTokens }
}
