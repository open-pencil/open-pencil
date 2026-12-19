import { describe, expect, test } from 'bun:test'

import {
  acceptsEditorOrigin,
  DEFAULT_EDITOR_ORIGINS,
  PROJECT_HOST_PATH,
  projectHostURL,
  reloadsHostPage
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

describe('which full reloads replace a project host page', () => {
  const page = PROJECT_HOST_PATH
  const based = `/app${PROJECT_HOST_PATH}`

  test('one that names no HTML page, as for a dependency bundled anew, replaces every page', () => {
    expect(reloadsHostPage({ type: 'full-reload' }, page, '/')).toBe(true)
    expect(reloadsHostPage({ type: 'full-reload', path: '*' }, based, '/app/')).toBe(true)
    expect(reloadsHostPage(undefined, page, '/')).toBe(true)
  })

  test('a change to another HTML page leaves the host page as it is', () => {
    expect(reloadsHostPage({ type: 'full-reload', path: '/about.html' }, page, '/')).toBe(false)
    expect(reloadsHostPage({ type: 'full-reload', path: '/about.html' }, based, '/app/')).toBe(
      false
    )
  })

  test('a change to the index page replaces every page, as Vite reloads them all', () => {
    expect(reloadsHostPage({ type: 'full-reload', path: '/index.html' }, page, '/')).toBe(true)
  })
})
