import { focusStyles } from '@open-pencil/theme'

/**
 * The buttons at the right end of the selected frame's title. They sit on the document's page or
 * a section, whatever colour it has, so they bring the interface's own surface with them.
 */
const frameHeaderTheme = {
  slots: {
    /** The title's line above the frame, which the buttons end at the right. */
    line: 'pointer-events-none absolute top-0 inset-s-0 h-0 origin-top-left',
    bar: 'pointer-events-auto absolute inset-e-0 bottom-0.5 flex overflow-hidden rounded bg-panel shadow-sm ring-1 ring-border ring-inset',
    button: [
      'flex size-5 cursor-pointer items-center justify-center text-muted outline-none hover:bg-hover hover:text-surface aria-expanded:bg-hover aria-expanded:text-surface',
      focusStyles.ringInset
    ],
    icon: 'size-3'
  }
}

export default frameHeaderTheme
