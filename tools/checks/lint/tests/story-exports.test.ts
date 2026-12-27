import { expect, test } from 'bun:test'

import { lintFiles, ruleDiagnostics } from './helpers/lint.ts'

const rule = '@open-pencil/structure/story-exports'

test('requires every export of a story file to be a meta.story call', async () => {
  const diagnostics = ruleDiagnostics(
    await lintFiles(
      {
        'src/Direct.stories.ts': `export const Default = meta.story({ args: {} })\n`,
        'src/Typed.stories.ts': `export const Submit = meta.type<{ args: object }>().story()\n`,
        'src/Wrapped.stories.ts': `const sample = () => ({})\nexport const Sample = meta.story(sample())\n`,
        'src/Helper.stories.ts': `const sample = () => meta.story({})\nexport const Sample = sample()\n`,
        'src/Plain.stories.ts': `export const Plain = { args: {} }\n`,
        'src/Listed.stories.ts': `const Sample = meta.story()\nexport { Sample }\n`,
        'src/Function.stories.ts': `export function Sample() {\n  return {}\n}\n`,
        'src/Enum.stories.ts': `export enum Sample {\n  A\n}\n`,
        'src/TypeSpace.stories.ts': `export namespace Example {\n  export interface Args {\n    label: string\n  }\n}\nexport const Default = meta.story()\n`,
        'src/ValueSpace.stories.ts': `export namespace Example {\n  export const label = 'Sample'\n}\n`,
        'src/Types.stories.ts': `export type Args = { label: string }\nexport interface More {\n  size: number\n}\nexport const Default = meta.story()\n`,
        'src/Other.ts': `export const Plain = { args: {} }\n`
      },
      { [rule]: 'error' }
    ),
    rule
  )
  expect(diagnostics.map((item) => item.filename?.split('/').pop()).toSorted()).toEqual([
    'Enum.stories.ts',
    'Function.stories.ts',
    'Helper.stories.ts',
    'Listed.stories.ts',
    'Plain.stories.ts',
    'ValueSpace.stories.ts'
  ])
})
