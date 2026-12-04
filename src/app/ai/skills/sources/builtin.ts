import { CODEGEN_PROMPT } from '@open-pencil/core/tools'

import type { Skill } from '../types'

/** Nothing to read: a built-in skill is its instructions, with no folder behind it. */
function noFiles(path: string): Promise<string> {
  return Promise.reject(new Error(`"${path}" is not a file in the skill.`))
}

/**
 * Skills OpenPencil ships: guidance only some requests need, loaded when one does instead of
 * sitting in every chat's instructions. They come last, so a skill the user added under the
 * same name is the one used.
 */
export const BUILT_IN_SKILLS: readonly Skill[] = [
  {
    name: 'design-to-code',
    description:
      'Turn a design into frontend code for Vue, React, or HTML with Tailwind or CSS: survey the document, export its variables as tokens, generate each component with export_code, and adapt the result to the project. Use when asked to implement, export, or generate code from a design.',
    instructions: CODEGEN_PROMPT,
    modelInvocable: true,
    userInvocable: true,
    source: 'builtin',
    location: 'design-to-code',
    files: [],
    readFile: noFiles,
    warnings: []
  }
]
