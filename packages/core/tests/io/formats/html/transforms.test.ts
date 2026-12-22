import { describe, expect, test } from 'bun:test'

import { getNodeWorldBounds } from '@open-pencil/scene-graph/coordinate'

import { readHTMLDocument } from '#core/io/formats/html/import'

describe('CSS transforms in imported HTML', () => {
  test('a transform turns and moves the layer as it does the element', async () => {
    const { graph } = await readHTMLDocument(
      `<div style="display:flex;gap:10px">
        <div style="width:100px;height:50px;transform:rotate(30deg)"></div>
        <div style="width:100px;height:50px;transform:rotate(90deg);transform-origin:left top"></div>
        <div style="width:20px;height:20px;scale:-1 1"></div>
      </div>`
    )
    const row = graph.getChildren(graph.getPages()[0].id)[0]
    const [centered, cornered, mirrored] = graph.getChildren(row.id)

    // A turn about the center leaves the box, and the row's auto layout, where they were.
    expect(centered.rotation).toBeCloseTo(30)
    expect(centered).toMatchObject({ x: 0, y: 0 })
    // A turn about a corner moves the box; the row keeps its siblings where CSS left them.
    expect(cornered.rotation).toBeCloseTo(90)
    expect(cornered).toMatchObject({ x: 35, y: 25 })
    expect(row.layoutMode).toBe('NONE')
    expect(mirrored).toMatchObject({ x: 220, flipX: true, rotation: 0 })
  })

  test('a skewed element keeps its corners where the page draws them', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="width:100px;height:50px;transform:skewX(30deg)"></div>
      <div style="width:100px;height:50px;transform:skewY(30deg)"></div>`
    )
    const [across, down] = graph.getChildren(graph.getPages()[0].id)
    const rise = 50 * Math.tan(Math.PI / 6)

    expect(across).toMatchObject({ rotation: 0, flipX: false })
    expect(across.skew).toBeCloseTo(30, 3)
    const leaning = getNodeWorldBounds(across)
    expect(leaning.x).toBeCloseTo(-rise / 2, 4)
    expect(leaning.width).toBeCloseTo(100 + rise, 4)
    expect(leaning.height).toBeCloseTo(50, 4)

    // A vertical skew turns the x axis and leans the y axis back upright.
    expect(down.flipX).toBe(false)
    expect(down.rotation).toBeCloseTo(30, 3)
    expect(down.skew).toBeCloseTo(30, 3)
    const sloping = getNodeWorldBounds(down)
    expect(sloping.y).toBeCloseTo(50 - rise, 4)
    expect(sloping.width).toBeCloseTo(100, 4)
    expect(sloping.height).toBeCloseTo(50 + 2 * rise, 4)
  })

  test('a skew at the steepest a layer can lean is kept', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="width:100px;height:50px;transform:skewX(89deg)"></div>`
    )
    const [steep] = graph.getChildren(graph.getPages()[0].id)
    expect(steep.skew).toBeCloseTo(89, 3)
    expect(getNodeWorldBounds(steep).height).toBeCloseTo(50, 2)
  })

  test('a skew past what a layer can draw leaves the element its size', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="width:100px;height:50px;transform:skewX(89.5deg)"></div>`
    )
    expect(graph.getChildren(graph.getPages()[0].id)[0]).toMatchObject({
      width: 100,
      height: 50,
      skew: 0
    })
  })

  test('a scale sizes the layer from the origin it scales about', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0; font: 16px Inter }</style>
      <div style="width:200px;height:20px;background:#f00;transform:scaleX(0.5);transform-origin:left"></div>
      <div style="width:100px;height:40px;padding:10px;font-size:20px;transform:scale(2)">Big</div>`
    )
    const [bar, card] = graph.getChildren(graph.getPages()[0].id)
    const [label] = card ? graph.getChildren(card.id) : []

    // An empty box stretches; one that holds text scales with it, as the Scale tool does.
    expect(bar).toMatchObject({ x: 0, y: 0, width: 100, height: 20 })
    expect(card).toMatchObject({ x: -60, width: 240, height: 120 })
    expect(card?.y).toBeCloseTo(20 - 30)
    expect(label?.fontSize).toBe(40)
  })

  test('a parent’s scale scales how far its child’s transform moves it', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="width: 100px; height: 100px; transform: scale(2); transform-origin: 0 0">
        <div class="child" style="width: 20px; height: 20px; background: #f00; transform: translateX(10px)"></div>
      </div>`
    )
    const [parent] = graph.getChildren(graph.getPages()[0].id)
    const [child] = graph.getChildren(parent.id)

    expect(child).toMatchObject({ x: 20, width: 40, height: 40 })
  })
})
