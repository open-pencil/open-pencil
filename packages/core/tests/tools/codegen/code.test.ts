import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import { exportCode, type ExportCodeResult } from '#core/tools/codegen/code'

const run = async (
  figma: FigmaAPI,
  args: Parameters<typeof exportCode.execute>[1]
): Promise<ExportCodeResult> => (await exportCode.execute(figma, args)) as ExportCodeResult

function card(graph: SceneGraph) {
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Pricing card',
    width: 240,
    height: 120,
    layoutMode: 'VERTICAL',
    itemSpacing: 8
  })
  graph.createNode('TEXT', frame.id, { name: 'Title', text: 'Pro' })
  return frame
}

function photo(graph: SceneGraph, bytes: Uint8Array) {
  const hash = 'a'.repeat(40)
  graph.images.set(hash, bytes)
  return graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Photo',
    width: 80,
    height: 60,
    fills: [
      {
        type: 'IMAGE',
        imageHash: hash,
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true
      }
    ]
  })
}

describe('export_code', () => {
  test('writes a layer as the files of a component', async () => {
    const graph = new SceneGraph()
    const frame = card(graph)

    const react = await run(new FigmaAPI(graph), { ids: [frame.id], framework: 'react' })
    const vue = await run(new FigmaAPI(graph), {
      ids: [frame.id],
      framework: 'vue',
      styling: 'tailwind'
    })

    expect(react.files?.map((file) => file.path)).toEqual([
      'PricingCard.tsx',
      'PricingCard.module.css'
    ])
    expect(react.files?.[0]?.content).toContain('export function PricingCard(')
    expect(vue.files?.map((file) => file.path)).toEqual(['PricingCard.vue'])
    expect(vue.files?.[0]?.content).toContain('gap-2')
  })

  test('writes HTML as a page and its images as Base64 files', async () => {
    const graph = new SceneGraph()
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const layer = photo(graph, bytes)

    const { files } = await run(new FigmaAPI(graph), { ids: [layer.id], framework: 'html' })

    expect(files?.map((file) => file.path)).toEqual(['index.html', 'assets/images/image-1.png'])
    expect(files?.[0]?.content).toContain('src="assets/images/image-1.png"')
    expect(files?.[1]).toEqual({
      path: 'assets/images/image-1.png',
      content: 'iVBORw0KGgo=',
      encoding: 'base64'
    })
  })

  test('names a layer that does not exist', async () => {
    const result = await run(new FigmaAPI(new SceneGraph()), { ids: ['9:9'], framework: 'vue' })
    expect(result.error).toBe('Node "9:9" not found')
  })
})
