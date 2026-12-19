import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { hasInstanceOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

beforeAll(async () => {
  await initCodec()
  await registerTestFont('Inter')
})

test('instance style overrides come back as overrides after saving and reopening', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  graph.createNode('RECTANGLE', card.id, { name: 'Bar', width: 100, height: 10, strokeWeight: 1 })
  graph.createNode('TEXT', card.id, { name: 'Label', text: 'Hello world', fontSize: 12 })
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [bar, label] = graph.getChildren(instance.id)
  graph.updateNode(bar.id, { strokeWeight: 6, cornerSmoothing: 0.6 })
  recordInstanceOverride(graph, bar.id, ['strokeWeight', 'cornerSmoothing'])
  graph.updateNode(label.id, {
    letterSpacing: pixelLength(2),
    styleRuns: [{ start: 0, length: 5, style: { fontSize: 30 } }]
  })
  recordInstanceOverride(graph, label.id, ['letterSpacing', 'styleRuns'])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const nodes = [...reopened.getAllNodes()]
  const copy = expectDefined(
    nodes.find((node) => node.type === 'INSTANCE'),
    'reopened instance'
  )
  const component = expectDefined(nodes.find((node) => node.type === 'COMPONENT'))
  const [reopenedBar, reopenedLabel] = reopened.getChildren(copy.id)
  expect(reopenedBar.strokeWeight).toBe(6)
  // Kiwi stores it as a 32-bit float, as Figma does.
  expect(reopenedBar.cornerSmoothing).toBeCloseTo(0.6)
  expect(reopenedLabel.letterSpacing).toEqual(pixelLength(2))
  expect(reopenedLabel.styleRuns).toEqual([
    expect.objectContaining({
      start: 0,
      length: 5,
      style: expect.objectContaining({ fontSize: 30 })
    })
  ])
  for (const [layer, field] of [
    [reopenedBar, 'strokeWeight'],
    [reopenedBar, 'cornerSmoothing'],
    [reopenedLabel, 'letterSpacing'],
    [reopenedLabel, 'styleRuns']
  ] as const)
    expect(hasInstanceOverride(reopened, layer.id, field)).toBe(true)

  // The reopened overrides hold through an edit to the component; the rest follows it.
  const [componentBar, componentLabel] = reopened.getChildren(component.id)
  reopened.updateNode(componentBar.id, { strokeWeight: 3, strokeAlign: 'OUTSIDE' })
  reopened.updateNode(componentLabel.id, { letterSpacing: pixelLength(5), textCase: 'UPPER' })
  reopened.syncInstances(component.id)
  expect([reopenedBar.strokeWeight, reopenedBar.strokeAlign]).toEqual([6, 'OUTSIDE'])
  expect([reopenedLabel.letterSpacing, reopenedLabel.textCase]).toEqual([pixelLength(2), 'UPPER'])
})

test('a size claimed for a layer inside an instance opens as no override; a nested instance’s does', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const icon = graph.createNode('COMPONENT', page, { name: 'Icon', width: 16, height: 16 })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 120, height: 100 })
  graph.createNode('RECTANGLE', card.id, { name: 'Bar', width: 40, height: 20 })
  expectDefined(graph.createInstance(icon.id, card.id), 'icon in the card')
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  const [bar, glyph] = graph.getChildren(instance.id)
  // As an older OpenPencil recorded a typed size on any layer inside an instance.
  graph.updateNode(bar.id, { width: 70 })
  setInstanceOverride(instance.instanceOverrides, instance.id, bar.id, 'width')
  setInstanceOverride(instance.instanceOverrides, instance.id, bar.id, 'height')
  graph.updateNode(glyph.id, { width: 22 })
  recordInstanceOverride(graph, glyph.id, ['width', 'height'])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const nodes = [...reopened.getAllNodes()]
  const copy = expectDefined(nodes.find((node) => node.name === 'Card' && node.type === 'INSTANCE'))
  const [reopenedBar, reopenedGlyph] = reopened.getChildren(copy.id)
  expect(hasInstanceOverride(reopened, reopenedBar.id, 'width')).toBe(false)
  expect(hasInstanceOverride(reopened, reopenedGlyph.id, 'width')).toBe(true)

  // The layer follows its component again once the component changes.
  const component = expectDefined(
    nodes.find((node) => node.type === 'COMPONENT' && node.name === 'Card')
  )
  reopened.updateNode(reopened.getChildren(component.id)[0].id, { width: 50 })
  reopened.syncInstances(component.id)
  expect(reopened.getNode(reopenedBar.id)?.width).toBe(50)
  expect(reopened.getNode(reopenedGlyph.id)?.width).toBe(22)
})

test('an arc, point count, and star inner radius an instance overrides survive saving', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const shapes = graph.createNode('COMPONENT', page, { name: 'Shapes', width: 300, height: 100 })
  graph.createNode('ELLIPSE', shapes.id, { width: 100, height: 100 })
  graph.createNode('POLYGON', shapes.id, { x: 100, width: 100, height: 100, pointCount: 3 })
  graph.createNode('STAR', shapes.id, { x: 200, width: 100, height: 100, starInnerRadius: 0.4 })
  const instance = expectDefined(graph.createInstance(shapes.id, page, { y: 200 }))
  const [ellipse, polygon, star] = graph.getChildren(instance.id)
  const half = { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0.25 }
  graph.updateNode(ellipse.id, { arcData: half })
  recordInstanceOverride(graph, ellipse.id, ['arcData'])
  graph.updateNode(polygon.id, { pointCount: 7 })
  recordInstanceOverride(graph, polygon.id, ['pointCount'])
  graph.updateNode(star.id, { starInnerRadius: 0.2 })
  recordInstanceOverride(graph, star.id, ['starInnerRadius'])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = expectDefined([...reopened.getAllNodes()].find((node) => node.type === 'INSTANCE'))
  const [reopenedEllipse, reopenedPolygon, reopenedStar] = reopened.getChildren(copy.id)

  // Kiwi stores these as 32-bit floats, as Figma does.
  expect(expectDefined(reopenedEllipse.arcData).endingAngle).toBeCloseTo(Math.PI)
  expect(expectDefined(reopenedEllipse.arcData).innerRadius).toBeCloseTo(0.25)
  expect(reopenedPolygon.pointCount).toBe(7)
  expect(reopenedStar.starInnerRadius).toBeCloseTo(0.2)
  expect(hasInstanceOverride(reopened, reopenedEllipse.id, 'arcData')).toBe(true)
  expect(hasInstanceOverride(reopened, reopenedPolygon.id, 'pointCount')).toBe(true)
  expect(hasInstanceOverride(reopened, reopenedStar.id, 'starInnerRadius')).toBe(true)
})

test('an ellipse an instance makes whole again stays whole after saving', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { width: 100, height: 100 })
  graph.createNode('ELLIPSE', component.id, {
    width: 100,
    height: 100,
    arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 }
  })
  const instance = expectDefined(graph.createInstance(component.id, page, { y: 200 }))
  const [ellipse] = graph.getChildren(instance.id)
  graph.updateNode(ellipse.id, { arcData: null })
  recordInstanceOverride(graph, ellipse.id, ['arcData'])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = expectDefined([...reopened.getAllNodes()].find((node) => node.type === 'INSTANCE'))
  const { endingAngle } = expectDefined(reopened.getChildren(copy.id)[0].arcData)

  expect(endingAngle).toBeCloseTo(2 * Math.PI)
})

test('an instance text the plugin API sets to truncate keeps truncating after reopening', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  graph.createNode('TEXT', card.id, { name: 'Label', text: 'A long label', width: 40, height: 16 })
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [label] = graph.getChildren(instance.id)
  const api = new FigmaAPI(graph)
  await api.loadFontAsync({ family: 'Inter', style: 'Regular' })
  const proxy = expectDefined(api.getNodeById(label.id))
  if (proxy.type !== 'TEXT') throw new Error('Expected the label')
  proxy.textAutoResize = 'TRUNCATE'
  // Figma records only the truncation: the box was already fixed.
  expect(
    ['textTruncation', 'textAutoResize'].map((field) => hasInstanceOverride(graph, label.id, field))
  ).toEqual([true, false])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = expectDefined([...reopened.getAllNodes()].find((node) => node.type === 'INSTANCE'))
  const [reopenedLabel] = reopened.getChildren(copy.id)
  expect(reopenedLabel).toMatchObject({ textAutoResize: 'NONE', textTruncation: 'ENDING' })
})

test('an instance that clears its component’s fill style keeps it cleared after reopening', async () => {
  // Figma desktop 126 claims the cleared style as the unset GUID, with the paints it keeps.
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const red = {
    type: 'SOLID' as const,
    color: { r: 1, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  }
  const style = graph.createNode('RECTANGLE', page, {
    name: 'Red',
    sharedStyleType: 'FILL',
    fills: [red]
  })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 100, height: 100 })
  graph.createNode('RECTANGLE', card.id, { name: 'Box', fills: [red], fillStyleId: style.id })
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [box] = graph.getChildren(instance.id)
  graph.updateNode(box.id, { fillStyleId: null })
  recordInstanceOverride(graph, box.id, ['fillStyleId', 'fills'])

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const nodes = [...reopened.getAllNodes()]
  const copy = expectDefined(nodes.find((node) => node.type === 'INSTANCE'))
  const component = expectDefined(nodes.find((node) => node.type === 'COMPONENT'))
  const [reopenedBox] = reopened.getChildren(copy.id)
  const [componentBox] = reopened.getChildren(component.id)
  expect(componentBox.fillStyleId).toBeTruthy()
  expect(reopenedBox.fillStyleId).toBeFalsy()
  expect(hasInstanceOverride(reopened, reopenedBox.id, 'fillStyleId')).toBe(true)
  reopened.syncInstances(component.id)
  expect(reopenedBox.fillStyleId).toBeFalsy()
  expect(reopenedBox.fills).toEqual([
    expect.objectContaining({ color: expect.objectContaining({ r: 1 }) })
  ])
})

test('an instance text that sets its own leading trim keeps it after reopening', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const api = new FigmaAPI(graph)
  await api.loadFontAsync({ family: 'Inter', style: 'Regular' })
  const style = api.createTextStyle()
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  const source = graph.createNode('TEXT', card.id, { name: 'Label', text: 'Label' })
  await expectDefined(api.getNodeById(source.id)).setTextStyleIdAsync(style.id)
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [label] = graph.getChildren(instance.id)
  const proxy = expectDefined(api.getNodeById(label.id))
  if (proxy.type !== 'TEXT') throw new Error('Expected the label')
  proxy.leadingTrim = 'CAP_HEIGHT'

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = expectDefined([...reopened.getAllNodes()].find((node) => node.type === 'INSTANCE'))
  const [reopenedLabel] = reopened.getChildren(copy.id)
  expect([reopenedLabel.leadingTrim, reopenedLabel.textStyleId ?? null]).toEqual([
    'CAP_HEIGHT',
    null
  ])
})
