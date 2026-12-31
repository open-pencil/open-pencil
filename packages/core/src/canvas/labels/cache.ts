import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { codeInstanceDrawsNothing } from '@open-pencil/scene-graph/code-components'

import { type PageKey, pageKeyFor } from '#core/canvas/renderer/page-key'
import type { RenderOverlays } from '#core/canvas/renderer/skia'
import { createSceneGeometry } from '#core/geometry'

import { hasFrameTitle } from './layout'

/** A cached label's node where it now is, with what `metadata` adds. */
type PlacedLabel<U> = { node: SceneNode; absX: number; absY: number } & U

export interface CachedSection {
  nodeId: string
  absX: number
  absY: number
  nested: boolean
}

/** A frame on the page or in a section, which shows its name above it. */
export interface CachedFrame {
  nodeId: string
  absX: number
  absY: number
}

export interface CachedComponent {
  nodeId: string
  absX: number
  absY: number
  parentType: string
}

interface Viewport {
  x: number
  y: number
  w: number
  h: number
}

const LABEL_TYPES = new Set(['COMPONENT', 'COMPONENT_SET'])
/** Variants inside a component set go unnamed on the canvas, as in Figma; only the set is named. */
const COMPONENT_LABEL_PARENT_TYPES = new Set(['CANVAS', 'SECTION'])

function isInViewport(absX: number, absY: number, w: number, h: number, vp: Viewport): boolean {
  return absX + w >= vp.x && absY + h >= vp.y && absX <= vp.x + vp.w && absY <= vp.y + vp.h
}

function collectVisibleLabels<
  T extends { nodeId: string; absX: number; absY: number },
  U extends object
>(
  graph: SceneGraph,
  viewport: Viewport,
  cachedItems: T[],
  metadata: (cached: T) => U,
  preview: RenderOverlays['rotationPreview']
): Array<PlacedLabel<U>> {
  const result: Array<PlacedLabel<U>> = []
  const geometry = createSceneGeometry(graph, preview)
  for (const cached of cachedItems) {
    const node = graph.getNode(cached.nodeId)
    if (!node) continue
    const bounds = geometry.bounds(node)
    if (!isInViewport(bounds.x, bounds.y, bounds.width, bounds.height, viewport)) continue
    const origin = geometry.toWorld(node, { x: 0, y: 0 })
    result.push({ node, absX: origin.x, absY: origin.y, ...metadata(cached) })
  }
  return result
}

export class LabelCache {
  private sections: CachedSection[] = []
  private components: CachedComponent[] = []
  private frames: CachedFrame[] = []
  private componentSets: CachedFrame[] = []
  private emptyCodeInstances: CachedFrame[] = []
  private key: PageKey | null = null

  update(
    graph: SceneGraph,
    pageId: string | null,
    sceneVersion: number,
    positionPreviewVersion = graph.positionPreviewVersion
  ): void {
    const key = pageKeyFor(this.key, graph, pageId, sceneVersion, positionPreviewVersion)
    if (key === this.key) return
    this.rebuild(graph, pageId)
    this.key = key
  }

  invalidate(): void {
    this.key = null
    this.sections = []
    this.components = []
    this.frames = []
    this.componentSets = []
    this.emptyCodeInstances = []
  }

  getSections(
    graph: SceneGraph,
    viewport: Viewport,
    preview?: RenderOverlays['rotationPreview']
  ): Array<{ node: SceneNode; absX: number; absY: number; nested: boolean }> {
    return collectVisibleLabels(
      graph,
      viewport,
      this.sections,
      (cached) => ({
        nested: cached.nested
      }),
      preview
    )
  }

  getComponents(
    graph: SceneGraph,
    viewport: Viewport,
    preview?: RenderOverlays['rotationPreview']
  ): Array<{ node: SceneNode; absX: number; absY: number; inside: boolean }> {
    return collectVisibleLabels(
      graph,
      viewport,
      this.components,
      () => ({
        inside: false
      }),
      preview
    )
  }

  getFrames(
    graph: SceneGraph,
    viewport: Viewport,
    preview?: RenderOverlays['rotationPreview']
  ): Array<{ node: SceneNode; absX: number; absY: number }> {
    return collectVisibleLabels(graph, viewport, this.frames, () => ({}), preview)
  }

  /** Every visible component set on the page in the viewport, wherever it is nested. */
  getComponentSets(
    graph: SceneGraph,
    viewport: Viewport,
    preview?: RenderOverlays['rotationPreview']
  ): Array<{ node: SceneNode; absX: number; absY: number }> {
    return collectVisibleLabels(graph, viewport, this.componentSets, () => ({}), preview)
  }

  /** Every code instance in the viewport whose component draws nothing that shows. */
  getEmptyCodeInstances(
    graph: SceneGraph,
    viewport: Viewport,
    preview?: RenderOverlays['rotationPreview']
  ): Array<{ node: SceneNode; absX: number; absY: number }> {
    return collectVisibleLabels(graph, viewport, this.emptyCodeInstances, () => ({}), preview)
  }

  getAllFrames(): readonly CachedFrame[] {
    return this.frames
  }

  getAllSections(): readonly CachedSection[] {
    return this.sections
  }

  getAllComponents(): readonly CachedComponent[] {
    return this.components
  }

  private rebuild(graph: SceneGraph, pageId: string | null): void {
    this.sections = []
    this.components = []
    this.frames = []
    this.componentSets = []
    this.emptyCodeInstances = []

    const pageNode = graph.getNode(pageId ?? graph.rootId)
    if (!pageNode) return

    this.walkChildren(graph, pageNode.id, false)
  }

  private walkChildren(graph: SceneGraph, parentId: string, insideSection: boolean): void {
    const parent = graph.getNode(parentId)
    if (!parent) return
    const parentType = parent.type

    for (const childId of parent.childIds) {
      const child = graph.getNode(childId)
      if (!child || !child.visible) continue

      if (child.type === 'SECTION') {
        const origin = graph.getAbsolutePosition(childId)
        this.sections.push({
          nodeId: childId,
          absX: origin.x,
          absY: origin.y,
          nested: insideSection
        })
        this.walkChildren(graph, childId, true)
      } else if (LABEL_TYPES.has(child.type)) {
        if (child.type === 'COMPONENT_SET') {
          const origin = graph.getAbsolutePosition(childId)
          this.componentSets.push({ nodeId: childId, absX: origin.x, absY: origin.y })
        }
        if (COMPONENT_LABEL_PARENT_TYPES.has(parentType)) {
          const origin = graph.getAbsolutePosition(childId)
          this.components.push({ nodeId: childId, absX: origin.x, absY: origin.y, parentType })
        }
        if (child.childIds.length > 0) {
          this.walkChildren(graph, childId, insideSection)
        }
      } else {
        if (hasFrameTitle(child, parentType)) {
          const origin = graph.getAbsolutePosition(childId)
          this.frames.push({ nodeId: childId, absX: origin.x, absY: origin.y })
        }
        if (child.type === 'COMPONENT_RENDER' && codeInstanceDrawsNothing(graph, childId)) {
          const origin = graph.getAbsolutePosition(childId)
          this.emptyCodeInstances.push({ nodeId: childId, absX: origin.x, absY: origin.y })
        }
        if (child.childIds.length > 0) this.walkChildren(graph, childId, insideSection)
      }
    }
  }
}
