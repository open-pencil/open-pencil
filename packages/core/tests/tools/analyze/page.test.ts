import { describe, expect, test } from 'bun:test'

import { solidFill } from '#core-tests/helpers/figma-api'
import { getTool, setupToolTest } from '#core-tests/helpers/tools'

import type {
  AnalyzeClustersResult,
  AnalyzeColorsResult,
  AnalyzeSpacingResult
} from '@open-pencil/core/tools'
import type { Effect } from '@open-pencil/scene-graph'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }

function shadow(type: Effect['type']): Effect {
  return {
    type,
    color: BLUE,
    offset: { x: 0, y: 2 },
    radius: 4,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL',
    showShadowBehindNode: false
  }
}

describe('analyze_colors', () => {
  test('counts shadow colors, and names a color by the variable it is bound to', () => {
    const { graph, figma } = setupToolTest()
    const pageId = figma.currentPage.id
    const collection = graph.createCollection('Theme')
    const brand = graph.createVariable('Brand', 'COLOR', collection.id, RED)
    const bound = graph.createNode('RECTANGLE', pageId, {
      fills: [solidFill(RED)],
      effects: [shadow('DROP_SHADOW')]
    })
    graph.bindVariable(bound.id, 'fills/0/color', brand.id)
    // A blur draws no color of its own, so its color is not counted.
    graph.createNode('RECTANGLE', pageId, {
      fills: [solidFill(RED)],
      effects: [{ ...shadow('LAYER_BLUR'), color: { r: 0, g: 1, b: 0, a: 1 } }]
    })

    const result = getTool('analyze_colors').execute(figma, {}) as AnalyzeColorsResult
    expect(result.colors).toEqual([
      { hex: '#FF0000', count: 2, variableName: 'Brand' },
      { hex: '#0000FF', count: 1, variableName: null }
    ])
    expect(result).toMatchObject({ uniqueColors: 2, variableColors: 1 })
  })

  test('reads only the current page', () => {
    const { graph, figma } = setupToolTest()
    const other = graph.addPage('Other')
    graph.createNode('RECTANGLE', other.id, { fills: [solidFill(RED)] })
    const result = getTool('analyze_colors').execute(figma, {}) as AnalyzeColorsResult
    expect(result.colors).toEqual([])
  })
})

describe('analyze_spacing', () => {
  test('counts gaps, wrap gaps, and padding of auto-layout frames only', () => {
    const { graph, figma } = setupToolTest()
    const pageId = figma.currentPage.id
    graph.createNode('FRAME', pageId, {
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 8,
      counterAxisSpacing: 12,
      paddingTop: 16,
      paddingBottom: 16
    })
    // Padding a frame keeps after its auto layout is removed lays nothing out.
    graph.createNode('FRAME', pageId, { layoutMode: 'NONE', itemSpacing: 5, paddingLeft: 7 })
    // A wrap gap left unset follows the item spacing.
    graph.createNode('FRAME', pageId, {
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 12,
      counterAxisSpacing: null
    })
    // A frame that does not wrap has one line, so its wrap gap lays nothing out.
    graph.createNode('FRAME', pageId, {
      layoutMode: 'VERTICAL',
      layoutWrap: 'NO_WRAP',
      itemSpacing: 8,
      counterAxisSpacing: 20
    })

    const result = getTool('analyze_spacing').execute(figma, { grid: 8 }) as AnalyzeSpacingResult
    expect(result.gaps).toEqual([
      { value: 12, count: 3, onGrid: false },
      { value: 8, count: 2, onGrid: true }
    ])
    expect(result.paddings).toEqual([{ value: 16, count: 2, onGrid: true }])
    expect(result.offGridGaps).toEqual([12])
  })
})

describe('analyze_clusters', () => {
  test('groups repeated frames, leaving out instances, which already are components', () => {
    const { graph, figma } = setupToolTest()
    const pageId = figma.currentPage.id
    const component = graph.createNode('COMPONENT', pageId, { width: 40, height: 40 })
    graph.createNode('RECTANGLE', component.id, { width: 10, height: 10 })
    for (let i = 0; i < 2; i++) {
      const card = graph.createNode('FRAME', pageId, { name: `Card ${i}`, width: 40, height: 40 })
      graph.createNode('RECTANGLE', card.id, { width: 10, height: 10 })
      graph.createInstance(component.id, pageId)
    }

    const result = getTool('analyze_clusters').execute(figma, {}) as AnalyzeClustersResult
    expect(result.clusters).toMatchObject([
      { signature: 'FRAME:40x40|RECTANGLE:1', count: 2, confidence: 100 }
    ])
  })
})
