import { describe, expect, test } from 'bun:test'

import { strToU8 } from 'fflate'

import { IORegistry, sketchFormat } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'
import {
  font,
  fontReference,
  frame,
  sketchArchive,
  text
} from '@open-pencil/test-support/sketch/archive'

const io = new IORegistry([sketchFormat])

/** A `.sketch` file whose one text layer names a font the file embeds. */
async function sketchFile() {
  const inter = new Uint8Array(
    await Bun.file(repoPath('packages/core/assets/Inter-SemiBold.ttf')).arrayBuffer()
  )
  return sketchArchive(
    [text('Hello', font('Inter-SemiBold', 16), { name: 'Hello', frame: frame(0, 0, 100, 20) })],
    {
      version: 182,
      appVersion: '2025.3',
      fontReferences: [
        fontReference('Inter Embedded', ['Inter-SemiBold'], {
          fontData: { _class: 'MSJSONFileReference', _ref_class: 'MSFontData', _ref: 'fonts/inter' }
        })
      ],
      files: { 'fonts/inter': inter }
    }
  )
}

describe('sketchFormat', () => {
  test('reads files named .sketch', () => {
    expect(io.findReader('Design.sketch')?.id).toBe('sketch')
  })

  test('sets text in an embedded font by the family and style its file names itself with', async () => {
    const { graph, sourceFormat } = await io.readDocument({
      name: 'Design.sketch',
      data: await sketchFile()
    })
    expect(sourceFormat).toBe('sketch')
    const text = expectDefined([...graph.getAllNodes()].find((node) => node.type === 'TEXT'))
    expect(text).toMatchObject({ fontFamily: 'Inter', fontStyle: 'SemiBold', fontWeight: 600 })
  })

  test('names what is wrong with a file it cannot read', async () => {
    await expect(
      io.readDocument({ name: 'Old.sketch', data: strToU8('SQLite format 3') })
    ).rejects.toThrow('This is not a .sketch file from Sketch 43 or later')
  })
})
