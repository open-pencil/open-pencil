import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import {
  comparePNGs,
  createCanvasKitRasterCodec,
  headlessRenderNodes
} from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

import { NOTO_COLOR_EMOJI_FAMILY } from '#core/text/emoji'
import { fontManager } from '#core/text/font/manager'
import { prepareGraphFonts } from '#core/text/prepare'

// The picture committed beside the fonts. Rewrite it with UPDATE_EMOJI_SNAPSHOT=1, look at it, and
// rerun without the variable.
const SNAPSHOT = repoPath('tests/fixtures/emoji/noto-trophy.png')
const TROPHY_FONT = repoPath('tests/fixtures/fonts/NotoColorEmoji-Trophy.woff2')
const SIZE = 64

const isNoto = (family: string) => family === NOTO_COLOR_EMOJI_FAMILY

let remote: ReturnType<typeof spyOn> | undefined

/** No web font answers, as on a machine without network access. */
beforeEach(async () => {
  const inter = await fontManager.fetchBundledFont('/InterVariable.ttf')
  await fontManager.markLoaded('Inter', 'Regular', expectDefined(inter, 'bundled Inter'))
  remote = spyOn(fontManager, 'loadRemoteFont').mockResolvedValue(null)
})

afterEach(() => {
  remote?.mockRestore()
  fontManager.setHostFontLoader(null)
})

test('an installed Noto Color Emoji draws emoji where no platform draws them', async () => {
  fontManager.setHostFontLoader((family) =>
    isNoto(family) ? Bun.file(TROPHY_FONT).arrayBuffer() : Promise.resolve(null)
  )
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const text = graph.createNode('TEXT', page.id, {
    text: '🏆',
    fontFamily: 'Inter',
    fontSize: SIZE,
    width: SIZE * 1.25,
    height: SIZE * 1.25
  })
  await prepareGraphFonts(graph, [text.id])

  const drawn = expectDefined(await headlessRenderNodes(graph, page.id, [text.id]), 'export')
  if (process.env.UPDATE_EMOJI_SNAPSHOT) await Bun.write(SNAPSHOT, drawn)

  const codec = createCanvasKitRasterCodec(await getCanvasKit())
  const comparison = comparePNGs(codec, await Bun.file(SNAPSHOT).bytes(), drawn)
  expect(comparison).toMatchObject({ changedPixels: 0 })
})
