import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  instanceMainComponent,
  instanceOverrideFields,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import {
  cloneInstanceOverrideState,
  setInstanceOverride,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solidFill } from '@open-pencil/test-support/library'

import { tabsWithTemplate } from './tabs'

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }
const GREEN: Color = { r: 0, g: 1, b: 0, a: 1 }

function modeSwap() {
  const graph = new SceneGraph()
  const sizes = graph.createCollection('Sizes')
  const small = expectDefined(sizes.modes[0]).modeId
  const large = expectDefined(graph.createMode(sizes.id, 'Large'))
  const theme = graph.createCollection('Theme')
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'))
  const tone = graph.createVariable('Tone', 'COLOR', sizes.id, RED)
  tone.valuesByMode[large] = BLUE
  const tabs = tabsWithTemplate((g, id) => {
    const mode = g.getNode(id)?.name === 'Selected=On' ? large : small
    g.updateNode(id, { variableModes: { [sizes.id]: mode }, fills: solidFill(RED) })
    g.bindVariable(id, 'fills/0/color', tone.id)
  }, graph)
  const claimedCopy = (variableModes: Record<string, string>) => {
    const copy = tabs.copyOf()
    const state = cloneInstanceOverrideState(copy.instanceOverrides)
    setInstanceOverride(state, copy.id, copy.id, 'variableModes', variableModes)
    for (const collection of Object.keys(variableModes)) {
      setInstanceOverride(state, copy.id, copy.id, variableModeOverrideField(collection))
    }
    graph.updateNode(copy.id, { variableModes, instanceOverrides: state })
    return copy
  }
  return { graph, tabs, claimedCopy, sizes: sizes.id, small, large, theme: theme.id, dark }
}

describe('the variable modes of a nested copy swapped inside an outer instance', () => {
  test.each([
    ['only had', false],
    ['repeated', true]
  ])(
    'stay the new component’s through a sync of the outer one where the copy %s the old one’s',
    (_how, repeated) => {
      const { graph, tabs, claimedCopy, sizes, small, large } = modeSwap()
      const copy = repeated ? claimedCopy({ [sizes]: small }) : tabs.copyOf()

      graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })
      graph.syncInstances(tabs.tabs.id)

      expect(graph.getNode(copy.id)?.variableModes).toEqual({ [sizes]: large })
    }
  )

  test('are the new component’s where the copy only had the old one’s', () => {
    const { graph, tabs, sizes, large } = modeSwap()
    const copy = tabs.copyOf()

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    expect(graph.getNode(copy.id)?.variableModes).toEqual({ [sizes]: large })
  })

  test('paint a fill both components bind in the new component’s mode', () => {
    const { graph, tabs } = modeSwap()
    const copy = tabs.copyOf()

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    expect(expectDefined(graph.getNode(copy.id)?.fills[0]).color).toEqual(BLUE)
  })

  test('paint the copy’s own bound fill in the new component’s mode', () => {
    const { graph, tabs } = modeSwap()
    const copy = tabs.copyOf()
    const fill = expectDefined(copy.fills[0])
    graph.updateNode(copy.id, { fills: [{ ...fill, opacity: 0.5 }] })
    recordInstanceOverride(graph, copy.id, ['fills'])

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    expect(expectDefined(graph.getNode(copy.id)?.fills[0]).color).toEqual(BLUE)
  })

  test('take the new component’s mode next to one the copy claims in another collection', () => {
    const { graph, tabs, claimedCopy, sizes, large, theme, dark } = modeSwap()
    const copy = claimedCopy({ [theme]: dark })

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    expect(graph.getNode(copy.id)?.variableModes).toEqual({ [sizes]: large, [theme]: dark })
  })

  test('drop a claimed mode the copy only repeated from the old component', () => {
    const { graph, tabs, claimedCopy, sizes, small, large } = modeSwap()
    const copy = claimedCopy({ [sizes]: small })

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    const swapped = expectDefined(graph.getNode(copy.id))
    expect(swapped.variableModes).toEqual({ [sizes]: large })
    expect(swapped.instanceOverrides.self.has(variableModeOverrideField(sizes))).toBe(false)
    expect(swapped.instanceOverrides.self.has('variableModes')).toBe(false)
  })

  test('keep a mode the outer instance claims on the copy', () => {
    const { graph, tabs, sizes, small } = modeSwap()
    const copy = tabs.copyOf()
    const outer = expectDefined(graph.getNode(expectDefined(copy.parentId)))
    const state = cloneInstanceOverrideState(outer.instanceOverrides)
    setInstanceOverride(state, outer.id, copy.id, 'variableModes', { [sizes]: small })
    setInstanceOverride(state, outer.id, copy.id, variableModeOverrideField(sizes))
    graph.updateNode(outer.id, { instanceOverrides: state })

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })
    graph.syncInstances(tabs.tabs.id)

    const swapped = expectDefined(graph.getNode(copy.id))
    expect(swapped.variableModes).toEqual({ [sizes]: small })
    expect(swapped.instanceOverrides.self.has('variableModes')).toBe(false)
  })

  test('keep a mode set on the copy next to the new component’s', () => {
    const { graph, tabs, claimedCopy, sizes, small, large, theme, dark } = modeSwap()
    const copy = claimedCopy({ [sizes]: small, [theme]: dark })

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    const swapped = expectDefined(graph.getNode(copy.id))
    expect(swapped.variableModes).toEqual({ [sizes]: large, [theme]: dark })
    expect(swapped.instanceOverrides.self.has(variableModeOverrideField(theme))).toBe(true)
  })
})

function cardVariantsWithChips() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const sizes = graph.createCollection('Sizes')
  const small = expectDefined(sizes.modes[0]).modeId
  const large = expectDefined(graph.createMode(sizes.id, 'Large'))
  const chip = (name: string, y: number, mode: string, color: Color) =>
    graph.createNode('COMPONENT', pageId, {
      name,
      y,
      variableModes: { [sizes.id]: mode },
      fills: solidFill(color)
    })
  const smallChip = chip('Small chip', 0, small, RED)
  const largeChip = chip('Large chip', 100, large, BLUE)
  const otherChip = chip('Other chip', 200, small, GREEN)
  const theme = graph.createCollection('Theme')
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'))
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Card', x: 300 })
  const variant = (name: string, shows: string) => {
    const card = graph.createNode('COMPONENT', set.id, { name })
    graph.updateNode(expectDefined(graph.createInstance(shows, card.id)).id, { name: 'Chip' })
    return card
  }
  const plain = variant('State=Plain', smallChip.id)
  const wide = variant('State=Wide', largeChip.id)
  const outer = expectDefined(graph.createInstance(plain.id, pageId, { x: 600 }))
  const copy = () => expectDefined(graph.getChildren(outer.id)[0])
  const pickMode = (collection: string, mode: string) => {
    const node = copy()
    const changes = { variableModes: { ...node.variableModes, [collection]: mode } }
    const fields = instanceOverrideFields(node, changes)
    graph.updateNode(node.id, changes)
    recordInstanceOverride(graph, node.id, fields)
  }
  return {
    graph,
    outer,
    plain,
    wide,
    otherChip,
    copy,
    pickMode,
    sizes: sizes.id,
    small,
    large,
    theme: theme.id,
    dark
  }
}

describe('a nested copy an outer swap relinks to the new variant’s layer', () => {
  test('takes that layer’s modes', () => {
    const { graph, outer, wide, copy, sizes, large } = cardVariantsWithChips()

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(copy().variableModes).toEqual({ [sizes]: large })
  })

  test('takes that layer’s fill', () => {
    const { graph, outer, wide, copy } = cardVariantsWithChips()

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(expectDefined(copy().fills[0]).color).toEqual(BLUE)
  })

  test('takes the old layer’s modes and fill again when swapped back', () => {
    const { graph, outer, plain, wide, copy, sizes, small } = cardVariantsWithChips()

    graph.swapInstanceComponent(outer.id, wide.id)
    graph.swapInstanceComponent(outer.id, plain.id)

    expect(copy().variableModes).toEqual({ [sizes]: small })
    expect(expectDefined(copy().fills[0]).color).toEqual(RED)
  })

  test('keeps the component and fill of a chip the user swapped', () => {
    const { graph, outer, wide, otherChip, copy } = cardVariantsWithChips()
    graph.swapInstanceComponent(copy().id, otherChip.id)

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(instanceMainComponent(graph, copy())?.id).toBe(otherChip.id)
    expect(expectDefined(copy().fills[0]).color).toEqual(GREEN)
  })

  test('keeps a mode the user picked on a chip they swapped', () => {
    const { graph, outer, wide, otherChip, copy, pickMode, sizes, large } = cardVariantsWithChips()
    graph.swapInstanceComponent(copy().id, otherChip.id)
    pickMode(sizes, large)

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(instanceMainComponent(graph, copy())?.id).toBe(otherChip.id)
    expect(copy().variableModes).toEqual({ [sizes]: large })
  })

  test('takes the new layer’s modes next to one the user picked', () => {
    const { graph, outer, wide, copy, pickMode, sizes, large, theme, dark } =
      cardVariantsWithChips()
    pickMode(theme, dark)

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(copy().variableModes).toEqual({ [sizes]: large, [theme]: dark })
  })

  test('lets a file’s claim that repeats the old layer’s mode follow the new layer, and keeps one apart from it', () => {
    const { graph, outer, wide, copy, sizes, small, large, theme, dark } = cardVariantsWithChips()
    const chip = copy()
    const claims = cloneInstanceOverrideState(chip.instanceOverrides)
    setInstanceOverride(claims, chip.id, chip.id, variableModeOverrideField(sizes))
    setInstanceOverride(claims, chip.id, chip.id, variableModeOverrideField(theme))
    graph.updateNode(chip.id, {
      variableModes: { [sizes]: small, [theme]: dark },
      instanceOverrides: claims
    })

    graph.swapInstanceComponent(outer.id, wide.id)

    expect(copy().variableModes).toEqual({ [sizes]: large, [theme]: dark })
  })
})
