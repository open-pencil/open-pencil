import { expect, spyOn, test } from 'bun:test'

import { exportFigFile, readFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { FigFileTooLargeError, readFileBytes } from '#core/io/formats/fig/file-bytes'

/** A file Chromium reads only in part, as one of 2 GiB. */
class PartlyReadFile extends File {
  readonly slices: number[] = []

  override arrayBuffer(): Promise<ArrayBuffer> {
    return Promise.reject(new DOMException('The file could not be read', 'NotReadableError'))
  }

  override slice(start?: number, end?: number): Blob {
    const part = super.slice(start, end)
    this.slices.push(part.size)
    return part
  }
}

test('opens a file the browser refuses to read in one call', async () => {
  await initCodec()
  const source = new SceneGraph()
  source.createNode('TEXT', source.getPages()[0].id, { text: 'Read' })
  const bytes = new Uint8Array(await exportFigFile(source))

  const opened = await readFigFile(new PartlyReadFile([bytes], 'large.fig'))

  expect(opened.getChildren(opened.getPages()[0].id)[0].text).toBe('Read')
})

test('puts the pieces of a file together in order', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7])
  const file = new PartlyReadFile([bytes], 'pieces.fig')
  expect(new Uint8Array(await readFileBytes(file, undefined, 3))).toEqual(bytes)
  expect(file.slices).toEqual([3, 3, 1])
})

test('stops reading once the open is cancelled', async () => {
  const cancel = new AbortController()
  const file = new PartlyReadFile([new Uint8Array(9)], 'cancelled.fig')
  const reading = readFileBytes(file, cancel.signal, 3)
  cancel.abort()
  await expect(reading).rejects.toThrow('aborted')
  expect(file.slices).toEqual([3])
})

test('names the size of a file that does not fit in memory', async () => {
  const file = new File([], 'huge.fig')
  spyOn(file, 'size', 'get').mockReturnValue(Number.MAX_SAFE_INTEGER)
  const reading = readFileBytes(file)
  await expect(reading).rejects.toBeInstanceOf(FigFileTooLargeError)
  await expect(reading).rejects.toMatchObject({ size: Number.MAX_SAFE_INTEGER })
})
