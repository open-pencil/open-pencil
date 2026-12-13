import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

/** The placed instance of `nestedScaledText`, whose text sits in an inner instance. */
export const NESTED_SCALE_OUTER = guid(5)

function childOf(parent: number, position: string) {
  return { parentIndex: { guid: guid(parent), position } }
}

function pixels(value: number) {
  return { value, units: 'PIXELS' }
}

/**
 * A text in a component, an instance of it scaled `inner` inside a second component, and an
 * instance of that one scaled `outer` on the page, with no lengths saved for either instance.
 * A file stores scales at float32, as Figma saves `uniformScaleFactor`.
 */
export function nestedScaledText(
  text: { fontSize: number; letterSpacing: number; lineHeight: number },
  inner: number,
  outer: number
): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', ...childOf(0, '!') },
    { guid: guid(2), type: 'SYMBOL', ...childOf(1, '!'), size: { x: 120, y: 40 } },
    {
      guid: guid(3),
      type: 'TEXT',
      ...childOf(2, '!'),
      size: { x: 60, y: 20 },
      textData: { characters: 'Scaled' },
      fontSize: text.fontSize,
      letterSpacing: pixels(text.letterSpacing),
      lineHeight: pixels(text.lineHeight)
    },
    { guid: guid(4), type: 'SYMBOL', ...childOf(1, '"'), size: { x: 300, y: 120 } },
    {
      guid: guid(6),
      type: 'INSTANCE',
      ...childOf(4, '!'),
      size: { x: 120 * inner, y: 40 * inner },
      symbolData: { symbolID: guid(2), uniformScaleFactor: Math.fround(inner) }
    },
    {
      guid: NESTED_SCALE_OUTER,
      type: 'INSTANCE',
      ...childOf(1, '#'),
      size: { x: 300 * outer, y: 120 * outer },
      symbolData: { symbolID: guid(4), uniformScaleFactor: Math.fround(outer) }
    }
  ] as NodeChange[]
}
