import { afterEach, describe, expect, test, vi } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { fontFaceName, fontManager } from '@open-pencil/core/text'
import { FONT_FIXTURES } from '@open-pencil/test-support/fonts/files'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  vi.restoreAllMocks()
  fontManager.setHostFontCatalog([])
})

/** Installed font files as the desktop catalog lists them, by path, with their bytes. */
type Disk = Record<string, Uint8Array>

async function fixture(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path))
}

/** The font with its outline table listed as Apple's `hvgl`, as PingFang's is on macOS 15. */
async function undrawable(path: string): Promise<Uint8Array> {
  const bytes = await fixture(path)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16
    if (new TextDecoder().decode(bytes.subarray(record, record + 4)) === 'glyf') {
      bytes.set(new TextEncoder().encode('hvgl'), record)
    }
  }
  return bytes
}

function files(disk: Disk, paths = Object.keys(disk)) {
  return paths.map((path) => ({ path, size: disk[path].byteLength }))
}

/** Answers the desktop font commands from `disk`, with `familyFiles` per family. */
function serveFonts(disk: Disk, familyFiles: Record<string, string[]>, calls: string[] = []) {
  return mockTauriIPC((cmd, args) => {
    calls.push(cmd)
    if (cmd === 'font_files') return files(disk)
    if (cmd === 'family_font_files') {
      const { family } = args as { family: string }
      return files(disk, familyFiles[family] ?? [])
    }
    expect(cmd).toBe('read_font_file')
    const { path, ranges } = args as { path: string; ranges: [number, number][] }
    const bytes = ranges.map(([position, length]) => disk[path].slice(position, position + length))
    const out = new Uint8Array(bytes.reduce((total, part) => total + part.byteLength, 0))
    let at = 0
    for (const part of bytes) {
      out.set(part, at)
      at += part.byteLength
    }
    return out.buffer
  })
}

describe('Tauri font helpers', () => {
  test('lists the families of every font file the platform lists', async () => {
    await serveFonts(
      {
        '/fonts/naskh.ttf': await fixture(FONT_FIXTURES.naskh),
        '/fonts/cjk.otf': await fixture(FONT_FIXTURES.cjk)
      },
      {}
    )
    vi.spyOn(fontManager, 'enabledOnlineFontProviders').mockReturnValue([])
    const { listFamilies, listFonts } = await import('@/app/editor/fonts')

    const regular = [{ style: 'Regular', weight: 400, italic: false }]
    await expect(listFonts()).resolves.toEqual([
      { family: 'Noto Naskh Arabic', faces: regular },
      { family: 'Noto Sans CJK SC', faces: regular }
    ])
    await expect(listFamilies()).resolves.toEqual([
      { family: 'Inter', source: 'bundled' },
      { family: 'Noto Naskh Arabic', source: 'local' },
      { family: 'Noto Sans CJK SC', source: 'local' }
    ])
  })

  test('loads a face from the files the platform lists under its family', async () => {
    const font = await fixture(FONT_FIXTURES.cjk)
    const calls: string[] = []
    await serveFonts({ '/fonts/cjk.otf': font }, { 'Noto Sans CJK SC': ['/fonts/cjk.otf'] }, calls)

    const { loadFont } = await import('@/app/editor/fonts')
    const buffer = await loadFont('Noto Sans CJK SC', 'Regular')

    expect(buffer?.byteLength).toBe(font.byteLength)
    // The family's files only: every other file is read when no face of them is the one.
    expect(calls).not.toContain('font_files')
    expect(fontManager.isStyleLoaded('Noto Sans CJK SC', 'Regular')).toBe(true)
  })

  for (const [format, read] of [
    ['drawable', fixture],
    ['unsupported', undrawable]
  ] as const) {
    test(`the full catalog’s exact family wins over the listed variable face (${format})`, async () => {
      await serveFonts(
        {
          '/fonts/variable.ttf': await read(FONT_FIXTURES.interVariable),
          '/fonts/exact.ttf': await fixture(FONT_FIXTURES.interSemiBold)
        },
        { Inter: ['/fonts/variable.ttf'] }
      )
      const { forgetSystemFaces, loadSystemFont } = await import('@/app/editor/fonts/system')
      forgetSystemFaces()
      try {
        const data = await loadSystemFont('Inter', 'SemiBold')
        expect(data && fontFaceName(data)).toEqual({ family: 'Inter', style: 'SemiBold' })
        const fallback = await loadSystemFont('Inter', 'Bold')
        expect(fallback && fontFaceName(fallback)?.family).toBe(
          format === 'drawable' ? 'Inter Variable' : null
        )
      } finally {
        forgetSystemFaces()
      }
    })
  }

  test('records a family listed only in outlines that cannot be drawn', async () => {
    await serveFonts(
      { '/fonts/inter-variable.ttf': await undrawable(FONT_FIXTURES.interVariable) },
      { 'Inter Variable': ['/fonts/inter-variable.ttf'] }
    )
    await import('@/app/editor/fonts')

    await expect(fontManager.loadLocalFont('Inter Variable', 'Regular')).resolves.toBeNull()
    expect(fontManager.unavailableReason('Inter Variable', 'Regular')).toBe('unsupported-format')
    expect(fontManager.unavailableReason('Inter Variable', 'Bold')).toBeNull()
  })

  test('reads a file again after a read of it failed, rather than keeping it without faces', async () => {
    const disk: Disk = { '/fonts/cjk.otf': await fixture(FONT_FIXTURES.cjk) }
    let failures = 1
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'font_files') return files(disk)
      expect(cmd).toBe('read_font_file')
      if (failures-- > 0) throw new Error('The file is not a font file the system lists')
      const { path, ranges } = args as { path: string; ranges: [number, number][] }
      const [[position, length]] = ranges
      return disk[path].slice(position, position + length).buffer
    })
    const { forgetSystemFaces, listSystemFonts } = await import('@/app/editor/fonts/system')
    forgetSystemFaces()

    await expect(listSystemFonts()).resolves.toEqual([])
    const listed = await listSystemFonts()
    expect(listed.map((family) => family.family)).toEqual(['Noto Sans CJK SC'])
  })

  test('falls back to font manager loading when the system font command fails', async () => {
    await mockTauriIPC((cmd) => {
      expect(cmd).toBe('family_font_files')
      throw new Error('missing system font')
    })
    const fallback = new Uint8Array([9, 8, 7]).buffer
    const loadFontSpy = vi.spyOn(fontManager, 'loadFont').mockResolvedValue(fallback)

    const { loadFont } = await import('@/app/editor/fonts')

    await expect(loadFont('Missing Family', 'Regular')).resolves.toBe(fallback)
    expect(loadFontSpy).toHaveBeenCalledWith('Missing Family', 'Regular', '', undefined)
  })
})
