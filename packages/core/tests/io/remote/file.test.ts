import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { fetchStub, routeStub } from '@open-pencil/test-support/fetch'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'
import {
  fetchRemoteFile,
  MAX_REMOTE_FILE_BYTES,
  RefusedPageError,
  remoteFileKind,
  remoteFileTitle
} from '#core/io/remote'

const io = new IORegistry(BUILTIN_IO_FORMATS)
const text = (value: string) => new TextEncoder().encode(value)

function kindOf(name: string, bytes: Uint8Array, contentType?: string) {
  return remoteFileKind({ name, bytes, contentType }, io)
}

describe('remoteFileKind', () => {
  test('reads PDF and image bytes whatever the server calls them', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const pdf = text('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')
    expect(await kindOf('download', pdf, 'application/octet-stream')).toBe('pdf')
    expect(await kindOf('photo', png, 'text/plain')).toBe('image')
    // A picture a reader opens as a document, as draw.io's PNG export carries its diagram.
    expect(await kindOf('flow.drawio.png', png, 'image/png')).toBe('document')
  })

  test('opens a design document by its name', async () => {
    expect(await kindOf('board.fig', text('fig-kiwi'), 'application/octet-stream')).toBe('document')
    expect(await kindOf('flow.mmd', text('flowchart TD\n  A --> B'), 'text/plain')).toBe('document')
  })

  test('takes a page or an SVG by its media type', async () => {
    expect(await kindOf('', text('<p>Hi</p>'), 'text/html')).toBe('html')
    expect(await kindOf('page', text('<p>Hi</p>'), 'application/xhtml+xml')).toBe('html')
    expect(await kindOf('logo', text('<svg/>'), 'image/svg+xml')).toBe('svg')
  })

  test('takes one served with a generic type, or none, by its extension', async () => {
    expect(await kindOf('index.html', text('<p>Hi</p>'), 'text/plain')).toBe('html')
    expect(await kindOf('logo.SVG', text('<svg/>'), 'application/octet-stream')).toBe('svg')
    expect(await kindOf('logo.svg', text('<svg/>'))).toBe('svg')
  })

  test('leaves anything else unsupported', async () => {
    expect(await kindOf('notes.txt', text('hello'), 'text/plain')).toBe('unsupported')
    expect(await kindOf('', text('<p>Hi</p>'), 'text/plain')).toBe('unsupported')
  })
})

describe('remoteFileTitle', () => {
  test('calls a document by its file name without the extension, and a page without one by its host', () => {
    expect(remoteFileTitle(new URL('https://cdn.example.com/a/my%20design.fig'))).toBe('my design')
    expect(remoteFileTitle(new URL('https://example.com/docs/index.html'))).toBe('index')
    expect(remoteFileTitle(new URL('https://example.com/'))).toBe('example.com')
  })
})

describe('fetchRemoteFile', () => {
  test('resolves against the address a redirect ends at', async () => {
    const fetch = fetchStub(async () => {
      const response = new Response('<!doctype html><p>Hi</p>', {
        headers: { 'content-type': 'text/html; charset=utf-8' }
      })
      Object.defineProperty(response, 'url', { value: 'https://www.example.com/docs/' })
      return response
    })

    const file = await fetchRemoteFile(new URL('https://example.com/docs'), { fetch, io })

    expect(file).toMatchObject({
      url: 'https://www.example.com/docs/',
      name: 'docs',
      title: 'docs',
      contentType: 'text/html',
      kind: 'html'
    })
  })

  test('uses the named design of an attachment when the address has no document extension', async () => {
    const url = new URL('https://files.example.test/download/123')
    for (const [disposition, name, title] of [
      ['Attachment; FILENAME="Draft; review.fig"', 'Draft; review.fig', 'Draft; review'],
      ['attachment; filename = "Plan.pen"', 'Plan.pen', 'Plan'],
      [
        'attachment; filename = "Draft; filename = review.fig"',
        'Draft; filename = review.fig',
        'Draft; filename = review'
      ],
      ["attachment; filename=Plan.pen; filename*\t=\tUTF-8'en'Caf%C3%A9.pen", 'Café.pen', 'Café'],
      ["attachment; filename=Plan.pen; filename*=UTF-8'en'Caf%C3%A9.pen", 'Café.pen', 'Café'],
      ["attachment; filename=Plan.pen; filename*=UTF-8''%C3", 'Plan.pen', 'Plan']
    ]) {
      const fetch = fetchStub(
        async () =>
          new Response('{}', {
            headers: {
              'content-type': 'application/octet-stream',
              'content-disposition': disposition
            }
          })
      )
      expect(await fetchRemoteFile(url, { fetch, io })).toMatchObject({
        url: url.href,
        name,
        title,
        kind: 'document'
      })
    }
  })

  test('keeps the address’s name for a download that suggests none', async () => {
    const fetch = fetchStub(
      async () => new Response('{}', { headers: { 'content-disposition': 'attachment' } })
    )
    const url = new URL('https://files.example.test/download/123')
    expect(await fetchRemoteFile(url, { fetch, io })).toMatchObject({
      name: '123',
      kind: 'unsupported'
    })
  })

  test('keeps a known URL filename and the media type of an inline page', async () => {
    const document = fetchStub(
      async () =>
        new Response('{}', {
          headers: { 'content-disposition': 'attachment; filename=Other.pen' }
        })
    )
    const html = fetchStub(
      async () =>
        new Response('<p>Page</p>', {
          headers: {
            'content-type': 'text/html',
            'content-disposition': 'inline; filename=Other.pen'
          }
        })
    )
    expect(
      await fetchRemoteFile(new URL('https://files.example.test/Board.fig'), {
        fetch: document,
        io
      })
    ).toMatchObject({
      name: 'Board.fig',
      kind: 'document'
    })
    expect(
      await fetchRemoteFile(new URL('https://files.example.test/page'), {
        fetch: html,
        io
      })
    ).toMatchObject({
      name: 'page',
      kind: 'html'
    })
  })

  test('follows a page that sends a browser elsewhere at once, as a browser does', async () => {
    const pages: Record<string, string> = {
      'https://pages.example.test/':
        '<meta http-equiv="refresh" content="0; url=https://docs.example.test/pages">',
      'https://docs.example.test/pages': '<!doctype html><p>Docs</p>',
      'https://loop.example.test/':
        '<meta http-equiv="refresh" content="0; url=https://loop.example.test/">'
    }
    const fetch = routeStub(({ href: url }) => {
      const response = new Response(pages[url] ?? '', { headers: { 'content-type': 'text/html' } })
      Object.defineProperty(response, 'url', { value: url })
      return response
    })

    const followed = await fetchRemoteFile(new URL('https://pages.example.test/'), { fetch, io })
    const looping = await fetchRemoteFile(new URL('https://loop.example.test/'), { fetch, io })

    expect(followed).toMatchObject({ url: 'https://docs.example.test/pages', kind: 'html' })
    expect(looping.url).toBe('https://loop.example.test/')
  })

  test('says why a response cannot be imported', async () => {
    const missing = fetchStub(
      async () => new Response('gone', { status: 404, statusText: 'Not Found' })
    )
    const empty = fetchStub(async () => new Response(null))
    const url = new URL('https://example.com/page')

    await expect(fetchRemoteFile(url, { fetch: missing, io })).rejects.toThrow('404 Not Found')
    await expect(fetchRemoteFile(url, { fetch: empty, io })).rejects.toThrow('carried no body')
  })

  test('tells a page refusing a bot apart from other failures', async () => {
    const url = new URL('https://example.com/')
    const answer = (status: number, type: string) =>
      fetchStub(
        async () => new Response('Just a moment...', { status, headers: { 'content-type': type } })
      )
    const failure = (status: number, type = 'text/html; charset=utf-8') =>
      fetchRemoteFile(url, { fetch: answer(status, type), io }).catch((e: unknown) => e)

    for (const status of [403, 429, 503]) {
      const refusal = await failure(status)
      expect(refusal).toBeInstanceOf(RefusedPageError)
      expect(refusal instanceof RefusedPageError && refusal.status).toBe(status)
    }
    expect(await failure(403, 'application/xhtml+xml')).toBeInstanceOf(RefusedPageError)
    // A missing page, a server failure, or a refusal that is no page stay plain failures.
    expect(await failure(404)).not.toBeInstanceOf(RefusedPageError)
    expect(await failure(500)).not.toBeInstanceOf(RefusedPageError)
    expect(await failure(403, 'application/json')).not.toBeInstanceOf(RefusedPageError)
  })

  test('ends the body of a response it refuses', async () => {
    let cancelled = false
    const fetch = fetchStub(async (_input, init) => {
      // A server that sends an error and keeps sending, until the request is aborted.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1]))
          init?.signal?.addEventListener('abort', () => {
            cancelled = true
          })
        }
      })
      return new Response(body, { status: 500, statusText: 'Server Error' })
    })

    await expect(
      fetchRemoteFile(new URL('https://example.com/page'), { fetch, io })
    ).rejects.toThrow('500')
    expect(cancelled).toBe(true)
  })

  test('fetches a file over the old 64 MiB cap', async () => {
    const fetch = fetchStub(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(65 * 1024 * 1024))
          controller.close()
        }
      })
      return new Response(body, { headers: { 'content-type': 'application/octet-stream' } })
    })

    const file = await fetchRemoteFile(new URL('https://example.com/large.fig'), { fetch, io })

    expect(file.bytes.byteLength).toBe(65 * 1024 * 1024)
    expect(file.kind).toBe('document')
  })

  test('refuses a file that declares itself over the cap without reading it', async () => {
    const fetch = fetchStub(
      async () =>
        new Response(new ReadableStream<Uint8Array>(), {
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(MAX_REMOTE_FILE_BYTES + 1)
          }
        })
    )

    await expect(
      fetchRemoteFile(new URL('https://example.com/huge.fig'), { fetch, io })
    ).rejects.toThrow('exceeds 256 MiB')
  })
})
