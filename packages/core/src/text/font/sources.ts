import type { FontFaceStyle } from '@open-pencil/scene-graph/font-style'

import type { WebFontProviderId } from '#core/text/web-font/resolver'

export interface FontInfo {
  family: string
  fullName: string
  style: string
  postscriptName: string
}

export type LocalFontAccessState = 'unsupported' | 'prompt' | 'granted' | 'denied'
export type FontFamilySource = 'local' | 'bundled' | 'fallback' | WebFontProviderId
/** Where a loaded face came from; `stand-in` is an open font drawn in a missing family's place. */
export type FontLoadedSource = FontFamilySource | 'registered' | 'stand-in'

export interface FontFamilyOption {
  family: string
  source: FontFamilySource
}

/**
 * Where downloaded fonts and the providers' answers about them are kept between sessions, so a
 * face downloads once whatever text it draws. The methods are a subset of an unstorage `Storage`,
 * so any unstorage instance serves, as does `createIndexedDBFontStore` in a browser. Keys are
 * Core's own, under `fonts:`. A failing method only costs another download.
 */
export interface WebFontStore {
  /** A JSON value: a provider catalogue or the files a face resolves to. */
  getItem(key: string): Promise<unknown>
  setItem(key: string, value: unknown): Promise<void>
  /** A font file's bytes, as an `ArrayBuffer` or any view of one. */
  getItemRaw(key: string): Promise<unknown>
  setItemRaw(key: string, value: Uint8Array): Promise<void>
}

export type HostFontLoader = (family: string, style: string) => Promise<ArrayBuffer | null>

/** The installed face a PostScript name names, with its weight and slant, or `null` for none. */
export type HostPostScriptLookup = (postscriptName: string) => Promise<FontFaceStyle | null>

/** Why an installed face could not be loaded, when the host can tell. */
export type FontUnavailableReason = 'unsupported-format'

/** Thrown by a {@link HostFontLoader} for an installed face whose outlines cannot be drawn. */
export class UnsupportedFontFormatError extends Error {
  readonly reason: FontUnavailableReason = 'unsupported-format'

  constructor(family: string, style: string) {
    super(`Font outlines are in an unsupported format: ${family} ${style}`)
    this.name = 'UnsupportedFontFormatError'
  }
}
