import codegen from './codegen.md?raw'

/**
 * Frontend-code generation instructions only. Scene-authoring syntax is `JSX_REFERENCE` from
 * `@open-pencil/design-jsx`, which a model turning a design into code does not need to read.
 */
export const CODEGEN_PROMPT = codegen.trim()
