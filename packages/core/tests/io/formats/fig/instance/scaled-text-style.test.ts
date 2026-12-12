import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  computeAllLayouts,
  getTextMeasurer,
  setTextMeasurer,
  type TextMeasurer
} from '@open-pencil/core/layout'
import { materializeDocument } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const collection = guid(10)
const roomy = guid(11)
const compact = guid(12)
const bodySize = guid(13)
const style = guid(14)
const row = guid(20)
const filling = guid(21)
const hugging = guid(22)
const placed = guid(30)

const SCALE = Math.fround(1.6)
const ADVANCE_PER_SIZE = 1.5

const measureBySize: TextMeasurer = (node) => ({
  width: node.text.length * node.fontSize * ADVANCE_PER_SIZE,
  height: 8 * SCALE
})

const initialMeasurer = getTextMeasurer()
beforeEach(() => setTextMeasurer(measureBySize))
afterEach(() => setTextMeasurer(initialMeasurer))

function at(x: number, y: number) {
  return { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y }
}

function glyphs(fontSize: number) {
  return [{ commandsBlob: 0, position: { x: 0, y: fontSize }, fontSize, firstCharacter: 0 }]
}

function styledText(id: NodeChange['guid'], position: string, x: number, width: number) {
  return {
    guid: id,
    type: 'TEXT',
    parentIndex: { guid: row, position },
    size: { x: width, y: 8 },
    transform: at(x, 0),
    textData: { characters: 'Ab' },
    fontSize: 14,
    lineHeight: { value: 8, units: 'PIXELS' },
    styleIdForText: { guid: style },
    derivedTextData: { layoutSize: { x: width, y: 8 }, glyphs: glyphs(14) }
  }
}

function savedAtScale(id: NodeChange['guid'], width: number, glyphSize: number) {
  const size = { x: width * SCALE, y: 8 * SCALE }
  return {
    guidPath: { guids: [id] },
    size,
    derivedTextData: { layoutSize: size, glyphs: glyphs(glyphSize) }
  }
}

function records(glyphSize: number): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
    {
      guid: collection,
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: roomy, name: 'Roomy', sortPosition: 'a' },
        { id: compact, name: 'Compact', sortPosition: 'b' }
      ]
    },
    {
      guid: bodySize,
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: collection },
      variableDataValues: {
        entries: [
          { modeID: roomy, variableData: { dataType: 'FLOAT', value: { floatValue: 14 } } },
          { modeID: compact, variableData: { dataType: 'FLOAT', value: { floatValue: 12 } } }
        ]
      }
    },
    {
      guid: style,
      type: 'TEXT',
      styleType: 'TEXT',
      parentIndex: { guid: guid(1), position: '!' },
      fontSize: 14,
      lineHeight: { value: 8, units: 'PIXELS' },
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'FONT_SIZE',
            variableData: {
              dataType: 'ALIAS',
              resolvedDataType: 'FLOAT',
              value: { alias: { guid: bodySize } }
            }
          }
        ]
      }
    },
    {
      guid: row,
      type: 'SYMBOL',
      parentIndex: { guid: guid(1), position: '"' },
      size: { x: 118, y: 8 },
      transform: at(0, 40),
      stackMode: 'HORIZONTAL',
      stackPrimarySizing: 'FIXED',
      stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
    },
    {
      ...styledText(filling, '!', 0, 85),
      textAutoResize: 'HEIGHT',
      stackChildPrimaryGrow: 1
    },
    { ...styledText(hugging, '"', 85, 33), textAutoResize: 'WIDTH_AND_HEIGHT' },
    {
      guid: placed,
      type: 'INSTANCE',
      parentIndex: { guid: guid(1), position: '#' },
      size: { x: 118 * SCALE, y: 8 * SCALE },
      transform: at(0, 100),
      symbolData: { symbolID: row, uniformScaleFactor: SCALE },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: collection }, variableModeID: compact }]
      },
      derivedSymbolData: [
        savedAtScale(filling, 85, glyphSize),
        savedAtScale(hugging, 33, glyphSize)
      ]
    }
  ] as NodeChange[]
}

function laidOutRow(glyphSize: number): SceneNode[] {
  const { graph, sources } = materializeDocument(records(glyphSize), [new Uint8Array([0])], {
    derivedBounds: true
  })
  const instance = expectDefined(sources.get(guidToString(placed)))
  graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph))
  return texts(graph, instance)
}

function texts(graph: SceneGraph, parent: string): SceneNode[] {
  return graph.getChildren(parent).filter((child) => child.type === 'TEXT')
}

test('a styled text in a scaled instance keeps the width Figma saved at a float32 glyph size', () => {
  const [fill, hug] = laidOutRow(Math.fround(12 * SCALE))

  expect(fill.width).toBeCloseTo(85 * SCALE, 3)
  expect(hug.x).toBeCloseTo(85 * SCALE, 3)
  expect(hug.width).toBeCloseTo(33 * SCALE, 3)
})

test('a styled text in a scaled instance measures again when Figma saved it at another size', () => {
  const [fill, hug] = laidOutRow(Math.fround(14 * SCALE))
  const measuredHug = 'Ab'.length * 12 * SCALE * ADVANCE_PER_SIZE

  expect(hug.width).toBeCloseTo(measuredHug, 3)
  expect(fill.width).toBeCloseTo(118 * SCALE - measuredHug, 3)
})
