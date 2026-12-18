import { afterEach, describe, expect, mock, test } from 'bun:test'

import { openFileDialog } from '@/app/shell/menu/files'

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

describe('browser open dialog', () => {
  test('offers every format the app opens, Sketch among them', async () => {
    const showOpenFilePicker = mock(async (_options: FilePickerOptions) => [])
    Reflect.set(globalThis, 'window', { showOpenFilePicker })

    await openFileDialog()

    const [options] = showOpenFilePicker.mock.calls[0]
    const suffixes = Object.values(options.types?.[0]?.accept ?? {}).flat()
    expect(suffixes).toEqual(
      expect.arrayContaining([
        '.fig',
        '.pen',
        '.sketch',
        '.drawio',
        '.drawio.png',
        '.drawio.svg',
        '.md'
      ])
    )
  })
})
