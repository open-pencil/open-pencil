interface FontData {
  family: string
  fullName: string
  postscriptName: string
  style: string
  blob(): Promise<Blob>
}

interface Window {
  queryLocalFonts?(): Promise<FontData[]>
}

declare module '*?raw' {
  const content: string
  export default content
}

/** A file a Vite build serves and emits, as its URL (`runtime-assets/install.ts`). */
declare module '*?url' {
  const url: string
  export default url
}

/** Files Bun embeds in a compiled program, as their paths (`runtime-assets/embed.ts`). */
declare module '*.ttf' {
  const path: string
  export default path
}

declare module '*.woff2' {
  const path: string
  export default path
}

declare module '*.css' {
  const path: string
  export default path
}

declare module '*.wasm' {
  const path: string
  export default path
}

/** opencc-js types its converters only; a dictionary module is `key value…` entries joined by `|`. */
declare module 'opencc-js/dict/TSCharacters' {
  const entries: string
  export default entries
}
