/** @jsxImportSource @open-pencil/design-jsx */

import { Icon } from '#demo/document/elements'

import {
  Ellipse,
  Frame,
  Star,
  Text,
  Vector,
  dropShadow,
  linearGradient,
  type TreeNode
} from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN, WIDE } from '../palette'
import { curve, type Point } from '../paths'

const LOOP = 7

/** The covers that spring in, each tilted, with its colors, when it lands, and its float's lag. */
const COVERS = [
  { name: 'Neon Tide', x: 760, y: 150, tilt: -8, a: '#06B6D4', b: LUMEN.deep, lands: 0.5, lag: 0 },
  {
    name: 'Midnight Bloom',
    x: 900,
    y: 230,
    tilt: 6,
    a: LUMEN.pink,
    b: LUMEN.amber,
    lands: 0.75,
    lag: 0.6
  },
  { name: 'Glasshouse', x: 820, y: 400, tilt: -3, a: '#22C55E', b: '#0EA5E9', lands: 1, lag: 1.2 }
] as const

/** Sparkles: where each is, its size, and when it first shows. */
const SPARKLES = [
  { x: 720, y: 120, size: 22, shows: 0.3 },
  { x: 1160, y: 180, size: 30, shows: 1.1 },
  { x: 1120, y: 600, size: 18, shows: 2 },
  { x: 740, y: 560, size: 26, shows: 2.6 }
] as const

/** The waveform under the headline: its peaks, swinging wide in the middle and settling. */
const WAVEFORM = curve([
  [0, 30],
  [45, 8],
  [90, 52],
  [135, 14],
  [180, 46],
  [225, 2],
  [270, 58],
  [315, 18],
  [360, 42],
  [405, 10],
  [450, 50],
  [495, 22],
  [540, 36],
  [560, 30]
] satisfies Point[])

/**
 * Lumen 3's landing hero on a seven-second loop: the headline staggers in by word with a blur, the
 * waveform draws itself, three covers spring in and float, and sparkles turn and twinkle.
 */
export function landing(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.landing}
      w={WIDE.width}
      h={WIDE.height}
      rounded={32}
      overflow="hidden"
      fills={[
        linearGradient([
          [LUMEN.ink, 0],
          [LUMEN.dusk, 1]
        ])
      ]}
      timeline={{ duration: LOOP, loop: true }}
    >
      <Ellipse
        name="Aura"
        x={760}
        y={-120}
        w={620}
        h={620}
        bg={LUMEN.deep}
        opacity={0.35}
        blur={120}
        keyframes={{
          scale: [
            { time: 0, value: { x: 1, y: 1 } },
            { time: LOOP / 2, value: { x: 1.15, y: 1.15 }, easing: 'ease-in-out' },
            { time: LOOP, value: { x: 1, y: 1 }, easing: 'ease-in-out' }
          ],
          'fills/0/color': [
            { time: 0, value: LUMEN.deep },
            { time: LOOP / 2, value: '#DB2777', easing: 'ease-in-out' },
            { time: LOOP, value: LUMEN.deep, easing: 'ease-in-out' }
          ]
        }}
      />
      <Frame
        name="Brand"
        x={80}
        y={48}
        w="hug"
        h="hug"
        flex="row"
        gap={10}
        items="center"
        presets={[{ kind: 'opacity', settings: { duration: 0.6 } }]}
      >
        <Ellipse
          name="Mark"
          w={22}
          h={22}
          fills={[
            linearGradient([
              [LUMEN.violet, 0],
              [LUMEN.pink, 1]
            ])
          ]}
        />
        <Text size={18} weight={700} color={LUMEN.text}>
          Lumen
        </Text>
      </Frame>
      <Text
        name="Eyebrow"
        x={80}
        y={188}
        size={13}
        weight={600}
        letterSpacing={2}
        textCase="upper"
        color={LUMEN.lilac}
        presets={[
          { kind: 'opacity', offset: 0.2, settings: { duration: 0.6 } },
          {
            kind: 'position',
            offset: 0.2,
            settings: { direction: 'bottom', distance: 12, duration: 0.6 }
          }
        ]}
      >
        New in Lumen 3
      </Text>
      <Text
        name="Headline"
        x={80}
        y={222}
        w={600}
        size={64}
        weight={700}
        lineHeight={70}
        letterSpacing={-1.5}
        color={LUMEN.text}
        presets={[
          {
            kind: 'text_stagger',
            offset: 0.4,
            settings: {
              textDelayGrouping: 'WORD',
              opacityEnabled: true,
              blurEnabled: true,
              blurAmount: 12,
              direction: 'bottom',
              distance: 30,
              duration: 0.8,
              presetStaggerOverlap: 70
            }
          }
        ]}
      >
        Music that moves with you
      </Text>
      <Text
        name="Subhead"
        x={80}
        y={392}
        w={480}
        size={19}
        lineHeight={30}
        color={LUMEN.muted}
        presets={[{ kind: 'opacity', offset: 1.4, settings: { duration: 0.8 } }]}
      >
        Mixes that follow your day, lyrics in time with every beat, and a player that feels alive.
      </Text>
      <Frame
        name="Start listening"
        x={80}
        y={500}
        w="hug"
        h="hug"
        flex="row"
        items="center"
        gap={10}
        px={26}
        py={16}
        rounded={999}
        fills={[
          linearGradient([
            [LUMEN.violet, 0],
            [LUMEN.pink, 1]
          ])
        ]}
        effects={[dropShadow({ color: '#8B5CF666', y: 12, radius: 30 })]}
        presets={[
          {
            kind: 'position',
            offset: 1.7,
            settings: { direction: 'bottom', distance: 24, duration: 0.7, easing: 'GENTLE_SPRING' }
          },
          { kind: 'opacity', offset: 1.7, settings: { duration: 0.5 } }
        ]}
        keyframes={{
          'effects/0/radius': [
            { time: 3, value: 30 },
            { time: 4, value: 48, easing: 'ease-in-out' },
            { time: 5, value: 30, easing: 'ease-in-out' }
          ]
        }}
      >
        <Text size={16} weight={600} color="#FFFFFF">
          Start listening
        </Text>
        <Frame
          name="Arrow"
          w={18}
          h={18}
          keyframes={{
            translationX: [
              { time: 3, value: 0 },
              { time: 3.4, value: 5, easing: 'ease-out' },
              { time: 3.9, value: 0, easing: 'GENTLE_SPRING' }
            ]
          }}
        >
          <Icon name="lucide:arrow-right" size={18} color="#FFFFFF" />
        </Frame>
      </Frame>
      <Text
        name="Trial"
        x={290}
        y={516}
        size={15}
        weight={600}
        color={LUMEN.soft}
        presets={[{ kind: 'opacity', offset: 1.9, settings: { duration: 0.6 } }]}
      >
        Free for 30 days
      </Text>
      <Vector
        name="Waveform"
        x={80}
        y={612}
        w={560}
        h={60}
        d={WAVEFORM}
        stroke={LUMEN.violet}
        strokeWidth={3}
        presets={[
          {
            kind: 'path',
            offset: 2,
            settings: { type: 'draw', duration: 1.8, easing: 'ease-in-out' }
          }
        ]}
      />
      {COVERS.map((cover) => (
        <Frame
          name={`Cover · ${cover.name}`}
          x={cover.x}
          y={cover.y}
          w={240}
          h={240}
          rounded={28}
          rotate={cover.tilt}
          fills={[
            linearGradient([
              [cover.a, 0],
              [cover.b, 1]
            ])
          ]}
          shadow="0 30 60 #0009"
          presets={[
            {
              kind: 'scale',
              offset: cover.lands,
              settings: { duration: 0.8, easing: 'GENTLE_SPRING', amount: 70 }
            },
            { kind: 'opacity', offset: cover.lands, settings: { duration: 0.5 } }
          ]}
          keyframes={{
            translationY: [
              { time: 0, value: 0 },
              { time: 1.75 + cover.lag, value: -14, easing: 'ease-in-out' },
              { time: 3.5 + cover.lag, value: 0, easing: 'ease-in-out' },
              { time: 5.25 + cover.lag, value: 12, easing: 'ease-in-out' },
              { time: LOOP, value: 0, easing: 'ease-in-out' }
            ]
          }}
        >
          <Ellipse name="Disc" x={150} y={150} w={64} h={64} bg="#FFFFFF" opacity={0.25} />
        </Frame>
      ))}
      {SPARKLES.map((sparkle, index) => (
        <Star
          name="Sparkle"
          x={sparkle.x}
          y={sparkle.y}
          w={sparkle.size}
          h={sparkle.size}
          points={4}
          innerRadius={0.3}
          bg={LUMEN.sun}
          keyframes={{
            rotation: [
              { time: 0, value: 0 },
              { time: LOOP, value: index % 2 ? 180 : -180, easing: 'linear' }
            ],
            opacity: [
              { time: sparkle.shows, value: 0 },
              { time: sparkle.shows + 0.6, value: 1, easing: 'ease-out' },
              { time: sparkle.shows + 1.6, value: 0.2, easing: 'ease-in-out' },
              { time: sparkle.shows + 2.6, value: 1, easing: 'ease-in-out' }
            ]
          }}
        />
      ))}
    </Frame>
  )
}
