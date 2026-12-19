/** @jsxImportSource @open-pencil/design-jsx */
import {
  Ellipse,
  Frame,
  Text,
  dropShadow,
  linearGradient,
  type TreeNode
} from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN, WIDE } from '../palette'

const LOOP = 6

/** A screen laid flat, at half a phone's size. */
const SLAB = { width: 220, height: 460, radius: 28 } as const

/**
 * Turned and skewed by these, a layer lies on the top face of an isometric cube: its x axis runs
 * down to the right and its y axis down to the left, both at 30° to the horizontal.
 */
const TOP_FACE = { rotate: 30, skew: -30 } as const

/**
 * The screens stacked from the bottom up: where each lies, its accent, its artwork (a dial, a
 * banner, or a cover), and when it drops in.
 */
const LAYERS = [
  { name: MOTION_SCENES.tuning, x: 720, y: 290, accent: LUMEN.sky, art: 'dial', lands: 0.3 },
  { name: MOTION_SCENES.concerts, x: 720, y: 180, accent: LUMEN.pink, art: 'banner', lands: 0.6 },
  { name: MOTION_SCENES.nowPlaying, x: 720, y: 70, accent: LUMEN.violet, art: 'cover', lands: 0.9 }
] as const

type Layer = (typeof LAYERS)[number]

/** The screen's artwork: the Tuning dial, the Concerts banner, or the Now Playing cover. */
function art(layer: Layer): TreeNode {
  const fills = [
    linearGradient([
      [layer.accent, 0],
      [LUMEN.deep, 1]
    ])
  ]
  if (layer.art === 'dial') {
    return <Ellipse name="Art" x={30} y={60} w={160} h={160} innerRadius={0.78} fills={fills} />
  }
  const banner = layer.art === 'banner'
  return (
    <Frame
      name="Art"
      x={20}
      y={banner ? 110 : 60}
      w={180}
      h={banner ? 130 : 180}
      rounded={20}
      fills={fills}
    />
  )
}

/** A few bars of a screen, enough to read as one at a slant. */
function screenSketch(layer: Layer): TreeNode[] {
  const rows = [0, 1, 2]
  return [
    <Frame name="Header" x={20} y={28} w={110} h={12} rounded={6} bg={LUMEN.soft} />,
    art(layer),
    <Frame name="Title" x={20} y={262} w={140} h={14} rounded={7} bg={LUMEN.text} />,
    <Frame name="Subtitle" x={20} y={288} w={96} h={10} rounded={5} bg={LUMEN.faint} />,
    ...rows.map((row) => (
      <Frame
        name={`Row ${row + 1}`}
        x={20}
        y={322 + row * 40}
        w={180}
        h={28}
        rounded={10}
        bg={LUMEN.raised}
      />
    ))
  ]
}

/** One screen lying on the stack, dropping in from above at its moment. */
function slab(layer: Layer): TreeNode {
  return (
    <Frame
      name={layer.name}
      x={layer.x}
      y={layer.y}
      w={SLAB.width}
      h={SLAB.height}
      rounded={SLAB.radius}
      overflow="hidden"
      bg={LUMEN.surface}
      stroke={LUMEN.line}
      strokeWidth={1}
      rotate={TOP_FACE.rotate}
      skew={TOP_FACE.skew}
      effects={[dropShadow({ color: '#00000099', y: 24, radius: 40 })]}
      presets={[
        {
          kind: 'position',
          offset: layer.lands,
          settings: { direction: 'top', distance: 60, duration: 0.8, easing: 'GENTLE_SPRING' }
        },
        { kind: 'opacity', offset: layer.lands, settings: { duration: 0.4 } }
      ]}
    >
      {screenSketch(layer)}
    </Frame>
  )
}

/**
 * Lumen's three screens laid flat on an isometric stack with `rotate` and `skew`, dropping in one
 * after another on a six-second loop, beside a headline that says what they are.
 */
export function isometric(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.isometric}
      w={WIDE.width}
      h={WIDE.height}
      rounded={32}
      overflow="hidden"
      fills={[
        linearGradient([
          [LUMEN.dusk, 0],
          [LUMEN.ink, 1]
        ])
      ]}
      timeline={{ duration: LOOP, loop: true }}
    >
      <Ellipse
        name="Glow"
        x={640}
        y={180}
        w={560}
        h={360}
        bg={LUMEN.deep}
        opacity={0.3}
        blur={120}
      />
      <Text
        name="Eyebrow"
        x={80}
        y={250}
        size={13}
        weight={600}
        letterSpacing={2}
        textCase="upper"
        color={LUMEN.lilac}
        presets={[{ kind: 'opacity', settings: { duration: 0.6 } }]}
      >
        Lumen 3
      </Text>
      <Text
        name="Headline"
        x={80}
        y={280}
        w={440}
        size={52}
        weight={700}
        lineHeight={58}
        color={LUMEN.text}
        presets={[
          { kind: 'opacity', offset: 0.1, settings: { duration: 0.6 } },
          {
            kind: 'position',
            offset: 0.1,
            settings: { direction: 'bottom', distance: 16, duration: 0.6 }
          }
        ]}
      >
        Every screen, one stack
      </Text>
      <Text
        name="Caption"
        x={80}
        y={412}
        w={400}
        size={17}
        lineHeight={26}
        color={LUMEN.muted}
        presets={[{ kind: 'opacity', offset: 1.4, settings: { duration: 0.6 } }]}
      >
        Turned 30° and skewed −30°, each screen lies on the top of an isometric cube.
      </Text>
      {LAYERS.map(slab)}
    </Frame>
  )
}
