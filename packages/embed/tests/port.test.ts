import { describe, expect, test } from 'bun:test'

import { connectWith } from '#embed-tests/connect'
import { readEmbedderOrigin, serveEmbedder } from '#embed/frame'

import { FakeWindow, pair, settle } from '@open-pencil/test-support/embed/windows'

const PAGE = 'https://host.example'
const FRAME = 'https://design.example'

describe('readEmbedderOrigin', () => {
  test('reads an origin, with or without the trailing slash', () => {
    expect(readEmbedderOrigin(`?embedder=${encodeURIComponent(PAGE)}`)).toBe(PAGE)
    expect(readEmbedderOrigin(`?embedder=${encodeURIComponent(`${PAGE}/`)}`)).toBe(PAGE)
    expect(readEmbedderOrigin('?embedder=http%3A%2F%2Flocalhost%3A5173')).toBe(
      'http://localhost:5173'
    )
  })

  test('refuses a path, query, or fragment after the origin', () => {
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
    const { page, frame, kept } = connectWith({ save: true })
    await page.ready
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
    const { page, frame } = connectWith({ save: false })
    await page.ready
    await expect(
      frame.connection.request('save', { file: new File(['x'], 'design.fig') })
    ).rejects.toThrow('save is not available')
  })

  test('passes on the reason a request failed', async () => {
    const { page } = connectWith({ save: false, failOpen: 'Not a document' })
    await page.ready
    await expect(page.open(new File(['x'], 'notes.txt'))).rejects.toThrow('Not a document')
  })

  test('refuses arguments of the wrong shape', async () => {
    const { pageWindow, frameWindow, toFrame } = connectWith({ save: false })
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
    const { page, frame, pageWindow, frameWindow, toPage } = connectWith({ save: false })
    await page.ready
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
})
