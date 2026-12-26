import { describe, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import {
  isDesignMarkdownFileName,
  isDesignTokenFileName,
  MAX_UNPACKED_BYTES,
  readDesignTokenImport
} from '@/app/editor/tokens/design-tokens'

const resolver = {
  version: '2025-11-01',
  sets: {
    Primitive: { sources: [{ $ref: 'Primitive/Mode 1.tokens.json' }] }
  },
  resolutionOrder: [{ $ref: '#/sets/Primitive' }]
}

const primitiveMode = {
  color: { $type: 'color', brand: { $value: '#2563eb' } },
  $extensions: { 'dev.openpencil': { collection: 'Primitive', mode: 'Mode 1', default: true } }
}

/** A picked file, with the folder path a folder pick records on it. */
function pickedFile(name: string, content: string, relativePath = ''): File {
  const file = new File([content], name, { type: 'application/json' })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
  return file
}

/**
 * `archive` with every entry declaring that it unpacks to `bytes`, which its central directory
 * records at +24 of each header (signature 0x02014b50).
 */
function declaringUnpackedSize(archive: Uint8Array, bytes: number): Uint8Array<ArrayBuffer> {
  const copy = Uint8Array.from(archive)
  const view = new DataView(copy.buffer)
  for (let offset = 0; offset + 4 <= copy.byteLength; offset++) {
    if (view.getUint32(offset, true) === 0x02014b50) view.setUint32(offset + 24, bytes, true)
  }
  return copy
}

describe('readDesignTokenImport', () => {
  test('a folder import skips an incidental invalid zip and still imports the valid tokens', async () => {
    const bundle = await readDesignTokenImport([
      pickedFile('tokens.resolver.json', JSON.stringify(resolver), 'tokens/tokens.resolver.json'),
      pickedFile(
        'Mode 1.tokens.json',
        JSON.stringify(primitiveMode),
        'tokens/Primitive/Mode 1.tokens.json'
      ),
      // An unrelated archive sitting in the picked folder: not a token archive, and
      // unpacking it would throw and abort the whole import.
      pickedFile('junk.zip', 'not a zip', 'tokens/junk.zip')
    ])

    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Primitive'])
    const [primitive] = bundle.collections
    expect(primitive.modes.map((mode) => mode.name)).toEqual(['Mode 1'])
    const [mode] = primitive.modes
    expect(mode.tokens.some((token) => token.value === '#2563eb')).toBe(true)
  })

  test('a picked folder that is hidden still imports, while hidden entries inside it do not', async () => {
    const bundle = await readDesignTokenImport([
      pickedFile('tokens.resolver.json', JSON.stringify(resolver), '.tokens/tokens.resolver.json'),
      pickedFile(
        'Mode 1.tokens.json',
        JSON.stringify(primitiveMode),
        '.tokens/Primitive/Mode 1.tokens.json'
      ),
      pickedFile('stale.tokens.json', '{', '.tokens/.cache/stale.tokens.json')
    ])

    expect(bundle.issues).toEqual([])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Primitive'])
  })

  test('a zip picked on its own still unpacks as a token archive', async () => {
    const archive = zipSync({
      'tokens.resolver.json': strToU8(JSON.stringify(resolver)),
      'Primitive/Mode 1.tokens.json': strToU8(JSON.stringify(primitiveMode))
    })
    const bundle = await readDesignTokenImport([
      new File([archive], 'tokens.zip', { type: 'application/zip' })
    ])

    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Primitive'])
  })

  test('a zip whose token files unpack past the limit together is refused', async () => {
    const mode = strToU8(JSON.stringify(primitiveMode))
    const archive = declaringUnpackedSize(
      zipSync({ 'one.tokens.json': mode, 'two.tokens.json': mode }),
      MAX_UNPACKED_BYTES / 2 + 1
    )
    const refused = await readDesignTokenImport([new File([archive], 'tokens.zip')]).then(
      () => null,
      (error: unknown) => error
    )
    expect(refused).toBeInstanceOf(Error)
  })

  test('Markdown picked on its own reads as a DESIGN.md', async () => {
    const markdown = '---\nname: Heritage\ncolors:\n  primary: "#1A1C1E"\n---\n\n# Heritage\n'
    const bundle = await readDesignTokenImport([pickedFile('DESIGN.md', markdown)])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Heritage'])
  })

  test('a DESIGN.md inside a picked folder is read with the folder’s token files', async () => {
    const bundle = await readDesignTokenImport([
      pickedFile(
        'DESIGN.md',
        '---\nname: Heritage\ncolors:\n  a: "#000000"\n---\n',
        'tokens/DESIGN.md'
      ),
      pickedFile(
        'Mode 1.tokens.json',
        JSON.stringify(primitiveMode),
        'tokens/Primitive/Mode 1.tokens.json'
      )
    ])
    expect(bundle.collections.map((collection) => collection.name).sort()).toEqual([
      'Heritage',
      'Primitive'
    ])
  })

  test('a DESIGN.md in a hidden folder inside the picked one is left out', async () => {
    const bundle = await readDesignTokenImport([
      pickedFile('DESIGN.md', '---\ncolors:\n  a: "#000000"\n---\n', 'tokens/.cache/DESIGN.md')
    ])
    expect(bundle.collections).toEqual([])
  })

  test('Markdown inside a picked folder is left out, as it is likely a README', async () => {
    const bundle = await readDesignTokenImport([
      pickedFile(
        'README.md',
        '---\ncolors:\n  a: "#000000"\n---\n\n# Tokens\n',
        'tokens/README.md'
      ),
      pickedFile(
        'Mode 1.tokens.json',
        JSON.stringify(primitiveMode),
        'tokens/Primitive/Mode 1.tokens.json'
      )
    ])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Primitive'])
  })
})

describe('isDesignMarkdownFileName', () => {
  test('names a DESIGN.md by its file name, as README.md is named', () => {
    expect(isDesignMarkdownFileName('DESIGN.md')).toBe(true)
    expect(isDesignMarkdownFileName('design.md')).toBe(true)
    expect(isDesignMarkdownFileName('README.md')).toBe(false)
    expect(isDesignTokenFileName('DESIGN.md')).toBe(false)
  })
})
