import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { generatedFrameOwner, isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import {
  createInstanceLike,
  mainComponentsInInstances,
  turnComponentsIntoFrames
} from '@open-pencil/scene-graph/instances'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import { claimSlotContent, slotScope, type SlotScope } from '@open-pencil/scene-graph/slots'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

/** A copy whose layers take edits: source marks and overrides are written in place. */
function editableCopy(graph: SceneGraph): SceneGraph {
  const copy = cloneSceneGraphForFigExport(graph)
  for (const node of copy.nodes.values()) {
    node.source = { ...node.source }
    if (node.type === 'INSTANCE') {
      node.instanceOverrides = cloneInstanceOverrideState(node.instanceOverrides)
    }
  }
  return copy
}

function createFrameLike(graph: SceneGraph, main: SceneNode, parentId: string): SceneNode | null {
  const frame = graph.cloneTree(main.id, parentId)
  if (frame) {
    turnComponentsIntoFrames(graph, frame.id)
  }
  return frame
}

function createSetStandIn(graph: SceneGraph, set: SceneNode, parentId: string): SceneNode | null {
  const frame = createFrameLike(graph, set, parentId)
  if (!frame) {
    return null
  }
  const frames = graph.getChildren(frame.id)
  for (const [index, variant] of graph.getChildren(set.id).entries()) {
    const instance =
      variant.type === 'COMPONENT' && createInstanceLike(graph, variant.id, frame.id, variant)
    if (instance) {
      graph.deleteNode(frames[index].id)
      graph.insertChildAt(instance.id, frame.id, index)
    }
  }
  return frame
}

function createStandIn(graph: SceneGraph, main: SceneNode, parentId: string): SceneNode | null {
  return main.type === 'COMPONENT_SET'
    ? createSetStandIn(graph, main, parentId)
    : (createInstanceLike(graph, main.id, parentId, main) ?? createFrameLike(graph, main, parentId))
}

/** Moves a layer to its page, where it is drawn now, right above what holds it there. */
function moveToPage(graph: SceneGraph, { id }: SceneNode): void {
  const pageId = graph.pageOf(id)
  const top = graph.closest(id, ({ parentId }) => parentId === pageId)
  if (!pageId || !top) {
    return
  }
  graph.reparentNode(id, pageId)
  graph.insertChildAt(id, pageId, (graph.getNode(pageId)?.childIds.indexOf(top.id) ?? 0) + 1)
}

/** The scope a layer is in; content of a code component's slot is in the one that component is in. */
function holdingScope(graph: SceneGraph, layer: SceneNode): SlotScope {
  const scope = slotScope(graph, layer.parentId ?? graph.rootId)
  const embedded =
    scope.kind === 'locked' && isGeneratedFrame(scope.owner) && !generatedFrameOwner(graph, layer)
  return embedded ? holdingScope(graph, scope.owner) : scope
}

/**
 * The document as a `.fig` can say it, which has no main component inside an instance: `graph`
 * itself, or a copy where each one is on the page with an instance in its place. Figma desktop 126
 * repairs a file with a main component inside another one the same way. The locked part of an
 * instance takes no layer of its own, so nothing stands in there.
 */
export function withoutComponentsInInstances(graph: SceneGraph): SceneGraph {
  if (mainComponentsInInstances(graph).length === 0) {
    return graph
  }
  const copy = editableCopy(graph)
  const edited = new Map<string, Extract<SlotScope, { kind: 'slot' }>>()
  for (const main of mainComponentsInInstances(copy)) {
    const parent = main.parentId ? copy.getNode(main.parentId) : undefined
    if (!parent) {
      continue
    }
    const scope = holdingScope(copy, main)
    const standIn = scope.kind === 'slot' ? createStandIn(copy, main, parent.id) : null
    if (standIn) {
      copy.insertChildAt(standIn.id, parent.id, parent.childIds.indexOf(main.id))
    }
    moveToPage(copy, main)
    if (scope.kind === 'slot') {
      edited.set(scope.frame.id, scope)
    }
  }
  for (const scope of edited.values()) {
    claimSlotContent(copy, scope)
  }
  return copy
}
