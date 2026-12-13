import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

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
const token = guid(13)
const style = guid(14)
const row = guid(20)
const filling = guid(21)
const hugging = guid(22)
const placed = guid(30)

const SCALE = Math.fround(1.6)
const ADVANCE_PER_SIZE = 1.5

/** What the component's texts hold, which the token gives in Roomy, its default mode. */
const FONT_SIZE = 14
const LINE_HEIGHT = 18
const LETTER_SPACING = 1.2

type BoundField = 'FONT_SIZE' | 'LINE_HEIGHT' | 'LETTER_SPACING'

/** The token's value in Roomy and in Compact, for the field it is bound to. */
const TOKEN_VALUES: Record<BoundField, [number, number]> = {
  FONT_SIZE: [FONT_SIZE, 12],
  LINE_HEIGHT: [LINE_HEIGHT, 16],
  LETTER_SPACING: [LETTER_SPACING, 0.8]
}

interface Placement {
  field: BoundField
  /** Whether the text style binds the token or each text binds it itself. */
  boundBy: 'style' | 'layer'
  mode: NodeChange['guid']
  /** The mode Figma shaped the instance's texts in and saved their lengths for. */
  shapedIn: NodeChange['guid']
}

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

function pixels(value: number) {
  return { value, units: 'PIXELS' }
}

function boundToken(field: BoundField) {
  return {
    entries: [
      {
        variableField: field,
        variableData: {
          dataType: 'ALIAS',
          resolvedDataType: 'FLOAT',
          value: { alias: { guid: token } }
        }
      }
    ]
  }
}

const TEXT_LENGTHS = {
  fontSize: FONT_SIZE,
  lineHeight: pixels(LINE_HEIGHT),
  letterSpacing: pixels(LETTER_SPACING)
}

function componentText(
  id: NodeChange['guid'],
  position: string,
  x: number,
  width: number,
  placement: Placement
) {
  const binding =
    placement.boundBy === 'style'
      ? { styleIdForText: { guid: style } }
      : { parameterConsumptionMap: boundToken(placement.field) }
  return {
    guid: id,
    type: 'TEXT',
    parentIndex: { guid: row, position },
    size: { x: width, y: 8 },
    transform: at(x, 0),
    textData: { characters: 'Ab' },
    ...TEXT_LENGTHS,
    ...binding,
    derivedTextData: { layoutSize: { x: width, y: 8 }, glyphs: glyphs(FONT_SIZE) }
  }
}

/** A text's lengths in a mode: what the component holds, and the token's value for its field. */
function lengthsIn(mode: NodeChange['guid'], field: BoundField): Record<BoundField, number> {
  const lengths = { FONT_SIZE, LINE_HEIGHT, LETTER_SPACING }
  if (mode === compact) lengths[field] = TOKEN_VALUES[field][1]
  return lengths
}

/** What Figma saves for a text in the instance: its box and lengths at the scale, as float32. */
function savedAtScale(id: NodeChange['guid'], width: number, placement: Placement) {
  const scaled = (value: number) => Math.fround(value * SCALE)
  const lengths = lengthsIn(placement.shapedIn, placement.field)
  const box = { x: scaled(width), y: scaled(8) }
  return {
    guidPath: { guids: [id] },
    size: box,
    fontSize: scaled(lengths.FONT_SIZE),
    lineHeight: pixels(scaled(lengths.LINE_HEIGHT)),
    letterSpacing: pixels(scaled(lengths.LETTER_SPACING)),
    derivedTextData: { layoutSize: box, glyphs: glyphs(scaled(lengths.FONT_SIZE)) }
  }
}

function records(placement: Placement): NodeChange[] {
  const [inRoomy, inCompact] = TOKEN_VALUES[placement.field]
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
      guid: token,
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: collection },
      variableDataValues: {
        entries: [
          { modeID: roomy, variableData: { dataType: 'FLOAT', value: { floatValue: inRoomy } } },
          { modeID: compact, variableData: { dataType: 'FLOAT', value: { floatValue: inCompact } } }
        ]
      }
    },
    {
      guid: style,
      type: 'TEXT',
      styleType: 'TEXT',
      parentIndex: { guid: guid(1), position: '!' },
      ...TEXT_LENGTHS,
      ...(placement.boundBy === 'style'
        ? { parameterConsumptionMap: boundToken(placement.field) }
        : {})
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
      ...componentText(filling, '!', 0, 85, placement),
      textAutoResize: 'HEIGHT',
      stackChildPrimaryGrow: 1
    },
    { ...componentText(hugging, '"', 85, 33, placement), textAutoResize: 'WIDTH_AND_HEIGHT' },
    {
      guid: placed,
      type: 'INSTANCE',
      parentIndex: { guid: guid(1), position: '#' },
      size: { x: 118 * SCALE, y: 8 * SCALE },
      transform: at(0, 100),
      symbolData: { symbolID: row, uniformScaleFactor: SCALE },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: collection }, variableModeID: placement.mode }]
      },
      derivedSymbolData: [
        savedAtScale(filling, 85, placement),
        savedAtScale(hugging, 33, placement)
      ]
    }
  ] as NodeChange[]
}

function laidOutRow(placement: Placement): SceneNode[] {
  const { graph, sources } = materializeDocument(records(placement), [new Uint8Array([0])], {
    derivedBounds: true
  })
  const instance = expectDefined(sources.get(guidToString(placed)))
  graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph))
  return texts(graph, instance)
}

function texts(graph: SceneGraph, parent: string): SceneNode[] {
  return graph.getChildren(parent).filter((child) => child.type === 'TEXT')
}

function expectSavedRow([fill, hug]: SceneNode[]) {
  expect(fill.width).toBeCloseTo(85 * SCALE, 3)
  expect(hug.x).toBeCloseTo(85 * SCALE, 3)
  expect(hug.width).toBeCloseTo(33 * SCALE, 3)
}

test('a styled text in a scaled instance keeps the width Figma saved at a float32 glyph size', () => {
  expectSavedRow(
    laidOutRow({
      field: 'FONT_SIZE',
      boundBy: 'style',
      mode: compact,
      shapedIn: compact
    })
  )
})

test('a styled text in a scaled instance measures again when Figma saved it at another size', () => {
  const [fill, hug] = laidOutRow({
    field: 'FONT_SIZE',
    boundBy: 'style',
    mode: compact,
    shapedIn: roomy
  })
  const measuredHug = 'Ab'.length * 12 * SCALE * ADVANCE_PER_SIZE

  expect(hug.width).toBeCloseTo(measuredHug, 3)
  expect(fill.width).toBeCloseTo(118 * SCALE - measuredHug, 3)
})

// The token gives what the texts already hold, scaled in doubles where Figma saved float32.
describe('a bound text in a scaled instance whose token gives what it holds keeps its saved layout', () => {
  const fields: BoundField[] = ['FONT_SIZE', 'LINE_HEIGHT', 'LETTER_SPACING']
  const placements = (['style', 'layer'] as const).flatMap((boundBy) =>
    fields.map((field) => ({ field, boundBy }))
  )

  test.each(placements)('$field bound by the $boundBy', ({ field, boundBy }) => {
    const row = laidOutRow({ field, boundBy, mode: roomy, shapedIn: roomy })

    expectSavedRow(row)
    expect(row.every((text) => text.derivedLayout !== null)).toBe(true)
  })
})
