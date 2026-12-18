/** @jsxImportSource @open-pencil/design-jsx */
import {
  Ellipse,
  Frame,
  Text,
  Vector,
  dropShadow,
  linearGradient,
  type TreeNode
} from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN } from '../palette'

const TILES = ['Loading', 'Saved', 'Liked', 'Alert', 'Download'] as const
const RING = 'M32 2A30 30 0 1 1 31.99 2'
const HEART =
  'M30 52C30 52 2 35 2 17C2 8.5 8.5 2 17 2C22.5 2 27.5 5 30 9.5C32.5 5 37.5 2 43 2C51.5 2 58 8.5 58 17C58 35 30 52 30 52Z'
const BELL =
  'M24 2C14 2 8 10 8 20V34L2 42H46L40 34V20C40 10 34 2 24 2ZM18 48C18 51.5 20.5 54 24 54S30 51.5 30 48'

/** A heading and a caption at the top of a board. */
function header(title: string, caption: string, x: number) {
  return [
    <Text name="Heading" x={x} y={40} size={22} weight={700} color={LUMEN.text}>
      {title}
    </Text>,
    <Text name="Caption" x={x} y={72} size={14} color={LUMEN.muted}>
      {caption}
    </Text>
  ]
}

/**
 * Five micro-interactions on a three-second loop, each a different kind of motion: a spinner of
 * path trims, a check drawn by a path preset, a heart that fills and springs, a bell that rings
 * with a badge popping in, and an arrow dropping into a tray.
 */
export function interactions(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.interactions}
      w={880}
      h={420}
      rounded={32}
      bg={LUMEN.surface}
      timeline={{ duration: 3, loop: true }}
    >
      {header('Micro-interactions', 'Loader, done, like, alert, download', 48)}
      {TILES.map((label, index) => (
        <Frame
          name={`${label} tile`}
          x={48 + index * 160}
          y={130}
          w={144}
          h={220}
          rounded={24}
          bg={LUMEN.raised}
        >
          <Text
            name="Label"
            x={0}
            y={176}
            w={144}
            textAlign="center"
            size={13}
            weight={600}
            color={LUMEN.soft}
          >
            {label}
          </Text>
        </Frame>
      ))}
      <Vector
        name="Spinner track"
        x={88}
        y={180}
        w={64}
        h={64}
        d={RING}
        stroke={LUMEN.line}
        strokeWidth={6}
      />
      <Vector
        name="Spinner"
        x={88}
        y={180}
        w={64}
        h={64}
        d={RING}
        stroke={LUMEN.violet}
        strokeWidth={6}
        strokeCap="round"
        keyframes={{
          trimEnd: {
            operation: 'set',
            keyframes: [
              { time: 0, value: 0.05 },
              { time: 1.5, value: 0.85, easing: 'ease-in-out' },
              { time: 3, value: 1.05, easing: 'ease-in-out' }
            ]
          },
          trimStart: {
            operation: 'set',
            keyframes: [
              { time: 0, value: 0 },
              { time: 1.5, value: 0.1, easing: 'ease-in-out' },
              { time: 3, value: 1, easing: 'ease-in-out' }
            ]
          },
          rotation: [
            { time: 0, value: 0 },
            { time: 3, value: -720, easing: 'linear' }
          ]
        }}
      />
      <Ellipse
        name="Done"
        x={248}
        y={180}
        w={64}
        h={64}
        bg="#14532D"
        presets={[
          {
            kind: 'scale',
            offset: 0.2,
            settings: { duration: 0.5, easing: 'SPRING_PRESET_TWO', amount: 60 }
          }
        ]}
      >
        <Vector
          name="Check"
          x={16}
          y={20}
          w={32}
          h={24}
          d="M2 12L12 22L30 2"
          stroke={LUMEN.green}
          strokeWidth={5}
          strokeCap="round"
          strokeJoin="round"
          presets={[
            {
              kind: 'path',
              offset: 0.6,
              settings: { type: 'draw', duration: 0.6, easing: 'ease-out' }
            }
          ]}
        />
      </Ellipse>
      <Vector
        name="Heart"
        x={400}
        y={186}
        w={60}
        h={54}
        d={HEART}
        bg={LUMEN.line}
        keyframes={{
          'fills/0/color': [
            { time: 0.4, value: LUMEN.line },
            { time: 0.6, value: LUMEN.pink, easing: 'ease-out' },
            { time: 2.6, value: LUMEN.pink },
            { time: 3, value: LUMEN.line, easing: 'ease-in' }
          ],
          scale: [
            { time: 0.4, value: { x: 1, y: 1 } },
            { time: 0.6, value: { x: 0.75, y: 0.75 }, easing: 'ease-in' },
            { time: 1.2, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' }
          ]
        }}
      />
      <Vector
        name="Bell"
        x={570}
        y={182}
        w={48}
        h={56}
        d={BELL}
        bg="#FBBF24"
        keyframes={{
          rotation: [
            { time: 0.3, value: 0 },
            { time: 0.45, value: 16, easing: 'ease-out' },
            { time: 0.6, value: -14, easing: 'ease-in-out' },
            { time: 0.75, value: 10, easing: 'ease-in-out' },
            { time: 0.9, value: -6, easing: 'ease-in-out' },
            { time: 1.2, value: 0, easing: 'GENTLE_SPRING' }
          ]
        }}
      />
      <Ellipse
        name="Badge"
        x={604}
        y={176}
        w={18}
        h={18}
        bg="#F87171"
        stroke={LUMEN.raised}
        strokeWidth={3}
        presets={[
          {
            kind: 'scale',
            offset: 0.9,
            settings: { duration: 0.4, easing: 'SPRING_PRESET_TWO', amount: 0 }
          }
        ]}
      />
      <Frame
        name="Tray"
        x={712}
        y={228}
        w={56}
        h={14}
        rounded={4}
        stroke={LUMEN.muted}
        strokeWidth={4}
      />
      <Vector
        name="Arrow"
        x={724}
        y={178}
        w={32}
        h={40}
        d="M16 2V36M4 24L16 36L28 24"
        stroke={LUMEN.sky}
        strokeWidth={5}
        strokeCap="round"
        strokeJoin="round"
        keyframes={{
          translationY: [
            { time: 0, value: -10 },
            { time: 0.6, value: 6, easing: 'ease-in' },
            { time: 1, value: 0, easing: 'SPRING_PRESET_TWO' },
            { time: 3, value: 0 }
          ],
          opacity: [
            { time: 0, value: 0 },
            { time: 0.3, value: 1, easing: 'ease-out' }
          ]
        }}
      />
    </Frame>
  )
}

const PLAY_GLYPH = 'M10 4L27.3 14.2L27.3 33.8L10 44ZM26.7 13.8L44 23.5L44 24.5L26.7 34.2Z'
const PAUSE_GLYPH = 'M8 4L20 4L20 44L8 44ZM28 4L40 4L40 44L28 44Z'
const WAVES = [
  'M0 30C20 30 20 6 40 6C60 6 60 54 80 54C100 54 100 14 120 14C140 14 140 30 160 30',
  'M0 30C20 30 20 48 40 48C60 48 60 4 80 4C100 4 100 50 120 50C140 50 140 30 160 30',
  'M0 30C20 30 20 20 40 20C60 20 60 40 80 40C100 40 100 24 120 24C140 24 140 30 160 30'
] as const
const BLOBS = [
  'M0 44C0 10 60 0 120 8C180 16 240 0 300 10C340 17 360 24 360 44C360 70 320 88 240 80C180 74 120 88 60 80C20 75 0 70 0 44Z',
  'M0 44C0 24 60 20 120 4C180 0 240 22 300 2C340 6 360 30 360 44C360 60 320 70 240 88C180 84 120 66 60 86C20 82 0 60 0 44Z'
] as const

/**
 * Paths that change shape, which Lottie carries and CSS cannot: a play glyph that becomes pause
 * and back, a waveform that ripples and shifts color, and a blob that breathes.
 */
export function shapes(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.shapes}
      w={440}
      h={420}
      rounded={32}
      bg={LUMEN.surface}
      timeline={{ duration: 3, loop: true }}
    >
      {header('Shape keyframes', 'Paths that change shape, out as Lottie', 40)}
      <Ellipse
        name="Play"
        x={40}
        y={136}
        w={120}
        h={120}
        bg={LUMEN.violet}
        effects={[dropShadow({ color: '#8B5CF680', y: 12, radius: 30 })]}
        keyframes={{
          scale: [
            { time: 0.9, value: { x: 1, y: 1 } },
            { time: 1.05, value: { x: 0.92, y: 0.92 }, easing: 'ease-in' },
            { time: 1.5, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' },
            { time: 2.4, value: { x: 1, y: 1 } },
            { time: 2.55, value: { x: 0.92, y: 0.92 }, easing: 'ease-in' },
            { time: 3, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' }
          ]
        }}
      >
        <Vector
          name="Glyph"
          x={36}
          y={36}
          w={48}
          h={48}
          d={PLAY_GLYPH}
          bg="#FFFFFF"
          keyframes={{
            shape: [
              { time: 0.9, value: PLAY_GLYPH },
              { time: 1.3, value: PAUSE_GLYPH, easing: 'ease-in-out' },
              { time: 2.4, value: PAUSE_GLYPH },
              { time: 2.8, value: PLAY_GLYPH, easing: 'ease-in-out' }
            ]
          }}
        />
      </Ellipse>
      <Frame name="Wave tile" x={200} y={136} w={200} h={120} rounded={24} bg={LUMEN.raised}>
        <Vector
          name="Wave"
          x={20}
          y={30}
          w={160}
          h={60}
          d={WAVES[0]}
          stroke={LUMEN.pink}
          strokeWidth={4}
          strokeCap="round"
          keyframes={{
            shape: [
              { time: 0, value: WAVES[0] },
              { time: 1, value: WAVES[1], easing: 'ease-in-out' },
              { time: 2, value: WAVES[2], easing: 'ease-in-out' },
              { time: 3, value: WAVES[0], easing: 'ease-in-out' }
            ],
            'strokes/0/color': [
              { time: 0, value: LUMEN.pink },
              { time: 1.5, value: LUMEN.violet, easing: 'ease-in-out' },
              { time: 3, value: LUMEN.pink, easing: 'ease-in-out' }
            ]
          }}
        />
      </Frame>
      <Vector
        name="Blob"
        x={40}
        y={292}
        w={360}
        h={88}
        d={BLOBS[0]}
        fills={[
          linearGradient([
            [LUMEN.deep, 0],
            [LUMEN.pink, 1]
          ])
        ]}
        opacity={0.9}
        keyframes={{
          shape: [
            { time: 0, value: BLOBS[0] },
            { time: 1.5, value: BLOBS[1], easing: 'ease-in-out' },
            { time: 3, value: BLOBS[0], easing: 'ease-in-out' }
          ]
        }}
      />
    </Frame>
  )
}
