// The room's changes reaching this peer's graph and images.
import type * as Y from 'yjs'

import type { CollabEditor } from './editor'
import { observeEditedLayers } from './file-pages'
import { migrateRoomInstanceLayers } from './instance-layers'
import type { YNodes } from './shared-tree/fields'
import { logCollabSyncError } from './sync-errors'

export type YImages = Y.Map<Uint8Array>

type YjsObserverOptions = {
  editor: CollabEditor
  ynodes: YNodes
  yimages: YImages
  /** Whether the room names an image by reference, which keeps it when its bytes leave. */
  hasImageRef?: (name: string) => boolean
  getSuppressYjsEvents: () => boolean
  setSuppressGraphSync: (value: boolean) => void
  /** Returns whether the changes brought layers in the shape older rooms shared. */
  applyYjsToGraph: (events: Y.YEvent<Y.Map<unknown>>[]) => boolean
  /** Called with the layers the room newly records as edited by a peer. */
  followEditedLayers?: (ids: string[]) => void
}

export function registerYjsObservers({
  editor,
  ynodes,
  yimages,
  hasImageRef,
  getSuppressYjsEvents,
  setSuppressGraphSync,
  applyYjsToGraph,
  followEditedLayers
}: YjsObserverOptions): () => void {
  function onNodes(events: Y.YEvent<Y.Map<unknown>>[]) {
    if (getSuppressYjsEvents()) return
    setSuppressGraphSync(true)
    let legacy = false
    try {
      // A collaborator's change is never an edit in progress here, such as an agent's, and it
      // carries what its edit derived, such as the layers instances gained from a component.
      legacy = editor.graph.applyPeerChangesDuring(() => applyYjsToGraph(events))
      editor.requestRender()
    } catch (error) {
      logCollabSyncError('Failed to apply remote graph changes', error)
    } finally {
      setSuppressGraphSync(false)
    }
    if (!legacy) return
    // Converting them is this peer's edit, which reaches the room.
    try {
      migrateRoomInstanceLayers(editor.graph)
    } catch (error) {
      logCollabSyncError('Failed to convert layers an older room shared', error)
    }
  }

  function onImages(event: Y.YMapEvent<Uint8Array>) {
    if (getSuppressYjsEvents()) return
    try {
      for (const [key, change] of event.changes.keys) {
        if (change.action === 'add' || change.action === 'update') {
          const data = yimages.get(key)
          if (data) editor.graph.images.set(key, new Uint8Array(data))
        } else if (!hasImageRef?.(key)) {
          editor.graph.images.delete(key)
        }
      }
      editor.requestRender()
    } catch (error) {
      logCollabSyncError('Failed to apply remote image changes', error)
    }
  }

  function onEditedLayers(ids: string[]) {
    if (getSuppressYjsEvents()) return
    try {
      followEditedLayers?.(ids)
    } catch (error) {
      logCollabSyncError('Failed to follow edited layers', error)
    }
  }

  ynodes.observeDeep(onNodes)
  yimages.observe(onImages)
  const stopEditedLayers =
    followEditedLayers && ynodes.doc ? observeEditedLayers(ynodes.doc, onEditedLayers) : undefined
  return () => {
    ynodes.unobserveDeep(onNodes)
    yimages.unobserve(onImages)
    stopEditedLayers?.()
  }
}
