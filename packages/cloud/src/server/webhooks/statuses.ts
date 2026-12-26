import type { SavedLayerStatus } from '#cloud/contract'

export type LayerStatusChange = {
  id: string
  name: string
  status: SavedLayerStatus['status'] | null
  previousStatus: SavedLayerStatus['status'] | null
}

/**
 * The layers whose status differs between two saves' lists: one that gained a status, changed it,
 * or lost it, which includes a layer deleted with its status. Statuses compare by their ID, so a
 * status only renamed in the file's list changes nothing.
 */
export function layerStatusChanges(
  previous: readonly SavedLayerStatus[],
  next: readonly SavedLayerStatus[]
): LayerStatusChange[] {
  const before = new Map(previous.map((layer) => [layer.id, layer]))
  const changes: LayerStatusChange[] = []
  for (const layer of next) {
    const was = before.get(layer.id)
    before.delete(layer.id)
    if (was?.status.id === layer.status.id) continue
    changes.push({
      id: layer.id,
      name: layer.name,
      status: layer.status,
      previousStatus: was?.status ?? null
    })
  }
  for (const gone of before.values()) {
    changes.push({ id: gone.id, name: gone.name, status: null, previousStatus: gone.status })
  }
  return changes
}
