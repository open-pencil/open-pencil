import { describe, expect, test } from 'bun:test'

import { readHTMLDocument } from '#core/io/formats/html/import'

describe('boxes out of the flow inside text', () => {
  test('leave the text one layer that wraps, and become layers of their own', async () => {
    const { graph } = await readHTMLDocument(`<style>
      body { margin: 0 }
      .card { position: relative; width: 160px; padding: 10px; font: 16px/20px sans-serif }
      h3 { margin: 0 }
      .card a::before { content: ""; position: absolute; inset: 0; background: #eee }
    </style>
    <div class="card"><h3><a href="/custom-domains">About custom domains and GitHub Pages</a></h3></div>`)
    const layers = graph.flattenTree(graph.getPages()[0].id).map(({ node }) => node)
    const title = layers.find((layer) => layer.type === 'TEXT')
    const overlay = layers.find((layer) => layer.name === '::before')

    // The title wraps within the card's 160px, as the link's stretched ::before takes no line.
    expect(title?.text).toBe('About custom domains and GitHub Pages')
    expect(title?.width).toBeLessThanOrEqual(160)
    expect(title?.height).toBeGreaterThan(20)
    expect(overlay).toMatchObject({ layoutPositioning: 'ABSOLUTE' })
  })

  test('leave out a generated box whose only border is transparent', async () => {
    const { graph } = await readHTMLDocument(`<style>
      .card { position: relative; width: 160px; height: 40px; background: #fff }
      .card::after { content: ""; position: absolute; inset: 0; border: 1px solid transparent }
    </style>
    <div class="card"></div>`)
    const layers = graph.flattenTree(graph.getPages()[0].id).map(({ node }) => node)
    expect(layers.some((layer) => layer.name === '::after')).toBe(false)
  })
})

describe('text placed or sized by its own element', () => {
  test('is a text layer that takes the place and size, not a box around one', async () => {
    const { graph } = await readHTMLDocument(`<style>
      body { margin: 0 }
      .tip { position: relative; display: flex; width: 120px; height: 28px; font: 14px/20px sans-serif }
      .label { position: absolute; top: 4px; left: 12px; white-space: nowrap }
      .note { width: 96px; font: 14px/20px sans-serif }
      .content { display: flex; flex-direction: column; align-items: flex-start; width: 120px }
      .content span { align-self: stretch; font: 14px/20px sans-serif }
    </style>
    <div class="tip"><span class="label">Add to library</span></div>
    <p class="note">You have not created any projects yet.</p>
    <div class="content"><span>Card content that wraps across its column</span></div>`)
    const layers = graph.flattenTree(graph.getPages()[0].id).map(({ node }) => node)
    const label = layers.find((layer) => layer.type === 'TEXT' && layer.text === 'Add to library')
    const note = layers.find((layer) => layer.type === 'TEXT' && layer.text.startsWith('You'))

    expect(label).toMatchObject({ layoutPositioning: 'ABSOLUTE', x: 12, y: 4 })
    expect(label && graph.getNode(label.parentId ?? '')?.name).toBe('tip')
    // Fixed at its width, the note wraps there as its element did.
    expect(note).toMatchObject({ width: 96, textAutoResize: 'HEIGHT' })
    expect(note && graph.getNode(note.parentId ?? '')?.type).toBe('CANVAS')
    // Stretched across its column, as a box would be, and wrapping there.
    const content = layers.find((layer) => layer.type === 'TEXT' && layer.text.startsWith('Card'))
    expect(content).toMatchObject({ layoutAlignSelf: 'STRETCH', width: 120 })
  })
})
