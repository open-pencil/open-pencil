/** A sprite's section of the Design panel: the color its tools draw in, and its palette. */
const spriteSectionTheme = {
  slots: {
    palette: 'mt-1 grid grid-cols-[repeat(auto-fill,minmax(1rem,1fr))] gap-0.5',
    // A palette entry: its color, outlined when it is the color the tools draw in.
    swatch:
      'aspect-square cursor-pointer rounded-sm border border-border p-0 data-current:outline-2 data-current:outline-offset-1 data-current:outline-accent'
  }
}

export default spriteSectionTheme
