import { focusStyles } from '@open-pencil/theme'

/**
 * The buttons at the right end of the selected frame's title. They sit on the document's page or
 * a section, whatever colour it has, so they bring the interface's own surface with them. Like the
 * title, they keep their size at any interface scale: the canvas leaves them `TITLE_ACTION_SIZE`
 * screen pixels each, which the bar takes as its font size.
 */
const frameHeaderTheme = {
  slots: {
    /** The title's line above the frame, which the buttons end at the right. */
    line: 'pointer-events-none absolute top-0 inset-s-0 h-0 origin-top-left',
    bar: 'pointer-events-auto absolute inset-e-0 bottom-0.5 flex overflow-hidden rounded bg-panel shadow-sm ring-1 ring-border ring-inset',
    button: [
      'flex size-[1em] cursor-pointer items-center justify-center text-muted outline-none hover:bg-hover hover:text-surface aria-expanded:bg-hover aria-expanded:text-surface',
      focusStyles.ringInset
    ],
    icon: 'size-[0.6em]'
  }
}

export default frameHeaderTheme
