import { uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type {
  CharacterStyleOverride,
  ColorProfile,
  HyperlinkTarget,
  SceneGraph,
  SceneNode,
  TextLength
} from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import {
  hasTextList,
  LIST_CHECKBOX_SIZE,
  listNumberFormat,
  paragraphSpacingAt,
  paragraphStyleAt,
  pixelLength,
  styleRunPieces,
  textLengthPixels,
  textListItems,
  textParagraphRanges,
  type TextListItem,
  type TextParagraphRange
} from '@open-pencil/scene-graph/text'
import { resolveNodeTextDirection } from '@open-pencil/scene-graph/text/direction'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import {
  cssColor,
  cssFontFamily,
  fillToCSS,
  letterSpacingToCSS,
  lineHeightToCSS,
  showsOnlyShaders
} from './css'
import type { FieldCSS } from './paint-style'

/** The character styles CSS writes, as a text layer and its runs hold them. */
type CharacterStyle = Pick<
  SceneNode,
  | 'fontFamily'
  | 'fontSize'
  | 'fontWeight'
  | 'italic'
  | 'letterSpacing'
  | 'lineHeight'
  | 'fills'
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationThickness'
  | 'textDecorationFills'
  | 'textDecorationSkipInk'
  | 'textUnderlineOffset'
  | 'textCase'
>

type CharacterStyleKey = keyof CharacterStyle

const CHARACTER_STYLE_KEYS: readonly CharacterStyleKey[] = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'letterSpacing',
  'lineHeight',
  'fills',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationFills',
  'textDecorationSkipInk',
  'textUnderlineOffset',
  'textCase'
]

/** A list's indent per level, in ems of its first character, as the canvas lays lists out. */
const LIST_INDENT_EMS = 1.5

const DECORATION_PROPERTIES = new Set([
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-color',
  'text-decoration-thickness',
  'text-underline-offset',
  'text-decoration-skip-ink'
])

const px = (value: number) => `${value}px`

/** Characters `[start, end)`, the run style over them, and where they link to. */
interface StyledRange {
  start: number
  end: number
  style: CharacterStyle
  href: string | null
}

/** Links a page can follow: to the web, to mail, or to a phone; others are left out. */
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/** A link as an `href`, for a link to a URL a page can follow. */
function linkHref(link: HyperlinkTarget | null | undefined): string | null {
  if (link?.type !== 'URL') return null
  try {
    return LINK_PROTOCOLS.has(new URL(link.value).protocol) ? link.value : null
  } catch {
    // Not an absolute URL, which a page could not follow from anywhere it is placed.
    return null
  }
}

/**
 * The letter spacing every character of a text has, from its run or the layer, or `undefined`
 * when characters differ or there are none: then no one spacing ends every line. Characters
 * spaced and sized as the layer is give the layer's own spacing; otherwise each spacing is
 * resolved at its characters' font size, as CSS resolves `em` where a run sets its own size.
 */
export function uniformLetterSpacing(node: SceneNode): TextLength | undefined {
  const spacings = styleRunPieces(node.styleRuns, node.text.length).map(({ style }) => ({
    length: style?.letterSpacing ?? node.letterSpacing,
    fontSize: style?.fontSize ?? node.fontSize
  }))
  if (spacings.length === 0) return undefined
  const asLayer = spacings.every(
    ({ length, fontSize }) =>
      isEqual(length, node.letterSpacing) &&
      (length.unit === 'PIXELS' || fontSize === node.fontSize)
  )
  if (asLayer) return node.letterSpacing
  const pixels = uniq(spacings.map(({ length, fontSize }) => textLengthPixels(length, fontSize)))
  return pixels.length === 1 ? pixelLength(pixels[0]) : undefined
}

/** Small caps, which CSS writes as a font variant rather than a transform of the letters. */
export function textCaseToFontVariantCaps(value: SceneNode['textCase']): string | undefined {
  if (value === 'SMALL_CAPS') return 'small-caps'
  if (value === 'SMALL_CAPS_FORCED') return 'all-small-caps'
  return undefined
}

/** A text's case, as the letters' transform or the small caps its font draws. */
export function addTextCase(style: DesignStyleDeclaration, node: SceneNode): void {
  const transform = textCaseToCSS(node.textCase)
  if (transform) style['text-transform'] = transform
  const variantCaps = textCaseToFontVariantCaps(node.textCase)
  if (variantCaps) style['font-variant-caps'] = variantCaps
}

export function textCaseToCSS(value: SceneNode['textCase']): string | undefined {
  if (value === 'UPPER') return 'uppercase'
  if (value === 'LOWER') return 'lowercase'
  if (value === 'TITLE') return 'capitalize'
  return undefined
}

function characterStyle(node: SceneNode, override: CharacterStyleOverride = {}): CharacterStyle {
  const style = Object.fromEntries(CHARACTER_STYLE_KEYS.map((key) => [key, node[key]]))
  for (const key of CHARACTER_STYLE_KEYS) {
    const value = override[key]
    if (value !== undefined) style[key] = value
  }
  return style as CharacterStyle
}

/** The text in ranges of one style each: the runs, and the layer's own style between them. */
function styledRanges(node: SceneNode): StyledRange[] {
  const base = characterStyle(node)
  return styleRunPieces(node.styleRuns, node.text.length).map(({ start, end, style }) =>
    style
      ? { start, end, style: characterStyle(node, style), href: linkHref(style.hyperlink) }
      : { start, end, style: base, href: null }
  )
}

/** Underline or strikethrough as CSS writes it: Figma's offset is CSS's, from the baseline. */
function decorationCSS(style: CharacterStyle, profile: ColorProfile): DesignStyleDeclaration {
  if (style.textDecoration === 'NONE') return {}
  const underline = style.textDecoration === 'UNDERLINE'
  const css: DesignStyleDeclaration = {
    'text-decoration-line': underline ? 'underline' : 'line-through'
  }
  if (style.textDecorationStyle !== 'SOLID') {
    css['text-decoration-style'] = style.textDecorationStyle.toLowerCase()
  }
  const color = fillToCSS(
    style.textDecorationFills.find((fill) => fill.visible),
    profile
  )
  if (color) css['text-decoration-color'] = color
  if (style.textDecorationThickness !== null) {
    css['text-decoration-thickness'] = px(style.textDecorationThickness)
  }
  if (underline && style.textUnderlineOffset !== null) {
    css['text-underline-offset'] = px(style.textUnderlineOffset)
  }
  if (underline && !style.textDecorationSkipInk) css['text-decoration-skip-ink'] = 'none'
  return css
}

function characterCSS(
  style: CharacterStyle,
  decorated: boolean,
  profile: ColorProfile
): DesignStyleDeclaration {
  return {
    color: showsOnlyShaders(style.fills)
      ? 'transparent'
      : (fillToCSS(style.fills.find(isDrawnPaint), profile) ?? ''),
    'font-family': cssFontFamily(style.fontFamily),
    'font-size': px(style.fontSize),
    'font-weight': String(style.fontWeight),
    'font-style': style.italic ? 'italic' : 'normal',
    'letter-spacing': letterSpacingToCSS(style.letterSpacing),
    'line-height': style.lineHeight === null ? 'normal' : lineHeightToCSS(style.lineHeight),
    'text-transform': textCaseToCSS(style.textCase) ?? 'none',
    'font-variant-caps': textCaseToFontVariantCaps(style.textCase) ?? 'normal',
    ...(decorated ? decorationCSS(style, profile) : {})
  }
}

/**
 * What a run's span sets beyond the text's own style. A percent letter spacing is written again
 * where the span changes the font size: CSS inherits spacing already resolved at the text's size,
 * while the canvas spaces each run by its own size.
 */
function spanCSS(
  style: CharacterStyle,
  decorated: boolean,
  base: DesignStyleDeclaration,
  profile: ColorProfile
): DesignStyleDeclaration {
  const own = characterCSS(style, decorated, profile)
  const css = differing(own, base)
  if (inheritsHiddenColor(style, css, base)) {
    css.color = cssColor(BLACK, profile)
  }
  const { unit, value } = style.letterSpacing
  if (unit === 'PERCENT' && value !== 0 && 'font-size' in css) {
    css['letter-spacing'] = own['letter-spacing']
  }
  return css
}

function inheritsHiddenColor(
  style: CharacterStyle,
  css: DesignStyleDeclaration,
  base: DesignStyleDeclaration
): boolean {
  return base.color === 'transparent' && !('color' in css) && !showsOnlyShaders(style.fills)
}

/** What `css` sets differently from `base`. */
function differing(
  css: DesignStyleDeclaration,
  base: DesignStyleDeclaration
): DesignStyleDeclaration {
  return Object.fromEntries(
    Object.entries(css).filter(([property, value]) => value !== '' && base[property] !== value)
  )
}

/**
 * Whether the text decorates every character alike. CSS draws an element's decoration through
 * its descendants, which cannot take it off, so mixed decorations go on the spans instead.
 */
function uniformDecoration(
  node: SceneNode,
  ranges: readonly StyledRange[],
  profile: ColorProfile
): boolean {
  const decorations = ranges
    .filter((range) => node.text.slice(range.start, range.end).replaceAll('\n', '') !== '')
    .map((range) => decorationCSS(range.style, profile))
  return decorations.every((decoration) => isEqual(decoration, decorations[0]))
}

interface TextProjection {
  node: SceneNode
  ranges: StyledRange[]
  base: DesignStyleDeclaration
  decorated: boolean
  /** The profile the document's colors are in, which CSS writes them for. */
  profile: ColorProfile
}

function textNode(text: string): DesignNode {
  return { type: 'text', text }
}

function element(
  tagName: string,
  inlineStyle: DesignStyleDeclaration,
  children: DesignNode[]
): DesignElement {
  return { type: 'element', tagName, attrs: {}, inlineStyle, children }
}

/**
 * A link styled as the text around it: a link draws in the text's colour and with only the
 * decoration its characters have, as in Figma, not in a browser's link style.
 */
function linkElement(href: string, css: DesignStyleDeclaration, text: string): DesignElement {
  const style = { color: 'inherit', 'text-decoration-line': 'none', ...css }
  return { ...element('a', style, [textNode(text)]), attrs: { href } }
}

/**
 * `text[start, end)` as text and spans, each span setting only what differs from the layer;
 * linked characters are a link instead.
 */
function inlineContent(projection: TextProjection, start: number, end: number): DesignNode[] {
  const { node, ranges, base, decorated, profile } = projection
  const pieces: { css: DesignStyleDeclaration; text: string; href: string | null }[] = []
  for (const range of ranges) {
    const from = Math.max(start, range.start)
    const to = Math.min(end, range.end)
    if (to <= from) continue
    const css = spanCSS(range.style, !decorated, base, profile)
    const text = node.text.slice(from, to)
    const previous = pieces.at(-1)
    if (previous && previous.href === range.href && isEqual(previous.css, css)) {
      previous.text += text
    } else pieces.push({ css, text, href: range.href })
  }
  return pieces.map(({ css, text, href }) => {
    if (href) return linkElement(href, css, text)
    return Object.keys(css).length === 0 ? textNode(text) : element('span', css, [textNode(text)])
  })
}

/** A paragraph's content; an empty one holds a line break, which gives it a line's height. */
function paragraphContent(projection: TextProjection, range: TextParagraphRange): DesignNode[] {
  if (range.end === range.start) return [element('br', {}, [])]
  return inlineContent(projection, range.start, range.end)
}

/** Text that CSS lays out in one element: no lists, and no spacing or indent between lines. */
function needsBlocks(node: SceneNode): boolean {
  if (hasTextList(node)) return true
  const paragraphs = textParagraphRanges(node.text)
  return paragraphs.some(
    (_, index) =>
      paragraphSpacingAt(node, index, 'paragraphIndent') > 0 ||
      (index < paragraphs.length - 1 && paragraphSpacingAt(node, index, 'paragraphSpacing') > 0)
  )
}

/** The space after paragraph `index`: list spacing between two items, paragraph spacing else. */
function spaceAfter(node: SceneNode, index: number, count: number): number {
  if (index >= count - 1) return 0
  const betweenItems =
    paragraphStyleAt(node.textParagraphs, index).listType !== 'NONE' &&
    paragraphStyleAt(node.textParagraphs, index + 1).listType !== 'NONE'
  return paragraphSpacingAt(node, index, betweenItems ? 'listSpacing' : 'paragraphSpacing')
}

function listStyleType(item: TextListItem): string {
  if (item.listType === 'UNORDERED') return 'disc'
  // A checklist's box is an input of its own.
  if (item.listType === 'CHECKLIST') return 'none'
  const format = listNumberFormat(item.level)
  if (format === 'LOWER_ALPHA') return 'lower-alpha'
  if (format === 'LOWER_ROMAN') return 'lower-roman'
  return 'decimal'
}

/** A list in the text, open at one level, with the item that nested lists go into. */
interface OpenList {
  level: number
  listType: TextListItem['listType']
  element: DesignElement
  item: DesignElement | undefined
}

/** Where the next list item goes: closes lists deeper than it, or of another kind at its level. */
function closeListsFor(open: OpenList[], item: TextListItem): void {
  while ((open.at(-1)?.level ?? 0) > item.level) open.pop()
  const top = open.at(-1)
  if (top?.level === item.level && (top.listType !== item.listType || item.startsList)) open.pop()
}

/**
 * Opens a list one level below the innermost open one, inside its last item; a level an item
 * skips gets an item without a marker to hold it.
 */
function openList(
  open: OpenList[],
  blocks: DesignNode[],
  item: TextListItem,
  indent: number
): void {
  const parent = open.at(-1)
  const level = (parent?.level ?? 0) + 1
  const list = element(
    item.listType === 'ORDERED' ? 'ol' : 'ul',
    {
      ...blockMargins(0, 0),
      'padding-inline-start': px(indent),
      'list-style-type': level === item.level ? listStyleType(item) : 'none'
    },
    []
  )
  if (parent) {
    parent.item ??= appendTo(parent.element, element('li', { 'list-style-type': 'none' }, []))
    // The space after the item the list nests in stands above the list.
    const spacing = parent.item.inlineStyle?.['margin-bottom']
    if (spacing && parent.item.inlineStyle && list.inlineStyle) {
      delete parent.item.inlineStyle['margin-bottom']
      list.inlineStyle['margin-top'] = spacing
    }
    parent.item.children.push(list)
  } else blocks.push(list)
  open.push({ level, listType: item.listType, element: list, item: undefined })
}

function plainParagraph(
  projection: TextProjection,
  index: number,
  range: TextParagraphRange,
  after: number
): DesignElement {
  const style = blockMargins(0, after)
  const indent = paragraphSpacingAt(projection.node, index, 'paragraphIndent')
  if (indent > 0) style['text-indent'] = px(indent)
  return element('p', style, paragraphContent(projection, range))
}

/**
 * The text as blocks, as Figma lays it out: a paragraph per plain one, lists nested by level
 * with Figma's markers (bullets at every level, numbers counting 1, a, i as they nest), and the
 * space after each paragraph as a margin on what ends it.
 */
function blockContent(projection: TextProjection): DesignNode[] {
  const { node } = projection
  const paragraphs = textParagraphRanges(node.text)
  const items = new Map(
    textListItems(node.text, node.textParagraphs).map((item) => [item.paragraph, item])
  )
  const blocks: DesignNode[] = []
  const open: OpenList[] = []
  for (const [index, range] of paragraphs.entries()) {
    const after = spaceAfter(node, index, paragraphs.length)
    const item = items.get(index)
    if (!item) {
      open.length = 0
      blocks.push(plainParagraph(projection, index, range, after))
      continue
    }
    const unit = groupEm(projection, paragraphs, item) * LIST_INDENT_EMS
    closeListsFor(open, item)
    while ((open.at(-1)?.level ?? 0) < item.level) {
      // A hanging list's markers stand outside the text, so its first level has no indent.
      const first = open.length === 0
      openList(open, blocks, item, first && node.hangingList ? 0 : unit)
    }
    const list = open.at(-1)
    if (!list) continue
    const style: DesignStyleDeclaration = after > 0 ? { 'margin-bottom': px(after) } : {}
    const content = paragraphContent(projection, range)
    const children = item.listType === 'CHECKLIST' ? [checkbox(item.checked), ...content] : content
    list.item = appendTo(list.element, element('li', style, children))
  }
  return blocks
}

/**
 * A checklist item's box as a disabled checkbox where the canvas draws it: centred three quarters
 * of an em before the words, which its margins leave where they are.
 */
function checkbox(checked: boolean): DesignElement {
  const size = LIST_CHECKBOX_SIZE
  const before = 0.75 + size / 2
  const box = element(
    'input',
    {
      width: `${size}em`,
      height: `${size}em`,
      margin: `0 ${before - size}em 0 -${before}em`,
      'vertical-align': 'baseline'
    },
    []
  )
  box.attrs = { type: 'checkbox', disabled: '', ...(checked ? { checked: '' } : {}) }
  return box
}

/** Margins above and below a block, written out: paragraphs and lists have their own in CSS. */
function blockMargins(top: number, bottom: number): DesignStyleDeclaration {
  return { 'margin-top': px(top), 'margin-bottom': px(bottom) }
}

function appendTo(parent: DesignElement, child: DesignElement): DesignElement {
  parent.children.push(child)
  return child
}

/** The size of a list's first character, which its indents are measured in. */
function groupEm(
  projection: TextProjection,
  paragraphs: readonly TextParagraphRange[],
  item: TextListItem
): number {
  const at = paragraphs[item.groupStart]?.start ?? item.start
  const range = projection.ranges.find((candidate) => at >= candidate.start && at < candidate.end)
  return range?.style.fontSize ?? projection.node.fontSize
}

/**
 * A text layer's element: its tag, its style with the decoration the whole text shares, and
 * its content. Runs of characters styled apart become spans; text with lists, paragraph
 * spacing, or a first-line indent becomes blocks, which a `<div>` holds.
 */
export function textElementContent(
  node: SceneNode,
  layerStyle: DesignStyleDeclaration,
  profile: ColorProfile
): { tagName: string; style: DesignStyleDeclaration; children: DesignNode[] } {
  const ranges = styledRanges(node)
  const decorated = uniformDecoration(node, ranges, profile)
  const style = Object.fromEntries(
    Object.entries(layerStyle).filter(([property]) => !DECORATION_PROPERTIES.has(property))
  )
  if (decorated) Object.assign(style, decorationCSS(characterStyle(node), profile))
  const projection: TextProjection = {
    node,
    ranges,
    base: characterCSS(characterStyle(node), decorated, profile),
    decorated,
    profile
  }
  if (!needsBlocks(node)) {
    return { tagName: 'span', style, children: inlineContent(projection, 0, node.text.length) }
  }
  return { tagName: 'div', style, children: blockContent(projection) }
}

/**
 * How a text's lines wrap and end. A text that truncates shows at most its line limit and ends
 * the last line it shows with an ellipsis, as on the canvas. A one-line limit without truncation
 * keeps the text on one line, which is how an import reads `nowrap`. A text trimmed to its cap
 * height starts at the top of its capitals and ends at the baseline.
 */
export function addTextLines(style: DesignStyleDeclaration, node: SceneNode): void {
  const limit = node.maxLines ?? 0
  if (node.textTruncation === 'ENDING' && limit > 0) {
    // Text that hugs its line on the page keeps hugging it as an inline box.
    style.display = style.display === 'inline-block' ? '-webkit-inline-box' : '-webkit-box'
    style['-webkit-box-orient'] = 'vertical'
    style['-webkit-line-clamp'] = String(limit)
    style.overflow = 'hidden'
    style['white-space'] = 'pre-wrap'
  } else {
    style['white-space'] = limit === 1 ? 'nowrap' : 'pre-wrap'
  }
  if (node.leadingTrim === 'CAP_HEIGHT') style['text-box'] = 'trim-both cap alphabetic'
}

/** Whether a frame around the node flows right to left, which exports as a `direction` it inherits. */
export function insideRightToLeftFrame(graph: SceneGraph, node: SceneNode): boolean {
  for (let id = node.parentId; id;) {
    const ancestor = graph.getNode(id)
    if (!ancestor) return false
    if (ancestor.layoutDirection === 'RTL') return true
    id = ancestor.parentId
  }
  return false
}

/** The box text lines up in: its display, direction, and the side it aligns to. */
export function addTextBox(
  style: DesignStyleDeclaration,
  node: SceneNode,
  parent: SceneNode | undefined,
  inheritsRightToLeft: boolean
): void {
  // Nothing lays out text on the canvas, and an inline box would ignore its width and alignment.
  if (!parent || parent.type === 'CANVAS') style.display = 'inline-block'
  const rtl = resolveNodeTextDirection(node) === 'RTL'
  // Text says its own direction where a frame around it flows right to left, which it inherits.
  if (rtl) style.direction = 'rtl'
  else if (inheritsRightToLeft) style.direction = 'ltr'
  // Alignment names a side whatever the direction; right-to-left text starts at the right.
  if (node.textAlignHorizontal !== 'LEFT' || rtl)
    style['text-align'] =
      node.textAlignHorizontal === 'JUSTIFIED' ? 'justify' : node.textAlignHorizontal.toLowerCase()
}

export function textColor(node: SceneNode, css: FieldCSS, profile: ColorProfile): string {
  const colorIndex = node.fills.findIndex(isDrawnPaint)
  if (colorIndex === -1) {
    return showsOnlyShaders(node.fills) ? 'transparent' : cssColor(BLACK, profile)
  }
  const color = fillToCSS(node.fills[colorIndex], profile)
  return color ? css(`fills/${colorIndex}/color`, color) : cssColor(BLACK, profile)
}
