import { describe, expect, test } from 'bun:test'

import type { PenNode } from '@open-pencil/pen'
import { componentPropertyDefinitions } from '@open-pencil/scene-graph/components'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { parseDocument } from '../helpers/document'
import { copyOf } from '../helpers/instances'

function button(id: string, reusable: PenNode['reusable'], width: number): PenNode {
  return {
    id,
    type: 'frame',
    name: id,
    reusable,
    width,
    height: 40,
    fill: '#2563EB',
    children: [{ id: `${id}-label`, type: 'text', name: 'Label', content: id }]
  }
}

// pen.dev 2.0.1's probe: variants naming both axes, one naming one axis, a catch-all, and one in
// a plain frame inside the set.
const buttons: PenNode = {
  id: 'buttons',
  type: 'variants',
  name: 'Button',
  reusable: { size: ['md', 'lg'], tone: ['primary', 'secondary'] },
  children: [
    button('md-primary', { size: 'md', tone: 'primary' }, 100),
    button('lg', { size: 'lg' }, 160),
    button('md-secondary', { size: 'md', tone: 'secondary' }, 100),
    button('any', true, 120),
    {
      id: 'wrap',
      type: 'frame',
      children: [button('nested', { size: 'lg', tone: 'secondary' }, 100)]
    }
  ]
}

function use(id: string, variant?: PenNode['variant'], fields: Partial<PenNode> = {}): PenNode {
  return { id, type: 'ref', ref: 'buttons', ...(variant ? { variant } : {}), ...fields }
}

describe('parsePenFile — variants', () => {
  test('reads a variants node as a component set with its axes as variant properties', () => {
    const graph = parseDocument([buttons])
    const set = getNodeOrThrow(graph, 'buttons')
    expect(set.type).toBe('COMPONENT_SET')
    expect(set.layoutMode).toBe('HORIZONTAL')
    expect(
      set.componentPropertyDefinitions.map(({ name, type, defaultValue, variantOptions }) => ({
        name,
        type,
        defaultValue,
        variantOptions
      }))
    ).toEqual([
      { name: 'size', type: 'VARIANT', defaultValue: 'md', variantOptions: ['md', 'lg'] },
      {
        name: 'tone',
        type: 'VARIANT',
        defaultValue: 'primary',
        variantOptions: ['primary', 'secondary']
      }
    ])
    expect(getNodeOrThrow(graph, 'md-primary')).toMatchObject({
      type: 'COMPONENT',
      name: 'md-primary',
      componentPropertyValues: { size: 'md', tone: 'primary' }
    })
    expect(getNodeOrThrow(graph, 'lg').componentPropertyValues).toEqual({ size: 'lg' })
    expect(getNodeOrThrow(graph, 'any').componentPropertyValues).toEqual({})
    // A set's variants are its own layers; one inside a plain frame of it is a component alone.
    expect(getNodeOrThrow(graph, 'nested')).toMatchObject({
      type: 'COMPONENT',
      componentPropertyValues: {}
    })
  })

  test('draws a ref as the first variant matching it, each axis it leaves out at its first value', () => {
    const graph = parseDocument([
      buttons,
      use('default'),
      use('size-lg', { size: 'lg' }),
      use('tone-secondary', { tone: 'secondary' }),
      use('lg-secondary', { size: 'lg', tone: 'secondary' }),
      use('unknown-size', { size: 'xl' })
    ])
    const componentOf = (id: string) => getNodeOrThrow(graph, id).componentId
    expect(componentOf('default')).toBe('md-primary')
    expect(componentOf('size-lg')).toBe('lg')
    expect(componentOf('tone-secondary')).toBe('md-secondary')
    expect(componentOf('lg-secondary')).toBe('lg')
    expect(componentOf('unknown-size')).toBe('md-primary')
    expect(getNodeOrThrow(graph, 'size-lg')).toMatchObject({ type: 'INSTANCE', width: 160 })
  })

  test('draws a variant inside a plain frame of the set, as a component of its own', () => {
    const nestedOnly: PenNode = {
      ...buttons,
      reusable: { k: ['a', 'b'] },
      children: [
        button('a', { k: 'a' }, 60),
        { id: 'holder', type: 'frame', children: [button('b', { k: 'b' }, 60)] }
      ]
    }
    const graph = parseDocument([nestedOnly, use('pick-a', { k: 'a' }), use('pick-b', { k: 'b' })])
    expect(getNodeOrThrow(graph, 'pick-b').componentId).toBe('b')
    // Only the set's own variant switches through the set's properties.
    const axes = (id: string) =>
      componentPropertyDefinitions(graph, getNodeOrThrow(graph, id)).map(({ name }) => name)
    expect(axes('pick-a')).toEqual(['k'])
    expect(axes('pick-b')).toEqual([])
  })

  test('applies overrides keyed by the picked variant’s layers', () => {
    const graph = parseDocument([
      buttons,
      use('size-lg', { size: 'lg' }, { descendants: { 'lg-label': { content: 'Override' } } })
    ])
    expect(copyOf(graph, 'size-lg', 'lg-label').text).toBe('Override')
  })

  test('switches a nested instance’s variant, carrying its overrides over by layer name', () => {
    const card: PenNode = {
      id: 'card',
      type: 'frame',
      reusable: true,
      layout: 'vertical',
      children: [
        use(
          'cta',
          { tone: 'secondary' },
          { name: 'Cta', descendants: { 'md-secondary-label': { content: 'Buy' } } }
        )
      ]
    }
    const graph = parseDocument([
      buttons,
      card,
      { id: 'plain', type: 'ref', ref: 'card' },
      {
        id: 'switched',
        type: 'ref',
        ref: 'card',
        descendants: { cta: { variant: { size: 'lg' } } }
      }
    ])
    const plain = copyOf(graph, 'plain', 'cta')
    expect(plain.width).toBe(100)
    expect(graph.getChildren(plain.id)[0]?.text).toBe('Buy')

    const switched = graph.getChildren('switched')[0]
    expect(switched).toMatchObject({ type: 'INSTANCE', componentId: 'lg', width: 160 })
    expect(graph.getChildren(switched.id)[0]?.text).toBe('Buy')
  })
})
