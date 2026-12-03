import { describe, expect, test } from 'bun:test'

import { exportHTMLBundle, sceneNodeToDesignDocument } from '@open-pencil/dom-css/export'
import { SceneGraph } from '@open-pencil/scene-graph'

/** A standalone page of `rootId`'s export. */
async function page(graph: SceneGraph, rootId: string) {
  const bundle = await exportHTMLBundle(sceneNodeToDesignDocument(graph, rootId), {
    html: 'standalone'
  })
  const entry = bundle.files.find((file) => file.path === bundle.entrypoint)
  if (typeof entry?.content !== 'string') throw new Error('Expected an HTML page')
  return entry.content
}

describe('layers in a standalone page', () => {
  test("a layer in auto layout stays in its parent's flow, which a hugging parent sizes by", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const button = graph.createNode('FRAME', frame.id, {
      name: 'Button',
      x: 40,
      y: 60,
      width: 120,
      height: 40,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      paddingLeft: 16,
      paddingRight: 16,
      itemSpacing: 8
    })
    const label = graph.createNode('TEXT', button.id, {
      name: 'Label',
      x: 16,
      y: 10,
      width: 88,
      height: 20,
      text: 'Start listening',
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    const html = await page(graph, frame.id)
    /** The declarations of the class a layer's element takes. */
    const rule = (id: string) => {
      const marker = `data-open-pencil-node-id="${id}" class="`
      const start = html.indexOf(marker) + marker.length
      const className = html.slice(start, html.indexOf('"', start))
      const body = html.indexOf('{', html.indexOf(`.${className}{`) + 1)
      return html.slice(body, html.indexOf('}', body))
    }
    // The button is pinned where the frame has it; its label is laid out inside it.
    expect(rule(button.id)).toContain('position: absolute')
    expect(rule(label.id)).not.toContain('position: absolute')
  })
})
