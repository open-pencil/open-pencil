/** In wire order: binary schemas encode each native type as the complement of its index. */
export const nativeTypes = ['bool', 'byte', 'int', 'uint', 'float', 'string', 'int64', 'uint64']

export interface Schema {
  package: string | null
  definitions: Definition[]
}

export type DefinitionKind = 'ENUM' | 'STRUCT' | 'MESSAGE'

export interface Definition {
  name: string
  line: number
  column: number
  kind: DefinitionKind
  fields: Field[]
}

export interface Field {
  name: string
  line: number
  column: number
  type: string | null
  isArray: boolean
  isDeprecated: boolean
  value: number
}
