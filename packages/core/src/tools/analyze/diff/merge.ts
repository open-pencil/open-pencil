import { xor } from 'es-toolkit'

import { parseJSXAttributes, sceneNodeToJSX } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { formatOperations } from './format'
import { deltaOperations, type DiffOperation } from './operations'
import { diffProjections, projectTree } from './projection'

/** An edit of theirs that collides with one of ours, which a person has to settle. */
export interface MergeConflict {
  path: string
  id: string
  reason: string
}

/**
 * Their edits that merge cleanly into ours, as a patch `apply_patch` applies to ours (`null` when
 * there are none), and the ones that collide with ours.
 */
export interface DocumentMerge {
  patch: string | null
  conflicts: MergeConflict[]
}

type Update = Extract<DiffOperation, { kind: 'update' }>

/** Edits from `base` to `other` on every page both have, matching layers by ID. */
function editsSince(base: SceneGraph, other: SceneGraph): DiffOperation[] {
  return base.getPages().flatMap((page) => {
    if (!other.getNode(page.id)) return []
    const before = projectTree(base, page.id, { match: 'id' })
    const after = projectTree(other, page.id, { match: 'id' })
    if (!before || !after) return []
    return deltaOperations(diffProjections(before, after), before, after, (id) =>
      sceneNodeToJSX(id, other)
    )
  })
}

/** The value an update gives each attribute it touches, `null` for one it clears. */
function updatedValues(update: Update): Map<string, string | null> {
  const values = new Map<string, string | null>()
  for (const source of update.removed) {
    for (const { name } of parseJSXAttributes(source)) values.set(name, null)
  }
  for (const source of update.added) {
    for (const { name, source: value } of parseJSXAttributes(source)) values.set(name, value)
  }
  return values
}

/** An update keeping only the attributes `keep` accepts. */
function filterUpdate(update: Update, keep: (name: string) => boolean): Update {
  const kept = (sources: string[]) =>
    sources.filter((source) => parseJSXAttributes(source).every(({ name }) => keep(name)))
  return { ...update, removed: kept(update.removed), added: kept(update.added) }
}

/** What our side did to each layer, to compare their edits with. */
interface OurEdits {
  updates: Map<string, Map<string, string | null>>
  removed: Set<string>
  moved: Map<string, number>
}

function indexEdits(operations: DiffOperation[]): OurEdits {
  const edits: OurEdits = { updates: new Map(), removed: new Set(), moved: new Map() }
  for (const operation of operations) {
    if (operation.kind === 'update') edits.updates.set(operation.id, updatedValues(operation))
    else if (operation.kind === 'remove') edits.removed.add(operation.id)
    else if (operation.kind === 'move') edits.moved.set(operation.id, operation.index)
  }
  return edits
}

/** Whether we edited the layer or anything inside it. */
function weEditedWithin(ours: SceneGraph, edits: OurEdits, id: string): boolean {
  for (const edited of [...edits.updates.keys(), ...edits.moved.keys()]) {
    for (let node = ours.getNode(edited); node; node = ours.getNode(node.parentId ?? '')) {
      if (node.id === id) return true
    }
  }
  return false
}

/**
 * Merges what `theirs` changed since `base` into `ours`, layer by layer. Both sides keep the
 * layer IDs of the file they started from, so an edit finds its layer in ours by ID. Their edit
 * collides with ours when both set one attribute to different values, when one side deletes a
 * layer the other edited, or when both move a layer to different places; edits both made alike
 * are dropped as already merged.
 */
export function mergeDocuments(
  base: SceneGraph,
  ours: SceneGraph,
  theirs: SceneGraph
): DocumentMerge {
  const edits = indexEdits(editsSince(base, ours))
  const operations: DiffOperation[] = []
  const conflicts: MergeConflict[] = []
  const conflict = (path: string, id: string, reason: string) =>
    conflicts.push({ path, id, reason })

  const pageNames = (graph: SceneGraph) => graph.getPages().map((page) => page.name)
  for (const name of xor(pageNames(theirs), pageNames(base))) {
    conflict(
      `/${name}`,
      '',
      'Their side added or removed this page, which the merge does not do yet'
    )
  }

  for (const operation of editsSince(base, theirs)) {
    switch (operation.kind) {
      case 'update': {
        if (edits.removed.has(operation.id)) {
          conflict(operation.path, operation.id, 'They edited a layer we deleted')
          break
        }
        const ourValues = edits.updates.get(operation.id) ?? new Map<string, string | null>()
        const clashing = [...updatedValues(operation)].filter(
          ([name, value]) => ourValues.has(name) && ourValues.get(name) !== value
        )
        if (clashing.length > 0) {
          const names = clashing.map(([name]) => name).join(', ')
          conflict(operation.path, operation.id, `Both sides changed ${names}`)
          break
        }
        const update = filterUpdate(operation, (name) => !ourValues.has(name))
        if (update.removed.length + update.added.length > 0) operations.push(update)
        break
      }
      case 'remove':
        if (edits.removed.has(operation.id)) break
        if (weEditedWithin(ours, edits, operation.id)) {
          conflict(operation.path, operation.id, 'They deleted a layer we edited')
        } else operations.push(operation)
        break
      case 'move': {
        if (edits.removed.has(operation.id)) break
        const ourIndex = edits.moved.get(operation.id)
        if (ourIndex === undefined) operations.push(operation)
        else if (ourIndex !== operation.index) {
          conflict(operation.path, operation.id, 'Both sides moved this layer, to different places')
        }
        break
      }
      case 'add':
        if (edits.removed.has(operation.parentId)) {
          conflict(operation.path, operation.parentId, 'They added a layer inside one we deleted')
        } else operations.push(operation)
        break
    }
  }
  return { patch: operations.length > 0 ? formatOperations(operations) : null, conflicts }
}
