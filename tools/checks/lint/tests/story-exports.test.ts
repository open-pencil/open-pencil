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
        'src/Other.ts': `export const Plain = { args: {} }\n`
      },
      { [rule]: 'error' }
    ),
    rule
  )
  expect(diagnostics.map((item) => item.filename?.split('/').pop()).toSorted()).toEqual([
    'Helper.stories.ts',
    'Plain.stories.ts'
  ])
})
