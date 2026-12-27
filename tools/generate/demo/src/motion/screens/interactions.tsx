/** @jsxImportSource @open-pencil/design-jsx */

import { Icon } from '#demo/document/elements'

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
import { blob, circle, curve, evenly, polygons, polyline, type Point } from '../paths'

const TILES = ['Loading', 'Saved', 'Liked', 'Alert', 'Download'] as const
/** The spinner's circle, 30 px round, with room in its 64 px box for the stroke. */
const RING = circle(30, 2)
const ICON_SIZE = 56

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
          d={polyline([
            [2, 12],
            [12, 22],
            [30, 2]
          ])}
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
      <Frame
        name="Heart"
        x={402}
        y={185}
        w={ICON_SIZE}
        h={ICON_SIZE}
        keyframes={{
          scale: [
            { time: 0.4, value: { x: 1, y: 1 } },
            { time: 0.6, value: { x: 0.75, y: 0.75 }, easing: 'ease-in' },
            { time: 1.2, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' }
          ]
        }}
      >
        <Icon name="lucide:heart" size={ICON_SIZE} color={LUMEN.faint} />
        <Frame
          name="Liked"
          w={ICON_SIZE}
          h={ICON_SIZE}
          keyframes={{
            opacity: [
              { time: 0.4, value: 0 },
              { time: 0.6, value: 1, easing: 'ease-out' },
              { time: 2.6, value: 1 },
              { time: 3, value: 0, easing: 'ease-in' }
            ]
          }}
        >
          <Icon name="lucide:heart" size={ICON_SIZE} color={LUMEN.pink} />
        </Frame>
      </Frame>
      <Frame
        name="Bell"
        x={566}
        y={184}
        w={ICON_SIZE}
        h={ICON_SIZE}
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
      >
        <Icon name="lucide:bell" size={ICON_SIZE} color="#FBBF24" />
      </Frame>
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
      <Frame
        name="Arrow"
        x={720}
        y={178}
        w={40}
        h={40}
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
      >
        <Icon name="lucide:arrow-down" size={40} color={LUMEN.sky} />
      </Frame>
    </Frame>
  )
}

/**
 * Play and pause, each as two four-cornered shapes so one can become the other: play is a
 * triangle cut in two, pause its two bars.
 */
const PLAY_GLYPH = polygons([
  [
    [10, 4],
    [27.3, 14.2],
    [27.3, 33.8],
    [10, 44]
  ],
  [
    [26.7, 13.8],
    [44, 23.5],
    [44, 24.5],
    [26.7, 34.2]
  ]
])
const PAUSE_GLYPH = polygons([
  [
    [8, 4],
    [20, 4],
    [20, 44],
    [8, 44]
  ],
  [
    [28, 4],
    [40, 4],
    [40, 44],
    [28, 44]
  ]
])

/** The waveform's three shapes: its peaks, 40 px apart, at the heights each has. */
const WAVES = [
  [30, 6, 54, 14, 30],
  [30, 48, 4, 50, 30],
  [30, 20, 40, 24, 30]
].map((heights) => curve(evenly(40, heights)))

/** The blob breathing between two outlines, each through the same six points moved. */
const BLOBS = (
  [
    [
      [0, 44],
      [120, 8],
      [300, 10],
      [360, 44],
      [240, 80],
      [60, 80]
    ],
    [
      [0, 44],
      [120, 4],
      [300, 2],
      [360, 44],
      [240, 88],
      [60, 86]
    ]
  ] satisfies Point[][]
).map(blob)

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
