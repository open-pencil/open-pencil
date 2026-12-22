import { isEqual } from 'es-toolkit/predicate'
import * as v from 'valibot'
import type * as Y from 'yjs'

import type { Variable, VariableCollection } from '@open-pencil/scene-graph'
import {
  everyVariableIdOf,
  variableCollectionSchema,
  variableSchema
} from '@open-pencil/scene-graph/variables'

import type { CollabEditor } from './editor'
import { changedIds, writeChanges, type YRecords } from './records'

/** A variable's values are a map of their own by mode. */
const BY_MODE = new Set(['valuesByMode'])

type VariableSyncOptions = {
  editor: CollabEditor
  ydoc: Y.Doc
  yvariables: YRecords
  ycollections: YRecords
}

function isVariable(value: unknown): value is Variable {
  return v.is(variableSchema, value)
}

function isCollection(value: unknown): value is VariableCollection {
  return v.is(variableCollectionSchema, value)
}

/** Sets a record in place where it exists, as views may hold it, as undo does. */
function applyRecord<T extends object>(target: Map<string, T>, id: string, value: T): void {
  const existing = target.get(id)
  if (!existing) {
    target.set(id, value)
    return
  }
  for (const key of Object.keys(existing)) {
    if (!Object.hasOwn(value, key)) Reflect.deleteProperty(existing, key)
  }
  Object.assign(existing, value)
}

/**
 * Keeps the document's variables and collections in step with the room's. Local edits reach the
 * room after every change to the history, which every variable edit, undo, and redo makes;
 * peers' edits are applied without one, and the layers bound to them are laid out again.
 * Which mode a collection shows is each viewer's own, and stays out of the room.
 */
export function bindVariableSync({ editor, ydoc, yvariables, ycollections }: VariableSyncOptions) {
  const graph = () => editor.graph
  // What the room holds as this peer last wrote or read it, so only what changed since is sent.
  let sentVariables = structuredClone(graph().variables)
  let sentCollections = structuredClone(graph().variableCollections)

  function send() {
    const { variables, variableCollections } = graph()
    if (isEqual(sentVariables, variables) && isEqual(sentCollections, variableCollections)) return
    ydoc.transact(() => {
      writeChanges(ycollections, variableCollections, sentCollections)
      writeChanges(yvariables, variables, sentVariables, { nested: BY_MODE })
    })
    sentVariables = structuredClone(variables)
    sentCollections = structuredClone(variableCollections)
  }

  /** Writes every variable and collection, as Share does with the layers. */
  function share() {
    sentVariables = new Map()
    sentCollections = new Map()
    send()
  }

  function deletedInRoom(id: string): boolean {
    const record = yvariables.get(id)
    if (record?.get('deleted') !== true) {
      return false
    }
    return isVariable(record.toJSON())
  }

  function deletedHereUnsent(id: string): boolean {
    return graph().variables.get(id)?.deleted === true && sentVariables.get(id)?.deleted !== true
  }

  function deletedHereOverMalformedRecord(id: string): boolean {
    return graph().variables.get(id)?.deleted === true && !isVariable(yvariables.get(id)?.toJSON())
  }

  /**
   * A collection lists its live variables in order. Two peers editing the list at once each write
   * their own, and the room keeps one, so a deleted variable is dropped and a live one missing is
   * added at the end, in the same order on every peer.
   */
  function keepCollectionListsLive(collectionIds: Iterable<string>) {
    const { variables, variableCollections } = graph()
    for (const id of collectionIds) {
      const collection = variableCollections.get(id)
      if (!collection) {
        continue
      }
      const kept = collection.variableIds.filter(
        (variableId) =>
          !deletedInRoom(variableId) &&
          !deletedHereUnsent(variableId) &&
          !deletedHereOverMalformedRecord(variableId)
      )
      const listed = new Set(kept)
      const missing = [...variables.values()]
        .filter(
          (variable) =>
            variable.collectionId === id &&
            !variable.deleted &&
            !deletedInRoom(variable.id) &&
            !listed.has(variable.id)
        )
        .map((variable) => variable.id)
        .toSorted()
      if (missing.length === 0 && kept.length === collection.variableIds.length) {
        continue
      }
      graph().willChangeCollection(id)
      collection.variableIds = [...kept, ...missing]
    }
  }

  /** Applies a peer's records; one that is not well formed is left as this peer has it. */
  function receive<T extends object>(
    records: YRecords,
    target: Map<string, T>,
    isValid: (value: unknown) => value is T,
    events: Y.YEvent<Y.Map<unknown>>[],
    willChange: (id: string) => void
  ): Set<string> {
    const ids = changedIds(records, events)
    for (const id of ids) {
      const value: unknown = records.get(id)?.toJSON()
      willChange(id)
      if (value === undefined) target.delete(id)
      else if (isValid(value)) applyRecord(target, id, value)
    }
    return ids
  }

  /** Takes the records a peer sent as what the room holds; others may hold unsent edits. */
  function markReceived<T>(sent: Map<string, T>, records: Map<string, T>, ids: Set<string>) {
    for (const id of ids) {
      const record = records.get(id)
      if (record) sent.set(id, structuredClone(record))
      else sent.delete(id)
    }
  }

  /**
   * Lays out what the received records reach. Only those records are taken as sent: an edit not
   * yet in the history, such as a running plugin script's, still goes out with the next change.
   */
  function settle(variableIds: Set<string>, collectionIds: Set<string>) {
    const { variables, variableCollections } = graph()
    markReceived(sentVariables, variables, variableIds)
    markReceived(sentCollections, variableCollections, collectionIds)
    const collections = new Set(collectionIds)
    for (const id of variableIds) {
      const collectionId = variables.get(id)?.collectionId
      if (collectionId) collections.add(collectionId)
    }
    // A list kept live here differs from the room's, and goes out with the next change.
    keepCollectionListsLive(collections)
    const scope = new Set(variableIds)
    for (const id of collections) {
      for (const variableId of everyVariableIdOf(graph(), id)) {
        scope.add(variableId)
      }
    }
    editor.refreshVariables({ variables: scope })
  }

  // This peer's own writes are already in its graph.
  function onVariables(events: Y.YEvent<Y.Map<unknown>>[], transaction: Y.Transaction) {
    if (transaction.local) return
    // A collaborator's change is never an edit in progress here, such as an agent's.
    graph().runOutsideEdits(() => {
      const ids = receive(yvariables, graph().variables, isVariable, events, (id) =>
        graph().willChangeVariable(id)
      )
      if (ids.size > 0) settle(ids, new Set())
    })
  }

  function onCollections(events: Y.YEvent<Y.Map<unknown>>[], transaction: Y.Transaction) {
    if (transaction.local) return
    graph().runOutsideEdits(() => {
      const ids = receive(ycollections, graph().variableCollections, isCollection, events, (id) =>
        graph().willChangeCollection(id)
      )
      if (ids.size > 0) settle(new Set(), ids)
    })
  }

  yvariables.observeDeep(onVariables)
  ycollections.observeDeep(onCollections)
  const stopHistory = editor.onEditorEvent('history:changed', send)
  // An edit rolled back may have sent its values with an earlier change; send what it restored.
  const stopDiscard = editor.onEditorEvent('edit:discarded', send)
  // An edit that kept its changes with no step to send them by, as one whose layers were renamed
  // while it waited, sends them as it ends.
  const stopUnrecorded = editor.onEditorEvent('edit:unrecorded', send)

  return {
    share,
    dispose() {
      // An edit made just before leaving still reaches the room.
      send()
      stopHistory()
      stopDiscard()
      stopUnrecorded()
      yvariables.unobserveDeep(onVariables)
      ycollections.unobserveDeep(onCollections)
    }
  }
}
