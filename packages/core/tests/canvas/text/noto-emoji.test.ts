import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { corePackagePath } from '#core-tests/helpers/paths'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import {
  comparePNGs,
  createCanvasKitRasterCodec,
  headlessRenderNodes
} from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { NOTO_COLOR_EMOJI_FAMILY } from '#core/text/emoji'
import { fontManager } from '#core/text/font/manager'
import { prepareGraphFonts } from '#core/text/prepare'

// The committed picture. Rewrite it with UPDATE_EMOJI_SNAPSHOT=1, look at it, and
// rerun without the variable.
const SNAPSHOT = corePackagePath('tests/canvas/text/snapshots/noto-trophy.png')
const TROPHY_FONT = corePackagePath('tests/fixtures/fonts/NotoColorEmoji-Trophy.woff2')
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

async function exportTrophy() {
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

  return expectDefined(await headlessRenderNodes(graph, page.id, [text.id]), 'export')
}

/** Exports a trophy and compares it with the committed picture. */
async function expectTrophy() {
  const drawn = await exportTrophy()
  if (process.env.UPDATE_EMOJI_SNAPSHOT) await Bun.write(SNAPSHOT, drawn)

  const codec = createCanvasKitRasterCodec(await getCanvasKit())
  const comparison = comparePNGs(codec, await Bun.file(SNAPSHOT).bytes(), drawn)
  expect(comparison).toMatchObject({ changedPixels: 0 })
}

test('an installed Noto Color Emoji draws emoji where no platform draws them', async () => {
  fontManager.setHostFontLoader((family) =>
    isNoto(family) ? Bun.file(TROPHY_FONT).arrayBuffer() : Promise.resolve(null)
  )
  await expectTrophy()
})

test('a Noto Color Emoji loaded later draws the emoji an earlier file lacks', async () => {
  const lacking = expectDefined(await fontManager.fetchBundledFont('/InterVariable.ttf'), 'Inter')
  await fontManager.markLoaded(NOTO_COLOR_EMOJI_FAMILY, 'Regular', lacking)
  await exportTrophy()
  const trophy = await Bun.file(TROPHY_FONT).arrayBuffer()
  await fontManager.markLoaded(NOTO_COLOR_EMOJI_FAMILY, 'Regular', trophy)
  await expectTrophy()
})
