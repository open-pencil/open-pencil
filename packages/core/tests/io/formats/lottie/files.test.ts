import { describe, expect, test } from 'bun:test'

import { exportHTMLBundle, sceneNodesToDesignDocument } from '@open-pencil/dom-css/export'
import { SceneGraph } from '@open-pencil/scene-graph'
import { parseDataURL } from '@open-pencil/scene-graph/images'
import { expectDefined } from '@open-pencil/test-support/assert'

import { layerCode } from '#core/io/code'
import { renderNodesToHTML } from '#core/io/formats/html'
import { lottieFileSource } from '#core/io/formats/lottie/files'
import { importLottie } from '#core/io/formats/lottie/import'

import { boxLayer, composition, fixed } from './import/cases'

const FILE = composition([boxLayer(1, [0.2, 0.4, 0.9], { p: fixed([80, 60]) })])

function imported() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { nodeId } = importLottie(graph, pageId, FILE, { name: 'Spinner', x: 0, y: 0 })
  return { graph, frame: expectDefined(graph.getNode(nodeId)) }
}

/** The file a page's Lottie canvas plays, decoded from its data URL. */
function playedFile(html: string) {
  const src = expectDefined(/data-lottie-src="([^"]+)"/.exec(html)?.[1])
  return expectDefined(parseDataURL(src))
}

describe('a Lottie frame exported as code', () => {
  test('plays the file it came from on a canvas in place of its layers', async () => {
    const { graph, frame } = imported()
    const { html } = await renderNodesToHTML(graph, [frame.id])
    const played = playedFile(html)
    expect(played.mimeType).toBe('application/json')
    expect(JSON.parse(new TextDecoder().decode(played.bytes))).toEqual(FILE)
    expect(html).toContain('role="img" aria-label="Spinner"')
    expect(html).not.toContain('Box 1')
    expect(html).toContain('@lottiefiles/dotlottie-web')
  })

  test('plays a file built again once its layers are edited', async () => {
    const { graph, frame } = imported()
    const box = expectDefined(graph.getChildren(frame.id)[0])
    graph.updateNode(box.id, { opacity: 0.5 })
    const { html } = await renderNodesToHTML(graph, [frame.id])
    expect(playedFile(html).mimeType).toBe('application/zip+dotlottie')
  })

  test('is its layers without a player, and in a page without one', async () => {
    const { graph, frame } = imported()
    const plain = sceneNodesToDesignDocument(graph, [frame.id])
    expect(plain.scripts).toBeUndefined()
    const empty = new SceneGraph()
    expect(await lottieFileSource(empty, [empty.getPages()[0].id])).toBeUndefined()
  })

  test('ships its file beside the page when assets are files', async () => {
    const { graph, frame } = imported()
    const lottieFile = await lottieFileSource(graph, [frame.id])
    const document = sceneNodesToDesignDocument(graph, [frame.id], { lottieFile })
    const bundle = await exportHTMLBundle(document, {
      html: 'standalone',
      assets: 'external',
      assetBasePath: 'card'
    })
    const file = expectDefined(bundle.files.find((asset) => asset.path.endsWith('.json')))
    expect(file.path).toBe('card/animations/animation-1.json')
    const page = expectDefined(bundle.files.find((asset) => asset.path === 'index.html'))
    expect(page.content).toContain(`data-lottie-src="${file.path}"`)
  })

  test('plays through the dotLottie player in Vue, React, and HTML', async () => {
    const { graph, frame } = imported()
    const [vue] = await layerCode(graph, [frame.id], { framework: 'vue', styling: 'css' })
    expect(vue?.content).toMatch(/import \{ DotLottie \} from ["']@lottiefiles\/dotlottie-web["']/)
    expect(vue?.content).toContain('import { onBeforeUnmount } from')
    expect(vue?.content).toContain(':ref="playLottie"')
    const [react] = await layerCode(graph, [frame.id], { framework: 'react', styling: 'css' })
    expect(react?.content).toMatch(
      /import \{ DotLottie \} from ["']@lottiefiles\/dotlottie-web["']/
    )
    expect(react?.content).toContain('ref={playLottie}')
    const [page] = await layerCode(graph, [frame.id], { framework: 'html', styling: 'css' })
    expect(page?.content).toContain('<script>')
    expect(page?.content).toContain('canvas[data-lottie-src]')
    // The script draws no layer, as the stylesheet draws none.
    expect(page?.layerIds?.at(-1)).toBeNull()
  })
})
