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
import { area, segments, type Point } from '../paths'
import { PIN_SLOT } from './slots'

const SHOWS = [
  {
    name: 'Aurora Vale',
    place: 'Coliseu dos Recreios · 21:00',
    a: LUMEN.pink,
    b: LUMEN.amber,
    tag: 'Tonight'
  },
  { name: 'Neon Tide', place: 'Lux Frágil · 23:30', a: '#06B6D4', b: LUMEN.deep, tag: 'Few left' },
  { name: 'Glasshouse', place: 'Musicbox · Sat 22:00', a: '#22C55E', b: '#0EA5E9', tag: 'Sat' }
] as const

type Street = readonly [Point, Point]

/** The map's wide roads, each from one edge of the map to another. */
const AVENUES: Street[] = [
  [
    [0, 118],
    [350, 61]
  ],
  [
    [0, 218],
    [350, 171]
  ],
  [
    [61, 0],
    [108, 300]
  ],
  [
    [221, 0],
    [249, 300]
  ]
]

/** The narrow streets between them. */
const STREETS: Street[] = [
  [
    [0, 39],
    [350, 11]
  ],
  [
    [0, 168],
    [350, 116]
  ],
  [
    [151, 0],
    [174, 300]
  ],
  [
    [301, 0],
    [319, 300]
  ],
  [
    [11, 0],
    [39, 300]
  ]
]

/** Concerts near you: a map whose venue pin is Airbnb's PinJump, brought in as its file. */
export function concerts(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.concerts}
      w={PHONE.width}
      h={PHONE.height}
      bg={LUMEN.ink}
      rounded={PHONE.radius}
      overflow="hidden"
    >
      <Text name="Clock" x={32} y={18} size={15} weight={600} color={LUMEN.text}>
        9:41
      </Text>
      <Text
        name="Eyebrow"
        x={32}
        y={72}
        size={12}
        weight={600}
        letterSpacing={1.5}
        color={LUMEN.muted}
        textCase="upper"
      >
        Tonight near you
      </Text>
      <Text name="Title" x={32} y={96} w={326} size={28} weight={700} color={LUMEN.text}>
        Live in Lisbon
      </Text>
      <Frame
        name="Map"
        x={20}
        y={152}
        w={350}
        h={300}
        rounded={28}
        overflow="hidden"
        bg={LUMEN.surface}
      >
        <Vector
          name="River"
          x={0}
          y={190}
          w={350}
          h={110}
          d={area(
            [
              [0, 60],
              [95, 48],
              [190, 50],
              [270, 28],
              [350, 20]
            ],
            110
          )}
          bg="#1E1B3A"
        />
        <Vector
          name="Avenues"
          x={0}
          y={0}
          w={350}
          h={300}
          d={segments(AVENUES)}
          stroke={LUMEN.line}
          strokeWidth={10}
          strokeCap="round"
        />
        <Vector
          name="Streets"
          x={0}
          y={0}
          w={350}
          h={300}
          d={segments(STREETS)}
          stroke={LUMEN.raised}
          strokeWidth={4}
          strokeCap="round"
        />
        <Ellipse name="Venue" x={62} y={84} w={10} h={10} bg={LUMEN.faint} />
        <Ellipse name="Venue" x={272} y={212} w={10} h={10} bg={LUMEN.faint} />
        <Frame name={PIN_SLOT} x={100} y={66} w={150} h={150} />
        <Frame
          name="Distance"
          x={16}
          y={252}
          w="hug"
          h="hug"
          flex="row"
          items="center"
          gap={6}
          px={12}
          py={8}
          rounded={999}
          bg="#0E0E12CC"
        >
          <Ellipse w={8} h={8} bg={LUMEN.green} />
          <Text size={12} weight={600} color={LUMEN.text}>
            12 min walk
          </Text>
        </Frame>
      </Frame>
      {SHOWS.map((show, index) => (
        <Frame
          name={show.name}
          x={20}
          y={476 + index * 92}
          w={350}
          h={80}
          rounded={22}
          bg={LUMEN.surface}
        >
          <Frame
            name="Cover"
            x={12}
            y={12}
            w={56}
            h={56}
            rounded={14}
            fills={[
              linearGradient([
                [show.a, 0],
                [show.b, 1]
              ])
            ]}
          />
          <Text name="Artist" x={84} y={18} size={16} weight={600} color={LUMEN.text}>
            {show.name}
          </Text>
          <Text name="Place" x={84} y={44} size={13} color={LUMEN.muted}>
            {show.place}
          </Text>
          <Frame
            name="Tag"
            x={262}
            y={26}
            w={76}
            h={28}
            rounded={999}
            bg={index === 0 ? LUMEN.violet : LUMEN.raised}
          >
            <Text
              x={0}
              y={7}
              w={76}
              textAlign="center"
              size={12}
              weight={600}
              color={index === 0 ? '#FFFFFF' : LUMEN.soft}
            >
              {show.tag}
            </Text>
          </Frame>
        </Frame>
      ))}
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
