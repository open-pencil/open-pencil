import { compact } from 'es-toolkit/array'
import { round } from 'es-toolkit/math'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  getNodeLocalMatrix,
  getNodeWorldBounds,
  isTransformed
} from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { DesignStyleDeclaration } from '../types'
import { sumLengths } from './css'

/**
 * A layer's own turn as CSS writes it, before its mirroring: the canvas mirrors a layer after it
 * turns, and a turn mirrored on one axis runs the other way.
 */
export function ownTurn(node: SceneNode): number {
  return node.flipX === node.flipY ? node.rotation : 0 - node.rotation
}

function flipCSS({ flipX, flipY }: SceneNode): string {
  if (flipX && flipY) return 'scale(-1)'
  if (flipX) return 'scaleX(-1)'
  return flipY ? 'scaleY(-1)' : ''
}

/** A layer's skew, shortened down its y axis since CSS lengthens the axis it leans. */
function skewCSS(node: SceneNode): string {
  if (node.skew === 0) return ''
  const shortened = round(Math.cos((node.skew * Math.PI) / 180), 6)
  return `skewX(${node.skew}deg) scaleY(${shortened})`
}

/** What a layer's `transform` holds besides its turn, which motion takes as `rotate`. */
export function unturnedTransform(node: SceneNode): string {
  return compact([flipCSS(node), skewCSS(node)]).join(' ')
}

export function turnCSS(node: SceneNode): string {
  const turn = ownTurn(node)
  return turn === 0 ? '' : `rotate(${turn}deg)`
}

/**
 * How far a layer's centre moves as it turns, from where its box is placed. CSS turns every box
 * about its centre, as the canvas does all but a line, which it turns about its start.
 */
export function turnShift(node: SceneNode): Vector {
  if (node.type !== 'LINE' || !isTransformed(node)) return { x: 0, y: 0 }
  const center = { x: node.width / 2, y: node.height / 2 }
  const moved = Matrix.mapPoint(getNodeLocalMatrix(node, { x: 0, y: 0 }), center)
  return { x: moved.x - center.x, y: moved.y - center.y }
}

/**
 * Gives a turned layer in its parent's flow the room auto layout gives it, that of the box around
 * its corners. CSS keeps the room of the box before it turns, so margins make up the difference.
 */
export function addTurnedRoom(style: DesignStyleDeclaration, node: SceneNode): void {
  if (node.rotation === 0 && node.skew === 0) return
  const drawn = getNodeWorldBounds(node)
  for (const [extra, sides] of [
    [drawn.width - node.width, ['left', 'right']],
    [drawn.height - node.height, ['top', 'bottom']]
  ] as const) {
    const margin = round(extra / 2, 2)
    if (margin === 0) continue
    for (const side of sides) {
      const property = `margin-${side}`
      const own = `${margin}px`
      style[property] = Object.hasOwn(style, property) ? sumLengths(style[property], own) : own
    }
  }
}
