import { describe, expect, test } from 'bun:test'

import { strFromU8, unzipSync } from 'fflate'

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
    expect(vue?.content).toContain(`:ref="playLottie('spinner__canvas')"`)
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

  test('names its player apart from a component or property named like it', async () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const { nodeId } = importLottie(graph, pageId, FILE, { name: 'Dot Lottie', x: 0, y: 0 })
    const [react] = await layerCode(graph, [nodeId], { framework: 'react', styling: 'css' })
    const content = String(react?.content)
    expect(content).toContain('export function DotLottie(')
    const alias = expectDefined(/import \{ DotLottie as (\w+) \}/.exec(content)?.[1])
    expect(content).toContain(`new ${alias}(`)
  })

  test('plays a file built again without the look the page draws around it', async () => {
    const { graph, frame } = imported()
    graph.updateNode(frame.id, { opacity: 0.5 })
    const { html } = await renderNodesToHTML(graph, [frame.id])
    const archive = unzipSync(playedFile(html).bytes)
    const name = expectDefined(Object.keys(archive).find((path) => path.startsWith('a/')))
    const animation: unknown = JSON.parse(strFromU8(expectDefined(archive[name])))
    // The page fades the frame once; the animation inside it is not faded again.
    expect(JSON.stringify(animation)).not.toContain('"k":50')
    expect(html).toMatch(/opacity: ?0\.5/)
  })

  test('a component the exported layers use plays its own animation', async () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', pageId, {
      name: 'Badge',
      width: 160,
      height: 120
    })
    importLottie(graph, component.id, FILE, { name: 'Spinner', x: 0, y: 0 })
    const card = graph.createNode('FRAME', pageId, {
      name: 'Card',
      x: 300,
      width: 200,
      height: 200
    })
    graph.createInstance(component.id, card.id)
    const files = await layerCode(graph, [card.id], { framework: 'react', styling: 'css' })
    const badge = expectDefined(files.find((file) => file.path === 'Badge.tsx'))
    expect(badge.content).toContain('ref={playLottie}')
  })

  test('keeps the size an auto layout frame hugged its layers at', async () => {
    const { graph, frame } = imported()
    graph.updateNode(frame.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const document = sceneNodesToDesignDocument(graph, [frame.id], {
      lottieFile: await lottieFileSource(graph, [frame.id])
    })
    const [host] = document.children
    expect(host?.type === 'element' && host.inlineStyle).toMatchObject({
      width: '160px',
      height: '120px'
    })
  })

  test('stays stretched by its parent, and keeps its padding inside the size it hugs', async () => {
    const { graph, frame } = imported()
    const pageId = graph.getPages()[0].id
    const column = graph.createNode('FRAME', pageId, {
      width: 400,
      height: 300,
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    graph.reparentNode(frame.id, column.id)
    graph.updateNode(frame.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      layoutAlignSelf: 'STRETCH',
      paddingTop: 8,
      paddingBottom: 8
    })
    const document = sceneNodesToDesignDocument(graph, [column.id], {
      lottieFile: await lottieFileSource(graph, [column.id])
    })
    const [host] = document.children.flatMap((node) =>
      node.type === 'element' ? node.children : []
    )
    const style = host?.type === 'element' ? host.inlineStyle : undefined
    expect(style).not.toHaveProperty('width')
    expect(style).toMatchObject({ height: '120px', 'box-sizing': 'border-box' })
  })

  test('names its Vue player apart from a component the module draws', async () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const dot = graph.createNode('COMPONENT', pageId, { name: 'Dot Lottie', width: 20, height: 20 })
    const card = graph.createNode('FRAME', pageId, {
      name: 'Card',
      x: 300,
      width: 200,
      height: 200
    })
    importLottie(graph, card.id, FILE, { name: 'Spinner', x: 0, y: 0 })
    graph.createInstance(dot.id, card.id)
    const files = await layerCode(graph, [card.id], { framework: 'vue', styling: 'css' })
    const content = String(files.find((file) => file.path === 'Card.vue')?.content)
    expect(content).toContain("import DotLottie from './DotLottie.vue'")
    const alias = expectDefined(/import \{ DotLottie as (\w+) \}/.exec(content)?.[1])
    expect(alias).not.toBe('DotLottie')
  })

  test('plays a rebuilt file without the clip the page draws around it', async () => {
    const { graph, frame } = imported()
    graph.updateNode(frame.id, { cornerRadius: 20 })
    const { html } = await renderNodesToHTML(graph, [frame.id])
    const archive = unzipSync(playedFile(html).bytes)
    const name = expectDefined(Object.keys(archive).find((path) => path.startsWith('a/')))
    expect(strFromU8(expectDefined(archive[name]))).not.toContain('masksProperties')
  })

  test('keeps each variant’s own animation apart in a component set', async () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const set = graph.createNode('COMPONENT_SET', pageId, {
      name: 'Loader',
      width: 400,
      height: 200
    })
    const files = [FILE, { ...FILE, nm: 'Other' }]
    for (const [index, file] of files.entries()) {
      const variant = graph.createNode('COMPONENT', set.id, {
        name: `State=${index === 0 ? 'Idle' : 'Busy'}`,
        x: index * 200,
        width: 160,
        height: 120
      })
      importLottie(graph, variant.id, file, { name: 'Spinner', x: 0, y: 0 })
    }
    const [vue] = await layerCode(graph, [set.id], { framework: 'vue', styling: 'css' })
    const sources = [...String(vue?.content).matchAll(/data-lottie-src="([^"]+)"/g)].map(
      (match) => match[1]
    )
    expect(new Set(sources).size).toBe(2)
  })
})
