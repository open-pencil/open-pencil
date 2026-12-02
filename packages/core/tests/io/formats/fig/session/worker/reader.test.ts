import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import type { FigSessionResponse } from '#core/kiwi/fig/session/protocol'

test.each(['first-page', 'none'] as const)(
  'session worker opens and populates with %s',
  async (populate) => {
    await initCodec()
    const graph = new SceneGraph()
    graph.createNode('TEXT', graph.getPages()[0].id, { text: 'First' })
    graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    graph.createNode('TEXT', graph.addPage('Second').id, {
      text: 'Second',
      variableModes: { theme: 'dark' }
    })
    const bytes = await exportFigFile(graph)
    const worker = new Worker(import.meta.resolve('#core/kiwi/fig/session/worker'), {
      type: 'module'
    })
    const channel = new MessageChannel()
    const messages: FigSessionResponse[] = []
    let notify: (() => void) | undefined
    channel.port1.onmessage = (event) => {
      messages.push(event.data)
      notify?.()
    }
    const wait = (type: string) =>
      new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), 10000)
        notify = () => {
          clearTimeout(timeout)
          resolve()
        }
      })
    const next = async (type: FigSessionResponse['type']): Promise<FigSessionResponse> => {
      for (;;) {
        const index = messages.findIndex((message) => message.type === type)
        if (index !== -1) return messages.splice(index, 1)[0]
        await wait(type)
      }
    }
    try {
      worker.postMessage(
        {
          type: 'open',
          buffer: bytes.slice().buffer,
          options: { populate },
          port: channel.port2
        },
        [channel.port2]
      )
      expect((await next('page-manifest')).type).toBe('page-manifest')
      const opened = await next('graph')
      if (opened.type !== 'graph' || !opened.graph) throw new Error('Missing worker graph')
      const { deserializeSceneGraph } = await import('#core/kiwi/fig/parse/transfer')
      const received = deserializeSceneGraph(opened.graph)
      expect(received.getChildren(received.getPages()[0].id)).toHaveLength(
        populate === 'none' ? 0 : 1
      )
      channel.port1.postMessage({ type: 'original-archive', requestId: 'archive' })
      const archive = await next('original-archive-result')
      if (archive.type !== 'original-archive-result') throw new Error('Missing archive response')
      expect(archive.bytes).toEqual(bytes)
      const dark = [...received.variableCollections.values()]
        .flatMap((collection) => collection.modes)
        .find((mode) => mode.name === 'Dark')
      channel.port1.postMessage({
        type: 'mode-pages',
        requestId: 'modes',
        modeIds: dark ? [dark.modeId] : []
      })
      const modePages = await next('mode-pages-result')
      if (modePages.type !== 'mode-pages-result') {
        throw new Error('Missing mode pages response')
      }
      expect(modePages.pageIds).toHaveLength(1)
      channel.port1.postMessage({
        type: 'populate',
        requestId: 'bad-page',
        baseRevision: 0,
        pageId: 'missing'
      })
      const failure = await next('population-error')
      if (failure.type !== 'population-error') throw new Error('Missing population error')
      expect(failure.requestId).toBe('bad-page')
      expect(failure.error).toContain('Unknown graph page')
      const page = received.getPages()[1]
      channel.port1.postMessage({
        type: 'populate',
        requestId: 'page-2',
        baseRevision: 0,
        pageId: page.id
      })
      const chunk = await next('population-chunk')
      if (chunk.type !== 'population-chunk') throw new Error('Missing page layers')
      expect(chunk.created.some((node) => node.text === 'Second')).toBe(true)
      expect((await next('population-result')).type).toBe('population-result')
      channel.port1.postMessage({ type: 'dispose' })
      await next('disposed')
    } finally {
      channel.port1.close()
      worker.terminate()
    }
  },
  20000
)
