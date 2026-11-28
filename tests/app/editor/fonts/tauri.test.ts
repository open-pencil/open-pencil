import { afterEach, describe, expect, test, vi } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { fontManager } from '@open-pencil/core/text'
import { FONT_FIXTURES } from '@open-pencil/test-support/fonts/files'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  vi.restoreAllMocks()
  fontManager.setHostFontCatalog([])
})

/** As the desktop catalog lists a family: each face by its font's name, weight, and slant. */
const SYSTEM_UI_FACES = [
  { style: 'Regular', weight: 400, italic: false },
  { style: 'Bold', weight: 700, italic: false }
]

describe('Tauri font helpers', () => {
  test('lists system font families through mocked Tauri IPC', async () => {
    await mockTauriIPC((cmd) => {
      expect(cmd).toBe('list_system_fonts')
      return [{ family: 'System UI', faces: SYSTEM_UI_FACES }]
    })

    vi.spyOn(fontManager, 'enabledOnlineFontProviders').mockReturnValue([])
    const { listFamilies, listFonts } = await import('@/app/editor/fonts')

    await expect(listFamilies()).resolves.toEqual([
      { family: 'Inter', source: 'bundled' },
      { family: 'System UI', source: 'local' }
    ])
    await expect(listFonts()).resolves.toEqual([{ family: 'System UI', faces: SYSTEM_UI_FACES }])
  })

  test('loads the face the desktop lists for a family and registers it', async () => {
    const font = new Uint8Array(await readFile(FONT_FIXTURES.cjk)).buffer
    const handle = { generation: 0, listed: 'Noto Sans CJK SC', position: 0 }
    const calls: string[] = []
    await mockTauriIPC((cmd, args) => {
      calls.push(cmd)
      if (cmd === 'family_faces') {
        expect(args).toEqual({ family: 'Noto Sans CJK SC', elsewhere: false })
        return { faces: [{ handle, index: 0, drawable: true }], unsupported: false }
      }
      expect(args).toEqual({ handle })
      return font
    })

    const { loadFont } = await import('@/app/editor/fonts')
    const buffer = await loadFont('Noto Sans CJK SC', 'Regular')

    expect(buffer?.byteLength).toBe(font.byteLength)
    expect(calls).toEqual(['family_faces', 'face_description', 'load_face'])
    expect(fontManager.isStyleLoaded('Noto Sans CJK SC', 'Regular')).toBe(true)
  })

  test('records a family listed only in outlines that cannot be drawn', async () => {
    await mockTauriIPC((cmd) => {
      expect(cmd).toBe('family_faces')
      return { faces: [], unsupported: true }
    })
    await import('@/app/editor/fonts')

    await expect(fontManager.loadLocalFont('Undrawable Sans', 'Regular')).resolves.toBeNull()
    expect(fontManager.unavailableReason('Undrawable Sans', 'Regular')).toBe('unsupported-format')
    expect(fontManager.unavailableReason('Undrawable Sans', 'Bold')).toBeNull()
  })

  test('falls back to font manager loading when the system font command fails', async () => {
    await mockTauriIPC((cmd) => {
      expect(cmd).toBe('family_faces')
      throw new Error('missing system font')
    })
    const fallback = new Uint8Array([9, 8, 7]).buffer
    const loadFontSpy = vi.spyOn(fontManager, 'loadFont').mockResolvedValue(fallback)

    const { loadFont } = await import('@/app/editor/fonts')

    await expect(loadFont('Missing Family', 'Regular')).resolves.toBe(fallback)
    expect(loadFontSpy).toHaveBeenCalledWith('Missing Family', 'Regular', '', undefined)
  })
})
