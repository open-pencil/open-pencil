import { describe, expect, test } from 'bun:test'

import { connectWith, FRAME, PAGE, windows } from '#embed-tests/connect'
import { readEmbedderOrigin, serveEmbedder } from '#embed/frame'
import { connectOpenPencil } from '#embed/page'

import { createDeferred } from '@open-pencil/std/async'
import { FakeWindow, pair, settle } from '@open-pencil/test-support/embed/windows'

describe('readEmbedderOrigin', () => {
  test('reads an origin, with or without the trailing slash', () => {
    expect(readEmbedderOrigin(`?embedder=${encodeURIComponent(PAGE)}`)).toBe(PAGE)
    expect(readEmbedderOrigin(`?embedder=${encodeURIComponent(`${PAGE}/`)}`)).toBe(PAGE)
    expect(readEmbedderOrigin('?embedder=http%3A%2F%2Flocalhost%3A5173')).toBe(
      'http://localhost:5173'
    )
  })

  test('writes the origin as the browser does', () => {
    expect(readEmbedderOrigin(`?embedder=${encodeURIComponent('HTTPS://Host.Example:443')}`)).toBe(
      PAGE
    )
  })

  test('refuses credentials, a path, query, or fragment after the origin', () => {
    expect(
      readEmbedderOrigin(`?embedder=${encodeURIComponent('https://me@host.example')}`)
    ).toBeNull()
    for (const after of ['/a', '?x=1', '#x']) {
      expect(readEmbedderOrigin(`?embedder=${encodeURIComponent(`${PAGE}${after}`)}`)).toBeNull()
    }
  })

  test('refuses a wildcard, an opaque origin, other schemes, and nothing', () => {
    for (const given of ['*', 'null', 'file%3A%2F%2F%2Ftmp', 'data%3Atext%2Fhtml%2Cx', '']) {
      expect(readEmbedderOrigin(`?embedder=${given}`)).toBeNull()
    }
    expect(readEmbedderOrigin('')).toBeNull()
  })
})

describe('a frame and its page', () => {
  test('open a document, hear it edited, and keep the file the frame saves', async () => {
    const { page, frame, kept } = await connectWith({ save: true })
    const edits: boolean[] = []
    page.on('edited', ({ edited }) => edits.push(edited))

    await page.open(new File(['design'], 'design.fig'), { save: true })
    expect(frame.opened).toEqual([{ name: 'design.fig', save: true }])

    frame.connection.tell('edited', { edited: true })
    await frame.connection.request('save', { file: new File(['saved'], 'design.fig') })
    frame.connection.tell('edited', { edited: false })
    await settle()
    expect(edits).toEqual([true, false])
    expect(await kept[0]?.text()).toBe('saved')

    expect(await (await page.export()).text()).toBe('exported')
  })

  test('refuses a request the other side has no handler for', async () => {
    const { frame } = await connectWith({ save: false })
    await expect(
      frame.connection.request('save', { file: new File(['x'], 'design.fig') })
    ).rejects.toThrow('save is not available')
  })

  test('passes on the reason a request failed', async () => {
    const { page } = await connectWith({ save: false, failOpen: 'Not a document' })
    await expect(page.open(new File(['x'], 'notes.txt'))).rejects.toThrow('Not a document')
  })

  test('refuses arguments of the wrong shape', async () => {
    const { pageWindow, frameWindow, toFrame } = await connectWith({ save: false })
    const replies: unknown[] = []
    frameWindow.posted.length = 0
    pageWindow.addEventListener('message', (event) => replies.push(event.data))
    toFrame.postMessage(
      { openpencil: 1, id: 'x', method: 'open', params: { file: 'bytes' } },
      FRAME
    )
    await settle()
    expect(replies).toContainEqual({ openpencil: 1, reply: 'x', error: 'open got bad arguments' })
  })

  test('hears only its peer, from its origin, and posts only to that origin', async () => {
    const { frame, pageWindow, frameWindow, toPage } = await connectWith({ save: false })
    const open = {
      openpencil: 1,
      id: 'x',
      method: 'open',
      params: { file: new File(['x'], 'design.fig') }
    }
    frameWindow.receive(open, {}, PAGE)
    frameWindow.receive(open, toPage, 'https://other.example')
    await settle()
    expect(frame.opened).toEqual([])
    expect(pageWindow.posted.every(({ targetOrigin }) => targetOrigin === PAGE)).toBe(true)
    expect(frameWindow.posted.every(({ targetOrigin }) => targetOrigin === FRAME)).toBe(true)
  })

  test('refuses waiting requests and stops listening once closed', async () => {
    const pageWindow = new FakeWindow(PAGE)
    const frameWindow = new FakeWindow(FRAME)
    const { toPage } = pair(pageWindow, frameWindow)
    const connection = serveEmbedder({
      origin: PAGE,
      listener: frameWindow,
      page: toPage,
      handlers: {}
    })
    const waiting = connection.request('save', { file: new File(['x'], 'design.fig') })
    connection.close()
    await expect(waiting).rejects.toThrow('The connection is closed')
    expect(frameWindow.listening).toBe(0)
  })

  test('never settles a new connection’s request with a reply meant for a closed one', async () => {
    const pageWindow = new FakeWindow(PAGE)
    const frameWindow = new FakeWindow(FRAME)
    const { toPage, toFrame } = pair(pageWindow, frameWindow)
    const firstOpen = createDeferred<undefined>()
    const secondOpen = createDeferred<undefined>()
    serveEmbedder({
      origin: PAGE,
      listener: frameWindow,
      page: toPage,
      handlers: {
        open: async ({ file }) => {
          if (file.name === 'first.fig') {
            await firstOpen.promise
            throw new Error('first.fig could not open')
          }
          await secondOpen.promise
          return {}
        }
      }
    })
    const connect = () =>
      connectOpenPencil(
        { contentWindow: toFrame, src: `${FRAME}/?embedder=${PAGE}` },
        { listener: pageWindow }
      )

    const first = await connect()
    const firstRequest = first.open(new File(['a'], 'first.fig'))
    void firstRequest.catch(() => undefined)
    await settle()
    first.close()

    const second = await connect()
    const secondRequest = second.open(new File(['b'], 'second.fig'))
    // The first open fails while the second still waits, so its late reply arrives first.
    firstOpen.resolve(undefined)
    await settle()
    secondOpen.resolve(undefined)
    await expect(secondRequest).resolves.toEqual({})
  })

  test('refuses a request the browser cannot send, and forgets it', async () => {
    const frameWindow = new FakeWindow(FRAME)
    const connection = serveEmbedder({
      origin: PAGE,
      listener: frameWindow,
      page: {
        postMessage: (message: unknown) => {
          if (typeof message === 'object' && message !== null && 'method' in message) {
            throw new DOMException('could not be cloned', 'DataCloneError')
          }
        }
      },
      handlers: {}
    })
    await expect(
      connection.request('save', { file: new File(['x'], 'design.fig') })
    ).rejects.toThrow('could not be cloned')
    connection.close()
  })

  test('connects whether the frame started listening before or after the page asked', async () => {
    const early = windows()
    serveEmbedder({ origin: PAGE, listener: early.frameWindow, page: early.toPage, handlers: {} })
    await settle()
    await connectOpenPencil(early.element, { listener: early.pageWindow })

    const late = windows()
    const connecting = connectOpenPencil(late.element, { listener: late.pageWindow })
    await settle()
    serveEmbedder({ origin: PAGE, listener: late.frameWindow, page: late.toPage, handlers: {} })
    await connecting
  })

  test('stops waiting for a frame that never answers once its signal aborts', async () => {
    const { pageWindow, element } = windows()
    const controller = new AbortController()
    const connecting = connectOpenPencil(element, {
      listener: pageWindow,
      signal: controller.signal
    })
    controller.abort(new Error('Gave up'))
    await expect(connecting).rejects.toThrow('Gave up')
    expect(pageWindow.listening).toBe(0)
  })
})
