import { repoPath } from '@open-pencil/test-support/paths'

export function testPath(...segments: string[]): string {
  return repoPath('tests', ...segments)
}
