import type { Page } from '@playwright/test'

import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { compileScript } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { SPACE_SHEET, TILT_SHEET } from '@open-pencil/test-support/figma/tilt-sheets'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

import { expect, test } from '../fixtures'

/** Each sheet with the cells a page cannot draw as Figma does, for what the browser does itself. */
const SHEETS = [
  {
    name: 'tilt',
    script: TILT_SHEET,
    height: 820,
    // A browser smooths an enlarged picture, and a group has no box to cast its shadow from.
    unlike: ['image', 'shadow of a group']
  },
  {
    name: 'space',
    script: SPACE_SHEET,
    height: 1620,
    // A browser blends nothing within a shared space, and blurs past the edges of what is behind.
    unlike: ['blended layers', 'background blur in a space']
  }
]

/** Fewer pixels than this differ along the edges of a cell, which two rasterizers smooth apart. */
const EDGE_PIXELS = 400

type Cell = Rect & { name: string }

/** The cells where the two pictures differ by more than their edges do. */
function differingCells(page: Page, pictures: string[], cells: Cell[]) {
  return page.evaluate(
    async ({ pictures, cells, edgePixels }) => {
      const contexts = await Promise.all(
        pictures.map(async (source) => {
          const image = new Image()
          image.src = source
          await image.decode()
          const canvas = new OffscreenCanvas(image.width, image.height)
          const context = canvas.getContext('2d')
          context?.drawImage(image, 0, 0)
          return context
        })
      )
      return cells
        .filter(({ x, y, width, height }) => {
          const [ours, figma] = contexts.map(
            (context) => context?.getImageData(x, y, width, height).data ?? new Uint8ClampedArray()
          )
          let differing = 0
          for (let at = 0; at < ours.length; at += 4) {
            const differs = [0, 1, 2].some(
              (channel) => Math.abs(ours[at + channel] - figma[at + channel]) > 50
            )
            if (differs) differing++
          }
          return differing > edgePixels
        })
        .map(({ name }) => name)
    },
    { pictures, cells, edgePixels: EDGE_PIXELS }
  )
}

for (const { name, script, height, unlike } of SHEETS) {
  test(`a page draws the ${name} sheet as Figma does`, async ({ page }) => {
    const graph = new SceneGraph()
    const root = (await compileScript(script)(new FigmaAPI(graph))) as FigmaNodeProxy
    const { html } = await renderNodesToHTML(graph, [root.id], { html: 'standalone' })
    await page.setViewportSize({ width: 1000, height: height + 100 })
    await page.setContent(html)
    const drawn = await page.screenshot({ clip: { x: 0, y: 0, width: 900, height }, scale: 'css' })

    const cells = graph.getChildren(root.id).map(({ name, x, y, width, height }) => ({
      name,
      x,
      y,
      width,
      height
    }))
    const pictures = [drawn, readFixtureBytes(`figma-oracles/${name}.png`)].map((png) =>
      imageDataURL(png)
    )
    expect(await differingCells(page, pictures, cells)).toEqual(unlike)
  })
}
