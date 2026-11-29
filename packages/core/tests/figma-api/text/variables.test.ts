import { beforeAll, describe, expect, test } from 'bun:test'

import type { SolidPaint } from '@figma/plugin-typings/plugin-api-standalone'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { graphOf } from '#core/figma-api/graph'

beforeAll(async () => {
  await registerTestFont()
})

function styledText(characters = 'Hello world') {
  const api = new FigmaAPI(new SceneGraph())
  const text = api.createText()
  text.characters = characters
  return { api, text }
}

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }

describe('bound variable ranges', () => {
  function sized() {
    const { api, text } = styledText()
    const collection = api.variables.createVariableCollection('Type')
    const size = api.variables.createVariable('size/lg', collection, 'FLOAT')
    size.setValueForMode(collection.defaultModeId, 28)
    const family = api.variables.createVariable('font/body', collection, 'STRING')
    family.setValueForMode(collection.defaultModeId, 'Roboto')
    return { api, text, collection, size, family }
  }

  test('bind a range, show the variable value there, and follow it when it changes', () => {
    const { text, collection, size } = sized()
    text.setRangeBoundVariable(0, 5, 'fontSize', size)

    expect(text.getRangeBoundVariable(0, 5, 'fontSize')).toEqual({
      type: 'VARIABLE_ALIAS',
      id: size.id
    })
    expect(text.getRangeBoundVariable(6, 11, 'fontSize')).toBeNull()
    expect(typeof text.getRangeBoundVariable(0, 11, 'fontSize')).toBe('symbol')
    expect(text.getRangeFontSize(0, 5)).toBe(28)
    expect(text.getStyledTextSegments(['boundVariables'], 0, 5)).toEqual([
      {
        characters: 'Hello',
        start: 0,
        end: 5,
        boundVariables: { fontSize: { type: 'VARIABLE_ALIAS', id: size.id } }
      }
    ])

    size.setValueForMode(collection.defaultModeId, 40)
    expect(text.getRangeFontSize(0, 5)).toBe(40)

    text.setRangeBoundVariable(0, 5, 'fontSize', null)
    expect(text.getRangeBoundVariable(0, 11, 'fontSize')).toBeNull()
    expect(text.getRangeFontSize(0, 5)).toBe(40)
  })

  test('keep other bindings of the characters bound apart', () => {
    const { text, size, family } = sized()
    text.setRangeBoundVariable(0, 5, 'fontSize', size)
    text.setRangeBoundVariable(3, 8, 'fontFamily', family)

    expect(text.getRangeBoundVariable(0, 5, 'fontSize')).toEqual({
      type: 'VARIABLE_ALIAS',
      id: size.id
    })
    expect(text.getRangeFontName(3, 8)).toMatchObject({ family: 'Roboto' })
    expect(text.getRangeBoundVariable(3, 8, 'fontFamily')).toEqual({
      type: 'VARIABLE_ALIAS',
      id: family.id
    })
  })

  test('bind paragraph spacing for the paragraphs of the range', () => {
    const { api, text } = styledText('One\nTwo')
    const collection = api.variables.createVariableCollection('Space')
    const gap = api.variables.createVariable('gap', collection, 'FLOAT')
    gap.setValueForMode(collection.defaultModeId, 12)
    text.setRangeBoundVariable(0, 2, 'paragraphSpacing', gap)
    expect(text.getRangeParagraphSpacing(0, 2)).toBe(12)
    expect(text.getRangeParagraphSpacing(5, 6)).toBe(0)
  })

  test('reject fields and variables Figma cannot bind', () => {
    const { text, size, family } = sized()
    expect(() => text.setRangeBoundVariable(0, 5, 'opacity' as 'fontSize', size)).toThrow(
      `in setRangeBoundVariable: Property "field" failed validation: Invalid option: expected one of "fontFamily"|"fontSize"|`
    )
    expect(() => text.setRangeBoundVariable(0, 5, 'fontSize', family)).toThrow(
      'in setRangeBoundVariable: Cannot bind a STRING variable to "fontSize", which takes FLOAT'
    )
    expect(() => text.setRangeBoundVariable(0, 5, 'fontSize', { ...size, id: 'missing' })).toThrow(
      'in setRangeBoundVariable: Variable not found'
    )
  })
})

describe('range paints bound to colour variables', () => {
  function branded() {
    const { api, text } = styledText()
    const collection = api.variables.createVariableCollection('Colors')
    const brand = api.variables.createVariable('brand', collection, 'COLOR')
    brand.setValueForMode(collection.defaultModeId, RED)
    const black = { type: 'SOLID' as const, color: { r: 0, g: 0, b: 0 } }
    return { api, text, collection, brand, black }
  }

  test('keep the variable a paint set on a range carries, and follow it when it changes', () => {
    const { api, text, collection, brand, black } = branded()
    text.setRangeFills(6, 11, [api.variables.setBoundVariableForPaint(black, 'color', brand)])

    const [paint] = text.getRangeFills(6, 11) as SolidPaint[]
    expect(paint?.boundVariables?.color).toEqual({ type: 'VARIABLE_ALIAS', id: brand.id })
    expect(paint?.color).toEqual({ r: 1, g: 0, b: 0 })
    expect((text.getRangeFills(0, 5) as SolidPaint[])[0]?.boundVariables?.color).toBeUndefined()
    expect(text.getStyledTextSegments(['boundVariables'], 6, 11)[0]?.boundVariables).toEqual({})

    brand.setValueForMode(collection.defaultModeId, { r: 0, g: 0, b: 1, a: 1 })
    expect((text.getRangeFills(6, 11) as SolidPaint[])[0]?.color).toEqual({ r: 0, g: 0, b: 1 })
  })

  test('keep each run its own colour variable when a text field is bound across them', () => {
    const { api, text, collection, brand, black } = branded()
    const accent = api.variables.createVariable('accent', collection, 'COLOR')
    accent.setValueForMode(collection.defaultModeId, { r: 0, g: 0, b: 1, a: 1 })
    const size = api.variables.createVariable('size', collection, 'FLOAT')
    size.setValueForMode(collection.defaultModeId, 28)
    text.setRangeFills(0, 5, [api.variables.setBoundVariableForPaint(black, 'color', brand)])
    text.setRangeFills(6, 11, [api.variables.setBoundVariableForPaint(black, 'color', accent)])

    text.setRangeBoundVariable(0, 11, 'fontSize', size)

    const colourOf = (start: number, end: number) =>
      (text.getRangeFills(start, end) as SolidPaint[])[0]?.boundVariables?.color
    expect(colourOf(0, 5)).toEqual({ type: 'VARIABLE_ALIAS', id: brand.id })
    expect(colourOf(6, 11)).toEqual({ type: 'VARIABLE_ALIAS', id: accent.id })
    expect(text.getRangeBoundVariable(0, 11, 'fontSize')).toEqual({
      type: 'VARIABLE_ALIAS',
      id: size.id
    })
  })

  test("keep a range bound to a colour variable following the text's own bindings", () => {
    const { api, text, collection, brand, black } = branded()
    const size = api.variables.createVariable('size', collection, 'FLOAT')
    size.setValueForMode(collection.defaultModeId, 28)
    const spacing = api.variables.createVariable('spacing', collection, 'FLOAT')
    spacing.setValueForMode(collection.defaultModeId, 2)
    text.setRangeFills(6, 11, [api.variables.setBoundVariableForPaint(black, 'color', brand)])

    text.setBoundVariable('fontSize', size)
    text.setRangeBoundVariable(6, 11, 'letterSpacing', spacing)

    const alias = { type: 'VARIABLE_ALIAS' as const, id: size.id }
    expect(text.getRangeBoundVariable(6, 11, 'fontSize')).toEqual(alias)
    size.setValueForMode(collection.defaultModeId, 40)
    expect(text.getRangeFontSize(0, 5)).toBe(40)
    expect(text.getRangeFontSize(6, 11)).toBe(40)
    const [paint] = text.getRangeFills(6, 11) as SolidPaint[]
    expect(paint?.boundVariables?.color).toEqual({ type: 'VARIABLE_ALIAS', id: brand.id })
    expect(paint?.color).toEqual({ r: 1, g: 0, b: 0 })
  })

  // Live Figma: the text lists each range fill's variable once, by variable, under
  // `textRangeFills`, and replacing the text's fills leaves only the layer's under `fills`.
  test("list the variables of the ranges' fills on the text", () => {
    const { api, text, collection, brand, black } = branded()
    const accent = api.variables.createVariable('accent', collection, 'COLOR')
    accent.setValueForMode(collection.defaultModeId, { r: 0, g: 0, b: 1, a: 1 })
    const bound = (variable: typeof brand) =>
      api.variables.setBoundVariableForPaint(black, 'color', variable)

    text.setRangeFills(6, 11, [bound(brand)])
    text.setRangeFills(0, 5, [bound(accent)])
    text.setRangeFills(0, 3, [bound(brand)])

    const alias = (variable: typeof brand) => ({
      type: 'VARIABLE_ALIAS' as const,
      id: variable.id
    })
    expect(text.boundVariables).toEqual({ textRangeFills: [alias(brand), alias(accent)] })

    text.fills = [bound(accent)]
    expect(text.boundVariables).toEqual({ fills: [alias(accent)] })
  })

  test("keep a range unbound from the text's size when fills replace its colour", () => {
    const { api, text, collection, brand, black } = branded()
    const size = api.variables.createVariable('size', collection, 'FLOAT')
    size.setValueForMode(collection.defaultModeId, 28)
    // The layer binds the size, and "world" binds only its colour, as a detached style leaves it.
    graphOf(api).updateNode(text.id, {
      boundVariables: { fontSize: size.id },
      styleRuns: [
        {
          start: 6,
          length: 5,
          style: {
            fills: [{ type: 'SOLID', color: RED, opacity: 1, visible: true }],
            boundVariables: { 'fills/0/color': brand.id }
          }
        }
      ]
    })

    text.fills = [black]

    expect(text.getRangeBoundVariable(0, 5, 'fontSize')).toEqual({
      type: 'VARIABLE_ALIAS',
      id: size.id
    })
    expect(text.getRangeBoundVariable(6, 11, 'fontSize')).toBeNull()
  })

  test('drop the variable of a range paint replaced by an unbound one', () => {
    const { api, text, brand, black } = branded()
    text.setRangeFills(6, 11, [api.variables.setBoundVariableForPaint(black, 'color', brand)])
    text.setRangeFills(6, 11, [black])

    const [paint] = text.getRangeFills(6, 11) as SolidPaint[]
    expect(paint?.boundVariables?.color).toBeUndefined()
    expect(paint?.color).toEqual({ r: 0, g: 0, b: 0 })
  })
})
