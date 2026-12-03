import { easingToCSS } from '#dom-css/tokens/values'
import type {
  DesignElement,
  DesignNode,
  DesignStyleDeclaration,
  LayerMotion,
  MotionEase
} from '#dom-css/types'
import { pickBy } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  presetEasing,
  staggerGrouping,
  staggerOrigin,
  staggerPieceAt,
  staggerPieces,
  staggerPieceSpan,
  staggerSteps,
  type MotionTimeline,
  type StaggerPieceMotion
} from '@open-pencil/scene-graph/motion'

import { motionEase } from './script'

const round = (value: number, places = 4) => Number(value.toFixed(places))

/** A piece's motion as CSS: its move, turn, scale, opacity, and blur. */
function pieceCSS(motion: StaggerPieceMotion): string {
  return [
    `translate: ${round(motion.x)}px ${round(motion.y)}px`,
    `rotate: ${round(motion.rotation)}deg`,
    `scale: ${round(motion.scale)}`,
    `opacity: ${round(motion.opacity)}`,
    `filter: blur(${round(motion.blur)}px)`
  ].join('; ')
}

/** A piece's values at rest, as it is drawn without the stagger. */
const PIECE_REST: Record<string, string | number> = {
  x: 0,
  y: 0,
  rotate: 0,
  scale: 1,
  opacity: 1,
  filter: 'blur(0px)'
}

/** A moment a piece is drawn at, and whether the stretch after it eases by the preset's curve. */
interface PieceFrame {
  time: number
  piece: StaggerPieceMotion
  eased: boolean
}

/** A text's pieces as the text stagger moves them, written into the text's CSS. */
export interface StaggeredText {
  children: DesignNode[]
  keyframes: string[]
}

/**
 * The text's content split into the pieces its first text stagger moves, each an inline block
 * playing the stagger over the frame's timeline: held at its start until its step begins, eased
 * to rest, or away from it as it plays out, then held. A piece's motion changes evenly with its
 * progress, so its first and last frames, eased by the preset's easing, are the frames between.
 * The text is read from what the projection wrote, lined up with the layer's own; when they do
 * not line up, as in text the projection rewrote, null.
 */
/** How long before its end a held piece jumps, so the jump reads as one. */
const HOLD_SECONDS = 1e-3

/** How finely a piece's moves are sampled where the timeline ends before it rests, a second. */
const SAMPLES_PER_SECOND = 30

export function staggeredText(
  node: SceneNode,
  children: DesignNode[],
  timeline: MotionTimeline,
  name: string
): StaggeredText | null {
  const preset = node.motionPresets.find((each) => each.kind === 'text_stagger')
  if (!preset || timeline.duration <= 0) return null
  const grouping = staggerGrouping(preset)
  const { pieceOf, count } = staggerPieces(node.text, grouping)
  if (count === 0) return null
  const { stepOf, steps } = staggerSteps(preset, count, node.id)
  const origin = staggerOrigin(preset)
  const easing = easingToCSS(presetEasing(preset))
  const { duration } = timeline
  const percent = (seconds: number) => round((Math.min(duration, seconds) / duration) * 100, 3)
  const iterations = timeline.loop ? 'infinite' : '1'
  const paused = timeline.autoplay ? '' : ' paused'

  const keyframes: string[] = []
  const ruleOf = new Map<number, string>()
  const motionOf = new Map<number, LayerMotion>()
  /** The moments a step's pieces are drawn at, and whether the stretch after each is eased. */
  const framesOf = (step: number): PieceFrame[] => {
    const { start, end } = staggerPieceSpan(preset, step, steps)
    const at = (time: number, eased = false): PieceFrame => ({
      time: Math.min(duration, time),
      piece: staggerPieceAt(preset, step, steps, time),
      eased
    })
    if (end <= duration) {
      // A hold keeps the piece at its start until its end, then jumps: a frame just before the
      // end says so, as Motion has no hold of its own.
      if (presetEasing(preset).easing === 'HOLD') {
        const wait = Math.min(HOLD_SECONDS, (end - start) / 2)
        return [at(0), at(start), { ...at(start), time: end - wait }, at(end), at(duration)]
      }
      return [at(0), at(start, true), at(end), at(duration)]
    }
    // The timeline ends while the piece moves: its moves up to then are sampled, so it is where
    // the stagger has it when the timeline ends, not finished early.
    const shown = Math.max(0, duration - start)
    const samples = Math.max(1, Math.ceil(shown * SAMPLES_PER_SECOND))
    return [
      at(0),
      ...Array.from({ length: samples + 1 }, (_, index) => at(start + (shown * index) / samples))
    ]
  }
  const animationOf = (step: number): string => {
    let rule = ruleOf.get(step)
    if (!rule) {
      rule = `${name}-piece-${step}`
      const frames = framesOf(step).map(
        ({ time, piece, eased }) =>
          `${percent(time)}% { ${pieceCSS(piece)}${eased ? `; animation-timing-function: ${easing}` : ''} }`
      )
      keyframes.push(`@keyframes ${rule} { ${frames.join(' ')} }`)
      ruleOf.set(step, rule)
    }
    return `${rule} ${round(duration, 3)}s linear ${iterations} both${paused}`
  }
  /** A step's motion as the Motion library plays it, for an export that plays it so. */
  const pieceMotionOf = (step: number): LayerMotion => {
    let motion = motionOf.get(step)
    if (!motion) {
      const frames = framesOf(step)
      const value = (of: (piece: StaggerPieceMotion) => string | number) => ({
        keyframes: frames.map(({ piece }) => of(piece)),
        times: frames.map(({ time }) => round(time / duration, 6)),
        ease: frames.slice(0, -1).map(({ time, eased }, index): MotionEase => {
          const next = frames[index + 1]
          return eased ? motionEase(presetEasing(preset), next.time - time) : 'linear'
        })
      })
      motion = {
        duration,
        loop: timeline.loop,
        autoplay: timeline.autoplay,
        // Only what the stagger moves the piece from rest: a value held at rest throughout is
        // how the piece is drawn without one, and one held away from it, such as a piece the
        // timeline ends before, still holds.
        values: pickBy(
          {
            x: value((piece) => round(piece.x)),
            y: value((piece) => round(piece.y)),
            rotate: value((piece) => round(piece.rotation)),
            scale: value((piece) => round(piece.scale)),
            opacity: value((piece) => round(piece.opacity)),
            filter: value((piece) => `blur(${round(piece.blur)}px)`)
          },
          ({ keyframes: values }, name) => values.some((each) => each !== PIECE_REST[name])
        ),
        rotate: 0
      }
      motionOf.set(step, motion)
    }
    return motion
  }
  const pieceStyle = (piece: number): DesignStyleDeclaration => ({
    display: 'inline-block',
    // Spaces in a piece stay, and a piece of several words still wraps within the text's box.
    'white-space': 'pre-wrap',
    'transform-origin': `${round(origin.x * 100)}% ${round(origin.y * 100)}%`,
    animation: animationOf(stepOf[piece] ?? 0)
  })

  // Lines up the projection's text with the layer's, skipping what the projection leaves out.
  let at = 0
  const reading = { lined: true }
  const split = (text: string): DesignNode[] => {
    const pieces: { piece: number; text: string }[] = []
    for (const char of text) {
      while (at < node.text.length && !node.text.startsWith(char, at)) at++
      if (at >= node.text.length) {
        reading.lined = false
        return [{ type: 'text', text }]
      }
      const piece = pieceOf[at] ?? 0
      at += char.length
      const last = pieces.at(-1)
      if (last?.piece === piece) last.text += char
      else pieces.push({ piece, text: char })
    }
    const spans: DesignNode[] = pieces.map(({ piece, text: words }) => ({
      type: 'element',
      tagName: 'span',
      attrs: {},
      inlineStyle: pieceStyle(piece),
      motion: pieceMotionOf(stepOf[piece] ?? 0),
      children: [{ type: 'text', text: words }]
    }))
    if (grouping !== 'CHARACTER' && grouping !== 'CHARACTER_NO_WHITESPACE') return spans
    // A word's letters stay on one line, as the canvas breaks lines between words.
    const words: DesignNode[] = []
    let word: DesignNode[] = []
    const close = () => {
      if (word.length > 0)
        words.push({
          type: 'element',
          tagName: 'span',
          attrs: {},
          inlineStyle: { 'white-space': 'nowrap' },
          children: word
        })
      word = []
    }
    // A word ends at whitespace, which a piece may hold after its character.
    pieces.forEach(({ text: piece }, index) => {
      if (/^\s+$/u.test(piece)) {
        close()
        words.push(spans[index])
        return
      }
      word.push(spans[index])
      if (/\s$/u.test(piece)) close()
    })
    close()
    return words
  }
  const walk = (nodes: DesignNode[]): DesignNode[] =>
    nodes.flatMap((child): DesignNode[] => {
      if (child.type === 'text') return split(child.text)
      const element: DesignElement = { ...child, children: walk(child.children) }
      return [element]
    })
  const result = walk(children)
  return reading.lined ? { children: result, keyframes } : null
}
