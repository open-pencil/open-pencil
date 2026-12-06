import { describe, expect, test } from 'bun:test'

import {
  effectBindingScales,
  effectBindingScalesFromKiwi,
  effectBindingsFromKiwi,
  effectVariableAliases,
  kiwiEffectWithBindings
} from '#fig/node-change/variable/effects'

import type { Effect, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { floatVariableAlias } from '@open-pencil/test-support/fig/variable-expressions'

const SIZE = 4
const LIFT = 5

function expression(name: string, ...args: VariableDataEntry[]): VariableDataEntry {
  return {
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: { expressionValue: { expressionFunction: name, expressionArguments: args } }
  }
}

function factor(value: number): VariableDataEntry {
  return { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: { floatValue: value } }
}

describe('effect bindings read from a .fig effect', () => {
  test('take a variable × number as a binding with its constant, in either order', () => {
    const effects: Effect[] = [
      {
        type: 'DROP_SHADOW',
        radiusVar: expression('MULTIPLY', floatVariableAlias(SIZE), factor(2)),
        yVar: expression('MULTIPLY', factor(0.5), floatVariableAlias(LIFT)),
        spreadVar: floatVariableAlias(SIZE)
      }
    ]

    expect(effectBindingsFromKiwi(effects)).toEqual({
      'effects/0/radius': '1:4',
      'effects/0/offsetY': '1:5',
      'effects/0/spread': '1:4'
    })
    expect(effectBindingScalesFromKiwi(effects)).toEqual({
      'effects/0/radius': 2,
      'effects/0/offsetY': 0.5
    })
  })

  test('skip an expression that is not a constant times one variable, without failing', () => {
    const effects: Effect[] = [
      {
        type: 'DROP_SHADOW',
        radiusVar: expression('ADDITION', floatVariableAlias(SIZE), factor(2)),
        yVar: expression('MULTIPLY', floatVariableAlias(SIZE), floatVariableAlias(LIFT))
      }
    ]

    expect(effectBindingsFromKiwi(effects)).toEqual({})
    expect(effectBindingScalesFromKiwi(effects)).toEqual({})
  })

  test('list the variables an expression names, for library resolution', () => {
    const effect: Effect = {
      type: 'DROP_SHADOW',
      radiusVar: expression('ADDITION', floatVariableAlias(SIZE), factor(2)),
      yVar: expression('MULTIPLY', factor(2), floatVariableAlias(LIFT))
    }

    expect(effectVariableAliases(effect)).toEqual([{ guid: guid(SIZE) }, { guid: guid(LIFT) }])
  })

  test('list no variables of an expression nested deeper than the decoder reads', () => {
    const tooDeep = Array.from({ length: 100 }).reduce<VariableDataEntry>(
      (inner) => expression('MULTIPLY', factor(1), inner),
      floatVariableAlias(SIZE)
    )
    const effect: Effect = {
      type: 'DROP_SHADOW',
      radiusVar: tooDeep,
      yVar: floatVariableAlias(LIFT)
    }

    expect(effectVariableAliases(effect)).toEqual([{ guid: guid(LIFT) }])
  })

  test('leave out the scale a scaled instance writes into its own effects', () => {
    const effects: Effect[] = [
      {
        type: 'DROP_SHADOW',
        radiusVar: expression('MULTIPLY', factor(1.5), floatVariableAlias(SIZE)),
        yVar: expression('MULTIPLY', factor(3), floatVariableAlias(LIFT))
      }
    ]

    expect(effectBindingScales(effectBindingScalesFromKiwi(effects), 1.5)).toEqual({
      'effects/0/offsetY': 2
    })
  })

  test('take a constant that is 1 up to float rounding as a plain alias', () => {
    const effects: Effect[] = [
      {
        type: 'DROP_SHADOW',
        radiusVar: expression('MULTIPLY', factor(1 - 1e-7), floatVariableAlias(SIZE))
      }
    ]

    expect(effectBindingScalesFromKiwi(effects)).toEqual({})
    expect(effectBindingScales({ 'effects/0/radius': 49 }, 49 + 1e-7)).toEqual({})
  })
})

describe('effect bindings written to a .fig effect', () => {
  const bound = { 'effects/0/radius': '1:4', 'effects/0/offsetY': '1:5' }
  const write = (scales: Record<string, number>, ownScale: number) =>
    kiwiEffectWithBindings({ type: 'DROP_SHADOW' }, 0, bound, scales, ownScale, (id) => ({
      guid: guid(Number(id.split(':')[1]))
    }))

  test('write a plain alias, or the variable times its constant', () => {
    expect(write({ 'effects/0/offsetY': 0.5 }, 1)).toEqual({
      type: 'DROP_SHADOW',
      radiusVar: floatVariableAlias(SIZE),
      yVar: expression('MULTIPLY', factor(0.5), floatVariableAlias(LIFT))
    })
  })

  test('write a constant that is 1 up to float rounding as a plain alias', () => {
    const scale = 49
    expect((1 / scale) * scale).not.toBe(1)
    expect(write({ 'effects/0/radius': 1 / scale, 'effects/0/offsetY': 1 / scale }, scale)).toEqual(
      {
        type: 'DROP_SHADOW',
        radiusVar: floatVariableAlias(SIZE),
        yVar: floatVariableAlias(LIFT)
      }
    )
  })

  test('keep a colour binding a plain colour alias on a scaled instance', () => {
    const colorAlias = {
      dataType: 'ALIAS',
      resolvedDataType: 'COLOR',
      value: { alias: { guid: guid(SIZE) } }
    }
    const written = kiwiEffectWithBindings(
      { type: 'DROP_SHADOW' },
      0,
      { 'effects/0/color': '1:4' },
      {},
      1.5,
      (id) => ({ guid: guid(Number(id.split(':')[1])) })
    )

    expect(written).toEqual({ type: 'DROP_SHADOW', colorVar: colorAlias })
  })

  test('put a scaled instance’s own scale back into its constants', () => {
    expect(write({ 'effects/0/offsetY': 2 }, 1.5)).toEqual({
      type: 'DROP_SHADOW',
      radiusVar: expression('MULTIPLY', factor(1.5), floatVariableAlias(SIZE)),
      yVar: expression('MULTIPLY', factor(3), floatVariableAlias(LIFT))
    })
  })
})
