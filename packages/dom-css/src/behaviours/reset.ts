/**
 * Element styles a native `<button>` adds, cleared so the design's own styles show. Preview
 * and generated components render control roots and triggers as buttons for their semantics.
 */
export const BUTTON_RESET: Record<string, string> = {
  border: 'none',
  padding: '0',
  margin: '0',
  background: 'none',
  font: 'inherit',
  color: 'inherit',
  'text-align': 'inherit',
  cursor: 'pointer'
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const

/**
 * The button reset for a layer with styles of its own. Where the layer sets some sides of a
 * shorthand, such as `padding-left`, the reset clears only the other sides: a shorthand before
 * its sides' longhands would only repeat them, and is folded into its own utility, dropping
 * them, when written as Tailwind.
 */
export function buttonReset(style: Readonly<Record<string, string>>): Record<string, string> {
  const reset: Record<string, string> = {}
  for (const [property, value] of Object.entries(BUTTON_RESET)) {
    const sides = SIDES.map((side) => `${property}-${side}`)
    const set = sides.filter((side) => Object.hasOwn(style, side))
    if (set.length === 0) reset[property] = value
    else for (const side of sides) if (!set.includes(side)) reset[side] = value
  }
  return reset
}

/**
 * Element styles the heading around an accordion trigger adds, cleared so the trigger lays
 * out as designed while the heading keeps its level.
 */
export const HEADING_RESET: Record<string, string> = {
  margin: '0',
  font: 'inherit'
}

/**
 * Element styles an input or textarea adds, cleared so the field's text layer it replaces
 * keeps its look. Preview and generated components both draw a field's text as one.
 */
export const INPUT_RESET: Record<string, string> = {
  border: 'none',
  outline: 'none',
  padding: '0',
  margin: '0',
  background: 'transparent',
  resize: 'none',
  'box-sizing': 'border-box'
}
