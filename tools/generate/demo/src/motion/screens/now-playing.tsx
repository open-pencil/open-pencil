/** @jsxImportSource @open-pencil/design-jsx */

import { Icon } from '#demo/document/elements'

import {
  Ellipse,
  Frame,
  Rectangle,
  Text,
  Vector,
  dropShadow,
  linearGradient,
  type TreeNode
} from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN, PHONE } from '../palette'
import { area } from '../paths'
import { LIKE_SLOT } from './slots'

/** The equalizer's bars and the moments each changes height, every half second of the loop. */
const BARS = 7
const BEATS = Array.from({ length: 13 }, (_, beat) => beat / 2)

/** How tall bar `bar` stands on beat `beat`, as a share of its full height: a fixed pattern. */
function barHeight(bar: number, beat: number): number {
  if (beat === BEATS.length - 1) return 0.35
  return 0.25 + Math.abs(Math.sin((beat + 1) * (bar + 2) * 0.9)) * 0.75
}

/**
 * Lumen's Now Playing on a six-second loop: the cover springs in, the vinyl slides out and turns,
 * the title staggers in by letter and the lyric by word, the equalizer dances, and the glow
 * drifts between violet and pink. The like button is a slot the Lottie heart goes into.
 */
export function nowPlaying(): TreeNode {
  return (
    <Frame
      name={MOTION_SCENES.nowPlaying}
      w={PHONE.width}
      h={PHONE.height}
      bg={LUMEN.ink}
      rounded={PHONE.radius}
      overflow="hidden"
      timeline={{ duration: 6, loop: true }}
    >
      <Ellipse
        name="Glow"
        x={-80}
        y={40}
        w={420}
        h={420}
        bg={LUMEN.violet}
        opacity={0.45}
        blur={90}
        keyframes={{
          'fills/0/color': [
            { time: 0, value: LUMEN.violet },
            { time: 3, value: LUMEN.pink, easing: 'ease-in-out' },
            { time: 6, value: LUMEN.violet, easing: 'ease-in-out' }
          ],
          translationX: [
            { time: 0, value: 0 },
            { time: 3, value: 90, easing: 'ease-in-out' },
            { time: 6, value: 0, easing: 'ease-in-out' }
          ],
          translationY: [
            { time: 0, value: 0 },
            { time: 3, value: 60, easing: 'ease-in-out' },
            { time: 6, value: 0, easing: 'ease-in-out' }
          ]
        }}
      />
      <Text name="Clock" x={32} y={18} size={15} weight={600} color={LUMEN.text}>
        9:41
      </Text>
      <Text
        name="Playing from"
        x={0}
        y={72}
        w={PHONE.width}
        textAlign="center"
        size={12}
        weight={600}
        letterSpacing={1.5}
        color={LUMEN.muted}
        textCase="upper"
        presets={[{ kind: 'opacity', offset: 0.2, settings: { duration: 0.6 } }]}
      >
        Playing from Night Drive
      </Text>
      <Ellipse
        name="Vinyl"
        x={56}
        y={128}
        w={278}
        h={278}
        bg="#111116"
        stroke={LUMEN.line}
        strokeWidth={1}
        keyframes={{
          translationX: [
            { time: 0.4, value: 0 },
            { time: 1.4, value: 44, easing: 'OUT_BACK_CUBIC' }
          ],
          rotation: [
            { time: 0, value: 0 },
            { time: 6, value: -360, easing: 'linear' }
          ]
        }}
      >
        <Ellipse
          name="Groove"
          x={24}
          y={24}
          w={230}
          h={230}
          stroke={LUMEN.raised}
          strokeWidth={1}
        />
        <Ellipse
          name="Groove"
          x={54}
          y={54}
          w={170}
          h={170}
          stroke={LUMEN.raised}
          strokeWidth={1}
        />
        <Ellipse name="Label" x={104} y={104} w={70} h={70} bg={LUMEN.pink} />
        <Ellipse name="Spindle" x={133} y={133} w={12} h={12} bg={LUMEN.ink} />
      </Ellipse>
      <Frame
        name="Cover"
        x={40}
        y={112}
        w={250}
        h={310}
        rounded={28}
        overflow="hidden"
        fills={[
          linearGradient([
            [LUMEN.deep, 0],
            [LUMEN.pink, 0.6],
            [LUMEN.amber, 1]
          ])
        ]}
        shadow="0 24 48 #0008"
        keyframes={{
          scale: [
            { time: 0, value: { x: 0.82, y: 0.82 } },
            { time: 1, value: { x: 1, y: 1 }, easing: 'GENTLE_SPRING' }
          ],
          opacity: [
            { time: 0, value: 0 },
            { time: 0.5, value: 1, easing: 'ease-out' }
          ]
        }}
      >
        <Ellipse
          name="Sun"
          x={130}
          y={40}
          w={150}
          h={150}
          bg={LUMEN.sun}
          opacity={0.85}
          keyframes={{
            translationY: [
              { time: 0, value: 60 },
              { time: 1.6, value: 0, easing: 'ease-out' },
              { time: 6, value: -10, easing: 'ease-in-out' }
            ]
          }}
        />
        <Vector
          name="Hills"
          x={0}
          y={170}
          w={250}
          h={140}
          d={area(
            [
              [0, 60],
              [70, 28],
              [125, 45],
              [185, 58],
              [250, 25]
            ],
            140
          )}
          bg="#4C1D95"
          opacity={0.9}
          keyframes={{
            translationY: [
              { time: 0, value: 40 },
              { time: 1.2, value: 0, easing: 'ease-out' }
            ]
          }}
        />
        <Vector
          name="Ridge"
          x={0}
          y={215}
          w={250}
          h={95}
          d={area(
            [
              [0, 50],
              [70, 28],
              [140, 50],
              [200, 58],
              [250, 30]
            ],
            95
          )}
          bg="#2E1065"
          keyframes={{
            translationY: [
              { time: 0.15, value: 50 },
              { time: 1.3, value: 0, easing: 'ease-out' }
            ]
          }}
        />
      </Frame>
      <Text
        name="Title"
        x={32}
        y={462}
        w={270}
        size={28}
        weight={700}
        color={LUMEN.text}
        presets={[
          {
            kind: 'text_stagger',
            offset: 0.6,
            settings: {
              textDelayGrouping: 'CHARACTER',
              opacityEnabled: true,
              blurEnabled: true,
              blurAmount: 8,
              distance: 18,
              duration: 0.7,
              presetStaggerOverlap: 80,
              easing: 'ease-out'
            }
          }
        ]}
      >
        Midnight Bloom
      </Text>
      <Text
        name="Artist"
        x={32}
        y={500}
        w={270}
        size={17}
        color={LUMEN.muted}
        presets={[
          {
            kind: 'position',
            offset: 1.1,
            settings: { direction: 'bottom', distance: 12, duration: 0.6 }
          },
          { kind: 'opacity', offset: 1.1, settings: { duration: 0.6 } }
        ]}
      >
        Aurora Vale
      </Text>
      <Frame name={LIKE_SLOT} x={258} y={401} w={160} h={160} />
      <Frame name="Track" x={32} y={556} w={326} h={4} rounded={2} bg={LUMEN.line} />
      <Frame
        name="Elapsed"
        x={32}
        y={556}
        w={6}
        h={4}
        rounded={2}
        bg={LUMEN.text}
        keyframes={{
          width: [
            { time: 0, value: 6 },
            { time: 6, value: 326, easing: 'linear' }
          ]
        }}
      />
      <Ellipse
        name="Knob"
        x={28}
        y={552}
        w={12}
        h={12}
        bg="#FFFFFF"
        shadow="0 2 6 #0006"
        keyframes={{
          translationX: [
            { time: 0, value: 0 },
            { time: 6, value: 320, easing: 'linear' }
          ]
        }}
      />
      <Text name="Now" x={32} y={570} size={12} color={LUMEN.muted}>
        1:24
      </Text>
      <Text name="Length" x={326} y={570} w={32} textAlign="right" size={12} color={LUMEN.muted}>
        3:52
      </Text>
      <Frame
        name="Previous"
        x={83}
        y={634}
        w={28}
        h={28}
        presets={[{ kind: 'opacity', offset: 1.3, settings: { duration: 0.5 } }]}
      >
        <Icon name="lucide:skip-back" size={28} color={LUMEN.text} />
      </Frame>
      <Ellipse
        name="Play"
        x={159}
        y={612}
        w={72}
        h={72}
        bg={LUMEN.violet}
        effects={[dropShadow({ color: '#8B5CF680', y: 10, radius: 24 })]}
        presets={[
          { kind: 'scale', offset: 1.2, settings: { duration: 0.6, easing: 'SPRING_PRESET_TWO' } }
        ]}
        keyframes={{
          'effects/0/radius': [
            { time: 2, value: 24 },
            { time: 3, value: 40, easing: 'ease-in-out' },
            { time: 4, value: 24, easing: 'ease-in-out' }
          ]
        }}
      >
        <Frame name="Pause" x={20} y={20} w={32} h={32}>
          <Icon name="lucide:pause" size={32} color="#FFFFFF" />
        </Frame>
      </Ellipse>
      <Frame
        name="Next"
        x={279}
        y={634}
        w={28}
        h={28}
        presets={[{ kind: 'opacity', offset: 1.3, settings: { duration: 0.5 } }]}
      >
        <Icon name="lucide:skip-forward" size={28} color={LUMEN.text} />
      </Frame>
      <Frame name="Equalizer" x={150} y={724} w={90} h={36}>
        {Array.from({ length: BARS }, (_, bar) => (
          <Rectangle
            name="Bar"
            x={bar * 13}
            y={0}
            w={7}
            h={36}
            rounded={4}
            bg={bar % 2 ? LUMEN.pink : LUMEN.violet}
            keyframes={{
              scaleY: {
                operation: 'set',
                keyframes: BEATS.map((time, beat) => ({
                  time,
                  value: barHeight(bar, beat),
                  easing: 'ease-in-out'
                }))
              }
            }}
          />
        ))}
      </Frame>
      <Text
        name="Lyric"
        x={32}
        y={780}
        w={326}
        textAlign="center"
        size={15}
        weight={600}
        color={LUMEN.soft}
        presets={[
          {
            kind: 'text_stagger',
            offset: 2,
            settings: {
              textDelayGrouping: 'WORD',
              opacityEnabled: true,
              distance: 10,
              direction: 'bottom',
              duration: 0.6,
              presetStaggerOverlap: 60
            }
          }
        ]}
      >
        and the city hums along
      </Text>
    </Frame>
  )
}
