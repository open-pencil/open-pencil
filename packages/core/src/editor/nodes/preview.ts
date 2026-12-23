import { isEqual, isPlainObject, pick, uniq } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordEdit } from '#core/editor/history/edit'
import { refitBooleansAroundLayers } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'
import { restoredHuggedSize } from '#core/layout/apply'

export interface NodePreview {
  readonly closed: boolean
  update: (id: string, changes: Partial<SceneNode>) => void
  updateWith: (ids: readonly string[], write: () => void) => void
  reset: () => void
  commit: () => void
  cancel: () => void
}

const MISSING = Symbol('Missing preview field')

function sameValue(left: unknown, right: unknown): boolean {
  return left === MISSING || right === MISSING ? left === right : isEqual(left, right)
}

function arrayReferenceAt(references: unknown, index: number): unknown {
  return Array.isArray(references) ? references[index] : undefined
}

function objectReferenceAt(references: unknown, key: string): unknown {
  return isPlainObject(references) ? Reflect.get(references, key) : undefined
}

function isIdentityReference(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

function ownedArrayMatches(
  before: readonly unknown[],
  after: readonly unknown[],
  live: readonly unknown[],
  references?: readonly unknown[]
): Map<number, number> {
  if (before.length !== after.length) return new Map()
  const reserved = new Set<number>()
  const referenced = before.flatMap((item, index) => {
    if (sameValue(item, after[index])) return []
    const reference = references?.[index]
    if (!isIdentityReference(reference)) return []
    const matches = live.flatMap((value, liveIndex) => (value === reference ? [liveIndex] : []))
    return matches.length === 1 ? [[index, matches[0]] as const] : []
  })
  for (const [, liveIndex] of referenced) reserved.add(liveIndex)
  for (const [index, item] of before.entries()) {
    if (!sameValue(item, after[index])) continue
    for (const match of strongestPreviewCorrespondences(item, after[index], live))
      reserved.add(match)
  }

  const candidates = before.flatMap((item, index) => {
    if (sameValue(item, after[index])) return []
    const exact = referenced.find(([ownedIndex]) => ownedIndex === index)
    if (exact) return [[index, exact[1]] as const]
    const match = bestPreviewCorrespondence(item, after[index], live, reserved)
    return match === null ? [] : [[index, match] as const]
  })
  const owners = new Map<number, number>()
  for (const [, liveIndex] of candidates) owners.set(liveIndex, (owners.get(liveIndex) ?? 0) + 1)
  return new Map(candidates.filter(([, liveIndex]) => owners.get(liveIndex) === 1))
}

function bestPreviewCorrespondence(
  before: unknown,
  after: unknown,
  live: readonly unknown[],
  reserved = new Set<number>()
): number | null {
  const equallyStrong = strongestPreviewCorrespondences(before, after, live, reserved)
  return equallyStrong.length === 1 ? equallyStrong[0] : null
}

function strongestPreviewCorrespondences(
  before: unknown,
  after: unknown,
  live: readonly unknown[],
  reserved = new Set<number>()
): number[] {
  const scores = live.flatMap((value, liveIndex) => {
    if (reserved.has(liveIndex)) return []
    const score = previewCorrespondence(before, after, value)
    return score.exact || (score.matches > 0 && score.matches > score.mismatches)
      ? [
          {
            liveIndex,
            matches: score.matches,
            mismatches: score.mismatches,
            exact: score.exact
          }
        ]
      : []
  })
  const best = scores
    .toSorted(
      (a, b) =>
        Number(b.exact) - Number(a.exact) || b.matches - a.matches || a.mismatches - b.mismatches
    )
    .at(0)
  if (!best) return []
  return scores
    .filter(
      (score) =>
        score.exact === best.exact &&
        score.matches === best.matches &&
        score.mismatches === best.mismatches
    )
    .map((score) => score.liveIndex)
}

interface PreviewCorrespondence {
  matches: number
  mismatches: number
  exact: boolean
}

function previewCorrespondence(
  before: unknown,
  after: unknown,
  live: unknown
): PreviewCorrespondence {
  if (sameValue(after, live)) return { matches: 1, mismatches: 0, exact: true }
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(live)) {
    const scores = before.map((value, index) =>
      previewCorrespondence(value, after[index], live[index])
    )
    return {
      matches: scores.reduce((sum, score) => sum + score.matches, 0),
      mismatches: scores.reduce((sum, score) => sum + score.mismatches, 0),
      exact: scores.every((score) => score.exact)
    }
  }
  if (
    isPlainObject(after) &&
    (before === MISSING || isPlainObject(before)) &&
    isPlainObject(live)
  ) {
    const keys = new Set([
      ...(before === MISSING ? [] : Object.keys(before)),
      ...Object.keys(after)
    ])
    const scores: PreviewCorrespondence[] = []
    for (const key of keys) {
      const beforeValue =
        before !== MISSING && Object.hasOwn(before, key) ? Reflect.get(before, key) : MISSING
      const afterValue = Object.hasOwn(after, key) ? Reflect.get(after, key) : MISSING
      const liveValue = Object.hasOwn(live, key) ? Reflect.get(live, key) : MISSING
      scores.push(previewCorrespondence(beforeValue, afterValue, liveValue))
    }
    return {
      matches: scores.reduce((sum, score) => sum + score.matches, 0),
      mismatches: scores.reduce((sum, score) => sum + score.mismatches, 0),
      exact: scores.length > 0 && scores.every((score) => score.exact)
    }
  }
  if (sameValue(before, after)) return { matches: 0, mismatches: 1, exact: false }
  return { matches: 0, mismatches: 0, exact: false }
}

/**
 * Restores or applies only the nested values owned by a preview. A value an outside edit changed
 * after the preview wrote it stays live, as do fields the preview never changed.
 */
function ownedPreviewArray(
  before: readonly unknown[],
  after: readonly unknown[],
  live: readonly unknown[],
  side: 'before' | 'after',
  references?: unknown
): unknown[] {
  const result = [...live]
  for (const [index, liveIndex] of ownedArrayMatches(
    before,
    after,
    live,
    Array.isArray(references) ? references : undefined
  )) {
    result[liveIndex] = ownedPreviewValue(
      before[index],
      after[index],
      live[liveIndex],
      side,
      arrayReferenceAt(references, index)
    )
  }
  return result
}

function ownedPreviewObject(
  before: unknown,
  after: Record<string, unknown>,
  live: Record<string, unknown>,
  side: 'before' | 'after',
  references?: unknown
): Record<string, unknown> {
  const result = { ...live }
  const keys = new Set([
    ...(before === MISSING ? [] : Object.keys(before)),
    ...Object.keys(after),
    ...Object.keys(live)
  ])
  for (const key of keys) {
    const next = ownedPreviewValue(
      before !== MISSING && Object.hasOwn(before, key) ? Reflect.get(before, key) : MISSING,
      Object.hasOwn(after, key) ? Reflect.get(after, key) : MISSING,
      Object.hasOwn(live, key) ? Reflect.get(live, key) : MISSING,
      side,
      objectReferenceAt(references, key)
    )
    if (next === MISSING) Reflect.deleteProperty(result, key)
    else Reflect.set(result, key, next)
  }
  return result
}

function ownedPreviewValue(
  before: unknown,
  after: unknown,
  live: unknown,
  side: 'before' | 'after',
  references?: unknown
): unknown {
  const arrays =
    Array.isArray(before) && Array.isArray(after) && Array.isArray(live)
      ? [before, after, live]
      : null
  if (arrays && Array.isArray(references) && before.length === after.length) {
    return ownedPreviewArray(...arrays, side, references)
  }
  if (sameValue(before, after)) return live
  if (sameValue(after, live)) return side === 'before' ? before : after
  if (arrays) return ownedPreviewArray(...arrays, side, references)
  if (isPlainObject(after) && (before === MISSING || isPlainObject(before)) && isPlainObject(live))
    return ownedPreviewObject(before, after, live, side, references)
  return live
}

/** One owned numeric/property edit, including every node changed by its layout. */
export function createNodePreviewActions(
  ctx: EditorContext,
  updateNode: (id: string, changes: Partial<SceneNode>) => void
) {
  let current: NodePreview | null = null

  function cancelNodePreviews() {
    current?.cancel()
  }

  function beginNodePreview(label = 'Update'): NodePreview {
    cancelNodePreviews()
    const graph = ctx.graph
    const originals = new Map<string, Partial<SceneNode>>()
    const previewed = new Map<string, Partial<SceneNode>>()
    const previewReferences = new Map<string, Partial<SceneNode>>()
    const targets = new Set<string>()
    const layoutOnly = new Set<string>()
    const editedBefore = new Map<
      string,
      { fields: string[]; previewFields: Set<string>; externalFields: Set<string> }
    >()
    let closed = false
    let endInteraction: (() => void) | undefined
    const subscriptions: Array<() => void> = []

    function capture(node: SceneNode, changes: Partial<SceneNode>) {
      if (!originals.has(node.id) && graph.isApplyingLayout) layoutOnly.add(node.id)
      if (!graph.isApplyingLayout) {
        layoutOnly.delete(node.id)
        markEdited(node, changes)
      }
      const previous = originals.get(node.id) ?? {}
      const keys = (Object.keys(changes) as (keyof SceneNode)[]).filter(
        (key) => !Object.hasOwn(previous, key)
      )
      if (keys.length) Object.assign(previous, structuredClone(pick(node, keys)))
      originals.set(node.id, previous)
      const after = previewed.get(node.id) ?? {}
      const references = previewReferences.get(node.id) ?? {}
      for (const key of Object.keys(changes) as (keyof SceneNode)[]) {
        Reflect.set(after, key, structuredClone(changes[key]))
        Reflect.set(
          references,
          key,
          Array.isArray(changes[key]) ? Array.from(changes[key]) : changes[key]
        )
      }
      previewed.set(node.id, after)
      previewReferences.set(node.id, references)
    }

    // Fields count as edited while previewed, as a committed edit marks them, so the preview's
    // own layout stops keeping geometry a file saved; cancel takes the marks back.
    function markEdited(node: SceneNode, changes: Partial<SceneNode>) {
      if (graph.isPreservingSourceMetadata) return
      const metadata = editedBefore.get(node.id) ?? {
        fields: node.source.editedFields,
        previewFields: new Set<string>(),
        externalFields: new Set<string>()
      }
      const fields = Object.keys(changes)
      for (const field of fields)
        if (!node.source.editedFields.includes(field)) metadata.previewFields.add(field)
      editedBefore.set(node.id, metadata)
      node.source.editedFields = uniq([...node.source.editedFields, ...Object.keys(changes)])
    }

    function restoreEditedFields() {
      for (const [id, { fields, previewFields, externalFields }] of editedBefore) {
        const node = graph.getNode(id)
        if (node) {
          const preview = previewed.get(id)
          node.source.editedFields = node.source.editedFields.filter(
            (field) =>
              fields.includes(field) ||
              externalFields.has(field) ||
              !previewFields.has(field) ||
              !sameValue(
                preview && Object.hasOwn(preview, field) ? Reflect.get(preview, field) : MISSING,
                Reflect.get(node, field)
              )
          )
        }
      }
      editedBefore.clear()
    }

    function restoreOriginals() {
      restoreEditedFields()
      for (const [id, previous] of originals) {
        const node = graph.getNode(id)
        const after = previewed.get(id)
        const references = previewReferences.get(id)
        if (!node || !after) continue
        const restored: Partial<SceneNode> = {}
        for (const key of Object.keys(previous) as (keyof SceneNode)[]) {
          const value = ownedPreviewValue(
            previous[key],
            after[key] === undefined ? previous[key] : after[key],
            node[key],
            'before',
            references?.[key]
          )
          if (value !== MISSING) Reflect.set(restored, key, structuredClone(value))
        }
        graph.updateNodePreview(id, restored)
      }
    }

    function close() {
      closed = true
      for (const stop of subscriptions) stop()
      endInteraction?.()
      if (current === preview) current = null
    }

    function releaseCapturedState() {
      originals.clear()
      previewed.clear()
      previewReferences.clear()
      targets.clear()
      layoutOnly.clear()
      editedBefore.clear()
    }

    const preview: NodePreview = {
      get closed() {
        return closed
      },
      update(id, changes) {
        preview.updateWith([id], () => updateNode(id, changes))
      },
      updateWith(ids, write) {
        const present = ids.filter((id) => graph.getNode(id))
        if (closed || graph !== ctx.graph || present.length === 0) {
          return
        }
        for (const id of present) {
          targets.add(id)
        }
        endInteraction ??= ctx.beginInteractiveEdit()
        try {
          for (const id of present) {
            assertNodeEditable(graph, id)
          }
          graph.runPreviewUpdates(write, capture)
          ctx.requestRepaint()
        } catch (error) {
          preview.cancel()
          throw error
        }
      },
      commit() {
        if (closed) return
        try {
          try {
            for (const id of targets) assertNodeEditable(graph, id)
          } catch (error) {
            preview.cancel()
            throw error
          }
          const edits: Array<{
            id: string
            before: Partial<SceneNode>
            after: Partial<SceneNode>
          }> = []
          try {
            for (const [id, before] of originals) {
              const node = graph.getNode(id)
              const preview = previewed.get(id)
              const references = previewReferences.get(id)
              if (!node || !preview) continue
              const ownedBefore: Partial<SceneNode> = {}
              const ownedAfter: Partial<SceneNode> = {}
              for (const key of Object.keys(before) as (keyof SceneNode)[]) {
                const beforeValue = before[key]
                const afterValue = preview[key] === undefined ? beforeValue : preview[key]
                const beforeOwned = ownedPreviewValue(
                  beforeValue,
                  afterValue,
                  node[key],
                  'before',
                  references?.[key]
                )
                const afterOwned = ownedPreviewValue(
                  beforeValue,
                  afterValue,
                  node[key],
                  'after',
                  references?.[key]
                )
                if (beforeOwned !== MISSING)
                  Reflect.set(ownedBefore, key, structuredClone(beforeOwned))
                if (afterOwned !== MISSING)
                  Reflect.set(ownedAfter, key, structuredClone(afterOwned))
              }
              if (!isEqual(ownedBefore, ownedAfter))
                edits.push({ id, before: ownedBefore, after: ownedAfter })
            }
          } catch (error) {
            preview.cancel()
            throw error
          }
          const hadOriginals = originals.size > 0
          close()
          if (edits.length === 0) {
            restoreEditedFields()
            if (hadOriginals) ctx.requestRender()
            return
          }
          restoreEditedFields()
          // Back to what the layers held, so the commit reports each to graph observers before it
          // changes them, as the other previews do; otherwise a saved .fig sees no change.
          for (const edit of edits) graph.updateNodePreview(edit.id, structuredClone(edit.before))
          // Published as one recorded edit, the complete preview delta, including layout children
          // and implicit edits.
          recordEdit(ctx, { label, selection: 'keep' }, () => {
            for (const edit of edits) {
              const update = () => graph.updateNode(edit.id, structuredClone(edit.after))
              if (!layoutOnly.has(edit.id)) {
                update()
                continue
              }
              graph.withLayoutMutations(update)
              // A size layout gave a frame comes back with the places it gave the frame's layers.
              const node = graph.getNode(edit.id)
              if (node) restoredHuggedSize(node)
            }
            refitBooleansAroundLayers(ctx, targets)
          })
          ctx.requestRender()
        } finally {
          releaseCapturedState()
        }
      },
      reset() {
        if (closed) {
          return
        }
        const hadOriginals = originals.size > 0
        try {
          restoreOriginals()
          if (hadOriginals) ctx.requestRepaint()
        } finally {
          releaseCapturedState()
        }
      },
      cancel() {
        if (closed) return
        const hadOriginals = originals.size > 0
        try {
          close()
          restoreOriginals()
          // Reconcile retained/tiled resources once; cancellation publishes no committed node edits.
          if (hadOriginals) ctx.requestRender()
        } finally {
          releaseCapturedState()
        }
      }
    }
    for (const event of ['selection:changed', 'page:changed', 'graph:replaced'] as const) {
      subscriptions.push(ctx.onEditorEvent(event, preview.cancel))
    }
    subscriptions.push(
      ctx.onEditorEvent('node:deleted', (id) => {
        if (targets.has(id) || originals.has(id)) preview.cancel()
      })
    )
    subscriptions.push(
      ctx.onEditorEvent('node:updated', (id, changes) => {
        const metadata = editedBefore.get(id)
        if (!metadata) return
        for (const field of Object.keys(changes))
          if (metadata.previewFields.has(field)) metadata.externalFields.add(field)
      })
    )
    current = preview
    return preview
  }

  return { beginNodePreview, cancelNodePreviews }
}
