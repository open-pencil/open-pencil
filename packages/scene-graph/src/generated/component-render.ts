import { readCodeSlot } from '../code-components/model'
import type { GeneratedFrameKind } from './kind'

/**
 * A code instance draws what its component rendered: sublayers built from that render, replaced
 * whenever the component, its props, or its slot content change. Children marked as slot content
 * are layers of their own, which the render gives a place. The layers it draws are selected to
 * read them and where their source is, and change only with the component. Its size is the
 * component's own, and none of its text is typed into in place, since a render gives no way back
 * from a text to the prop behind it.
 */
export const COMPONENT_RENDER_KIND: GeneratedFrameKind = {
  complete: () => true,
  text: () => undefined,
  // Slot content is the user's own layers, which the component only places.
  embeds: (child) => readCodeSlot(child) !== null,
  inspects: true,
  rotates: true,
  resizes: false,
  namedByText: false,
  textSelection: 'caret'
}
