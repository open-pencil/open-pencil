import { omit } from 'es-toolkit'

import type { Effect } from '@open-pencil/scene-graph'
import { blurRadiusForSigma } from '@open-pencil/scene-graph/blur'
import {
  blendModeFromCSS,
  dimension,
  parseCSSNumber,
  parseCSSShadows
} from '@open-pencil/scene-graph/css'

import { isShadowCarrier, shadowCarriersOf } from '../shadow-carrier'
import type { DesignDocument, DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { mergedStyle, pickStyle } from './css-values'
import { hiddenByVisibility } from './flow'

export type CarriedShadows = Map<DesignElement, Effect[]>

/**
 * CSS shadows as the layer's effects, each blurred as the browser blurs it: CSS blurs a shadow
 * by half its blur length, which the canvas draws from the radius that gives that sigma.
 */
export function cssShadows(value: string | undefined): Effect[] {
  // Imported HTML is read as sRGB, as its colors are written for the web.
  return parseCSSShadows(value, 'srgb').map((effect) => ({
    ...effect,
    radius: blurRadiusForSigma(effect.radius / 2)
  }))
}

/**
 * A `box-shadow` list as the layer's effects: a drop shadow never shows behind the box, as the
 * browser paints an outer shadow only outside the border box, so a translucent background or a
 * border over it shows what is behind the box, not the shadow.
 */
export function boxShadows(value: string | undefined): Effect[] {
  return cssShadows(value).map((effect) =>
    effect.type === 'DROP_SHADOW' ? { ...effect, showShadowBehindNode: false } : effect
  )
}

export function carrierOpacity(carrier: DesignElement): number {
  const value = pickStyle(mergedStyle(carrier), 'opacity')
  const percentage = value ? dimension(value.trim()) : null
  if (percentage?.unit === '%') {
    return percentage.number / 100
  }
  return parseCSSNumber(value) ?? 1
}

export function asCarrierDraws(carrier: DesignElement): (effect: Effect) => Effect {
  const blendMode = blendModeFromCSS(pickStyle(mergedStyle(carrier), 'mix-blend-mode') ?? 'normal')
  const opacity = carrierOpacity(carrier)
  return (effect) => ({
    ...effect,
    color: { ...effect.color, a: effect.color.a * opacity },
    ...(blendMode && { blendMode })
  })
}

function carriedShadows(carrier: DesignElement): Effect[] {
  return boxShadows(pickStyle(mergedStyle(carrier), 'box-shadow')).map(asCarrierDraws(carrier))
}

function isDrawn(carrier: DesignElement): boolean {
  const style = mergedStyle(carrier)
  const display = pickStyle(style, 'display')
  const boxless = display === 'none' || display === 'contents'
  return !boxless && !hiddenByVisibility(style) && carrierOpacity(carrier) !== 0
}

function showsInHiddenHost(host: DesignElement, carrier: DesignElement): boolean {
  const shown = pickStyle(mergedStyle(carrier), 'visibility')?.trim() === 'visible'
  return shown && hiddenByVisibility(mergedStyle(host))
}

function foldedShadowCarriersOf(host: DesignElement): DesignElement[] {
  return shadowCarriersOf(host).filter((carrier) => !showsInHiddenHost(host, carrier))
}

export function drawnShadowCarriersOf(element: DesignElement): DesignElement[] {
  return foldedShadowCarriersOf(element).filter(isDrawn)
}

const CARRIER_DRAWS = ['box-shadow', 'mix-blend-mode', 'opacity']

export interface FoldedShadowCarriers {
  document: DesignDocument
  carried: CarriedShadows
  originalOf: (element: DesignElement) => DesignElement
}

export function foldShadowCarriers(document: DesignDocument): FoldedShadowCarriers {
  const carried: CarriedShadows = new Map()
  const originals = new Map<DesignElement, DesignElement>()
  const standAlone = (carrier: DesignElement): DesignElement => {
    const withoutDraws = (style: DesignStyleDeclaration | undefined) =>
      style && omit(style, CARRIER_DRAWS)
    const shown: DesignElement = {
      ...carrier,
      inlineStyle: withoutDraws(carrier.inlineStyle),
      computedStyle: withoutDraws(carrier.computedStyle)
    }
    originals.set(shown, carrier)
    carried.set(shown, carriedShadows(carrier))
    return shown
  }
  const fold = (node: DesignNode): DesignNode => {
    if (node.type === 'text') {
      return node
    }
    if (isShadowCarrier(node)) {
      return standAlone(node)
    }
    const carriers = foldedShadowCarriersOf(node)
    const children = node.children
      .filter((child) => child.type !== 'element' || !carriers.includes(child))
      .map(fold)
    const unchanged =
      carriers.length === 0 && children.every((child, index) => child === node.children[index])
    if (unchanged) {
      return node
    }
    const folded: DesignElement = { ...node, children }
    originals.set(folded, node)
    const drawn = carriers.filter(isDrawn)
    if (drawn.length > 0) {
      carried.set(folded, drawn.flatMap(carriedShadows))
    }
    return folded
  }
  return {
    document: { ...document, children: document.children.map(fold) },
    carried,
    originalOf: (element) => originals.get(element) ?? element
  }
}
