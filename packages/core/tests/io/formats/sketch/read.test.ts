import { describe, expect, test } from 'bun:test'

import { gzipSync, strToU8 } from 'fflate'

import { IORegistry, sketchFormat } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'
import {
  font,
  fontReference,
  frame,
  rectangle,
  sketchArchive,
  smartLayout,
  symbolInstance,
  symbolMaster,
  text
} from '@open-pencil/test-support/sketch/archive'

import { readSketchClipboardLayers } from '#core/io/formats/sketch/read'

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

  test('sets text in a font it does not embed by the face its PostScript name names', async () => {
    const { graph } = await io.readDocument({
      name: 'Design.sketch',
      data: sketchArchive([text('Hello', font('InterVariable-SemiBold', 16), { name: 'Hello' })])
    })
    const hello = expectDefined([...graph.getAllNodes()].find((node) => node.type === 'TEXT'))
    expect(hello).toMatchObject({ fontFamily: 'Inter', fontStyle: 'SemiBold', fontWeight: 600 })
  })

  test('grows an instance with the text it overrides, as Smart Layout does', async () => {
    // Pinned left, right and top with a fixed height: the background spans the button.
    const span = 63 - 4 - 1 - 32 - 16
    const button = symbolMaster(
      'button',
      [
        rectangle({ name: 'Background', frame: frame(0, 0, 140, 40), resizingConstraint: span }),
        text('Buy', font('Inter-SemiBold', 16), {
          name: 'Label',
          do_objectID: 'label',
          frame: frame(20, 8, 100, 24)
        })
      ],
      { frame: frame(0, 0, 140, 40), groupLayout: smartLayout(0) }
    )
    const { graph } = await io.readDocument({
      name: 'Buttons.sketch',
      data: sketchArchive([
        button,
        symbolInstance(
          'button',
          { label_stringValue: 'Buy everything in the shop today' },
          { frame: frame(0, 60, 140, 40) }
        )
      ])
    })
    const instance = expectDefined(
      [...graph.getAllNodes()].find((node) => node.type === 'INSTANCE')
    )
    const [background, label] = graph.getChildren(instance.id)
    expect(label.width).toBeGreaterThan(100)
    expect(instance.width).toBeCloseTo(label.width + 40)
    expect(background.width).toBeCloseTo(instance.width)
  })

  test('measures a label a symbol overrides in every instance of that symbol', async () => {
    const button = symbolMaster(
      'button',
      [
        text('Buy', font('Inter-SemiBold', 16), {
          name: 'Label',
          do_objectID: 'label',
          frame: frame(20, 8, 100, 24)
        })
      ],
      { frame: frame(0, 0, 140, 40), groupLayout: smartLayout(0) }
    )
    const row = symbolMaster(
      'row',
      [
        symbolInstance(
          'button',
          { label_stringValue: 'Buy everything in the shop today' },
          { name: 'Button', do_objectID: 'button', frame: frame(0, 0, 140, 40) }
        )
      ],
      { frame: frame(0, 100, 300, 40) }
    )
    const { graph } = await io.readDocument({
      name: 'Rows.sketch',
      data: sketchArchive([
        button,
        row,
        symbolInstance('row', {}, { frame: frame(0, 200, 300, 40) })
      ])
    })
    const labels = [...graph.getAllNodes()].filter(
      (node) => node.type === 'TEXT' && node.text.startsWith('Buy everything')
    )
    expect(labels).toHaveLength(2)
    const [inRow, inInstance] = labels.map((label) => label.width)
    expect(inRow).toBeGreaterThan(100)
    expect(inInstance).toBeCloseTo(inRow)
  })

  test('names what is wrong with a file it cannot read', async () => {
    await expect(
      io.readDocument({ name: 'Old.sketch', data: strToU8('SQLite format 3') })
    ).rejects.toThrow('This is not a .sketch file from Sketch 43 or later')
  })
})

describe('readSketchClipboardLayers', () => {
  test('sets pasted text in the face its PostScript name names, as the clipboard names no family', async () => {
    const payload = {
      modelVersion: 182,
      layers: [text('Hello', font('InterVariableItalic-Bold', 16))]
    }
    const graph = await readSketchClipboardLayers(gzipSync(strToU8(JSON.stringify(payload))))
    const hello = expectDefined([...graph.getAllNodes()].find((node) => node.type === 'TEXT'))
    expect(hello).toMatchObject({
      fontFamily: 'Inter',
      fontStyle: 'Bold Italic',
      fontWeight: 700,
      italic: true
    })
  })
})
