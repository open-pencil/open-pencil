/** @jsxImportSource @open-pencil/design-jsx */
import { Frame, Text, type TreeNode } from '@open-pencil/design-jsx'

import { MOTION_SCENES } from '../names'
import { LUMEN } from '../palette'

/** One animation the app ships: its name, where it came from, the screen it plays on, its size. */
export interface HandoffRow {
  name: string
  origin: string
  screen: string
  size: string
}

const WIDTH = 926
/** Each column's text color: the name brightest, then where it came from. */
const CELL_COLORS = [LUMEN.text, LUMEN.soft, LUMEN.muted, LUMEN.muted] as const

const COLUMNS = [
  { title: 'Animation', x: 0 },
  { title: 'From', x: 200 },
  { title: 'Screen', x: 560 },
  { title: 'Size', x: WIDTH - 80 - 90, w: 90 }
] as const

/**
 * What ships in Lumen 3, and where it plays: the Lottie files, one row each, beside the rings
 * drawn and keyed here, which the Tuning screen plays as the Lottie file exported from them.
 */
export function handoff(rows: HandoffRow[]): TreeNode {
  const tableTop = 132
  return (
    <Frame name={MOTION_SCENES.handoff} w={WIDTH} h={420} rounded={32} bg={LUMEN.surface}>
      <Text name="Heading" x={40} y={40} size={22} weight={700} color={LUMEN.text}>
        Handoff
      </Text>
      <Text name="Caption" x={40} y={72} size={14} color={LUMEN.muted}>
        What ships in Lumen 3, and where it plays
      </Text>
      {COLUMNS.map((column) => (
        <Text
          x={40 + column.x}
          y={108}
          {...('w' in column && { w: column.w, textAlign: 'right' as const })}
          size={11}
          weight={600}
          letterSpacing={1}
          textCase="upper"
          color={LUMEN.faint}
        >
          {column.title}
        </Text>
      ))}
      {rows.map((row, index) => (
        <Frame name={`${row.name} row`} x={40} y={tableTop + index * 44} w={WIDTH - 80} h={44}>
          <Frame name="Rule" x={0} y={0} w={WIDTH - 80} h={1} bg={LUMEN.raised} />
          {[row.name, row.origin, row.screen, row.size].map((value, column) => (
            <Text
              x={COLUMNS[column].x}
              y={13}
              {...(column === 3 && { w: 90, textAlign: 'right' as const })}
              size={14}
              weight={column === 0 ? 600 : 400}
              color={CELL_COLORS[column]}
            >
              {value}
            </Text>
          ))}
        </Frame>
      ))}
      <Frame
        name="Note"
        x={40}
        y={tableTop + rows.length * 44 + 24}
        w={WIDTH - 80}
        h={96}
        rounded={20}
        bg={LUMEN.raised}
      >
        <Text
          name="Note"
          x={24}
          y={24}
          w={WIDTH - 80 - 48}
          size={14}
          lineHeight={22}
          color={LUMEN.soft}
        >
          The tuning rings were drawn and keyed here, then exported as Lottie: change them and
          export again. Every timeline on this page also exports as CSS keyframes and as React or
          Vue Motion components.
        </Text>
      </Frame>
    </Frame>
  )
}
