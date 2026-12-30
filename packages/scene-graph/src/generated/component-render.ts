import type { GeneratedFrameKind } from './kind'

/**
 * A code instance draws what its component rendered: sublayers built from that render, replaced
 * whenever the component or its props change. Its size is the component's own, and none of its
 * text is typed into in place, since a render gives no way back from a text to the prop behind it.
 */
export const COMPONENT_RENDER_KIND: GeneratedFrameKind = {
  complete: () => true,
  text: () => undefined,
  rotates: true,
  resizes: false,
  namedByText: false,
  textSelection: 'caret'
}
