import { afterEach, describe, expect, test } from 'bun:test'

import { chooseTauriOpenPaths, readTauriDesignFile } from '@/app/shell/menu/files'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'window')
})

/** What the fs plugin answers for `stat` on a file last changed at `mtime`. */
function fileInfo(mtime: number) {
  return {
    isFile: true,
    isDirectory: false,
    isSymlink: false,
    size: 7,
    mtime,
    atime: null,
    birthtime: null,
    readonly: false
  }
}

describe('Tauri design files', () => {
  test('chooses multiple design files through plugin-dialog', async () => {
    await mockTauriIPC((cmd, args) => {
      expect(cmd).toBe('plugin:dialog|open')
      expect(args).toEqual({
        options: {
          filters: [
            {
              name: 'Design file',
              extensions: expect.arrayContaining(['fig', 'pen', 'sketch', 'html'])
            }
          ],
          multiple: true
        }
      })
      return ['/tmp/design.fig', '/tmp/design.pen']
    })

    await expect(chooseTauriOpenPaths()).resolves.toEqual(['/tmp/design.fig', '/tmp/design.pen'])
  })

  test('rejects unsupported Tauri design files before reading them', async () => {
    await expect(readTauriDesignFile('/tmp/design.xd')).rejects.toThrow(
      'Unsupported document format: /tmp/design.xd'
    )
  })

  test('reads a Tauri design file into a File object, with its time from before the read', async () => {
    const calls: string[] = []
    await mockTauriIPC((cmd, args) => {
      calls.push(cmd)
      expect(args).toMatchObject({ path: '/tmp/design.pen' })
      if (cmd === 'plugin:fs|stat') return fileInfo(1_700_000_000_000)
      return [123, 34, 97, 34, 58, 49, 125]
    })

    const { file, modified } = await readTauriDesignFile('/tmp/design.pen')

    expect(calls).toEqual(['plugin:fs|stat', 'plugin:fs|read_file'])
    expect(modified).toBe(1_700_000_000_000)
    expect(file.name).toBe('design.pen')
    if (!(file instanceof File)) throw new Error('Expected a .pen file')
    await expect(file.text()).resolves.toBe('{"a":1}')
  })

  test.each(['fig', 'jam', 'deck'])(
    'keeps desktop .%s bytes out of a WebKit File',
    async (extension) => {
      const bytes = new Uint8Array([80, 75, 3, 4])
      await mockTauriIPC((cmd) => (cmd === 'plugin:fs|stat' ? fileInfo(1234) : bytes.buffer))
      const name = `design.${extension}`
      const { file, modified } = await readTauriDesignFile(`/tmp/${name}`)
      expect(file.name).toBe(name)
      expect(modified).toBe(1234)
      expect(file).toMatchObject({ figBytes: bytes })
    }
  )

  test('names a file read from a Windows path by its last segment', async () => {
    await mockTauriIPC((cmd) => (cmd === 'plugin:fs|stat' ? fileInfo(0) : [123, 125]))

    const { file } = await readTauriDesignFile('C:\\Users\\me\\Design File.pen')

    expect(file.name).toBe('Design File.pen')
  })
})
