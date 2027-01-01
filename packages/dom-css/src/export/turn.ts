import { compact } from 'es-toolkit/array'
import { round } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  getNodeLocalMatrix,
  getNodeWorldBounds,
  isTransformed
} from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import {
  drawnTransform3d,
  inItsSpace,
  cssOrigin,
  cssTransform3d,
  isTilted,
  sharesSpace
} from '@open-pencil/scene-graph/transform3d'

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

/**
 * A layer's 3D transform about its own origin, for an element that turns about its centre, where
 * its flat turn needs the origin to be.
 */
function spaceCSS(node: SceneNode, moves = false): string {
  if (!node.transform3d?.visible || !(moves || isTilted(node))) return ''
  const functions = cssTransform3d(node.transform3d, moves)
  if (!node.transformOrigin) return functions
  const { x, y } = node.transformOrigin
  const from = [x, y].map(({ unit, value }) =>
    unit === 'PERCENT' ? `${round(value - 50, 4)}%` : `calc(${value}px - 50%)`
  )
  const back = [x, y].map(({ unit, value }) =>
    unit === 'PERCENT' ? `${round(50 - value, 4)}%` : `calc(50% - ${value}px)`
  )
  return `translate(${from.join(', ')}) ${functions} translate(${back.join(', ')})`
}

/**
 * A layer's turn, mirroring, skew, and turn in space as one `transform` about its centre, where
 * motion turns and scales it. While its turn in space `moves`, every part of that is written, so
 * one moment eases into the next.
 */
export function centredTransform(node: SceneNode, moves = false): string {
  return compact([turnCSS(node), flipCSS(node), skewCSS(node), spaceCSS(node, moves)]).join(' ')
}

/**
 * Writes a layer's place on its parent's plane and its turn out of it as one `transform`. An
 * origin is a `transform-origin` where nothing else turns the layer about its centre.
 */
export function addTransform(style: DesignStyleDeclaration, node: SceneNode): void {
  const flat = compact([turnCSS(node), flipCSS(node), skewCSS(node)])
  const tilted = isTilted(node) && node.transform3d
  if (tilted && flat.length === 0 && node.transformOrigin) {
    style.transform = cssTransform3d(tilted)
    style['transform-origin'] = cssOrigin(node.transformOrigin)
  } else {
    const transform = centredTransform(node)
    if (transform) style.transform = transform
  }
  if (node.transform3d?.visible && !node.transform3d.backfaceVisible) {
    style['backface-visibility'] = 'hidden'
  }
}

/** Writes the space a layer's children turn in. */
export function addScene(style: DesignStyleDeclaration, { scene3d }: SceneNode): void {
  if (!scene3d) return
  if (scene3d.visible && scene3d.perspective >= 0) {
    style.perspective = `${scene3d.perspective}px`
    if (scene3d.perspectiveOrigin) {
      style['perspective-origin'] = cssOrigin(scene3d.perspectiveOrigin)
    }
  }
  if (scene3d.preserve3d) style['transform-style'] = 'preserve-3d'
}

/**
 * A layer as the canvas draws it: one that shares its space with the layers in it has no opacity,
 * blend mode, or effects, and clips nothing, which CSS would flatten the layers for, and one in a
 * mask's reach lies flat.
 */
export function asDrawn(graph: SceneGraph, node: SceneNode): SceneNode {
  const transform3d = drawnTransform3d(graph, node)
  const flat = transform3d === node.transform3d ? node : { ...node, transform3d }
  return sharesSpace(flat) ? { ...inItsSpace(flat), clipsContent: false } : flat
}

function turnCSS(node: SceneNode): string {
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
