import { afterEach, describe, expect, test } from 'bun:test'

import type { Effect } from '@open-pencil/scene-graph'
import { DEFAULT_GLASS } from '@open-pencil/scene-graph/constants'

import {
  createDefaultEffect,
  effectOptions,
  effectOptionsFor,
  shaderSlotFree
} from '#vue/controls/effects/helpers'
import { messageDefaults, messageStores } from '#vue/i18n'
import { setLocale } from '#vue/i18n/locale'

const glass: Effect = { ...createDefaultEffect(), type: 'GLASS', glass: { ...DEFAULT_GLASS } }
const offersGlass = (effects: Effect[], index: number) =>
  effectOptionsFor(effects, index).some((option) => option.value === 'GLASS')

describe('effect type options', () => {
  test('glass is offered only where no other row holds it', () => {
    const effects = [glass, createDefaultEffect()]
    expect(offersGlass(effects, 0)).toBe(true)
    expect(offersGlass(effects, 1)).toBe(false)
    expect(offersGlass([createDefaultEffect()], 0)).toBe(true)
  })

  test('texture, like glass, is offered once per layer, and noise to every row', () => {
    const texture: Effect = { ...createDefaultEffect(), type: 'TEXTURE' }
    const offers = (effects: Effect[], index: number, type: Effect['type']) =>
      effectOptionsFor(effects, index).some((option) => option.value === type)
    const effects = [texture, createDefaultEffect()]
    expect(offers(effects, 0, 'TEXTURE')).toBe(true)
    expect(offers(effects, 1, 'TEXTURE')).toBe(false)
    expect(offers(effects, 1, 'NOISE')).toBe(true)
  })

  test('a shader effect is offered once per layer, since its frame stands in for the layer', () => {
    const shader: Effect = { ...createDefaultEffect(), type: 'SHADER', shader: { image: 'a' } }
    const offers = (effects: Effect[], index: number) =>
      effectOptionsFor(effects, index).some((option) => option.value === 'SHADER')
    const effects = [shader, createDefaultEffect()]
    expect(offers(effects, 0)).toBe(true)
    expect(offers(effects, 1)).toBe(false)
    expect(offers([createDefaultEffect()], 0)).toBe(true)
  })

  test('a Figma shader row becomes the layer’s Shader effect only while no other row holds it', () => {
    const shader: Effect = { ...createDefaultEffect(), type: 'SHADER', shader: { image: 'a' } }
    const figma: Effect = {
      ...createDefaultEffect(),
      type: 'SHADER',
      customEffectAssetRef: { key: 'k', version: '1' }
    }
    expect(shaderSlotFree([shader, figma], 1)).toBe(false)
    expect(shaderSlotFree([figma, createDefaultEffect()], 0)).toBe(true)
    expect(shaderSlotFree([figma, shader], 1)).toBe(true)
  })

  test('every glass row keeps glass when a script gave the layer several', () => {
    const effects = [glass, glass]
    expect(offersGlass(effects, 0)).toBe(true)
    expect(offersGlass(effects, 1)).toBe(true)
  })
})

describe('effect type labels', () => {
  afterEach(() => setLocale('en'))

  /** The labels `effectOptions` gives, beside the active catalog's, in the same order. */
  const labelsBesideCatalog = () => {
    const catalog = messageStores.panels.get()
    return {
      labels: effectOptions().map((option) => option.label),
      catalog: [
        catalog.dropShadow,
        catalog.innerShadow,
        catalog.layerBlur,
        catalog.backgroundBlur,
        catalog.foregroundBlur,
        catalog.noise,
        catalog.texture,
        catalog.glass,
        catalog.shader
      ]
    }
  }

  test('follow the language once its translations load', async () => {
    const before = labelsBesideCatalog()
    expect(before.labels).toEqual(before.catalog)
    const english = messageStores.panels.get()
    setLocale('de')
    // The catalog is replaced when the German translations arrive.
    await new Promise<void>((resolve) => {
      const stop = messageStores.panels.subscribe((messages) => {
        if (messages === english) return
        queueMicrotask(() => stop())
        resolve()
      })
    })
    expect(messageStores.panels.get().dropShadow).not.toBe(messageDefaults.panels.dropShadow)
    const after = labelsBesideCatalog()
    expect(after.labels).toEqual(after.catalog)
  })
})
