import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import { heldTransferCollections, variableIdentityReferences } from './identity'
import type { prepareGraphTransfer } from './plan'
import { validateTransferReferences } from './validation'
import { prepareVariableTransfer } from './variables'

export type GraphTransferPlan = ReturnType<typeof prepareGraphTransfer>

function validate(target: SceneGraph, plan: GraphTransferPlan): void {
  validateTransferReferences(target, plan)
  const reserved = new Set([
    ...target.nodes.keys(),
    ...target.variables.keys(),
    ...target.variableCollections.keys()
  ])
  const claim = (id: string): void => {
    if (reserved.has(id)) throw new Error(`Transfer identity collision ${id}`)
    reserved.add(id)
  }
  const collections = [...plan.collections, ...heldTransferCollections(target, plan)]
  prepareVariableTransfer(
    plan.variables,
    collections,
    variableIdentityReferences(plan.variables, collections, plan.reused.variables)
  )
  for (const collection of plan.collections) claim(collection.id)
  for (const variable of plan.variables) claim(variable.id)
  const parents = new Set(target.nodes.keys())
  for (const node of plan.nodes) {
    claim(node.id)
    if ('id' in node.props || 'parentId' in node.props || 'childIds' in node.props)
      throw new Error('Transfer props cannot override hierarchy identity')
    if (!parents.has(node.parentId)) throw new Error(`Missing transfer parent ${node.parentId}`)
    parents.add(node.id)
  }
  for (const id of [...plan.rootIds, ...plan.dependencyPageIds]) {
    if (!plan.nodes.some((node) => node.id === id)) throw new Error(`Missing transfer root ${id}`)
  }
  for (const node of plan.nodes) {
    if (node.props.componentId && !parents.has(node.props.componentId))
      throw new Error(`Missing transfer component ${node.props.componentId}`)
  }
  for (const [hash, bytes] of plan.images) {
    const existing = target.images.get(hash)
    if (existing && !isEqual(existing, bytes)) throw new Error(`Transfer image collision ${hash}`)
  }
}

/** Takes the variables a plan added out of the target's library collections again. */
export function leaveHeldCollections(target: SceneGraph, plan: GraphTransferPlan): void {
  for (const { collectionId, variableId } of plan.joined) {
    const collection = target.variableCollections.get(collectionId)
    if (!collection?.variableIds.includes(variableId)) continue
    target.willChangeCollection(collectionId)
    collection.variableIds = collection.variableIds.filter((id) => id !== variableId)
  }
}

/** Revalidate at insertion time. Event-delivery failures after commit are not rollback failures. */
export function applyGraphTransfer(target: SceneGraph, input: GraphTransferPlan): void {
  const plan = structuredClone(input)
  validate(target, plan)
  const imageIds = [...plan.images.keys()].filter((hash) => !target.images.has(hash))
  target.withBufferedEvents(() => {
    try {
      for (const collection of plan.collections) target.addCollection(collection)
      // Adding a variable lists it in its collection, the target's own included.
      for (const variable of plan.variables) target.addVariable(variable)
      for (const [hash, bytes] of plan.images)
        if (!target.images.has(hash)) target.images.set(hash, bytes)
      for (const node of plan.nodes)
        target.createNodeWithId(node.id, node.type, node.parentId, { ...node.props, childIds: [] })
    } catch (error) {
      for (const node of plan.nodes.toReversed())
        if (target.getNode(node.id)) target.deleteNode(node.id)
      leaveHeldCollections(target, plan)
      for (const variable of plan.variables) target.variables.delete(variable.id)
      for (const collection of plan.collections) target.variableCollections.delete(collection.id)
      for (const hash of imageIds) target.images.delete(hash)
      throw error
    }
  })
}
