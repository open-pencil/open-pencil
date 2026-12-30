import { expect, test } from 'bun:test'
import { join } from 'node:path'

import type { CanvasKit, TypefaceFontProvider } from '@open-pencil/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { EMOJI_IMAGE_SIZE, rasterizeNotoEmoji } from '#core/canvas/text/emoji/raster'
import { getCanvasKit } from '#core/canvaskit'
import { NOTO_COLOR_EMOJI_FAMILY } from '#core/text/emoji'
import { fontManager } from '#core/text/font/manager'

import { attachFontProvider, expectRgbaPixels } from '../helpers'

/** The pixels of the image a character is drawn from in the emoji family. */
function drawn(ck: CanvasKit, provider: TypefaceFontProvider, character: string): Uint8Array {
  const image = expectDefined(rasterizeNotoEmoji(ck, provider, character), 'emoji image')
  try {
    return expectRgbaPixels(
      image.readPixels(0, 0, {
        width: EMOJI_IMAGE_SIZE,
        height: EMOJI_IMAGE_SIZE,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
    )
  } finally {
    image.delete()
  }
}

test('emoji are drawn from the emoji font file loaded last', async () => {
  const ck = await getCanvasKit()
  const provider = attachFontProvider(ck)
  // Any two files show it, if only the later one has the character.
  const character = '中'
  const lacking = expectDefined(await fontManager.fetchBundledFont('/InterVariable.ttf'), 'Inter')
  await fontManager.markLoaded(NOTO_COLOR_EMOJI_FAMILY, 'Regular', lacking)
  const before = drawn(ck, provider, character)

  const later = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansCJK-Test.otf')).arrayBuffer()
  await fontManager.markLoaded(NOTO_COLOR_EMOJI_FAMILY, 'Regular', later)

  expect(Buffer.compare(drawn(ck, provider, character), before)).not.toBe(0)
})
