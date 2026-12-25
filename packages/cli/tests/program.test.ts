import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'

import * as v from 'valibot'

import { repoPath } from '@open-pencil/test-support/paths'

import { programCandidates } from '../bin/program.js'

const programSchema = v.looseObject({
  name: v.string(),
  os: v.array(v.string()),
  cpu: v.array(v.string())
})
const cliSchema = v.looseObject({ optionalDependencies: v.record(v.string(), v.string()) })

function readManifest<T extends v.GenericSchema>(directory: string, schema: T): v.InferOutput<T> {
  const text = readFileSync(repoPath(directory, 'package.json'), 'utf8')
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), text)
}

const programs = readdirSync(repoPath('packages/cli-programs'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => readManifest(`packages/cli-programs/${entry.name}`, programSchema))

test('the CLI depends on every platform package that holds a program', () => {
  const { optionalDependencies } = readManifest('packages/cli', cliSchema)
  expect(Object.keys(optionalDependencies).sort()).toEqual(programs.map(({ name }) => name).sort())
})

test("the launcher looks for each platform package's program on the system it installs on", () => {
  for (const { name, os, cpu } of programs) {
    expect({ name, candidates: programCandidates(os[0], cpu[0]) }).toEqual({
      name,
      candidates: expect.arrayContaining([name.replace('@open-pencil/cli-', '')])
    })
  }
})
