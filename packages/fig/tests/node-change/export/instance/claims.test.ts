import { describe, expect, test } from 'bun:test'

import { CLEARED_STYLE } from '#fig/instance-overrides/fields'
import { symbolDataOf } from '#fig/instance-overrides/types'
import { sceneNodeToKiwi, FigBlobTable } from '#fig/node-change/index'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { withListingPart } from '@open-pencil/scene-graph/behaviours'
import {
  overridePathKey,
  parseInstanceLayerId,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'

/** The key an instance's overrides use for its copy `copy`. */
const pathOf = (copy: SceneNode) => overridePathKey(parseInstanceLayerId(copy.id)?.path ?? [])

describe('exporting an instance’s claims on its layers', () => {
  test.each(['new', ''])('exports plugin data before sync: "%s"', (value) => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const entry = { pluginId: 'demo', key: 'state', value: 'old' }
    graph.createNode('FRAME', component.id, { overrideKey: '2:20', pluginData: [entry] })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    const copy = expectDefined(graph.getChildren(instance.id)[0])
    const recorded = value ? withListingPart({ pluginData: [{ ...entry, value }] }, 'group') : []
    setLayerOverride(graph, copy, 'pluginData', recorded)
    if (value) graph.updateNode(copy.id, { pluginData: withListingPart(copy, 'label') })

    const [change] = sceneNodeToKiwi(
      instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const [claim] = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claim?.pluginData).toEqual(
      value
        ? [
            { pluginID: 'demo', key: 'state', value },
            { pluginID: 'open-pencil', key: 'listingPart', value: 'label' }
          ]
        : []
    )
  })

  test('merges edited text into an existing override path', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const sourceText = graph.createNode('TEXT', component.id, {
      overrideKey: '2:20',
      text: 'Default'
    })
    const created = graph.createInstance(component.id, page.id)
    expect(created).toBeDefined()
    const instance = expectDefined(created, 'instance')
    const targetText = graph.getChildren(instance.id)[0]
    expect(targetText).toBeDefined()
    const originalOverride = {
      guidPath: { guids: [{ sessionID: 2, localID: 20 }] },
      textData: { characters: 'Stale' },
      opacity: 0.5
    }
    graph.updateNode(instance.id, {
      instanceOverrides: {
        self: new Map(),
        layers: new Map([[pathOf(targetText), new Map([['text', 'Edited']])]])
      },
      source: {
        ...instance.source,
        fig: {
          ...instance.source.fig,
          symbolOverrides: [originalOverride]
        }
      }
    })

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    expect(sourceText.overrideKey).toBe('2:20')
    // Figma writes a text claim with its lines, as the layer's own record has them.
    expect(symbolDataOf(change)?.symbolOverrides).toEqual([
      {
        ...originalOverride,
        textData: {
          characters: 'Edited',
          lines: [
            {
              indentationLevel: 0,
              isFirstLineOfList: false,
              lineType: 'PLAIN',
              listStartOffset: 0,
              sourceDirectionality: 'AUTO',
              styleId: 0
            }
          ]
        }
      }
    ])
  })

  test('writes styled ranges with the characters of a text claim, as Figma does', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    graph.createNode('TEXT', component.id, {
      overrideKey: '2:20',
      text: 'Hello world',
      fontSize: 12
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const [text] = graph.getChildren(instance.id)
    // Recorded by a script that restyles the first word only; the characters are unchanged.
    graph.updateNode(text.id, { styleRuns: [{ start: 0, length: 5, style: { fontSize: 30 } }] })
    graph.updateNode(instance.id, {
      instanceOverrides: {
        self: new Map(),
        layers: new Map([[pathOf(text), new Map<string, unknown>([['styleRuns', text.styleRuns]])]])
      }
    })

    const [change] = sceneNodeToKiwi(
      instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const [claim] = symbolDataOf(change)?.symbolOverrides ?? []
    // The first word takes style 1; the rest keep the layer's own style, 0.
    expect(claim.textData).toMatchObject({
      characters: 'Hello world',
      characterStyleIDs: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0],
      styleOverrideTable: [expect.objectContaining({ styleID: 1, fontSize: 30 })]
    })
  })

  test('writes style overrides as the layer’s own record claims them, in the component’s scale', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    graph.createNode('RECTANGLE', component.id, { overrideKey: '2:20', strokeWeight: 2 })
    graph.createNode('TEXT', component.id, {
      overrideKey: '2:21',
      text: 'A',
      lineHeight: pixelLength(30)
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const [rect, text] = graph.getChildren(instance.id)
    // Placed at twice the component's size, as a scaled instance is.
    graph.updateNode(instance.id, { componentScale: 2 })
    graph.syncInstance(instance.id)
    graph.updateNode(rect.id, { strokeWeight: 8, strokeAlign: 'CENTER', cornerSmoothing: 0.6 })
    graph.updateNode(text.id, { lineHeight: null, letterSpacing: pixelLength(4) })
    graph.updateNode(instance.id, {
      instanceOverrides: {
        self: new Map(),
        layers: new Map([
          [
            pathOf(rect),
            // Recorded in the component's space, as the copy shows them at half the size.
            new Map<string, unknown>([
              ['strokeWeight', 4],
              ['strokeAlign', 'CENTER'],
              ['cornerSmoothing', 0.6]
            ])
          ],
          [
            pathOf(text),
            new Map<string, unknown>([
              ['lineHeight', null],
              ['letterSpacing', pixelLength(2)]
            ])
          ]
        ])
      },
      source: {
        ...instance.source,
        fig: {
          ...instance.source.fig,
          // A stale claim read from the file, replaced by the edit.
          symbolOverrides: [
            { guidPath: { guids: [{ sessionID: 2, localID: 20 }] }, strokeWeight: 1 }
          ]
        }
      }
    })

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    expect(symbolDataOf(change)?.symbolOverrides).toEqual([
      {
        guidPath: { guids: [{ sessionID: 2, localID: 20 }] },
        strokeWeight: 4,
        // Figma reads a missing alignment as centred, so the claim spells it out.
        strokeAlign: 'CENTER',
        cornerSmoothing: 0.6
      },
      {
        guidPath: { guids: [{ sessionID: 2, localID: 21 }] },
        lineHeight: { value: 100, units: 'PERCENT' },
        letterSpacing: { value: 2, units: 'PIXELS' }
      }
    ])
  })

  test('claims the weight an instance records after the strokes it recorded earlier', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const black = { type: 'SOLID' as const, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1 }
    const stroke = { ...black, visible: true, weight: 1, align: 'INSIDE' as const }
    graph.createNode('RECTANGLE', component.id, {
      overrideKey: '2:20',
      strokes: [stroke],
      strokeWeight: 1
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const [rect] = graph.getChildren(instance.id)
    const red = { ...stroke, color: { r: 1, g: 0, b: 0, a: 1 } }
    graph.updateNode(rect.id, { strokes: [red] })
    recordInstanceOverride(graph, rect.id, ['strokes'])
    graph.updateNode(rect.id, { strokeWeight: 4 })
    recordInstanceOverride(graph, rect.id, ['strokeWeight'])

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const [claim] = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claim?.strokeWeight).toBe(4)
  })

  test('claims a recorded stroke weight at what its binding shows, past recorded strokes', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const collection = graph.createCollection('Lines')
    const weight = graph.createVariable('weight', 'FLOAT', collection.id, 1)
    const component = graph.createNode('COMPONENT', page.id)
    const black = { type: 'SOLID' as const, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1 }
    const stroke = { ...black, visible: true, weight: 1, align: 'INSIDE' as const }
    graph.createNode('RECTANGLE', component.id, {
      overrideKey: '2:20',
      strokes: [stroke],
      strokeWeight: 1,
      boundVariables: { strokeWeight: weight.id }
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const [rect] = graph.getChildren(instance.id)
    const red = { ...stroke, color: { r: 1, g: 0, b: 0, a: 1 } }
    graph.updateNode(rect.id, { strokes: [red] })
    recordInstanceOverride(graph, rect.id, ['strokes', 'strokeWeight'])
    // The variable now resolves to 4 where the copy sits, and the copy draws its strokes so.
    graph.updateNode(rect.id, { strokes: [{ ...red, weight: 4 }], strokeWeight: 4 })

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const [claim] = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claim?.strokeWeight).toBe(4)
  })

  test('claims on a scaled instance are written in its own space, from what it records', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    graph.createNode('TEXT', component.id, {
      overrideKey: '2:20',
      text: 'Label',
      fillStyleId: '9:1'
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    graph.updateNode(instance.id, { componentScale: 2 })
    graph.syncInstance(instance.id)
    const layerId = expectDefined(graph.getChildren(instance.id)[0], 'copy').id
    const claimed = {
      strokeWeight: 4,
      cornerRadius: 8,
      dashPattern: [2, 6],
      fillStyleId: null,
      fontFamily: 'Inter',
      fontWeight: 700,
      italic: true,
      lineHeight: pixelLength(40),
      letterSpacing: pixelLength(2),
      textCase: 'UPPER'
    } satisfies Partial<SceneNode>
    graph.updateNode(layerId, claimed)
    for (const field of Object.keys(claimed))
      setLayerOverride(graph, expectDefined(graph.getNode(layerId), 'copy'), field)
    // The copy drifting from what the instance records does not change what it claims.
    graph.updateNode(layerId, { textCase: 'LOWER' })

    const [change] = sceneNodeToKiwi(
      expectDefined(graph.getNode(instance.id), 'instance'),
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const claims = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claims).toHaveLength(1)
    expect(claims[0]).toMatchObject({
      strokeWeight: 2,
      cornerRadius: 4,
      dashPattern: [1, 3],
      styleIdForFill: CLEARED_STYLE,
      fontName: { family: 'Inter', style: 'Bold Italic' },
      lineHeight: { value: 20, units: 'PIXELS' },
      letterSpacing: { value: 1, units: 'PIXELS' },
      textCase: 'UPPER'
    })
  })

  test('a field a component property drives claims what the property shows', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id, {
      componentPropertyDefinitions: [
        { id: 'prop:shown', name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' }
      ]
    })
    graph.createNode('TEXT', component.id, {
      overrideKey: '2:20',
      text: 'Label',
      componentPropertyReferences: [{ propertyId: 'prop:shown', field: 'VISIBLE' }]
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const layer = expectDefined(graph.getChildren(instance.id)[0], 'copy')
    // Hidden before the instance set the property, which shows the layer now.
    setLayerOverride(graph, layer, 'visible', false)
    graph.updateNode(instance.id, { componentPropertyAssignments: { 'prop:shown': 'true' } })
    graph.syncInstance(instance.id)
    expect(graph.getNode(layer.id)?.visible).toBe(true)

    const [change] = sceneNodeToKiwi(
      expectDefined(graph.getNode(instance.id), 'instance'),
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const claims = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claims.find((claim) => 'visible' in claim)?.visible).toBe(true)
  })

  test('a text an assignment outranks claims the assigned characters', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id, {
      componentPropertyDefinitions: [
        { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Default' }
      ]
    })
    graph.createNode('TEXT', component.id, {
      overrideKey: '2:20',
      text: 'Default',
      componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const layer = expectDefined(graph.getChildren(instance.id)[0], 'copy')
    // Edited before the instance assigned the property, which wins at the same level.
    setLayerOverride(graph, layer, 'text', 'Edited')
    graph.updateNode(instance.id, { componentPropertyAssignments: { 'prop:label': 'Assigned' } })
    graph.syncInstance(instance.id)
    expect(graph.getNode(layer.id)?.text).toBe('Assigned')

    const [change] = sceneNodeToKiwi(
      expectDefined(graph.getNode(instance.id), 'instance'),
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )

    const claims = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claims.find((claim) => claim.textData)?.textData).toMatchObject({
      characters: 'Assigned'
    })
  })
})
