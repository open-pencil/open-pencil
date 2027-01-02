import { expect, test } from 'bun:test'
import { join } from 'node:path'

import { fakeGoogleFonts, withGoogleFonts } from '#core-tests/helpers/google-fonts'

import type { CanvasKit, TypefaceFontProvider } from '@open-pencil/canvaskit'
import { FontManager, facesFromStyles } from '@open-pencil/core/text'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { getCanvasKit } from '#core/canvaskit'

/** A font manager that asks no web provider, so a family's faces come from its catalog. */
function offlineManager() {
  const manager = new FontManager()
  manager.setOnlineFontProviders({})
  return manager
}

/** Records what it registers, so a second registration of a face's bytes shows up. */
function countingProvider() {
  const registrations = new Map<string, number>()
  const provider = {
    registerFont(_data: ArrayBuffer, family: string) {
      registrations.set(family, (registrations.get(family) ?? 0) + 1)
    }
  } as TypefaceFontProvider
  return { provider, registrations }
}

test('the canvases of one CanvasKit share a provider, so each face is copied into it once', async () => {
  const manager = offlineManager()
  const made: Array<{ registrations: Map<string, number>; deleted: boolean }> = []
  const make = () => {
    const { provider, registrations } = countingProvider()
    const entry = { registrations, deleted: false }
    made.push(entry)
    return Object.assign(provider, {
      delete() {
        entry.deleted = true
      }
    })
  }
  const canvasKit = Object.assign({} as CanvasKit, { TypefaceFontProvider: { Make: make } })
  const scene = manager.acquireProvider(canvasKit)
  const overlays = manager.acquireProvider(canvasKit)
  await manager.markLoaded('Shared Face', 'Regular', new Uint8Array(16).fill(7).buffer)

  expect(overlays).toBe(scene)
  expect(made).toHaveLength(1)
  expect(made[0].registrations.get('Shared Face')).toBe(1)
  manager.releaseProvider(scene)
  expect(made[0].deleted).toBe(false)
  manager.releaseProvider(overlays)
  expect(made[0].deleted).toBe(true)
  expect(manager.providerFor(canvasKit)).toBeNull()
})

test('a face lookup that outlives a new catalog does not overwrite what the catalog says', async () => {
  const manager = offlineManager()
  const before = manager.familyFaces('Oswald')
  manager.setHostFontCatalog([{ family: 'Oswald', faces: facesFromStyles(['Regular', 'Bold']) }])
  expect(await before).toBeNull()
  expect(manager.loadedFamilyFaces('Oswald')).toBeUndefined()
  expect(await manager.familyFaces('Oswald')).toEqual([
    { weight: 400, italic: false, style: 'Regular' },
    { weight: 700, italic: false, style: 'Bold' }
  ])
})

test('names faces as each source does: installed fonts by their own names, the rest as Google does', async () => {
  const manager = offlineManager()
  // The desktop catalog reads each face's name and weight from its font file.
  const avenir = [
    { style: 'Book', weight: 350, italic: false },
    { style: 'Roman', weight: 400, italic: false },
    { style: 'Oblique', weight: 400, italic: true }
  ]
  manager.setHostFontCatalog([{ family: 'Avenir', faces: avenir }])
  expect(await manager.familyFaces('Avenir')).toEqual(avenir)
  // Bundled Inter names its instances as Google Fonts does.
  expect(await manager.familyFaces('Inter')).toContainEqual({
    weight: 400,
    italic: true,
    style: 'Italic'
  })
})

test('a new catalog tells listeners to ask for their families again', () => {
  const manager = offlineManager()
  let resets = 0
  const stop = manager.onFamilyFacesReset(() => resets++)
  manager.setHostFontCatalog([{ family: 'Oswald', faces: facesFromStyles(['Regular']) }])
  stop()
  manager.setHostFontCatalog([])
  expect(resets).toBe(1)
})

test('finds a face by PostScript name among installed fonts first, then bundled ones', async () => {
  const manager = offlineManager()
  expect(await manager.faceForPostScriptName('InterVariable-SemiBold')).toEqual({
    family: 'Inter',
    style: 'SemiBold',
    weight: 600,
    italic: false
  })
  expect(await manager.faceForPostScriptName('Helvetica-Light')).toBeNull()

  const installed = { family: 'Inter Variable', style: 'SemiBold', weight: 600, italic: false }
  manager.setHostPostScriptLookup(async (name) =>
    name === 'InterVariable-SemiBold' ? installed : null
  )
  expect(await manager.faceForPostScriptName('InterVariable-SemiBold')).toEqual(installed)
  // A host whose listing fails leaves the bundled faces to answer.
  manager.setHostPostScriptLookup(() => Promise.reject(new Error('listing failed')))
  expect(await manager.faceForPostScriptName('InterVariableItalic-Bold')).toEqual({
    family: 'Inter',
    style: 'Bold Italic',
    weight: 700,
    italic: true
  })
})

test('repeated and concurrent fallback preparation reuses host font bytes', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Windows')
  const reads = new Map<string, number>()
  manager.setHostFontLoader(async (family, style) => {
    const key = `${family}|${style}`
    reads.set(key, (reads.get(key) ?? 0) + 1)
    return new ArrayBuffer(16)
  })
  const prepare = () => manager.ensureFallbackPack(['cjk-sc'], '', new AbortController().signal)
  await Promise.all([prepare(), prepare(), prepare()])
  const first = manager.loadedData('Microsoft YaHei', 'Regular')
  for (let i = 0; i < 10; i++) await prepare()
  expect(first).not.toBeNull()
  expect(manager.loadedData('Microsoft YaHei', 'Regular')).toBe(first)
  expect(reads.get('Microsoft YaHei|Regular')).toBe(1)
  expect([...reads.values()].every((count) => count === 1)).toBe(true)
})

test('an unavailable host font can be retried and replacing its loader invalidates cached bytes', async () => {
  const manager = offlineManager()
  let reads = 0
  const data = new ArrayBuffer(16)
  manager.setHostFontLoader(async () => (++reads === 1 ? null : data))
  await expect(manager.loadFont('Host Retry', 'Regular')).resolves.toBeNull()
  await expect(manager.loadFont('Host Retry', 'Regular')).resolves.toBe(data)
  manager.setFallbackUserAgent('Windows')
  await manager.ensureFallbackPack(['cjk-sc'], '', new AbortController().signal)
  // Other bytes than the first loader's, which would otherwise be kept as the same file.
  const next = new Uint8Array(16).fill(1).buffer
  manager.setHostFontLoader(async () => next)
  await manager.ensureFallbackPack(['cjk-sc'], '', new AbortController().signal)
  expect(manager.loadedData('Microsoft YaHei', 'Regular')).toBe(next)
})

test('cancelled fallback preparation does not register a late host font', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Windows')
  const data = Promise.withResolvers<ArrayBuffer | null>()
  manager.setHostFontLoader(() => data.promise)
  const controller = new AbortController()
  const pending = manager.ensureFallbackPack(['cjk-sc'], '', controller.signal)
  controller.abort()
  data.resolve(new ArrayBuffer(16))
  await expect(pending).rejects.toHaveProperty('name', 'AbortError')
  expect(manager.loadedData('Microsoft YaHei', 'Regular')).toBeNull()
})

test('macOS fallback preparation after a document edit reads and registers each face once', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  const { provider, registrations } = countingProvider()
  manager.attachProvider({} as CanvasKit, provider)
  const reads = new Map<string, number>()
  manager.setHostFontLoader(async (family, style) => {
    const key = `${family}|${style}`
    reads.set(key, (reads.get(key) ?? 0) + 1)
    return new ArrayBuffer(16)
  })

  // What the editor runs after every AI or MCP edit, with the characters its text needs.
  for (let i = 0; i < 5; i++) await manager.ensureFallbackPack(['cjk-tc'], '設計規範')

  expect(reads.size).toBeGreaterThan(0)
  expect([...reads.values()].every((count) => count === 1)).toBe(true)
  expect(registrations.size).toBe(reads.size)
  expect([...registrations.values()].every((count) => count === 1)).toBe(true)
})

test('loads the next fallback family only for the characters CanvasKit finds no glyph for', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  const provider = manager.acquireProvider(await getCanvasKit())
  const latin = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const chinese = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  const reads: string[] = []
  // macOS lists PingFang SC, Heiti SC, PingFang TC, Hiragino Sans for Simplified Chinese.
  manager.setHostFontLoader(async (family) => {
    reads.push(family)
    return family === 'PingFang SC' ? latin : chinese
  })

  try {
    await manager.ensureFallbackPack(['cjk-sc'], '设计')
    expect(reads).toEqual(['PingFang SC', 'Heiti SC'])
    expect(manager.getCJKFallbackFamilies()).toEqual(['PingFang SC', 'Heiti SC'])
  } finally {
    manager.releaseProvider(provider)
  }
})

test('a Traditional Chinese fallback covers the Han characters it shares with the others', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  const provider = manager.acquireProvider(await getCanvasKit())
  const latin = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const chinese = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  const reads: string[] = []
  // macOS lists PingFang TC, Heiti TC, PingFang SC, Hiragino Sans for Traditional Chinese.
  manager.setHostFontLoader(async (family) => {
    reads.push(family)
    return family === 'PingFang TC' ? latin : chinese
  })

  try {
    // 中 is written alike in both; 語 is Traditional only.
    await manager.ensureFallbackPack(['cjk-tc'], '中')
    expect(reads).toEqual(['PingFang TC', 'Heiti TC'])
  } finally {
    manager.releaseProvider(provider)
  }
})

test('loads every listed fallback family when no canvas can tell what they cover', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  const chinese = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  const reads: string[] = []
  manager.setHostFontLoader(async (family) => {
    reads.push(family)
    return chinese
  })

  // As an export before any canvas or shaper holds a provider.
  await manager.ensureFallbackPack(['cjk-sc'], '设计')

  expect(reads).toEqual(['PingFang SC', 'Heiti SC', 'PingFang TC', 'Hiragino Sans'])
})

test('a fallback leaves another language its letters, which that language loads for', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  const provider = manager.acquireProvider(await getCanvasKit())
  const chinese = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  const reads: string[] = []
  manager.setHostFontLoader(async (family) => {
    reads.push(family)
    return chinese
  })

  try {
    // The Simplified Chinese face has no Hangul; the Korean fallback loads a face that has.
    await manager.ensureFallbackPack(['cjk-sc'], '设计한국')
    expect(reads).toEqual(['PingFang SC'])
  } finally {
    manager.releaseProvider(provider)
  }
})

test('leaves installed faces to the page, which draws them by name', async () => {
  const manager = offlineManager()
  const registered: string[] = []
  manager.registerFontInBrowser = (family, style) => {
    registered.push(`${family} ${style}`)
  }
  const installed = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  manager.setHostFontLoader(async (family) => (family === 'Installed Sans' ? installed : null))

  await manager.loadFont('Installed Sans', 'Regular')
  await manager.loadFont('Inter', 'Regular')

  expect(manager.isStyleLoaded('Installed Sans', 'Regular')).toBe(true)
  // A page face under an installed family's name would stand in for all of its faces.
  expect(registered).toEqual(['Inter Regular'])

  // A file that replaces the installed one, as a web font does a fallback, keeps that one off it.
  const replacement = await Bun.file(
    join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')
  ).arrayBuffer()
  await manager.markLoaded('Installed Sans', 'Regular', replacement)
  expect(registered).toEqual(['Inter Regular', 'Installed Sans Regular'])
})

test('a host read that outlives its loader never registers the replaced loader data', async () => {
  const manager = offlineManager()
  manager.setFallbackUserAgent('Windows')
  const previous = Promise.withResolvers<ArrayBuffer | null>()
  manager.setHostFontLoader(() => previous.promise)
  const preparing = manager.ensureFallbackPack(['cjk-sc'], '', new AbortController().signal)
  const replacement = new ArrayBuffer(16)
  manager.setHostFontLoader(async () => replacement)
  previous.resolve(new ArrayBuffer(16))
  await preparing

  expect(manager.loadedData('Microsoft YaHei', 'Regular')).toBeNull()

  await manager.ensureFallbackPack(['cjk-sc'], '', new AbortController().signal)
  const drawn = manager
    .getCJKFallbackFamilies()
    .map((family) => manager.loadedData(family, 'Regular'))
  expect(drawn.length).toBeGreaterThan(0)
  expect(drawn.every((data) => data === replacement)).toBe(true)
})

test('draws a weight from the document’s own variable font before an installed one', async () => {
  const manager = offlineManager()
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const installed = new ArrayBuffer(16)
  manager.setHostFontLoader(async () => installed)
  // A page's own font under a name an installed font also has, which may be another design.
  await manager.markLoaded('Fonts Test Own Variable', 'Regular', variable)

  expect(await manager.loadFont('Fonts Test Own Variable', 'SemiBold')).toBe(variable)
})

test('draws every weight its variable font covers from the one file, in the same slant', async () => {
  const manager = offlineManager()
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  await manager.markLoaded('Fonts Test Variable', 'Regular', variable)
  expect(await manager.loadFont('Fonts Test Variable', 'Bold')).toBe(variable)
  expect(manager.isStyleLoaded('Fonts Test Variable', 'Bold')).toBe(true)
  // The file is upright, so it does not stand in for an italic.
  expect(await manager.loadFont('Fonts Test Variable', 'Bold Italic')).toBeNull()
})

test('an installed face of the style comes before a web font loaded for another style', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Installed First'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const installed = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  manager.setHostFontLoader(async (name, style) =>
    name === family && style === 'Regular' ? installed : null
  )
  // Fetched from a web font provider, not brought by the document.
  await manager.markLoaded(family, 'Light', variable, 'google')
  expect(await manager.loadFont(family, 'Regular')).toBe(installed)
  // A weight nothing installs draws from the variable file.
  expect(await manager.loadFont(family, 'Bold')).toBe(variable)
})

test('a variable font shared with another weight still fetches the characters it lacks', async () => {
  const manager = new FontManager()
  const family = 'Fonts Test Shared Coverage'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const google = fakeGoogleFonts([
    {
      family,
      weights: [400, 700],
      axes: [{ tag: 'wght', min: 100, max: 900 }],
      files: [
        { url: 'https://fonts.gstatic.com/s/test/shared.ttf', data: variable, weight: '100 900' }
      ]
    }
  ])
  await withGoogleFonts(
    google,
    async () => {
      await manager.loadFont(family, 'Regular', 'abc')
      await manager.loadFont(family, 'Bold', 'xyz')
    },
    manager
  )
  expect(google.stylesheets.at(-1)?.searchParams.get('text')).toContain('xyz')
})

test('keeps a document’s own file for a face once fetched for other characters', async () => {
  const manager = new FontManager()
  const family = 'Fonts Test Own Coverage'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const own = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  const google = fakeGoogleFonts([
    {
      family,
      weights: [400],
      files: [{ url: 'https://fonts.gstatic.com/s/test/own.ttf', data: variable, weight: '400' }]
    }
  ])
  await withGoogleFonts(
    google,
    async () => {
      await manager.loadFont(family, 'Regular', 'abc')
      // The page brings its own file for the face the provider served.
      await manager.markLoaded(family, 'Regular', own)
      expect(await manager.loadFont(family, 'Regular', 'xyz')).toBe(own)
    },
    manager
  )
})

test('draws the weights an installed font loaded earlier from a document’s variable font', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Taken Over'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const installed = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  manager.setHostFontLoader(async (name) => (name === family ? installed : null))
  expect(await manager.loadFont(family, 'SemiBold')).toBe(installed)

  await manager.markLoaded(family, 'Regular', variable)

  expect(await manager.loadFont(family, 'SemiBold')).toBe(variable)
})

test('a later document’s variable font replaces the weights an earlier one drew, not its own', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Later Document'
  const first = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const second = first.slice(0, first.byteLength)
  new Uint8Array(second)[second.byteLength - 1] ^= 1
  const bold = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', first)
  await manager.markLoaded(family, 'Bold', bold)
  expect(await manager.loadFont(family, 'SemiBold')).toBe(first)

  await manager.markLoaded(family, 'Regular', second)

  // SemiBold was drawn from the first file; Bold is a file the document registered itself.
  expect(await manager.loadFont(family, 'SemiBold')).toBe(second)
  expect(await manager.loadFont(family, 'Bold')).toBe(bold)
})

test('a weight drawn from a face’s variable file draws from the face’s subsets too', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Inferred Shards'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const greek = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', variable)
  expect(await manager.loadFont(family, 'SemiBold')).toBe(variable)

  await manager.addFaceShard(family, 'Regular', greek)

  expect(manager.shardData(family, 'SemiBold')).toEqual([greek])
})

test('keeps the file it has when the same font is read or downloaded again', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Same File'
  const file = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', file)
  await manager.markLoaded(family, 'Regular', file.slice(0))
  expect(manager.loadedData(family, 'Regular')).toBe(file)
  // Nothing replaced the file, so it draws under the family's own name with nothing else.
  expect(manager.renderFamily(family, 'Regular')).toBe(family)
  expect(manager.renderShardFamilies(family, 'Regular')).toEqual([])
})

test('a split face’s file pushed behind its first rule’s stays a subset of the weights drawn from it', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Split Ahead'
  const installed = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  const later = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const first = later.slice(0)
  new Uint8Array(first)[first.byteLength - 1] ^= 1
  // An installed SemiBold, which the page's variable files draw from as they load.
  await manager.markLoaded(family, 'SemiBold', installed, 'local')
  // The file of the page's later rule loads first, and its first rule's after it.
  await manager.markLoaded(family, 'Regular', later)
  await manager.markLoadedAhead(family, 'Regular', first, 1)

  expect(manager.loadedData(family, 'Regular')).toBe(first)
  expect(await manager.loadFont(family, 'Medium')).toBe(first)
  // A weight drawn after it draws the later file's characters too, whichever face it came from.
  expect(manager.shardData(family, 'Medium')).toContain(later)
})

test('keeps a split face’s subsets in its rules’ order, whichever loads first', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Shard Order'
  const own = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const second = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  const third = await Bun.file(join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', own)
  await manager.addFaceShard(family, 'Regular', third, 2)
  await manager.addFaceShard(family, 'Regular', second, 1)
  expect(manager.shardData(family, 'Regular')).toEqual([second, third])
})

test('keeps the subsets a later page loads again in that page’s order', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Shard Order Again'
  const own = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const b = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
  const c = await Bun.file(join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', own)
  await manager.addFaceShard(family, 'Regular', b, 1)
  await manager.addFaceShard(family, 'Regular', c, 2)
  // Another page loads the same files, as copies, with the rules the other way round.
  await manager.addFaceShard(family, 'Regular', b.slice(0), 2)
  await manager.addFaceShard(family, 'Regular', c.slice(0), 1)
  expect(manager.shardData(family, 'Regular')).toEqual([c, b])
})

test('keeps a file an earlier page replaced as a subset once a later page pushes it behind', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Pushed Again'
  const latin = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const arabic = await Bun.file(
    join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')
  ).arrayBuffer()
  // One page loads the Arabic file, and another the Latin one in its place.
  await manager.markLoaded(family, 'Regular', arabic)
  await manager.markLoaded(family, 'Regular', latin)
  // A third splits the face into both, its Arabic file loading first, though its rule is second.
  await manager.markLoaded(family, 'Regular', arabic.slice(0))
  await manager.markLoadedAhead(family, 'Regular', latin.slice(0), 1)
  expect(manager.loadedData(family, 'Regular')?.byteLength).toBe(latin.byteLength)
  expect((await manager.loadFont(family, 'Medium'))?.byteLength).toBe(latin.byteLength)
  expect(manager.shardData(family, 'Medium').map((file) => file.byteLength)).toContain(
    arabic.byteLength
  )
})

test('keeps a file an earlier page replaced as a subset once a later page declares it one', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Declared Again'
  const latin = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const arabic = await Bun.file(
    join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')
  ).arrayBuffer()
  await manager.markLoaded(family, 'Regular', arabic)
  await manager.markLoaded(family, 'Regular', latin)
  // A later page splits the face into both, its Latin file first.
  await manager.markLoaded(family, 'Regular', latin.slice(0))
  await manager.addFaceShard(family, 'Regular', arabic.slice(0), 1)
  await manager.loadFont(family, 'Medium')
  expect(manager.shardData(family, 'Medium').map((file) => file.byteLength)).toContain(
    arabic.byteLength
  )
})

test('gives a pushed-behind file to a weight drawn from an equal copy of the new one', async () => {
  const manager = offlineManager()
  const family = 'Fonts Test Equal Copy'
  const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  const fixed = await Bun.file(join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')).arrayBuffer()
  await manager.markLoaded(family, 'Regular', variable)
  expect(await manager.loadFont(family, 'Medium')).toBe(variable)
  await manager.markLoaded(family, 'Regular', fixed)
  // A page whose first rule is the variable file, loaded after the other.
  await manager.markLoadedAhead(family, 'Regular', variable.slice(0), 1)
  expect(manager.shardData(family, 'Medium').map((file) => file.byteLength)).toContain(
    fixed.byteLength
  )
})

test.each(['cjk', 'arabic'] as const)(
  'looks for a %s fallback again after finding none, such as while offline',
  async (script) => {
    const manager = offlineManager()
    const file = await Bun.file(
      join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')
    ).arrayBuffer()
    let online = false
    manager.setHostFontLoader(async () => (online ? file.slice(0) : null))
    const find = async () => (await manager.ensureFallbackPack([script]))[script] ?? []

    expect(await find()).toEqual([])
    online = true
    const found = await find()
    expect(found).not.toEqual([])
    expect(await find()).toEqual(found)
  }
)
