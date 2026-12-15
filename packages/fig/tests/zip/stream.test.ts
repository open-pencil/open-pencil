import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'

import { writeFigArchive } from '#fig/archive/index'
import { pullStream, readStreamBytes, zipStream, type ZipStreamEntry } from '#fig/zip/stream'
import { unzipSync } from 'fflate'

const IMAGE = new Uint8Array(3 * 1024 * 1024 + 5).map((_, index) => index % 251)

describe('zipStream', () => {
  test('writes an archive any ZIP reader opens, stored and deflated entries alike', async () => {
    const meta = new TextEncoder().encode('{"file_name":"Doc"}')
    const bytes = await readStreamBytes(
      zipStream([
        { name: 'images/large', data: IMAGE },
        { name: 'meta.json', data: meta, deflate: true },
        { name: 'empty', data: new Uint8Array() }
      ])
    )

    expect(unzipSync(bytes)).toEqual({
      'images/large': IMAGE,
      'meta.json': meta,
      empty: new Uint8Array()
    })
  })

  test('hands stored entries on as views of their bytes, in chunks its reader asks for', async () => {
    const reader = zipStream([{ name: 'images/large', data: IMAGE }]).getReader()
    const views: Uint8Array[] = []
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      if (next.value.buffer === IMAGE.buffer) views.push(next.value)
    }

    expect(views.map((view) => view.byteLength)).toEqual([1024 * 1024, 1024 * 1024, 1024 * 1024, 5])
  })

  test('pulls from its source only when it is read', async () => {
    let produced = 0
    const stream = pullStream({
      next: () => {
        produced++
        return { done: false, value: new Uint8Array(1) }
      }
    })
    await Promise.resolve()
    expect(produced).toBe(0)
    await stream.getReader().read()
    expect(produced).toBe(1)
  })
})

const ENTRIES: ZipStreamEntry[] = [
  { name: 'canvas.fig', data: new Uint8Array([1, 2, 3, 4]) },
  { name: 'meta.json', data: new TextEncoder().encode('{"file_name":"Doc"}'), deflate: true }
]

const FIG_CONTENTS = {
  schemaDeflated: new Uint8Array([0]),
  kiwiData: new Uint8Array([1, 2, 3]),
  thumbnailPNG: new Uint8Array([4, 5]),
  metaJSON: '{"file_name":"Doc"}'
}

describe('archive bytes', () => {
  const zone = process.env.TZ

  afterEach(() => {
    setSystemTime()
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  test('zipStream writes the same bytes for the same entries at any time', async () => {
    setSystemTime(new Date('2026-01-05T08:00:00Z'))
    const first = await readStreamBytes(zipStream(ENTRIES))
    setSystemTime(new Date('2026-07-19T17:31:43Z'))
    const second = await readStreamBytes(zipStream(ENTRIES))

    expect(second).toEqual(first)
    expect(Object.keys(unzipSync(second))).toEqual(['canvas.fig', 'meta.json'])
  })

  test('writeFigArchive writes the same bytes for the same contents at any time', () => {
    setSystemTime(new Date('2026-01-05T08:00:00Z'))
    const first = writeFigArchive(FIG_CONTENTS)
    setSystemTime(new Date('2026-07-19T17:31:43Z'))
    const second = writeFigArchive(FIG_CONTENTS)

    expect(second).toEqual(first)
    expect(Object.keys(unzipSync(second))).toEqual(['canvas.fig', 'thumbnail.png', 'meta.json'])
  })

  test('writes the same bytes after the time zone moves west', async () => {
    process.env.TZ = 'Asia/Tokyo'
    const streamed = await readStreamBytes(zipStream(ENTRIES))
    const whole = writeFigArchive(FIG_CONTENTS)
    process.env.TZ = 'America/Los_Angeles'

    expect(await readStreamBytes(zipStream(ENTRIES))).toEqual(streamed)
    expect(writeFigArchive(FIG_CONTENTS)).toEqual(whole)
  })
})
