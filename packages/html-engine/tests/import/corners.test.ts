import { describe, expect, it } from 'bun:test'

import { htmlToDesignDocument, htmlToSceneGraph } from '@open-pencil/dom-css'

import { engineRuntime } from '../helpers/engine'

const smoothedCard =
  '<div style="width:200px;height:120px;background:#eee;border-radius:47.12px;corner-shape:superellipse(1.29)"></div>'

describe('corner-shape through the HTML engine', () => {
  it('reports each corner’s shape', async () => {
    const document = await htmlToDesignDocument(smoothedCard, { runtime: engineRuntime() })
    const card = document.children[0]
    if (card?.type !== 'element') throw new Error('Expected an element')
    expect(card.computedStyle?.['corner-top-left-shape']).toBe('superellipse(1.29)')
    expect(card.computedStyle?.['corner-bottom-right-shape']).toBe('superellipse(1.29)')
  })

  it('reads a superellipse corner as Figma’s smoothed corner', async () => {
    const graph = await htmlToSceneGraph(smoothedCard, { runtime: engineRuntime() })
    const page = graph.getPages()[0]
    const card = page ? graph.getChildren(page.id)[0] : undefined
    expect(card?.cornerSmoothing).toBe(0.6)
    expect(card?.cornerRadius).toBeCloseTo(40, 1)
  })
})
