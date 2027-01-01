import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import * as v from 'valibot'

import { nodeChangeToProps, sceneNodeToKiwi, FigBlobTable } from '@open-pencil/fig/node-change'
import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { repoPath } from '@open-pencil/test-support/paths'

const oracleLengthSchema = v.object({ unit: v.string(), value: v.number() })

const oracleDecorationColorSchema = v.object({
  value: v.object({
    color: v.object({ r: v.number(), g: v.number(), b: v.number() }),
    opacity: v.number()
  })
})

type OracleDecorationColor = v.InferOutput<typeof oracleDecorationColorSchema>

const richTextOracleSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    characters: v.string(),
    leadingTrim: v.string(),
    textDecorationOffset: oracleLengthSchema,
    textDecorationSkipInk: v.boolean(),
    ranges: v.array(
      v.object({
        start: v.number(),
        end: v.number(),
        textDecoration: v.string(),
        textDecorationStyle: v.string(),
        textDecorationThickness: oracleLengthSchema,
        textDecorationColor: oracleDecorationColorSchema
      })
    )
  })
)

function readOracle() {
  return v.parse(
    richTextOracleSchema,
    readFileSync(repoPath('tests/fixtures/figma-oracles/rich-text-decoration.json'), 'utf8')
  )
}

function oracleColorToPaint(color: OracleDecorationColor): Paint {
  return {
    type: 'SOLID',
    visible: true,
    opacity: color.value.opacity,
    blendMode: 'NORMAL',
    color: { ...color.value.color, a: 1 }
  }
}

function styleIdsForOracle(oracle: ReturnType<typeof readOracle>): number[] {
  const ids = Array.from({ length: oracle.characters.length }, () => 0)
  const secondRange = oracle.ranges[1]
  if (!secondRange) return ids
  for (let index = secondRange.start; index < secondRange.end; index++) ids[index] = 1
  return ids
}

describe('Figma rich text oracle', () => {
  test('maps captured Figma text decoration API values to import props', () => {
    const oracle = readOracle()
    const firstRange = oracle.ranges[0]
    const secondRange = oracle.ranges[1]
    expect(firstRange).toBeDefined()
    expect(secondRange).toBeDefined()
    if (!firstRange || !secondRange) return

    const nodeChange: NodeChange = {
      type: 'TEXT',
      textData: {
        characters: oracle.characters,
        characterStyleIDs: styleIdsForOracle(oracle),
        styleOverrideTable: [
          {
            styleID: 1,
            textDecoration: secondRange.textDecoration,
            textDecorationStyle: secondRange.textDecorationStyle,
            textDecorationThickness: {
              value: secondRange.textDecorationThickness.value,
              units: 'PIXELS'
            },
            textUnderlineOffset: { value: oracle.textDecorationOffset.value, units: 'PIXELS' },
            textDecorationSkipInk: oracle.textDecorationSkipInk,
            textDecorationFillPaints: [oracleColorToPaint(secondRange.textDecorationColor)]
          }
        ]
      },
      fontSize: 32,
      textDecoration: firstRange.textDecoration,
      textDecorationStyle: firstRange.textDecorationStyle,
      textDecorationThickness: {
        value: firstRange.textDecorationThickness.value,
        units: 'PIXELS'
      },
      textUnderlineOffset: { value: oracle.textDecorationOffset.value, units: 'PIXELS' },
      textDecorationSkipInk: oracle.textDecorationSkipInk,
      textDecorationFillPaints: [oracleColorToPaint(firstRange.textDecorationColor)],
      leadingTrim: oracle.leadingTrim
    }

    const props = nodeChangeToProps(nodeChange, [])

    expect(props.text).toBe(oracle.characters)
    expect(props.textDecoration).toBe('UNDERLINE')
    expect(props.textDecorationStyle).toBe('WAVY')
    expect(props.textDecorationThickness).toEqual(pixelLength(2))
    expect(props.textDecorationFills?.[0]?.color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
    expect(props.textUnderlineOffset).toEqual(pixelLength(5))
    expect(props.textDecorationSkipInk).toBe(false)
    expect(props.leadingTrim).toBe('CAP_HEIGHT')
    expect(props.styleRuns).toEqual([
      {
        start: secondRange.start,
        length: secondRange.end - secondRange.start,
        style: {
          textDecoration: 'UNDERLINE',
          textDecorationStyle: 'DOTTED',
          textDecorationThickness: pixelLength(3),
          textDecorationSkipInk: false,
          textUnderlineOffset: pixelLength(5),
          textDecorationFills: [
            {
              type: 'SOLID',
              visible: true,
              opacity: 1,
              blendMode: 'NORMAL',
              color: { r: 0, g: 0.25, b: 1, a: 1 }
            }
          ]
        }
      }
    ])
  })

  test('exports captured Figma text decoration offset and skip-ink fields', () => {
    const oracle = readOracle()
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      text: oracle.characters,
      textDecoration: 'UNDERLINE',
      textUnderlineOffset: pixelLength(oracle.textDecorationOffset.value),
      textDecorationSkipInk: oracle.textDecorationSkipInk
    })

    const changes = sceneNodeToKiwi(
      text,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    expect(changes[0].textUnderlineOffset).toEqual({ value: 5, units: 'PIXELS' })
    expect(changes[0].textDecorationSkipInk).toBe(false)
  })
})
