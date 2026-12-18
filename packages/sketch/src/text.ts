import { isEmptyObject, isEqual } from 'es-toolkit'

import type {
  CharacterStyleOverride,
  SceneNode,
  StyleRun,
  TextAlignVertical,
  TextAutoResize,
  TextCase,
  TextDecoration
} from '@open-pencil/scene-graph'
import { parseFontStyle, type FontFaceStyle } from '@open-pencil/scene-graph/font-style'
import { pixelLength } from '@open-pencil/scene-graph/text'

import type { SketchContents } from './archive'
import { lookup } from './enums'
import type {
  FileFormat,
  SketchFontReference,
  SketchLayer,
  SketchLayerOf,
  SketchTextAttributes
} from './model'
import { solidPaint } from './style'

/** A face's family, and its weight and slant, by the PostScript name Sketch's text names it by. */
export interface SketchFonts {
  face(postscriptName: string): FontFace
}

interface FontFace {
  fontFamily: string
  fontWeight: number
  italic: boolean
  fontStyle: string | null
}

/**
 * Faces by PostScript name. A host's `known` faces, such as fonts the file embeds or installed
 * ones, give their own family, style, weight, and slant. Otherwise the document's font references give the family, and the name its
 * weight and slant where it follows Adobe's naming, the family without spaces, a hyphen, then the
 * style. A name neither knows stays the family, and its text draws as a missing font.
 */
export function createFonts(
  references: readonly SketchFontReference[],
  known: ReadonlyMap<string, FontFaceStyle>
): SketchFonts {
  const families = new Map<string, string>()
  for (const reference of references) {
    for (const name of reference.postscriptNames) families.set(name, reference.fontFamilyName)
  }
  return {
    face(name) {
      const own = known.get(name)
      if (own) {
        return {
          fontFamily: own.family,
          fontStyle: own.style,
          fontWeight: own.weight,
          italic: own.italic
        }
      }
      const family = families.get(name)
      if (!family) return { fontFamily: name, fontWeight: 400, italic: false, fontStyle: null }
      const prefix = `${family.replaceAll(' ', '')}-`
      const style = name.startsWith(prefix) ? name.slice(prefix.length) : null
      return { fontFamily: family, fontStyle: null, ...weightOf(style ?? 'Regular') }
    }
  }
}

/** The PostScript name a text's attributes set it in. */
function fontName(attributes: SketchTextAttributes): string {
  return attributes.MSAttributedStringFontAttribute.attributes.name
}

/** The PostScript names text in `layer` and the layers inside it is set in. */
function layerFontNames(layer: SketchLayer, names: Set<string>): void {
  if (layer._class === 'text') {
    for (const run of layer.attributedString.attributes) names.add(fontName(run.attributes))
    const encoded = layer.style?.textStyle?.encodedAttributes
    if (encoded) names.add(fontName(encoded))
  }
  if ('layers' in layer) for (const child of layer.layers) layerFontNames(child, names)
}

/**
 * Every PostScript name the contents' text is set in, where the reader reads it: text layers on
 * the pages and in symbols, and the shared text styles overrides apply, so a host can find the
 * faces before it builds them (`createFonts`' `known`).
 */
export function sketchFontNames(contents: SketchContents): string[] {
  const names = new Set<string>()
  for (const layer of contents.pages.flatMap((page) => page.layers)) layerFontNames(layer, names)
  for (const symbol of contents.librarySymbols) layerFontNames(symbol, names)
  for (const style of contents.textStyles) {
    const encoded = style.value.textStyle?.encodedAttributes
    if (encoded) names.add(fontName(encoded))
  }
  return [...names]
}

function weightOf(style: string) {
  const { weight, italic } = parseFontStyle(style)
  return { fontWeight: weight, italic }
}

const ALIGN = {
  0: 'LEFT',
  1: 'RIGHT',
  2: 'CENTER',
  3: 'JUSTIFIED',
  4: 'LEFT'
} as const satisfies Record<FileFormat.TextHorizontalAlignment, SceneNode['textAlignHorizontal']>

const VERTICAL = { 0: 'TOP', 1: 'CENTER', 2: 'BOTTOM' } as const satisfies Record<
  FileFormat.TextVerticalAlignment,
  TextAlignVertical
>

/** Flexible width grows on one line, fixed width wraps and grows down, fixed keeps its box. */
const BEHAVIOUR = { 0: 'WIDTH_AND_HEIGHT', 1: 'HEIGHT', 2: 'NONE' } as const satisfies Record<
  FileFormat.TextBehaviour,
  TextAutoResize
>

/**
 * How a text's box follows its text. Before format 182 its behaviour says; from then on, which of
 * its axes fit their content (1) and which keep their size (0), as `sketchtool migrate` rewrites
 * each behaviour. A box that fits only its width has no counterpart and keeps its size.
 */
function autoResize(layer: SketchLayerOf<'text'>): TextAutoResize {
  if (layer.textBehaviour !== undefined) {
    return lookup<FileFormat.TextBehaviour, TextAutoResize>(BEHAVIOUR, layer.textBehaviour, 'NONE')
  }
  const fitsWidth = layer.horizontalSizing === 1
  const fitsHeight = layer.verticalSizing === 1
  if (fitsWidth && fitsHeight) return 'WIDTH_AND_HEIGHT'
  if (fitsHeight) return 'HEIGHT'
  return 'NONE'
}

const CASE = { 0: 'ORIGINAL', 1: 'UPPER', 2: 'LOWER' } as const satisfies Record<
  FileFormat.TextTransform,
  TextCase
>

function decoration(attributes: SketchTextAttributes): TextDecoration {
  if (attributes.underlineStyle) return 'UNDERLINE'
  if (attributes.strikethroughStyle) return 'STRIKETHROUGH'
  return 'NONE'
}

/**
 * The character style a run's attributes give. Its colour is the text's fill, bound to the colour
 * variable its swatch became, unless the layer fills the text.
 */
function runStyle(
  attributes: SketchTextAttributes,
  fonts: SketchFonts,
  layerFilled: boolean,
  variables: ReadonlyMap<string, string> = new Map()
): CharacterStyleOverride {
  const font = attributes.MSAttributedStringFontAttribute.attributes
  const paragraph = attributes.paragraphStyle
  return {
    ...fonts.face(font.name),
    fontSize: font.size,
    letterSpacing: pixelLength(attributes.kerning ?? 0),
    lineHeight: paragraph?.maximumLineHeight ? pixelLength(paragraph.maximumLineHeight) : null,
    textDecoration: decoration(attributes),
    textCase: lookup<FileFormat.TextTransform, TextCase>(
      CASE,
      attributes.MSAttributedStringTextTransformAttribute,
      'ORIGINAL'
    ),
    ...(layerFilled ? {} : textColor(attributes, variables))
  }
}

/** A text colour as the text's fill, bound to the colour variable its swatch became. */
export function textColor(
  attributes: SketchTextAttributes,
  variables: ReadonlyMap<string, string>
): Pick<CharacterStyleOverride, 'fills' | 'boundVariables'> {
  const swatch = attributes.MSAttributedStringColorAttribute?.swatchID
  const variable = swatch ? variables.get(swatch) : undefined
  return {
    fills: [solidPaint(attributes.MSAttributedStringColorAttribute)],
    ...(variable ? { boundVariables: { 'fills/0/color': variable } } : {})
  }
}

/** The fields a shared text style gives the text that uses it; its colour stays the text's. */
export function textStyleFields(
  attributes: SketchTextAttributes,
  fonts: SketchFonts
): Partial<SceneNode> {
  const style = runStyle(attributes, fonts, true)
  return {
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    italic: style.italic,
    fontStyle: style.fontStyle,
    fontSize: style.fontSize,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    textDecoration: style.textDecoration,
    textCase: style.textCase,
    paragraphSpacing: attributes.paragraphStyle?.paragraphSpacing ?? 0
  }
}

function horizontalAlignment(attributes: SketchTextAttributes): SceneNode['textAlignHorizontal'] {
  return lookup<FileFormat.TextHorizontalAlignment, SceneNode['textAlignHorizontal']>(
    ALIGN,
    attributes.paragraphStyle?.alignment,
    'LEFT'
  )
}

function verticalAlignment(
  alignment: FileFormat.TextVerticalAlignment | undefined
): TextAlignVertical {
  return lookup<FileFormat.TextVerticalAlignment, TextAlignVertical>(VERTICAL, alignment, 'TOP')
}

/**
 * How a Sketch text style aligns the text that takes it. A text style here holds no alignment, as
 * in Figma, so a text style override sets it on the text itself.
 */
export function textStyleAlignment(style: FileFormat.TextStyle): Partial<SceneNode> {
  return {
    textAlignHorizontal: horizontalAlignment(style.encodedAttributes),
    textAlignVertical: verticalAlignment(style.verticalAlignment)
  }
}

const STYLE_KEYS = [
  'fontFamily',
  'fontWeight',
  'italic',
  'fontStyle',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'textDecoration',
  'textCase',
  'fills'
] as const satisfies readonly (keyof CharacterStyleOverride)[]

/**
 * What a run changes from the layer's own style. A run whose colour binds otherwise than the
 * layer's keeps its fills and their binding, or lack of one, even where the colours look alike.
 */
function difference(
  run: CharacterStyleOverride,
  base: CharacterStyleOverride
): CharacterStyleOverride {
  const changed: Record<string, unknown> = {}
  for (const key of STYLE_KEYS) {
    if (!isEqual(run[key], base[key])) changed[key] = run[key]
  }
  if (!isEqual(run.boundVariables, base.boundVariables)) {
    changed.fills = run.fills
    if (run.boundVariables) changed.boundVariables = run.boundVariables
  }
  return changed
}

/** How a text's paragraphs sit in its box, and how its box follows its text. */
function paragraphFields(
  layer: SketchLayerOf<'text'>,
  attributes: SketchTextAttributes
): Partial<SceneNode> {
  return {
    textAlignHorizontal: horizontalAlignment(attributes),
    textAlignVertical: verticalAlignment(
      layer.style?.textStyle?.verticalAlignment ?? attributes.textStyleVerticalAlignmentKey
    ),
    textAutoResize: autoResize(layer),
    paragraphSpacing: attributes.paragraphStyle?.paragraphSpacing ?? 0
  }
}

/**
 * A text layer's content and style. The first run's attributes are the layer's, and later runs
 * keep what they change; Sketch counts runs in UTF-16 code units, as JavaScript strings do. A
 * layer with fills paints its text with them over the runs' colours.
 */
export function applyText(
  node: Partial<SceneNode>,
  layer: SketchLayerOf<'text'>,
  fonts: SketchFonts,
  variables: ReadonlyMap<string, string> = new Map()
): void {
  const string = layer.attributedString.string
  const runs = layer.attributedString.attributes
  const layerFilled = (layer.style?.fills ?? []).some((fill) => fill.isEnabled)
  const encoded = layer.style?.textStyle?.encodedAttributes
  const baseAttributes: SketchTextAttributes | undefined = runs.at(0)?.attributes ?? encoded
  if (!baseAttributes) return
  const base = runStyle(baseAttributes, fonts, layerFilled, variables)

  Object.assign(node, {
    text: string,
    fontFamily: base.fontFamily,
    fontWeight: base.fontWeight,
    italic: base.italic,
    fontStyle: base.fontStyle,
    fontSize: base.fontSize,
    letterSpacing: base.letterSpacing,
    lineHeight: base.lineHeight,
    textDecoration: base.textDecoration,
    textCase: base.textCase,
    ...paragraphFields(layer, baseAttributes),
    autoRename: !layer.nameIsFixed
  } satisfies Partial<SceneNode>)
  if (base.fills) node.fills = base.fills
  if (base.boundVariables) node.boundVariables = { ...node.boundVariables, ...base.boundVariables }

  const styleRuns: StyleRun[] = []
  for (const run of runs.slice(1)) {
    const style = difference(runStyle(run.attributes, fonts, layerFilled, variables), base)
    if (!isEmptyObject(style)) {
      styleRuns.push({ start: run.location, length: run.length, style })
    }
  }
  node.styleRuns = styleRuns
}
