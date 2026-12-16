import { describe, expect, test } from 'bun:test'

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

  test('a skew neither turns nor mirrors the layer, nor moves it', async () => {
    const { graph } = await readHTMLDocument(
      '<div style="width:100px;height:50px;transform:skewY(30deg)"></div>'
    )
    const box = graph.getChildren(graph.getPages()[0].id)[0]

    expect(box).toMatchObject({ rotation: 0, flipX: false, x: 8, y: 8, width: 100 })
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
