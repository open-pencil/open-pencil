import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { imageHeader, svgDataURL } from '@open-pencil/scene-graph/images'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { readHTMLDocument } from '#core/io/formats/html/import'

describe('pictures in imported HTML', () => {
  test('draws an SVG picture as vector layers at the size the page shows it', async () => {
    const logo =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#0969da"/></svg>'
    const inline = svgDataURL(logo)
    const { graph } = await readHTMLDocument(
      `<img src="logo.svg" style="display:block;width:80px;height:40px"><img src="${inline}" style="display:block;width:40px;height:20px">`,
      { readAsset: async (path) => (path === 'logo.svg' ? new TextEncoder().encode(logo) : null) }
    )
    const [linked, written] = graph.getChildren(graph.getPages()[0].id)
    const vectors = (id: string) =>
      graph
        .flattenTree(id)
        .filter(({ node }) => node.type === 'VECTOR' || node.type === 'RECTANGLE')

    expect(linked).toMatchObject({ width: 80, height: 40 })
    expect(vectors(linked.id).length).toBeGreaterThan(0)
    expect(written).toMatchObject({ width: 40, height: 20 })
    expect(vectors(written.id).length).toBeGreaterThan(0)
  })
  test('a page from the web reads no file from the computer', async () => {
    const png = join(FIXTURES, 'absolute-constraint-figma.png')
    const fileURL = pathToFileURL(png).href
    const { graph } = await readHTMLDocument(
      `<link rel="stylesheet" href="${fileURL}"><img src="${fileURL}">`,
      { baseURL: 'https://site.example.test/' }
    )
    const [image] = graph.getChildren(graph.getPages()[0].id)

    expect(image.fills.some((paint) => paint.type === 'IMAGE')).toBe(false)
  })
  test('a page on disk shows the pictures beside it', async () => {
    const page = pathToFileURL(join(FIXTURES, 'page.html')).href
    const { graph } = await readHTMLDocument('<img src="absolute-constraint-figma.png">', {
      baseURL: page
    })
    const [image] = graph.getChildren(graph.getPages()[0].id)

    expect(image.fills[0]?.type).toBe('IMAGE')
  })
  test('fills an image layer with the picture its page links', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const requested: string[] = []
    const { graph } = await readHTMLDocument(
      '<img src="photo.png"><img src="photo.png"><img src="missing.png">',
      {
        readAsset: async (path) => {
          requested.push(path)
          return path === 'photo.png' ? png : null
        }
      }
    )
    const [first, second, missing] = graph.getChildren(graph.getPages()[0].id)
    const fill = first.fills[0]

    expect(fill?.type).toBe('IMAGE')
    expect(fill?.imageHash && graph.images.get(fill.imageHash)).toEqual(png)
    expect(second.fills[0]?.imageHash).toBe(fill?.imageHash)
    // A picture that cannot be read leaves its layer as the import made it.
    expect(missing.fills.some((paint) => paint.type === 'IMAGE')).toBe(false)
    // Each address is read once, however many images show it.
    expect(requested.filter((path) => path === 'photo.png')).toHaveLength(1)
  })

  test('fills a video with its poster, which a browser shows until it plays', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      '<video poster="logo.png" width="48" height="48" style="display:block;width:48px;height:48px"><source src="logo.mp4" type="video/mp4"></video>',
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const [video] = graph.getChildren(graph.getPages()[0].id)
    const fill = video.fills[0]

    expect(video).toMatchObject({ width: 48, height: 48 })
    expect(fill?.type).toBe('IMAGE')
    expect(fill?.imageHash && graph.images.get(fill.imageHash)).toEqual(png)
  })

  test('fills a box with the pictures its background layers show, where CSS places them', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const natural = imageHeader(png) ?? { width: 1, height: 1 }
    const { graph } = await readHTMLDocument(
      `<div class="cover"></div><div class="tile"></div><div class="icon"></div><div class="hero"></div>
      <style>
        body { margin: 0 }
        div { width: 200px; height: 100px }
        .cover { background: url(photo.png) center / cover, #2563eb }
        .tile { background-image: url(photo.png); background-repeat: repeat }
        .icon { width: 50px; height: 50px; background: url(photo.png) center / 50% auto no-repeat }
        .hero { width: 400px; background: url(photo.png) 100% 50% / auto 100% no-repeat }
      </style>`,
      { readAsset: async (path) => (path === 'photo.png' ? png : null) }
    )
    const [cover, tile, icon, hero] = graph.getChildren(graph.getPages()[0].id)

    // A picture covering its box crops into it over the color; a repeated one tiles it.
    expect(cover.fills.map((fill) => fill.type)).toEqual(['SOLID', 'IMAGE'])
    expect(cover.fills[1]).toMatchObject({ imageScaleMode: 'CROP' })
    expect(cover.fills[1]?.imageHash && graph.images.get(cover.fills[1].imageHash)).toEqual(png)
    expect(tile.fills).toEqual([expect.objectContaining({ type: 'IMAGE', imageScaleMode: 'TILE' })])
    // One covering part of its box is a layer of its own, as large and where CSS draws it.
    const [iconPicture] = graph.getChildren(icon.id)
    const iconHeight = (25 * natural.height) / natural.width
    expect(iconPicture).toMatchObject({ name: 'background image', width: 25, x: 12.5 })
    expect(iconPicture?.height).toBeCloseTo(Math.min(50, iconHeight))
    const [heroPicture] = graph.getChildren(hero.id)
    const heroWidth = (100 * natural.width) / natural.height
    expect(heroPicture?.height).toBeCloseTo(100)
    expect(heroPicture?.x).toBeCloseTo(Math.max(0, 400 - heroWidth))
  })

  test('positions a background picture in its origin box, inside the border by default', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<div class="padding"></div><div class="content"></div>
      <style>
        body { margin: 0 }
        div { box-sizing: border-box; width: 100px; height: 100px; border: 10px solid #000; padding: 10px }
        .padding { background: url(photo.png) 0 0 / 20px 20px no-repeat }
        .content { background: url(photo.png) 0 0 / 20px 20px no-repeat content-box }
      </style>`,
      { readAsset: async (path) => (path === 'photo.png' ? png : null) }
    )
    const [padding, content] = graph.getChildren(graph.getPages()[0].id)

    expect(graph.getChildren(padding.id)[0]).toMatchObject({ x: 10, y: 10, width: 20, height: 20 })
    expect(graph.getChildren(content.id)[0]).toMatchObject({ x: 20, y: 20, width: 20, height: 20 })
  })

  test('draws the background picture of generated content', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<div class="badge"></div>
      <style>
        body { margin: 0 }
        .badge::before { content: ''; display: block; width: 40px; height: 40px; background: url(photo.png) center / cover }
      </style>`,
      { readAsset: async (path) => (path === 'photo.png' ? png : null) }
    )
    const before = graph
      .flattenTree(graph.getPages()[0].id)
      .map(({ node }) => node)
      .find((node) => node.name === '::before')

    expect(before?.fills.map((fill) => fill.type)).toContain('IMAGE')
  })

  test('draws an SVG background as vector layers, keeping only the part of a sprite it shows', async () => {
    // Two pictures side by side in one SVG, each an `<svg>` of its own, as an icon sprite holds
    // them; the box shows the right one.
    const sprite = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">
      <svg id="red" width="20" height="20" viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>
      <svg id="blue" x="20" width="20" height="20" viewBox="0 0 10 10"><rect width="10" height="10" fill="#00f"/></svg>
    </svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 20px; height: 20px; background: url(sprite.svg) -20px 0 no-repeat }</style><i></i>`,
      {
        readAsset: async (path) => (path === 'sprite.svg' ? new TextEncoder().encode(sprite) : null)
      }
    )
    const [box] = graph.getChildren(graph.getPages()[0].id)
    const [picture] = graph.getChildren(box.id)
    // The shapes it draws, not those of the clip each picture's viewport makes.
    const vectors = graph
      .flattenTree(picture.id)
      .flatMap(({ node }) =>
        node.type === 'VECTOR' && !graph.closest(node.id, (around) => around.isMask) ? [node] : []
      )

    expect(picture).toMatchObject({ name: 'background image', clipsContent: true, width: 20 })
    expect(vectors).toHaveLength(1)
    expect(graph.getAbsolutePosition(vectors[0].id)).toEqual({ x: 0, y: 0 })
    expect(vectors[0]).toMatchObject({ width: 20, height: 20 })
    expect(vectors[0].fills[0]?.color).toMatchObject({ r: 0, g: 0, b: 1 })
  })

  test('keeps a sprite’s shape whose stroke reaches into the box, though its path lies outside', async () => {
    const sprite = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
      <path d="M-2 0V20" fill="none" stroke="#000" stroke-width="8"/>
    </svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 20px; height: 20px; background: url(sprite.svg) no-repeat }</style><i></i>`,
      {
        readAsset: async (path) => (path === 'sprite.svg' ? new TextEncoder().encode(sprite) : null)
      }
    )
    const [box] = graph.getChildren(graph.getPages()[0].id)
    const vectors = graph.flattenTree(box.id).filter(({ node }) => node.type === 'VECTOR')

    expect(vectors).toHaveLength(1)
  })

  test('sizes an SVG background by its width and height in absolute units', async () => {
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="0.25in" height="12pt"><rect width="100%" height="100%"/></svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 100px; height: 100px; background: url(p.svg) no-repeat }</style><i></i>`,
      { readAsset: async (path) => (path === 'p.svg' ? new TextEncoder().encode(picture) : null) }
    )
    const [box] = graph.getChildren(graph.getPages()[0].id)
    const [frame] = graph.getChildren(box.id)

    // A quarter inch is 24px; 12pt is 16px.
    expect(frame).toMatchObject({ name: 'background image', width: 24, height: 16 })
  })

  test('keeps the colors of gradient stops in an SVG that has a stylesheet', async () => {
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
      <style>.petal { opacity: 0.65 }</style>
      <linearGradient id="g"><stop offset="0" stop-color="#0a00b2"/><stop offset="1" stop-color="red"/></linearGradient>
      <rect class="petal" width="20" height="20" fill="url(#g)"/>
    </svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 20px; height: 20px; background: url(p.svg) no-repeat }</style><i></i>`,
      { readAsset: async (path) => (path === 'p.svg' ? new TextEncoder().encode(picture) : null) }
    )
    const shape = graph
      .flattenTree(graph.getPages()[0].id)
      .find(({ node }) => node.type === 'VECTOR')?.node

    expect(shape?.fills[0]?.gradientStops?.map((stop) => stop.color)).toEqual([
      { r: 10 / 255, g: 0, b: 178 / 255, a: 1 },
      { r: 1, g: 0, b: 0, a: 1 }
    ])
  })

  test('repeats an SVG background as a pattern of one drawn copy, in step with its position', async () => {
    const dot = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="#f00"/></svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 100px; height: 30px; background: url(dot.svg) 5px 0 }</style><i></i>`,
      { readAsset: async (path) => (path === 'dot.svg' ? new TextEncoder().encode(dot) : null) }
    )
    const [box] = graph.getChildren(graph.getPages()[0].id)
    const [frame] = graph.getChildren(box.id)
    const [pattern] = graph.getChildren(frame.id)
    const [picture] = graph.getChildren(pattern.id)
    const shapes = graph.flattenTree(picture.id).filter(({ node }) => node.type === 'VECTOR')

    // Copies every 10px from x 5, so the one before starts at -5; down from the top.
    expect(frame).toMatchObject({ name: 'background image', width: 100, height: 30 })
    expect(pattern).toMatchObject({ x: -5, y: 0, width: 105, height: 30 })
    expect(pattern.fills[0]).toMatchObject({ type: 'PATTERN', sourceNodeId: picture.id })
    expect(picture).toMatchObject({ type: 'FRAME', width: 10, height: 10 })
    expect(shapes).toHaveLength(1)
  })

  test('repeats a raster background at the size it is given along the axis it names', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 100px; height: 50px; background: url(photo.png) 0 10px / 20px 10px repeat-x }</style><i></i>`,
      { readAsset: async (path) => (path === 'photo.png' ? png : null) }
    )
    const [box] = graph.getChildren(graph.getPages()[0].id)
    const [frame] = graph.getChildren(box.id)
    const [pattern] = graph.getChildren(frame.id)
    const [picture] = graph.getChildren(pattern.id)

    expect(pattern).toMatchObject({ x: 0, y: 10, width: 100, height: 10 })
    expect(picture).toMatchObject({ type: 'RECTANGLE', width: 20, height: 10 })
    expect(picture.fills[0]).toMatchObject({ type: 'IMAGE', imageHash: expect.any(String) })
  })
})
