import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { drawsSavedText } from '#core/canvas/text/derived'
import { DEFAULT_FONT_FAMILY } from '#core/constants'
import { fontManager, type FontManager } from '#core/text/font/manager'
import { collectNamedNodeFontFaces } from '#core/text/font/names'
import type { FontLoadedSource, FontUnavailableReason } from '#core/text/font/sources'
import { fontStandIn } from '#core/text/font/stand-in'

export type FontFaceStatus = 'available' | 'substituted' | 'saved-glyphs' | 'unresolved'

export interface DocumentFontFaceStatus {
  family: string
  /** The style the font manager loads the face as. */
  style: string
  /** The face's name, as its text names it ("Book", "Semi Bold"). */
  name: string
  status: FontFaceStatus
  source: FontLoadedSource | null
  substituteFamily: string | null
  /** Why the requested face could not be loaded, when the host reported a reason. */
  reason: FontUnavailableReason | null
  nodeIds: string[]
  nodeNames: string[]
}

export interface DocumentFontStatus {
  faithful: boolean
  faces: DocumentFontFaceStatus[]
  issues: DocumentFontFaceStatus[]
}

interface MutableFontFaceUse {
  family: string
  style: string
  name: string
  nodeIds: Set<string>
  nodeNames: Set<string>
  drawnFromSavedGlyphs: boolean
}

/** A face by its name and the style it loads as; one name may load as two styles. */
function faceKey(family: string, style: string, name: string): string {
  return `${family}\0${style}\0${name}`
}

/** The text nodes under each root, and each root that is itself text. */
function rootTextNodes(graph: SceneGraph, rootIds: readonly string[]): SceneNode[] {
  const texts: SceneNode[] = []
  const stack = [...rootIds]
  while (stack.length > 0) {
    const node = graph.getNode(stack.pop() ?? '')
    if (!node) continue
    if (node.type === 'TEXT') texts.push(node)
    for (const childId of node.childIds) stack.push(childId)
  }
  return texts
}

type NamedFontFace = { family: string; style: string; name: string }

type TextFontFaces = {
  name: string
  faces: NamedFontFace[]
  hasSavedGlyphs: boolean
  onPath: boolean
}

function lacksFamily(face: NamedFontFace, manager: FontManager): boolean {
  return !manager.isStyleLoaded(face.family, face.style) && !manager.isLoaded(face.family)
}

function hasDrawnSavedGlyphs(node: SceneNode): boolean {
  if (node.textPathData !== null) {
    return (node.derivedTextGlyphs?.length ?? 0) > 0
  }
  return drawsSavedText(node)
}

function drawsFromSavedGlyphs(text: TextFontFaces, manager: FontManager): boolean {
  return (
    text.hasSavedGlyphs && (text.onPath || text.faces.some((face) => lacksFamily(face, manager)))
  )
}

function textFontFaces(node: SceneNode): TextFontFaces {
  return {
    name: node.name,
    faces: collectNamedNodeFontFaces(node),
    hasSavedGlyphs: hasDrawnSavedGlyphs(node),
    onPath: node.textPathData !== null
  }
}

/** Whether a text shows the glyphs its document saved, for want of its font or on its path. */
export function showsSavedGlyphs(node: SceneNode, manager: FontManager = fontManager): boolean {
  return drawsFromSavedGlyphs(textFontFaces(node), manager)
}

/**
 * The faces each text under the roots uses, kept by layer: a status is read from the layers
 * as they are, and an edit updates the one layer it touched, so a page of tens of thousands of
 * layers is walked once rather than at every keystroke.
 */
export class DocumentFontUses {
  private readonly byNode = new Map<string, TextFontFaces>()
  private readonly roots: readonly string[]

  constructor(
    private readonly graph: SceneGraph,
    rootIds: string | readonly string[]
  ) {
    this.roots = typeof rootIds === 'string' ? [rootIds] : rootIds
    for (const node of rootTextNodes(graph, this.roots)) this.remember(node)
  }

  /**
   * `nodeId` changed, arrived, or moved: the faces of the text it is or holds are read again
   * where they are now, and those moved off the roots are forgotten.
   */
  update(nodeId: string): void {
    const node = this.graph.getNode(nodeId)
    // Gone, or no longer text: whatever it was remembered as is forgotten.
    if (node?.type !== 'TEXT') this.byNode.delete(nodeId)
    if (!node) return
    const under = this.underRoots(nodeId)
    for (const node of rootTextNodes(this.graph, [nodeId])) {
      if (under) this.remember(node)
      else this.byNode.delete(node.id)
    }
  }

  /** `nodeId` left the document, with whatever was under it. */
  remove(nodeId: string): void {
    this.byNode.delete(nodeId)
  }

  /**
   * Every face the document uses and those it lacks, sorted for `locale`, the language shown.
   * The text open in `editingTextId` draws in its live layout, not its saved glyphs.
   */
  status(
    manager: FontManager = fontManager,
    locale = 'en',
    editingTextId: string | null = null
  ): DocumentFontStatus {
    const uses = new Map<string, MutableFontFaceUse>()
    for (const [nodeId, text] of this.byNode) {
      // A layer deleted under a deleted ancestor reported nothing itself; it is skipped here.
      if (!this.graph.getNode(nodeId)) continue
      const { name, faces } = text
      const drawnFromSavedGlyphs = nodeId !== editingTextId && drawsFromSavedGlyphs(text, manager)
      // Faces that load as one style ("Book" and "Roman" at 400) are still faces of their own.
      for (const { family, style, name: faceName } of faces) {
        const key = faceKey(family, style, faceName)
        const use = uses.get(key) ?? {
          family,
          style,
          name: faceName,
          nodeIds: new Set<string>(),
          nodeNames: new Set<string>(),
          drawnFromSavedGlyphs: true
        }
        use.nodeIds.add(nodeId)
        use.nodeNames.add(name)
        use.drawnFromSavedGlyphs &&= drawnFromSavedGlyphs
        uses.set(key, use)
      }
    }
    const faces = [...uses.values()]
      .map((use) => drawnFaceStatus(use, manager))
      .sort(
        (a, b) => a.family.localeCompare(b.family, locale) || a.name.localeCompare(b.name, locale)
      )
    const issues = faces.filter((face) => face.status !== 'available')
    return { faithful: issues.length === 0, faces, issues }
  }

  private remember(node: SceneNode): void {
    this.byNode.set(node.id, textFontFaces(node))
  }

  private underRoots(nodeId: string): boolean {
    let current: string | null = nodeId
    while (current) {
      if (this.roots.includes(current)) return true
      current = this.graph.getNode(current)?.parentId ?? null
    }
    return false
  }
}

function faceStatus(use: MutableFontFaceUse, manager: FontManager): DocumentFontFaceStatus {
  const exactSource = manager.loadedFontSource(use.family, use.style)
  // A family nobody may ship is drawn by an open font in its place, which still substitutes it.
  const standIn = exactSource === 'stand-in' ? fontStandIn(use.family) : null
  if (standIn) {
    return {
      family: use.family,
      style: use.style,
      name: use.name,
      status: 'substituted',
      source: exactSource,
      substituteFamily: standIn.family,
      reason: manager.unavailableReason(use.family, use.style),
      nodeIds: [...use.nodeIds],
      nodeNames: [...use.nodeNames]
    }
  }
  if (exactSource) {
    return {
      family: use.family,
      style: use.style,
      name: use.name,
      status: 'available',
      source: exactSource,
      substituteFamily: null,
      reason: null,
      nodeIds: [...use.nodeIds],
      nodeNames: [...use.nodeNames]
    }
  }

  if (manager.isLoaded(use.family)) {
    return {
      family: use.family,
      style: use.style,
      name: use.name,
      status: 'substituted',
      source: null,
      substituteFamily: use.family,
      reason: manager.unavailableReason(use.family, use.style),
      nodeIds: [...use.nodeIds],
      nodeNames: [...use.nodeNames]
    }
  }

  const defaultSource = manager.loadedFontSource(DEFAULT_FONT_FAMILY, 'Regular')
  return {
    family: use.family,
    style: use.style,
    name: use.name,
    status: defaultSource ? 'substituted' : 'unresolved',
    source: null,
    substituteFamily: defaultSource ? DEFAULT_FONT_FAMILY : null,
    reason: manager.unavailableReason(use.family, use.style),
    nodeIds: [...use.nodeIds],
    nodeNames: [...use.nodeNames]
  }
}

function drawnFaceStatus(use: MutableFontFaceUse, manager: FontManager): DocumentFontFaceStatus {
  const face = faceStatus(use, manager)
  if (face.status === 'available' || !use.drawnFromSavedGlyphs) {
    return face
  }
  return { ...face, status: 'saved-glyphs' }
}

export function documentFontStatus(
  graph: SceneGraph,
  rootIds: string | readonly string[],
  manager: FontManager = fontManager,
  editingTextId: string | null = null
): DocumentFontStatus {
  return new DocumentFontUses(graph, rootIds).status(manager, 'en', editingTextId)
}
