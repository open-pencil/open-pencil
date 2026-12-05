import { uniq } from 'es-toolkit/array'

import { newGuideId, type CanvasGuide } from '@open-pencil/scene-graph/guides'

import { recordEdit } from './history/edit'
import type { EditorContext } from './types'

function owner(ctx: EditorContext, ownerId: string) {
  const node = ctx.graph.getNode(ownerId)
  return node?.type === 'CANVAS' || node?.type === 'FRAME' || node?.type === 'COMPONENT'
    ? node
    : null
}

function replaceGuides(ctx: EditorContext, ownerId: string, guides: CanvasGuide[]): void {
  const node = ctx.graph.getNode(ownerId)
  if (!node) return
  ctx.graph.updateNode(ownerId, { guides: structuredClone(guides) })
  node.source.editedFields = uniq([...node.source.editedFields, 'guides'])
  ctx.emitEditorEvent('guides:changed', ownerId, structuredClone(guides))
  ctx.requestRender()
}

export function createGuideActions(ctx: EditorContext) {
  // Undo and redo put guides back as recorded document changes; views follow them as they do an
  // edit.
  ctx.onEditorEvent('node:updated', (id, changes) => {
    const node = ctx.undo.isReplaying && 'guides' in changes ? ctx.graph.getNode(id) : undefined
    if (node) ctx.emitEditorEvent('guides:changed', id, structuredClone(node.guides))
  })

  function record(label: string, run: () => void) {
    recordEdit(ctx, { label, selection: 'keep' }, run)
  }

  function addGuide(ownerId: string, axis: CanvasGuide['axis'], position: number): string | null {
    const node = owner(ctx, ownerId)
    if (!node || !Number.isFinite(position)) return null
    const guide: CanvasGuide = { id: newGuideId(), axis, position }
    const before = structuredClone(node.guides)
    record('Add guide', () => replaceGuides(ctx, ownerId, [...before, guide]))
    return guide.id
  }

  function moveGuide(ownerId: string, guideId: string, position: number): boolean {
    const node = owner(ctx, ownerId)
    if (!node || !Number.isFinite(position)) return false
    const index = node.guides.findIndex((guide) => guide.id === guideId)
    if (index === -1 || node.guides[index].position === position) return false
    const after = structuredClone(node.guides)
    after[index].position = position
    record('Move guide', () => replaceGuides(ctx, ownerId, after))
    return true
  }

  function removeGuide(ownerId: string, guideId: string): boolean {
    const node = owner(ctx, ownerId)
    if (!node) return false
    const before = structuredClone(node.guides)
    const after = before.filter((guide) => guide.id !== guideId)
    if (after.length === before.length) return false
    record('Remove guide', () => replaceGuides(ctx, ownerId, after))
    return true
  }

  function transferGuide(
    fromOwnerId: string,
    toOwnerId: string,
    guideId: string,
    position: number
  ): boolean {
    // Within one frame or page, a transfer is a move, which keeps one guide of that id.
    if (fromOwnerId === toOwnerId) return moveGuide(fromOwnerId, guideId, position)
    const from = owner(ctx, fromOwnerId)
    const to = owner(ctx, toOwnerId)
    const guide = from?.guides.find((candidate) => candidate.id === guideId)
    if (!from || !to || !guide || !Number.isFinite(position)) return false
    const fromAfter = from.guides.filter((candidate) => candidate.id !== guideId)
    const toAfter = [...to.guides, { ...guide, position }]
    record('Move guide to frame', () => {
      replaceGuides(ctx, fromOwnerId, fromAfter)
      replaceGuides(ctx, toOwnerId, toAfter)
    })
    return true
  }

  return { addGuide, moveGuide, removeGuide, transferGuide }
}
