import { describe, expect, test } from 'bun:test'

import {
  libraryFileReference,
  rebaseLibraryFile,
  resolveLibraryFile
} from '@/app/libraries/places/paths'

describe('a library file named from the document that uses it', () => {
  test('is named from the document’s folder, and found from there again', () => {
    const reference = libraryFileReference('/work/app/screens.fig', '/work/design/system.fig')
    expect(reference).toBe('../design/system.fig')
    expect(resolveLibraryFile('/work/app/screens.fig', reference)).toBe('/work/design/system.fig')
  })

  test('keeps an absolute path where no relative one exists, or the document has no folder', () => {
    expect(libraryFileReference('C:/work/screens.fig', 'D:/design/system.fig')).toBe(
      'D:/design/system.fig'
    )
    expect(libraryFileReference(null, 'C:\\design\\system.fig')).toBe('C:/design/system.fig')
    expect(resolveLibraryFile('/elsewhere/doc.fig', 'D:/design/system.fig')).toBe(
      'D:/design/system.fig'
    )
  })

  test('stays relative inside a folder named like a Windows drive', () => {
    const reference = libraryFileReference('/work/screens.fig', '/work/C:/system.fig')
    expect(reference).toBe('./C:/system.fig')
    expect(resolveLibraryFile('/work/screens.fig', reference)).toBe('/work/C:/system.fig')
  })

  test('keeps a backslash a macOS or Linux file name holds', () => {
    const reference = libraryFileReference('/x/doc.fig', '/x/a\\b.fig')
    expect(reference).toBe('a\\b.fig')
    expect(resolveLibraryFile('/x/doc.fig', reference)).toBe('/x/a\\b.fig')
    // A name that also holds a private-use character keeps both.
    const both = libraryFileReference('/x/doc.fig', '/x/a\\b\uE000c.fig')
    expect(both).toBe('a\\b\uE000c.fig')
    expect(resolveLibraryFile('/x/doc.fig', both)).toBe('/x/a\\b\uE000c.fig')
    expect(libraryFileReference('/x/doc.fig', '/x/a\uE000b.fig')).toBe('a\uE000b.fig')
    // A Windows document's backslashes still separate its folders.
    expect(libraryFileReference('C:\\work\\doc.fig', 'C:\\work\\design\\kit.fig')).toBe(
      'design/kit.fig'
    )
  })

  test('cannot be found from a document with no folder when named relatively', () => {
    expect(resolveLibraryFile(null, '../design/system.fig')).toBeNull()
  })

  test('still names the same file once the document is saved elsewhere', () => {
    expect(
      rebaseLibraryFile('../design/system.fig', '/work/app/screens.fig', '/work/screens.fig')
    ).toBe('design/system.fig')
    // A document saved for the first time names a file it picked before by its absolute path.
    expect(rebaseLibraryFile('/work/design/system.fig', null, '/work/app/screens.fig')).toBe(
      '../design/system.fig'
    )
  })

  test('stays on its network share, and absolute between shares or a share and a drive', () => {
    const document = '//server/share/work/app/screens.fig'
    const reference = libraryFileReference(document, '//server/share/work/design/system.fig')
    expect(reference).toBe('../design/system.fig')
    expect(resolveLibraryFile(document, reference)).toBe('//server/share/work/design/system.fig')
    expect(resolveLibraryFile(document, 'kit.fig')).toBe('//server/share/work/app/kit.fig')
    expect(libraryFileReference(document, '//other/share/kit.fig')).toBe('//other/share/kit.fig')
    expect(libraryFileReference('C:/work/screens.fig', '//server/share/kit.fig')).toBe(
      '//server/share/kit.fig'
    )
    expect(libraryFileReference(document, 'C:/work/kit.fig')).toBe('C:/work/kit.fig')
  })
})
