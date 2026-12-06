import type { Effect } from '@open-pencil/scene-graph'
import { blurRadiusForSigma } from '@open-pencil/scene-graph/blur'
import { blendModeFromCSS, parseCSSShadows } from '@open-pencil/scene-graph/css'

import { isShadowCarrier, shadowCarriersOf } from '../shadow-carrier'
import type { DesignDocument, DesignElement, DesignNode } from '../types'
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

export function withCarrierBlend(carrier: DesignElement): (effect: Effect) => Effect {
  const blendMode = blendModeFromCSS(pickStyle(mergedStyle(carrier), 'mix-blend-mode') ?? 'normal')
  return (effect) => (blendMode ? { ...effect, blendMode } : effect)
}

function carriedShadows(carrier: DesignElement): Effect[] {
  return cssShadows(pickStyle(mergedStyle(carrier), 'box-shadow')).map(withCarrierBlend(carrier))
}

function isDrawn(carrier: DesignElement): boolean {
  const style = mergedStyle(carrier)
  return pickStyle(style, 'display') !== 'none' && !hiddenByVisibility(style)
}

export function drawnShadowCarriersOf(element: DesignElement): DesignElement[] {
  return shadowCarriersOf(element).filter(isDrawn)
}

export interface FoldedShadowCarriers {
  document: DesignDocument
  carried: CarriedShadows
  originalOf: (element: DesignElement) => DesignElement
}

export function foldShadowCarriers(document: DesignDocument): FoldedShadowCarriers {
  const carried: CarriedShadows = new Map()
  const originals = new Map<DesignElement, DesignElement>()
  const fold = (node: DesignNode): DesignNode => {
    if (node.type === 'text') {
      return node
    }
    const carriers = shadowCarriersOf(node)
    const children = node.children.filter((child) => !isShadowCarrier(child)).map(fold)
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
