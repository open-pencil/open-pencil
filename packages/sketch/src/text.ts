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
import { parseFontStyle, type FontFamilyStyle } from '@open-pencil/scene-graph/font-style'
import { pixelLength } from '@open-pencil/scene-graph/text'

import type { SketchFontReference } from './archive'
import { lookup } from './enums'
import type { FileFormat, SketchLayerOf } from './model'
import { solidPaint } from './style'

/**
 * A run's attributes as Sketch writes them: its published types leave out the decoration and case
 * attributes, which runs carry as the text style's encoded attributes do.
 */
type RunAttributes = FileFormat.StringAttribute['attributes'] & {
  underlineStyle?: FileFormat.UnderlineStyle
  strikethroughStyle?: FileFormat.StrikethroughStyle
  MSAttributedStringTextTransformAttribute?: FileFormat.TextTransform
}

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
 * Faces by PostScript name. A host's `known` faces, such as fonts the file embeds, give their own
 * family and style. Otherwise the document's font references give the family, and the name its
 * weight and slant where it follows Adobe's naming, the family without spaces, a hyphen, then the
 * style. A name neither knows stays the family, and its text draws as a missing font.
 */
export function createFonts(
  references: readonly SketchFontReference[],
  known: ReadonlyMap<string, FontFamilyStyle>
): SketchFonts {
  const families = new Map<string, string>()
  for (const reference of references) {
    for (const name of reference.postscriptNames) families.set(name, reference.fontFamilyName)
  }
  return {
    face(name) {
      const own = known.get(name)
      if (own) return { fontFamily: own.family, fontStyle: own.style, ...weightOf(own.style) }
      const family = families.get(name)
      if (!family) return { fontFamily: name, fontWeight: 400, italic: false, fontStyle: null }
      const prefix = `${family.replaceAll(' ', '')}-`
      const style = name.startsWith(prefix) ? name.slice(prefix.length) : null
      return { fontFamily: family, fontStyle: null, ...weightOf(style ?? 'Regular') }
    }
  }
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

function decoration(attributes: RunAttributes): TextDecoration {
  if (attributes.underlineStyle) return 'UNDERLINE'
  if (attributes.strikethroughStyle) return 'STRIKETHROUGH'
  return 'NONE'
}

/** The character style a run's attributes give; its colour is the text's fill unless the layer fills it. */
function runStyle(
  attributes: RunAttributes,
  fonts: SketchFonts,
  layerFilled: boolean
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
    ...(layerFilled ? {} : { fills: [solidPaint(attributes.MSAttributedStringColorAttribute)] })
  }
}

/** The fields a shared text style gives the text that uses it; its colour stays the text's. */
export function textStyleFields(attributes: RunAttributes, fonts: SketchFonts): Partial<SceneNode> {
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
    textCase: style.textCase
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

/** What a run changes from the layer's own style. */
function difference(
  run: CharacterStyleOverride,
  base: CharacterStyleOverride
): CharacterStyleOverride {
  const changed: Record<string, unknown> = {}
  for (const key of STYLE_KEYS) {
    if (!isEqual(run[key], base[key])) changed[key] = run[key]
  }
  return changed
}

/** How a text's paragraphs sit in its box, and how its box follows its text. */
function paragraphFields(
  layer: SketchLayerOf<'text'>,
  attributes: RunAttributes
): Partial<SceneNode> {
  const paragraph = attributes.paragraphStyle
  return {
    textAlignHorizontal: lookup<
      FileFormat.TextHorizontalAlignment,
      SceneNode['textAlignHorizontal']
    >(ALIGN, paragraph?.alignment, 'LEFT'),
    textAlignVertical: lookup<FileFormat.TextVerticalAlignment, TextAlignVertical>(
      VERTICAL,
      layer.style?.textStyle?.verticalAlignment ?? attributes.textStyleVerticalAlignmentKey,
      'TOP'
    ),
    textAutoResize: autoResize(layer),
    paragraphSpacing: paragraph?.paragraphSpacing ?? 0
  }
}

/** The colour variable a run's colour names. */
function colorVariable(
  attributes: RunAttributes,
  variables: ReadonlyMap<string, string>
): string | undefined {
  const swatch = attributes.MSAttributedStringColorAttribute?.swatchID
  return swatch ? variables.get(swatch) : undefined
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
  const baseAttributes: RunAttributes | undefined = runs.at(0)?.attributes ?? encoded
  if (!baseAttributes) return
  const base = runStyle(baseAttributes, fonts, layerFilled)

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
  if (!layerFilled && base.fills) {
    node.fills = base.fills
    const variable = colorVariable(baseAttributes, variables)
    if (variable) node.boundVariables = { ...node.boundVariables, 'fills/0/color': variable }
  }

  const styleRuns: StyleRun[] = []
  for (const run of runs.slice(1)) {
    const style = difference(runStyle(run.attributes, fonts, layerFilled), base)
    if (!isEmptyObject(style)) {
      styleRuns.push({ start: run.location, length: run.length, style })
    }
  }
  node.styleRuns = styleRuns
}
