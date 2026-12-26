import { beforeAll, describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { getSharedStyles } from '@open-pencil/scene-graph/shared-styles'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { graphOf } from '#core/figma-api/graph'

// Measured with the same scripts in Figma's plugin API (Figma desktop 126).

beforeAll(async () => {
  await registerTestFont('Inter')
  await initCodec()
})

const RED = { r: 1, g: 0, b: 0 }
const GREEN = { r: 0, g: 1, b: 0 }
const BLUE = { r: 0, g: 0, b: 1 }
const solid = (color: typeof RED) => [{ type: 'SOLID' as const, color }]

/** A font name that is not mixed, as a style's and an unstyled text's are. */
function fontName(node: { fontName: unknown }): { family: string; style: string } {
  const name = node.fontName
  if (!name || typeof name !== 'object') throw new Error('Expected one font name')
  return name as { family: string; style: string }
}

describe('creating and finding styles', () => {
  test('a new style is empty and unnamed, with an ID in Figma’s shape', () => {
    const figma = createAPI()
    const paint = figma.createPaintStyle()
    expect(paint.id).toMatch(/^S:[0-9a-f]{40},$/)
    expect(paint.key).toBe(paint.id.slice(2, 42))
    expect([paint.type, paint.name, paint.description, paint.remote]).toEqual([
      'PAINT',
      '',
      '',
      false
    ])
    expect(paint.paints).toEqual([])
    expect(paint.boundVariables).toEqual({})
    expect([figma.createEffectStyle().effects, figma.createGridStyle().layoutGrids]).toEqual([
      [],
      []
    ])
    const text = figma.createTextStyle()
    expect([text.type, text.fontSize, fontName(text).family, text.lineHeight]).toEqual([
      'TEXT',
      12,
      'Inter',
      { unit: 'AUTO' }
    ])
  })

  test('local styles list in the order they were made, and an ID finds the same object', async () => {
    const figma = createAPI()
    for (const name of ['Zeta', 'alpha', 'Beta']) figma.createPaintStyle().name = name
    figma.createTextStyle().name = 'Body'
    expect((await figma.getLocalPaintStylesAsync()).map((style) => style.name)).toEqual([
      'Zeta',
      'alpha',
      'Beta'
    ])
    expect(figma.getLocalTextStyles().map((style) => style.name)).toEqual(['Body'])
    const [first] = figma.getLocalPaintStyles()
    expect(await figma.getStyleByIdAsync(first.id)).toBe(first)
    expect(figma.getStyleById(first.id)).toBe(first)
    expect(await figma.getStyleByIdAsync('S:missing,')).toBeNull()
    expect(await figma.getStyleByIdAsync(3 as never)).toBeNull()
  })

  test('styles stay out of the pages and layers scripts walk', () => {
    const figma = createAPI()
    figma.createPaintStyle().name = 'Hidden'
    expect(figma.root.children.map((page) => page.name)).toEqual(['Page 1'])
    expect(figma.currentPage.children).toEqual([])
  })

  test('names and paints are checked as Figma checks them; a description that is not text is ignored', () => {
    const style = createAPI().createPaintStyle()
    expect(() => (style.name = 3 as never)).toThrow(
      'in set_name: Property "name" failed validation: Expected string, received number'
    )
    expect(() => (style.paints = [{ type: 'NOPE' }] as never)).toThrow(
      'in set_paints: Property "paints" failed validation: Expected [0].type to be one of the following:'
    )
    style.description = 'Main'
    style.description = 3 as never
    expect(style.description).toBe('Main')
  })
})

describe('using styles', () => {
  test('a layer takes the style’s paints, follows its changes, and lists as a consumer', async () => {
    const figma = createAPI()
    const style = figma.createPaintStyle()
    style.paints = solid(RED)
    const first = figma.createRectangle()
    const second = figma.createRectangle()
    expect(await first.setFillStyleIdAsync(style.id)).toBeUndefined()
    second.fillStyleId = style.id
    expect([first.fillStyleId, first.fills]).toMatchObject([style.id, solid(RED)])
    style.paints = solid(GREEN)
    expect([first.fills, second.fills]).toMatchObject([solid(GREEN), solid(GREEN)])
    expect(
      (await style.getStyleConsumersAsync()).map(({ node, fields }) => [node.id, fields])
    ).toEqual([
      [first.id, ['fillStyleId']],
      [second.id, ['fillStyleId']]
    ])
  })

  test('a paint style strokes a layer too', async () => {
    const figma = createAPI()
    const style = figma.createPaintStyle()
    style.paints = solid(BLUE)
    const rectangle = figma.createRectangle()
    await rectangle.setStrokeStyleIdAsync(style.id)
    expect([rectangle.strokeStyleId, rectangle.strokes]).toMatchObject([style.id, solid(BLUE)])
  })

  test('a layer leaves the style when its own paints change or the ID is empty, keeping them', async () => {
    const figma = createAPI()
    const style = figma.createPaintStyle()
    style.paints = solid(RED)
    const rectangle = figma.createRectangle()
    await rectangle.setFillStyleIdAsync(style.id)
    rectangle.fills = solid(BLUE)
    expect(rectangle.fillStyleId).toBe('')
    await rectangle.setFillStyleIdAsync(style.id)
    await rectangle.setFillStyleIdAsync('')
    expect([rectangle.fillStyleId, rectangle.fills]).toMatchObject(['', solid(RED)])
  })

  test('a style the document does not hold, or of another kind, is refused', async () => {
    const figma = createAPI()
    const rectangle = figma.createRectangle()
    const effect = figma.createEffectStyle()
    const refusal = 'Cannot set style successfully: Cannot find style'
    await expect(rectangle.setFillStyleIdAsync('S:missing,')).rejects.toThrow(refusal)
    await expect(rectangle.setFillStyleIdAsync(effect.id)).rejects.toThrow(refusal)
    expect(() => (rectangle.fillStyleId = 'S:missing,')).toThrow(`in set_fillStyleId: ${refusal}`)
    expect(() => (rectangle.fillStyleId = 3 as never)).toThrow(
      'in set_fillStyleId: Property "fillStyleId" failed validation: Expected string, received number'
    )
    expect(await rectangle.setFillStyleIdAsync(3 as never)).toBeUndefined()
  })

  test('a stroke style gives every paint, keeping the stroke’s weight, and an empty one clears it', async () => {
    const figma = createAPI()
    const gradient = figma.createPaintStyle()
    gradient.paints = [
      {
        type: 'GRADIENT_LINEAR',
        gradientTransform: [
          [1, 0, 0],
          [0, 1, 0]
        ],
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
        ]
      }
    ]
    const rectangle = figma.createRectangle()
    rectangle.strokes = solid(GREEN)
    rectangle.strokeWeight = 3
    await rectangle.setStrokeStyleIdAsync(gradient.id)
    expect([rectangle.strokes.map((stroke) => stroke.type), rectangle.strokeWeight]).toEqual([
      ['GRADIENT_LINEAR'],
      3
    ])
    await rectangle.setStrokeStyleIdAsync(figma.createPaintStyle().id)
    expect([rectangle.strokes, rectangle.strokeWeight]).toEqual([[], 3])
    // Without strokes, the layer's kept weight and alignment go to the new ones.
    rectangle.strokeAlign = 'OUTSIDE'
    await rectangle.setStrokeStyleIdAsync(gradient.id)
    expect([rectangle.strokes.length, rectangle.strokeWeight, rectangle.strokeAlign]).toEqual([
      1,
      3,
      'OUTSIDE'
    ])
  })

  test('a paint bound to a variable keeps it in the style and in the layers that use it', async () => {
    const figma = createAPI()
    const collection = figma.variables.createVariableCollection('Colors')
    const brand = figma.variables.createVariable('Brand', collection, 'COLOR')
    brand.setValueForMode(collection.defaultModeId, { r: 1, g: 0, b: 0, a: 1 })
    const style = figma.createPaintStyle()
    style.paints = [
      figma.variables.setBoundVariableForPaint(
        { type: 'SOLID', color: { r: 0, g: 0, b: 0 } },
        'color',
        brand
      )
    ]
    const [paint] = style.paints
    expect(paint && 'boundVariables' in paint ? paint.boundVariables?.color?.id : null).toBe(
      brand.id
    )
    const rectangle = figma.createRectangle()
    await rectangle.setFillStyleIdAsync(style.id)
    expect(rectangle.fills).toMatchObject([
      { color: RED, boundVariables: { color: { id: brand.id } } }
    ])
    brand.setValueForMode(collection.defaultModeId, { r: 0, g: 1, b: 0, a: 1 })
    expect(rectangle.fills).toMatchObject([{ color: GREEN }])
  })

  test('a connector’s stroke style strokes its line', async () => {
    const figma = createAPI()
    const style = figma.createPaintStyle()
    style.paints = solid(BLUE)
    const connector = figma.createConnector()
    await connector.setStrokeStyleIdAsync(style.id)
    expect([connector.strokeStyleId, connector.strokes]).toMatchObject([style.id, solid(BLUE)])
  })

  test('effect and grid styles give their effects and grids', async () => {
    const figma = createAPI()
    const effect = figma.createEffectStyle()
    effect.effects = [{ type: 'LAYER_BLUR', radius: 4, visible: true, blurType: 'NORMAL' }]
    const grid = figma.createGridStyle()
    grid.layoutGrids = [
      { pattern: 'GRID', sectionSize: 8, visible: true, color: { r: 1, g: 0, b: 0, a: 0.1 } }
    ]
    const frame = figma.createFrame()
    await frame.setEffectStyleIdAsync(effect.id)
    await frame.setGridStyleIdAsync(grid.id)
    expect(frame.effects).toMatchObject([{ type: 'LAYER_BLUR', radius: 4 }])
    expect(frame.layoutGrids).toMatchObject([{ pattern: 'GRID', sectionSize: 8 }])
    expect(() => (effect.effects = 3 as never)).toThrow(
      'in set_effects: Property "effects" failed validation: Expected array, received number'
    )
    expect(() => (grid.layoutGrids = 3 as never)).toThrow(
      'in set_layoutGrids: Property "layoutGrids" failed validation: Expected array, received number'
    )
  })

  test('each layer has the style references Figma gives its type', () => {
    const figma = createAPI()
    const has = (node: object, members: string[]) => members.map((member) => member in node)
    expect(
      has(figma.createRectangle(), ['fillStyleId', 'effectStyleId', 'gridStyleId', 'textStyleId'])
    ).toEqual([true, true, false, false])
    expect(has(figma.currentPage, ['fillStyleId', 'effectStyleId'])).toEqual([false, false])
    expect(has(figma.createText(), ['textStyleId', 'gridStyleId'])).toEqual([true, false])
    expect(has(figma.createFrame(), ['gridStyleId', 'backgroundStyleId', 'textStyleId'])).toEqual([
      true,
      true,
      false
    ])
    const group = figma.group([figma.createRectangle()], figma.currentPage)
    expect(has(group, ['fillStyleId', 'effectStyleId'])).toEqual([false, true])
  })
})

describe('text styles', () => {
  test('give a whole text their fields over its ranges, and follow their changes', async () => {
    const figma = createAPI()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    await figma.loadFontAsync({ family: 'Inter', style: 'Bold' })
    const style = figma.createTextStyle()
    style.fontName = { family: 'Inter', style: 'Bold' }
    style.fontSize = 24
    style.textCase = 'UPPER'
    const text = figma.createText()
    text.characters = 'abc def'
    text.setRangeFontSize(0, 3, 40)
    await text.setTextStyleIdAsync(style.id)
    expect([text.textStyleId, text.fontSize, fontName(text).style, text.textCase]).toEqual([
      style.id,
      24,
      'Bold',
      'UPPER'
    ])
    style.fontSize = 30
    expect(text.fontSize).toBe(30)
    text.fontSize = 10
    expect(text.textStyleId).toBe('')
  })

  test('reach the ranges that use them, which are not listed as consumers', async () => {
    const figma = createAPI()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    const paint = figma.createPaintStyle()
    paint.paints = solid(RED)
    const style = figma.createTextStyle()
    const text = figma.createText()
    text.characters = 'Hello world'
    await text.setRangeFillStyleIdAsync(0, 5, paint.id)
    await text.setRangeTextStyleIdAsync(6, 11, style.id)
    expect(await paint.getStyleConsumersAsync()).toEqual([])
    paint.paints = solid(BLUE)
    style.fontSize = 30
    expect(text.getRangeFills(0, 5)).toMatchObject(solid(BLUE))
    expect([text.getRangeFontSize(6, 11), text.getRangeFontSize(0, 5)]).toEqual([30, 12])
  })

  test('a range refuses a style the document does not hold', async () => {
    const figma = createAPI()
    const text = figma.createText()
    text.characters = 'Hello'
    expect(() => text.setRangeFillStyleId(0, 3, 'S:missing,')).toThrow(
      'in setRangeFillStyleId: Cannot set style successfully: Cannot find style'
    )
    await expect(text.setRangeTextStyleIdAsync(0, 3, 'S:missing,')).rejects.toThrow(
      'Cannot set style successfully: Cannot find style'
    )
  })
})

describe('styles inside instances', () => {
  test('a text inside an instance that uses a style follows it and lets it go, as an override', async () => {
    const figma = createAPI()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    const style = figma.createTextStyle()
    const component = figma.createComponent()
    const label = figma.createText()
    label.characters = 'Label'
    component.appendChild(label)
    const instance = component.createInstance()
    const copy = instance.findOne((node) => node.type === 'TEXT')
    if (!copy) throw new Error('Expected the instance’s text')
    await copy.setTextStyleIdAsync(style.id)
    const overridden = () => instance.overrides?.map((override) => override.overriddenFields)
    const before = overridden()
    style.fontSize = 30
    expect(copy.fontSize).toBe(30)
    expect(overridden()).toEqual(before)
    style.remove()
    expect(copy.textStyleId).toBe('')
    expect(copy.fontSize).toBe(30)
  })

  test('an instance that overrides a paint style keeps the style’s new paints through a component edit and a save', async () => {
    const figma = createAPI()
    const graph = graphOf(figma)
    const style = figma.createPaintStyle()
    style.paints = solid(GREEN)
    const component = figma.createComponent()
    const card = figma.createRectangle()
    card.name = 'Card'
    card.fills = solid(RED)
    component.appendChild(card)
    const instance = component.createInstance()
    const copy = instance.findOne((node) => node.name === 'Card')
    if (!copy || copy.type !== 'RECTANGLE') throw new Error('Expected the instance’s rectangle')
    await copy.setFillStyleIdAsync(style.id)

    style.paints = solid(BLUE)
    expect(copy.fills).toMatchObject(solid(BLUE))
    card.opacity = 0.5
    graph.syncInstances(component.id)
    expect([copy.opacity, copy.fills]).toMatchObject([0.5, solid(BLUE)])

    const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
    const saved = [...reopened.getAllNodes()].find(
      (node) => node.name === 'Card' && node.id.startsWith('I')
    )
    expect(saved?.fills).toMatchObject([{ type: 'SOLID', color: { ...BLUE, a: 1 } }])
  })

  test('an instance that overrides a text style keeps the style’s new size through a component edit', async () => {
    const figma = createAPI()
    const graph = graphOf(figma)
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    const style = figma.createTextStyle()
    style.fontSize = 20
    const component = figma.createComponent()
    const label = figma.createText()
    label.characters = 'Label'
    component.appendChild(label)
    const instance = component.createInstance()
    const copy = instance.findOne((node) => node.type === 'TEXT')
    if (!copy || copy.type !== 'TEXT') throw new Error('Expected the instance’s text')
    await copy.setTextStyleIdAsync(style.id)

    style.fontSize = 30
    label.opacity = 0.5
    graph.syncInstances(component.id)
    expect([copy.opacity, copy.fontSize]).toEqual([0.5, 30])
  })
})

describe('removing a style', () => {
  test('leaves what used it its values, and the style refuses to be read', async () => {
    const figma = createAPI()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    const style = figma.createPaintStyle()
    style.paints = solid(GREEN)
    const rectangle = figma.createRectangle()
    await rectangle.setFillStyleIdAsync(style.id)
    const text = figma.createText()
    text.characters = 'Hello'
    await text.setRangeFillStyleIdAsync(0, 3, style.id)
    const { id } = style
    style.remove()
    expect([rectangle.fillStyleId, rectangle.fills]).toMatchObject(['', solid(GREEN)])
    expect([text.getRangeFillStyleId(0, 3), text.getRangeFills(0, 3)]).toMatchObject([
      '',
      solid(GREEN)
    ])
    expect(await figma.getStyleByIdAsync(id)).toBeNull()
    expect(() => style.name).toThrow(`in get_name: The style with id "${id}" does not exist`)
    expect(() => style.remove()).toThrow(`in remove: The style with id "${id}" does not exist`)
  })
})

test('a style made by a script is saved with the file and the layers that use it', async () => {
  const figma = createAPI()
  const style = figma.createPaintStyle()
  style.name = 'Brand/Primary'
  style.paints = solid(RED)
  const rectangle = figma.createRectangle()
  rectangle.name = 'Card'
  await rectangle.setFillStyleIdAsync(style.id)
  const saved = await exportFigFile(graphOf(figma))
  const reopened = await parseFigFile(saved.slice().buffer)
  const [found] = getSharedStyles(reopened, 'fill')
  expect(found?.name).toBe('Brand/Primary')
  expect(reopened.getNode(found?.nodeId ?? '')?.fills).toMatchObject([
    { type: 'SOLID', color: { r: 1, g: 0, b: 0 } }
  ])
  const card = [...reopened.getAllNodes()].find((node) => node.name === 'Card')
  expect(card?.fillStyleId).toBe(found?.id)
})

test('a text style made after the style index was built reaches the texts using it', () => {
  const figma = createAPI()
  const graph = graphOf(figma)
  const collection = graph.createCollection('Type scale')
  const roomy = graph.createMode(collection.id, 'Roomy') ?? ''
  const size = graph.createVariable('Body size', 'FLOAT', collection.id, 14)
  size.valuesByMode[roomy] = 20
  const first = figma.createText()
  first.textStyleId = figma.createTextStyle().id
  reconcileVariableBindings(graph)

  const style = figma.createTextStyle()
  const styleNode = graph.getSharedStyleNode(style.id, 'TEXT')
  if (!styleNode) {
    throw new Error('Expected the style index to hold the new style')
  }
  graph.bindVariable(styleNode.id, 'fontSize', size.id)
  const later = figma.createText()
  later.textStyleId = style.id
  graph.updateNode(later.id, { variableModes: { [collection.id]: roomy } })
  reconcileVariableBindings(graph, { subtrees: [later.id] })

  expect(later.fontSize).toBe(20)
})

// Measured with TextStyle.setBoundVariable in Figma's plugin API (Figma desktop 126).
describe('text style variable bindings', () => {
  async function typeScale() {
    const figma = createAPI()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    await figma.loadFontAsync({ family: 'Inter', style: 'Bold' })
    const types = figma.variables.createVariableCollection('Type scale')
    const compact = types.modes[0].modeId
    const roomy = types.addMode('Roomy')
    const size = figma.variables.createVariable('Body size', types, 'FLOAT')
    size.setValueForMode(compact, 18)
    size.setValueForMode(roomy, 30)
    const style = figma.createTextStyle()
    style.fontName = { family: 'Inter', style: 'Regular' }
    style.fontSize = 12
    return { figma, types, roomy, size, style }
  }

  test('bind a field at its default mode value, which the texts using it follow in their mode', async () => {
    const { figma, types, roomy, size, style } = await typeScale()
    const frame = figma.createFrame()
    frame.setExplicitVariableModeForCollection(types, roomy)
    const text = figma.createText()
    frame.appendChild(text)
    text.characters = 'Hello'
    await text.setTextStyleIdAsync(style.id)

    style.setBoundVariable('fontSize', size)

    expect(style.fontSize).toBe(18)
    expect(style.boundVariables).toEqual({ fontSize: { type: 'VARIABLE_ALIAS', id: size.id } })
    expect(text.fontSize).toBe(30)

    style.setBoundVariable('fontSize', null)

    expect([style.fontSize, text.fontSize]).toEqual([18, 18])
    expect(style.boundVariables).toEqual({})
  })

  test('take lengths as pixels and a face by style or by weight, not both', async () => {
    const { figma, types, size, style } = await typeScale()
    const face = figma.variables.createVariable('Face', types, 'STRING')
    face.setValueForMode(types.modes[0].modeId, 'Regular')

    style.setBoundVariable('lineHeight', size)
    style.setBoundVariable('fontWeight', size)
    style.setBoundVariable('fontStyle', face)

    expect(style.lineHeight).toEqual({ unit: 'PIXELS', value: 18 })
    expect(Object.keys(style.boundVariables)).toEqual(['fontStyle', 'lineHeight'])
  })

  test('let a value set on the style replace the variable of the field it moves', async () => {
    const { figma, types, size, style } = await typeScale()
    const family = figma.variables.createVariable('Family', types, 'STRING')
    family.setValueForMode(types.modes[0].modeId, 'Inter')
    style.setBoundVariable('fontFamily', family)
    style.setBoundVariable('fontWeight', size)
    style.setBoundVariable('paragraphSpacing', size)

    style.fontName = { family: 'Inter', style: 'Bold' }
    expect(Object.keys(style.boundVariables)).toEqual(['fontFamily', 'paragraphSpacing'])

    style.paragraphSpacing = 4
    expect(Object.keys(style.boundVariables)).toEqual(['fontFamily'])
  })

  // Figma writes a style's face, by style or by weight, as FONT_STYLE, and its paragraph fields.
  test('save every field a style binds with the file', async () => {
    const { figma, types, size, style } = await typeScale()
    const face = figma.variables.createVariable('Face', types, 'STRING')
    face.setValueForMode(types.modes[0].modeId, 'Regular')
    style.name = 'By style'
    style.setBoundVariable('fontSize', size)
    style.setBoundVariable('fontStyle', face)
    style.setBoundVariable('paragraphSpacing', size)
    style.setBoundVariable('paragraphIndent', size)
    const byWeight = figma.createTextStyle()
    byWeight.name = 'By weight'
    byWeight.setBoundVariable('fontWeight', size)
    for (const used of [style, byWeight]) {
      const text = figma.createText()
      text.characters = used.name
      await text.setTextStyleIdAsync(used.id)
    }

    const saved = await exportFigFile(graphOf(figma))
    const written = (name: string) =>
      parseFigBuffer(saved.slice().buffer)
        .nodeChanges.find((record) => record.name === name)
        ?.parameterConsumptionMap?.entries?.map((entry) => [
          entry.variableField,
          entry.variableData?.resolvedDataType,
          ...Object.keys(entry.variableData?.value?.fontStyleValue ?? {})
        ])
    expect(written('By style')).toEqual([
      ['FONT_SIZE', 'FLOAT'],
      ['FONT_STYLE', 'FONT_STYLE', 'asString'],
      ['PARAGRAPH_SPACING', 'FLOAT'],
      ['PARAGRAPH_INDENT', 'FLOAT']
    ])
    expect(written('By weight')).toEqual([['FONT_STYLE', 'FONT_STYLE', 'asFloat']])

    const reopened = await parseFigFile(saved.slice().buffer)
    const bound = (name: string) => {
      const found = getSharedStyles(reopened, 'text').find((entry) => entry.name === name)
      return reopened.getNode(found?.nodeId ?? '')?.boundVariables
    }

    expect(bound('By style')).toEqual({
      fontSize: size.id,
      fontStyle: face.id,
      paragraphSpacing: size.id,
      paragraphIndent: size.id
    })
    expect(bound('By weight')).toEqual({ fontWeight: size.id })
  })

  test('check the field and the variable as Figma checks them', async () => {
    const { figma, types, size, style } = await typeScale()
    const label = figma.variables.createVariable('Label', types, 'STRING')
    const call = (field: unknown, variable: unknown) => () =>
      style.setBoundVariable(field as 'fontSize', variable as { id: string } | null)

    expect(call('listSpacing', size)).toThrow(
      'in setBoundVariable: Property "field" failed validation: Invalid option: expected one of ' +
        '"fontFamily"|"fontSize"|"fontStyle"|"fontWeight"|"letterSpacing"|"lineHeight"|' +
        '"paragraphSpacing"|"paragraphIndent"'
    )
    expect(call('fontSize', size.id)).toThrow('in setBoundVariable: Expected node, got string')
    expect(call('fontSize', { id: 'VariableID:0:0' })).toThrow(
      'in setBoundVariable: The variable with id "VariableID:0:0" does not exist'
    )
    expect(call('fontSize', label)).toThrow(
      "in setBoundVariable: variable of resolved type 'STRING' cannot be bound to 'fontSize'"
    )
    expect(call('letterSpacing', null)).not.toThrow()
  })
})
