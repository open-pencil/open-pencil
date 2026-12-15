import { describe, expect, test } from 'bun:test'

import {
  acceptsEditorOrigin,
  DEFAULT_EDITOR_ORIGINS,
  projectHostURL
} from '#code-components/project'

describe('the editors a project host answers', () => {
  test('the hosted and desktop apps, and any it is told of', () => {
    for (const origin of DEFAULT_EDITOR_ORIGINS) {
      expect(acceptsEditorOrigin(origin, DEFAULT_EDITOR_ORIGINS)).toBe(true)
    }
    expect(acceptsEditorOrigin('https://design.example.com', ['https://design.example.com'])).toBe(
      true
    )
  })

  test('any page this computer serves to itself', () => {
    for (const origin of [
      'http://localhost:1420',
      'https://open-pencil.localhost',
      'https://branch.open-pencil.localhost:1355',
      'http://127.0.0.1:5173',
      'http://[::1]:8080'
    ]) {
      expect(acceptsEditorOrigin(origin, [])).toBe(true)
    }
  })

  test('no page from elsewhere, whatever it calls itself', () => {
    for (const origin of [
      'https://evil.example',
      'https://localhost.evil.example',
      'https://evillocalhost',
      'null',
      'file://',
      'ftp://localhost'
    ]) {
      expect(acceptsEditorOrigin(origin, DEFAULT_EDITOR_ORIGINS)).toBe(false)
    }
  })
})

test('a project host page is under its dev server address', () => {
  expect(projectHostURL('http://localhost:5173')).toBe(
    'http://localhost:5173/__open-pencil/code-components'
  )
  expect(projectHostURL('http://localhost:5173/')).toBe(
    'http://localhost:5173/__open-pencil/code-components'
  )
})
