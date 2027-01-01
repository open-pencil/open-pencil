import { describe, expect, mock, test } from 'bun:test'

import { FigFileTooLargeError } from '@open-pencil/core/io/formats/fig'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'
import { localeSetting } from '@open-pencil/vue/i18n'

import {
  openWebLink,
  openWebLinkFromLocation,
  parseWebOpenParams,
  withoutWebLinkParams
} from '@/app/document/io/web-link'
import type { FocusStore } from '@/app/editor/selection/focus'
import { notificationMessages } from '@/app/i18n/notifications'
import { openFailureMessage } from '@/app/i18n/notifications/open-failure'

const RAW = 'https://raw.githubusercontent.com/o/r/master/design/hikyo.pen'
const linkedDocument = asDouble<FocusStore>({ state: { currentPageId: 'linked' } })

describe('parseWebOpenParams', () => {
  test('accepts an https .pen URL with a node', () => {
    const target = parseWebOpenParams(
      `?file=${encodeURIComponent(RAW)}&node=Button%2FLarge%2FDefault`
    )
    expect(target?.file.href).toBe(RAW)
    expect(target?.node).toBe('Button/Large/Default')
  })

  test('accepts a .fig URL without a node', () => {
    const target = parseWebOpenParams('?file=https%3A%2F%2Fexample.com%2Fa%2Fb.FIG')
    expect(target?.file.href).toBe('https://example.com/a/b.FIG')
    expect(target?.node).toBeUndefined()
  })

  test('drops the fragment, so two links to one file do not open two tabs', () => {
    // The tab identity compares the source URL exactly; a fragment never reaches the
    // server, so keeping it would duplicate the document once per fragment.
    const first = parseWebOpenParams(`?file=${encodeURIComponent(`${RAW}#Button`)}`)
    const second = parseWebOpenParams(`?file=${encodeURIComponent(`${RAW}#Card`)}`)
    expect(first?.file.href).toBe(RAW)
    expect(first?.file.href).toBe(second?.file.href)
  })

  test('keeps the query string, which the server does see', () => {
    const target = parseWebOpenParams(`?file=${encodeURIComponent(`${RAW}?v=2#x`)}`)
    expect(target?.file.href).toBe(`${RAW}?v=2`)
  })

  test('refuses http', () => {
    expect(parseWebOpenParams('?file=http%3A%2F%2Fexample.com%2Fa.pen')).toBeNull()
  })

  test('refuses file URLs', () => {
    expect(parseWebOpenParams('?file=file%3A%2F%2F%2Fetc%2Fpasswd.pen')).toBeNull()
  })

  test("accepts a board's and a deck's own files", () => {
    for (const name of ['board.jam', 'talk.deck'])
      expect(parseWebOpenParams(`?file=https%3A%2F%2Fexample.com%2F${name}`)?.file.href).toBe(
        `https://example.com/${name}`
      )
  })

  test('refuses another extension', () => {
    expect(parseWebOpenParams('?file=https%3A%2F%2Fexample.com%2Fa.svg')).toBeNull()
  })

  test('refuses a relative path, which has no protocol of its own', () => {
    expect(parseWebOpenParams('?file=design%2Fhikyo.pen')).toBeNull()
  })

  test('returns null without a file', () => {
    expect(parseWebOpenParams('?node=Button')).toBeNull()
    expect(parseWebOpenParams('')).toBeNull()
    expect(parseWebOpenParams('?file=&node=Button')).toBeNull()
  })

  test('reads the extension off the path, not the query', () => {
    expect(parseWebOpenParams('?file=https%3A%2F%2Fh%2Fa.svg%3Fx%3D.pen')).toBeNull()
    expect(parseWebOpenParams('?file=https%3A%2F%2Fh%2Fa.pen%3Fv%3D1')?.file.href).toBe(
      'https://h/a.pen?v=1'
    )
  })

  test('accepts an uppercase extension, which the reader registry lowercases anyway', () => {
    expect(parseWebOpenParams('?file=https%3A%2F%2Fh%2Fa.PEN')?.file.href).toBe('https://h/a.PEN')
  })

  test('takes the last value of a repeated key, like the desktop parser', () => {
    const target = parseWebOpenParams(
      '?file=https%3A%2F%2Fh%2Fa.pen&file=https%3A%2F%2Fh%2Fb.pen&node=A&node=B'
    )
    expect(target?.file.href).toBe('https://h/b.pen')
    expect(target?.node).toBe('B')
  })

  test('ignores an empty node', () => {
    expect(parseWebOpenParams(`?file=${encodeURIComponent(RAW)}&node=`)?.node).toBeUndefined()
  })
})

describe('openWebLink', () => {
  const target = { file: new URL(RAW), node: 'Button/Large/Default' }

  test('selects the node in the returned document after it opens', async () => {
    const opened = createDeferred<FocusStore>()
    const open = mock(() => opened.promise)
    const selectByName = mock(() => true)
    const notices: string[] = []

    const link = openWebLink(target, { selectByName, notify: (m) => notices.push(m) }, { open })

    expect(open).toHaveBeenCalledWith(target.file)
    expect(selectByName).not.toHaveBeenCalled()
    opened.resolve(linkedDocument)
    await link
    expect(selectByName).toHaveBeenCalledWith(linkedDocument, 'Button/Large/Default')
    expect(notices).toEqual([])
  })

  test('says in full that the file does not fit in memory', async () => {
    const tooLarge = new FigFileTooLargeError(3 * 1024 ** 3)
    const open = () => Promise.reject(tooLarge)
    const notices: string[] = []
    const german = createDeferred<unknown>()
    const stop = notificationMessages.listen((messages) => german.resolve(messages))
    try {
      // Longer in German than the text of a link may be.
      localeSetting.set('de')
      await german.promise

      await openWebLink(
        target,
        { selectByName: () => true, notify: (m) => notices.push(m) },
        { open }
      )

      expect(notices).toEqual([expect.stringContaining(openFailureMessage(tooLarge))])
    } finally {
      stop()
      localeSetting.set(undefined)
    }
  })

  test('notifies with the host, not the whole link, when the fetch fails', async () => {
    const open = mock(async () => {
      throw new Error('Failed to fetch')
    })
    const selectByName = mock(() => true)
    const notices: string[] = []

    await openWebLink(target, { selectByName, notify: (m) => notices.push(m) }, { open })

    expect(selectByName).not.toHaveBeenCalled()
    expect(notices).toHaveLength(1)
    expect(notices[0]).toContain('raw.githubusercontent.com')
  })

  test('cuts text the server sent', async () => {
    const sent = 'x'.repeat(4096)
    const notices: string[] = []

    await openWebLink(
      target,
      { selectByName: () => true, notify: (m) => notices.push(m) },
      { open: () => Promise.reject(new Error(sent)) }
    )

    expect(notices).toHaveLength(1)
    expect(notices[0].length).toBeLessThan(300)
  })

  test('reports a failed layer search as an error, not a missing layer', async () => {
    const open = mock(async () => linkedDocument)
    const notices: [string, string][] = []

    await openWebLink(
      target,
      {
        selectByName: async () => {
          throw new Error('page failed to load')
        },
        notify: (m, level) => notices.push([m, level])
      },
      { open }
    )

    expect(notices).toHaveLength(1)
    expect(notices[0]?.[0]).toContain('page failed to load')
    expect(notices[0]?.[1]).toBe('error')
  })

  test('notifies when the node is missing', async () => {
    const open = mock(async () => linkedDocument)
    const notices: string[] = []

    await openWebLink(
      target,
      { selectByName: () => false, notify: (m) => notices.push(m) },
      { open }
    )

    expect(notices).toHaveLength(1)
    expect(notices[0]).toContain('Button/Large/Default')
  })
})

describe('openWebLinkFromLocation', () => {
  const link = `?tab=2&file=${encodeURIComponent(RAW)}&node=Button%2FLarge%2FDefault#frag`

  test('strips the params before the document is fetched', async () => {
    const order: string[] = []
    const open = mock(async () => {
      order.push('open')
      return linkedDocument
    })

    await openWebLinkFromLocation(
      link,
      () => order.push('strip'),
      { selectByName: () => true, notify: () => undefined },
      { open }
    )

    expect(order).toEqual(['strip', 'open'])
  })

  test('strips a refused link too, and opens nothing', async () => {
    const open = mock(async () => linkedDocument)
    const strip = mock(() => undefined)

    await openWebLinkFromLocation(
      '?file=http%3A%2F%2Fexample.com%2Fa.pen&node=X',
      strip,
      { selectByName: () => true, notify: () => undefined },
      { open }
    )

    expect(strip).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  test('does nothing at all when neither param is present', async () => {
    const open = mock(async () => linkedDocument)
    const strip = mock(() => undefined)

    await openWebLinkFromLocation(
      '?tab=2',
      strip,
      { selectByName: () => true, notify: () => undefined },
      { open }
    )

    expect(strip).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })
})

describe('withoutWebLinkParams', () => {
  test('removes both link params and keeps everything else', () => {
    expect(
      withoutWebLinkParams({ file: 'https://h/a.pen', node: 'A', tab: '2', test: '' })
    ).toEqual({
      tab: '2',
      test: ''
    })
  })

  test('leaves a query with no link params untouched', () => {
    expect(withoutWebLinkParams({ renderer: 'tiled' })).toEqual({ renderer: 'tiled' })
  })
})
