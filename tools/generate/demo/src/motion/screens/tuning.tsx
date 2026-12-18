/** @jsxImportSource @open-pencil/design-jsx */
import {
  Ellipse,
  Frame,
  Text,
  Vector,
  linearGradient,
  type TreeNode
} from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN, PHONE } from '../palette'
import { RINGS_SLOT } from './slots'

/** The rings' size: the disc on the Tuning screen holds them whole. */
export const RINGS_SIZE = 180

/** Each ring: its radius, color, how far round it turns in the loop, and when its arc grows. */
const RINGS = [
  { radius: 74, color: LUMEN.violet, turn: -360, grow: 0 },
  { radius: 54, color: LUMEN.pink, turn: 360, grow: 0.25 },
  { radius: 34, color: LUMEN.amber, turn: -720, grow: 0.5 }
] as const

/** A whole circle of `radius` as path data, from its top, in a box twice the radius. */
const circle = (radius: number) => `M${radius} 0A${radius} ${radius} 0 1 1 ${radius - 0.01} 0`

/**
 * Tuning rings, drawn and keyed here: three arcs that grow, shrink, and turn at their own speeds
 * around a beating dot, on a three-second loop. The build exports them as Lottie and brings
 * that file into the Tuning screen, as a team would hand one to an app.
 */
function tuningRings(): TreeNode {
  const centre = RINGS_SIZE / 2
  return (
    <Frame
      name={MOTION_SCENES.rings}
      w={RINGS_SIZE}
      h={RINGS_SIZE}
      rounded={RINGS_SIZE / 2}
      overflow="hidden"
      bg="#120D1F"
    >
      {RINGS.map((ring) => (
        <Vector
          name="Ring"
          x={centre - ring.radius}
          y={centre - ring.radius}
          w={ring.radius * 2}
          h={ring.radius * 2}
          d={circle(ring.radius)}
          stroke={ring.color}
          strokeWidth={7}
          strokeCap="round"
          keyframes={{
            trimEnd: {
              operation: 'set',
              keyframes: [
                { time: ring.grow, value: 0.12 },
                { time: ring.grow + 1.2, value: 0.78, easing: 'ease-in-out' },
                { time: 3, value: 0.12, easing: 'ease-in-out' }
              ]
            },
            rotation: [
              { time: 0, value: 0 },
              { time: 3, value: ring.turn, easing: 'linear' }
            ]
          }}
        />
      ))}
      <Ellipse
        name="Beat"
        x={centre - 9}
        y={centre - 9}
        w={18}
        h={18}
        bg={LUMEN.text}
        keyframes={{
          scale: [
            { time: 0, value: { x: 1, y: 1 } },
            { time: 0.15, value: { x: 1.5, y: 1.5 }, easing: 'ease-out' },
            { time: 0.75, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' },
            { time: 1.5, value: { x: 1, y: 1 } },
            { time: 1.65, value: { x: 1.5, y: 1.5 }, easing: 'ease-out' },
            { time: 2.25, value: { x: 1, y: 1 }, easing: 'SPRING_PRESET_TWO' }
          ]
        }}
      />
    </Frame>
  )
}

/** The rings as drawn and keyed here, on a card beside the handoff that lists their export. */
export function ringsCard(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.ringsCard}
      w={260}
      h={420}
      rounded={32}
      bg={LUMEN.surface}
      // The rings play on the timeline of the top-level frame they sit in, which this card is.
      timeline={{ duration: 3, loop: true }}
    >
      <Text name="Heading" x={40} y={40} size={22} weight={700} color={LUMEN.text}>
        Made here
      </Text>
      <Text name="Caption" x={40} y={72} w={180} size={14} lineHeight={20} color={LUMEN.muted}>
        Keyed on the canvas, exported as Lottie
      </Text>
      <Frame name="Stage" x={40} y={160} w={RINGS_SIZE} h={RINGS_SIZE}>
        {tuningRings()}
      </Frame>
    </Frame>
  )
}

/** Onboarding while Lumen learns a listener's taste; its disc plays the exported rings. */
export function tuning(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.tuning}
      w={PHONE.width}
      h={PHONE.height}
      rounded={PHONE.radius}
      overflow="hidden"
      fills={[
        linearGradient([
          [LUMEN.ink, 0],
          [LUMEN.dusk, 1]
        ])
      ]}
    >
      <Text name="Clock" x={32} y={18} size={15} weight={600} color={LUMEN.text}>
        9:41
      </Text>
      <Ellipse name="Aura" x={35} y={170} w={320} h={320} bg={LUMEN.deep} opacity={0.3} blur={90} />
      <Frame
        name={RINGS_SLOT}
        x={(PHONE.width - RINGS_SIZE) / 2}
        y={240}
        w={RINGS_SIZE}
        h={RINGS_SIZE}
      />
      <Text
        name="Title"
        x={32}
        y={508}
        w={326}
        textAlign="center"
        size={28}
        weight={700}
        color={LUMEN.text}
      >
        Tuning Lumen to you
      </Text>
      <Text
        name="Body"
        x={48}
        y={552}
        w={294}
        textAlign="center"
        size={15}
        lineHeight={23}
        color={LUMEN.muted}
      >
        Listening to 1,284 saved tracks to build your first three mixes.
      </Text>
      <Frame name="Steps" x={32} y={640} w={326} h={96} rounded={22} bg={LUMEN.surface}>
        <Ellipse x={18} y={19} w={10} h={10} bg={LUMEN.green} />
        <Text x={40} y={15} size={14} weight={600} color={LUMEN.text}>
          Library imported
        </Text>
        <Ellipse x={18} y={59} w={10} h={10} bg={LUMEN.violet} />
        <Text x={40} y={55} size={14} weight={600} color={LUMEN.text}>
          Finding your tempo
        </Text>
        <Text x={258} y={56} w={50} textAlign="right" size={13} color={LUMEN.muted}>
          62%
        </Text>
      </Frame>
      <Text
        name="Skip"
        x={0}
        y={770}
        w={PHONE.width}
        textAlign="center"
        size={15}
        weight={600}
        color={LUMEN.lilac}
      >
        Skip for now
      </Text>
      <Frame
        name="Home indicator"
        x={128}
        y={822}
        w={134}
        h={5}
        rounded={3}
        bg={LUMEN.text}
        opacity={0.4}
      />
    </Frame>
  )
}
