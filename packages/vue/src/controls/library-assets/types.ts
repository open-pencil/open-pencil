import type { SharedStyleKind, VariableType } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'

/** A style of a library the file uses and does not hold yet, which applying brings in. */
export interface LibraryStyleOption {
  /** Names the option to its source; not a style ID of the file. */
  id: string
  libraryName: string
  name: string
}

/** A variable of a library the file uses and does not hold yet, which binding brings in. */
export interface LibraryVariableOption {
  /** Names the option to its source; not a variable ID of the file. */
  id: string
  libraryName: string
  collection: string
  name: string
  type: VariableType
  /** A color variable's value in its library's default mode, for a swatch. */
  color?: Color
}

/**
 * The libraries a file uses, as pickers offer them beside the file's own styles and variables.
 * The host provides it; without one, pickers list the file's own only.
 */
export interface LibraryAssetSource {
  styles(kind: SharedStyleKind): LibraryStyleOption[]
  variables(types: readonly VariableType[]): LibraryVariableOption[]
  /** Brings the style into the file: its style ID there, or undefined when it is gone. */
  importStyle(optionId: string): string | undefined
  /** Brings the variable into the file: its ID there, or undefined when it is gone. */
  importVariable(optionId: string): string | undefined
}
