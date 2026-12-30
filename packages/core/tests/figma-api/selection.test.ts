import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

describe('selection', () => {
  test('selection get/set', () => {
    const api = createAPI()
    const frame = api.createFrame()
    api.currentPage.selection = [frame]
    expect(api.currentPage.selection.length).toBe(1)
    expect(api.currentPage.selection[0].id).toBe(frame.id)
  })

  test('selection empty by default', () => {
    const api = createAPI()
    expect(api.currentPage.selection).toEqual([])
  })

  test('each page keeps its own, of its own layers, without removed ones', () => {
    const api = createAPI()
    const frame = api.createFrame()
    const page = api.createPage()
    const other = api.createFrame()
    page.appendChild(other)
    page.selection = [other]
    expect([page.selection.length, api.currentPage.selection.length]).toEqual([1, 0])
    expect(() => {
      page.selection = [frame]
    }).toThrow('in set_selection: The selection of a page can only include nodes in that page')
    other.remove()
    expect(page.selection).toEqual([])
  })
})
