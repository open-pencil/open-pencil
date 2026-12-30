import { expect } from 'bun:test'

import { compact } from 'es-toolkit/array'

import { createOffscreenRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToPixels } from '@open-pencil/core/io/formats/raster'
import { createSVGNodes, type SVGImportOptions } from '@open-pencil/core/io/formats/svg'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * Each tree is what Figma 126 built from the same markup, pasted as text and through
 * `figma.createNodeFromSvg`, which agree. Positions are relative to the imported frame, as
 * Figma reports them for layers inside groups.
 */
export function layerTree(svg: string): string[] {
  const graph = new SceneGraph()
  const root = createSVGNodes(graph, graph.getPages()[0].id, svg)
  if (!root) throw new Error('Nothing imported')
  const lines: string[] = []
  const walk = (node: SceneNode, depth: number, originX: number, originY: number) => {
    const x = depth === 0 ? 0 : originX + node.x
    const y = depth === 0 ? 0 : originY + node.y
    const flags = compact([
      node.opacity !== 1 && `opacity=${node.opacity}`,
      node.isMask && `mask=${node.maskType}`
    ])
    lines.push(
      `${'  '.repeat(depth)}${node.type} "${node.name}" ${Math.round(x)},${Math.round(y)} ` +
        `${Math.round(node.width)}x${Math.round(node.height)}${flags.map((f) => ` ${f}`).join('')}`
    )
    for (const child of graph.getChildren(node.id)) walk(child, depth + 1, x, y)
  }
  walk(root, 0, 0, 0)
  return lines
}

export type RGBA = [number, number, number, number]

/** Draws imported SVG at 1x on transparency, as unpremultiplied RGBA pixels. */
export async function createSVGRenderer() {
  const ck = await getCanvasKit()
  const renderer = expectDefined(await createOffscreenRenderer(ck), 'renderer')
  const renderSVG = async (svg: string, options?: SVGImportOptions): Promise<Uint8Array> => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const root = expectDefined(createSVGNodes(graph, page.id, svg, options), 'imported SVG root')
    await renderer.prepareForExport(graph, page.id, [root.id])
    const pixels = renderNodesToPixels(ck, renderer, graph, page.id, [root.id], {
      scale: 1,
      colorSpace: 'srgb'
    })
    return expectDefined(pixels, 'pixels').data
  }
  return { renderSVG, destroy: () => renderer.destroy() }
}

export function readPixel(pixels: Uint8Array, width: number, x: number, y: number): RGBA {
  const offset = (y * width + x) * 4
  return [pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]]
}

export function expectPixelNear(actual: RGBA, expected: RGBA, tolerance = 2): void {
  for (let channel = 0; channel < 4; channel++) {
    expect(Math.abs(actual[channel] - expected[channel])).toBeLessThanOrEqual(tolerance)
  }
}
