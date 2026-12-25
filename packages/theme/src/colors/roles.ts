/**
 * The colors a theme sets, by role, and the stylesheet token each one fills. Themes name roles, so
 * the tokens and the utilities built on them (`bg-panel`, `text-muted`) can be renamed without
 * breaking a theme someone wrote.
 */
export const THEME_COLOR_TOKENS = {
  /** Panels, dialogs, menus, and popovers. */
  background: '--color-panel',
  /** A secondary panel beside the main one, and table headers. */
  backgroundMuted: '--color-panel-secondary',
  /** Behind the document, and the editor's outer frame. */
  canvas: '--color-canvas',
  /** A property field in a panel. */
  field: '--color-panel-field',
  fieldHover: '--color-panel-field-hover',
  /** A text field in a form. */
  input: '--color-input',
  /** A hovered row or button. */
  hover: '--color-hover',
  border: '--color-border',
  text: '--color-surface',
  textMuted: '--color-muted',
  /** Text on `text` used as a fill, such as a solid neutral button. */
  textInverted: '--color-inverted',
  /** The accent family; an accent picked in Settings derives all of it. */
  accent: '--color-accent',
  onAccent: '--color-on-accent',
  /** Accent-colored text and links, and primary buttons. */
  primary: '--color-primary',
  onPrimary: '--color-on-primary',
  focus: '--color-panel-focus',
  selected: '--color-panel-selected',
  selectedMuted: '--color-panel-selected-muted',
  /** Components and their instances. */
  component: '--color-component',
  /** Slots of a component. */
  slot: '--color-slot',
  /** The heart beside a request for donations. */
  heart: '--color-heart',
  /** A FigJam board's mark in file lists, after FigJam's own purple. */
  board: '--color-board',
  /** A slides document's mark in file lists. */
  slides: '--color-slides',
  /**
   * Status colors: each is a text and icon color. Errors and warnings also have a tint and a border
   * for panels in that status, and warnings an action color for buttons on the tint. Errors and
   * successes have a solid fill that takes white text.
   */
  warning: '--color-warning',
  warningBackground: '--color-warning-bg',
  warningBorder: '--color-warning-border',
  warningAction: '--color-warning-action',
  success: '--color-success',
  successFill: '--color-success-fill',
  error: '--color-error',
  errorBackground: '--color-error-bg',
  errorBorder: '--color-error-border',
  errorFill: '--color-error-fill',
  /** Behind transparent images and fills. */
  checkerboard: '--color-checkerboard',
  checkerboardMuted: '--color-checkerboard-muted',
  /** The canvas rulers, which the canvas reads from the page. */
  rulerBackground: '--color-ruler-bg',
  rulerTick: '--color-ruler-tick',
  rulerText: '--color-ruler-text',
  /** Syntax colors for code editors and viewers. */
  codeKeyword: '--color-code-keyword',
  codeTag: '--color-code-tag',
  codeString: '--color-code-string',
  codeNumber: '--color-code-number',
  codeComment: '--color-code-comment',
  /** Chart series in fixed order, checked as a set for color-vision deficiency on the panel. */
  chart1: '--color-chart-1',
  chart2: '--color-chart-2',
  chart3: '--color-chart-3'
} as const

export type ThemeColorRole = keyof typeof THEME_COLOR_TOKENS

/** A CSS color for every role. */
export type ThemeColors = Readonly<Record<ThemeColorRole, string>>
