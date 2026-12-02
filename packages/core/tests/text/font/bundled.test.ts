import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { corePackagePath } from '#core-tests/helpers/paths'

import { faceStyleKey, parseFontStyle } from '@open-pencil/scene-graph/font-style'

import { BundledFonts } from '#core/text/font/bundled'
import { fontFaceName, fontPostScriptName, namedInstances } from '#core/text/font/variation'

function asset(name: string): ArrayBuffer {
  return Uint8Array.from(readFileSync(corePackagePath('assets', name))).buffer
}

const bundled = new BundledFonts()

test("names each bundled Inter instance by the PostScript name Inter's own files give it", () => {
  for (const file of ['InterVariable.ttf', 'InterVariable-Italic.ttf']) {
    const instances = namedInstances(asset(file))
    expect(instances).toHaveLength(9)
    for (const instance of instances) {
      expect(bundled.postScriptFace(instance.postscriptName)).toEqual({
        family: 'Inter',
        style: instance.name
      })
      // Text in that style draws from this file, under the key drawing asks for.
      const { weight, italic } = parseFontStyle(instance.name)
      const key = faceStyleKey({ fontWeight: weight, italic, fontStyle: instance.name })
      expect(bundled.file('Inter', key)).toBe(`/${file}`)
    }
  }
})

test('names the bundled Arabic face by the PostScript name its file gives it', () => {
  const data = asset('NotoNaskhArabic-Regular.ttf')
  expect(fontPostScriptName(data)).toBe('NotoNaskhArabic-Regular')
  expect(bundled.postScriptFace('NotoNaskhArabic-Regular')).toEqual(fontFaceName(data))
})
