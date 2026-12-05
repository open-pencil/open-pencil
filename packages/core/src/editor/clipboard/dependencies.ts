import { matchLibraryResources } from '@open-pencil/scene-graph/transfer'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import type { ClipboardSnapshot } from './snapshot'
import { importClipboardVariables, remapClipboardVariableBindings } from './variables'

export interface ClipboardDependencyImport {
  nodes: ClipboardSnapshot['nodes']
  componentDependencies: ClipboardSnapshot['componentDependencies']
}

/** Imports a snapshot's styles and variables as an undo step of the running batch. */
export function importClipboardDependenciesWithUndo(
  ctx: EditorContext,
  snapshot: ClipboardSnapshot,
  pageId = ctx.state.currentPageId
): ClipboardDependencyImport {
  return recordEdit(
    ctx,
    { label: 'Import clipboard dependencies', pageId, selection: 'keep' },
    () => importClipboardDependencies(ctx, snapshot, pageId)
  )
}

export function importClipboardDependencies(
  ctx: EditorContext,
  snapshot: ClipboardSnapshot,
  pageId = ctx.state.currentPageId
): ClipboardDependencyImport {
  const nodes = structuredClone(snapshot.nodes)
  const componentDependencies = structuredClone(snapshot.componentDependencies)
  if (snapshot.sourceRootId === ctx.graph.rootId) {
    return {
      nodes,
      componentDependencies: componentDependencies.filter((node) => !ctx.graph.getNode(node.id))
    }
  }
  // A library style or variable the document already holds is the one the copy's layers take.
  const reuse = matchLibraryResources(ctx.graph, {
    ...snapshot.variableDependencies,
    styles: snapshot.styleDefinitions
  })
  const styleIds = new Map(reuse.styles)
  for (const definition of snapshot.styleDefinitions) {
    const sourceStyleId = definition.source.id
    if (!sourceStyleId || styleIds.has(sourceStyleId)) continue
    const pastedStyleId = crypto.randomUUID()
    ctx.graph.preserveSourceMetadataDuring(() => {
      ctx.graph.createNode(definition.type, pageId, {
        ...structuredClone(definition),
        id: undefined,
        parentId: pageId,
        childIds: [],
        source: { ...definition.source, id: pastedStyleId }
      })
    })
    styleIds.set(sourceStyleId, pastedStyleId)
  }
  const variables = importClipboardVariables(ctx.graph, snapshot.variableDependencies, reuse)
  function remap(node: ClipboardSnapshot['nodes'][number]) {
    remapClipboardVariableBindings(
      node,
      variables.variableIds,
      variables.collectionIds,
      variables.modeIds,
      styleIds
    )
    for (const child of node.children ?? []) remap(child)
  }
  for (const node of [...nodes, ...componentDependencies]) remap(node)
  variables.apply()
  return { nodes, componentDependencies }
}
