import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { corePackagePath } from '#core-tests/helpers/paths'

import { faceStyleKey } from '@open-pencil/scene-graph/font-style'
import { expectDefined } from '@open-pencil/test-support/assert'

import { BundledFonts } from '#core/text/font/bundled'
import { fontFaceName, fontPostScriptName, namedInstances } from '#core/text/font/variation'

function asset(name: string): ArrayBuffer {
  return Uint8Array.from(readFileSync(corePackagePath('assets', name))).buffer
}

const bundled = new BundledFonts()

test("names each bundled Inter instance by the PostScript name Inter's own files give it", () => {
  for (const [file, italic] of [
    ['InterVariable.ttf', false],
    ['InterVariable-Italic.ttf', true]
  ] as const) {
    const instances = namedInstances(asset(file))
    expect(instances).toHaveLength(9)
    for (const instance of instances) {
      const weight = expectDefined(instance.variations.find(({ axis }) => axis === 'wght')?.value)
      expect(bundled.postScriptFace(instance.postscriptName)).toEqual({
        family: 'Inter',
        style: instance.name,
        weight,
        italic
      })
      // Text in that face draws from this file, under the key drawing asks for.
      const key = faceStyleKey({ fontWeight: weight, italic, fontStyle: instance.name })
      expect(bundled.file('Inter', key)).toBe(`/${file}`)
    }
  }
})

test('names the bundled Arabic face by the PostScript name its file gives it', () => {
  const data = asset('NotoNaskhArabic-Regular.ttf')
  expect(fontPostScriptName(data)).toBe('NotoNaskhArabic-Regular')
  expect(bundled.postScriptFace('NotoNaskhArabic-Regular')).toEqual({
    ...expectDefined(fontFaceName(data)),
    weight: 400,
    italic: false
  })
})
