import { describe, expect, test } from 'bun:test'
import { copyFile, mkdir, symlink, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'

import { fontFaceName, UnsupportedFontFormatError } from '@open-pencil/core/text'
import { FONT_FIXTURES, fontCollection } from '@open-pencil/test-support/fonts/files'
import { temporaryFolder } from '@open-pencil/test-support/temporary-folder'

import {
  FONT_DIRS_ENV,
  listInstalledFaces,
  loadInstalledFont,
  systemFontDirectories,
  type InstalledFileFace
} from '#cli/fonts/system'

/**
 * A font folder with a collection, files that are not fonts, and a linked subfolder, as Linux
 * font packages link theirs, whose own link back to the folder must not loop.
 */
async function fontFolder(): Promise<string> {
  const root = await temporaryFolder('system-fonts')
  const folder = join(root, 'fonts')
  const linked = join(root, 'package')
  await mkdir(folder)
  await mkdir(linked)
  await copyFile(FONT_FIXTURES.interVariable, join(folder, 'InterVariable.ttf'))
  await copyFile(FONT_FIXTURES.cjk, join(linked, 'NotoSansCJK-Test.OTF'))
  await symlink(linked, join(folder, 'nested'), 'dir')
  await symlink(folder, join(linked, 'loop'), 'dir')
  // A link to nothing, and one to itself, which the listing passes over.
  await symlink(join(folder, 'gone'), join(folder, 'dangling'), 'dir')
  await symlink(join(folder, 'self'), join(folder, 'self'), 'dir')
  await writeFile(
    join(folder, 'Pair.ttc'),
    await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
  )
  await writeFile(join(folder, 'Broken.ttf'), new Uint8Array(40))
  await writeFile(join(folder, 'README.txt'), 'not a font')
  return folder
}

describe('systemFontDirectories', () => {
  test('lists the folders OPENPENCIL_FONT_DIRS names in place of the system ones', async () => {
    const env = { [FONT_DIRS_ENV]: ['/a', '', '/b'].join(delimiter) }
    expect(await systemFontDirectories(env, 'linux', () => '/home/me')).toEqual(['/a', '/b'])
    const none = { [FONT_DIRS_ENV]: '' }
    expect(await systemFontDirectories(none, 'darwin', () => '/Users/me')).toEqual([])
  })

  test('lists the XDG font folders on Linux, taking an empty variable as unset', async () => {
    const env = { XDG_DATA_HOME: '/data', XDG_DATA_DIRS: '/usr/share:/opt/share' }
    expect(await systemFontDirectories(env, 'linux', () => '/home/me')).toEqual([
      '/home/me/.fonts',
      '/data/fonts',
      '/usr/share/fonts',
      '/opt/share/fonts'
    ])
    const empty = { XDG_DATA_HOME: '', XDG_DATA_DIRS: '' }
    expect(await systemFontDirectories(empty, 'linux', () => '/home/me')).toEqual([
      '/home/me/.fonts',
      '/home/me/.local/share/fonts',
      '/usr/local/share/fonts',
      '/usr/share/fonts'
    ])
  })

  test('leaves out the user folders without a home folder', async () => {
    expect(await systemFontDirectories({}, 'linux', () => null)).toEqual([
      '/usr/local/share/fonts',
      '/usr/share/fonts'
    ])
  })

  test("lists the system's and the user's font folders on Windows", async () => {
    const env = { WINDIR: 'D:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }
    expect(await systemFontDirectories(env, 'win32', () => 'C:\\Users\\me')).toEqual([
      'D:\\Windows\\Fonts',
      'C:\\Users\\me\\AppData\\Local\\Microsoft\\Windows\\Fonts'
    ])
    expect(await systemFontDirectories({ WINDIR: '' }, 'win32', () => null)).toEqual([
      'C:\\Windows\\Fonts'
    ])
  })
})

describe('listInstalledFaces', () => {
  test('describes each face of the font files in a folder and its linked subfolders', async () => {
    const faces = await listInstalledFaces([await fontFolder()])
    expect(
      faces.map(({ family, style, weight, weightAxis }) => ({ family, style, weight, weightAxis }))
    ).toEqual([
      { family: 'Inter Variable', style: 'Regular', weight: 400, weightAxis: [100, 900] },
      { family: 'Inter', style: 'SemiBold', weight: 600, weightAxis: null },
      { family: 'Noto Naskh Arabic', style: 'Regular', weight: 400, weightAxis: null },
      { family: 'Noto Sans CJK SC', style: 'Regular', weight: 400, weightAxis: null }
    ])
    expect(faces[0]?.instances).toContainEqual({
      name: 'SemiBold',
      postscriptName: 'InterVariable-SemiBold',
      weight: 600
    })
    // Inter's SemiBold names a legacy family of its own, as Windows lists it.
    expect(faces[1]?.listed).toEqual({ family: 'Inter SemiBold', style: 'Regular' })
    expect(faces[0]?.listed).toBeNull()
  })
})

describe('loadInstalledFont', () => {
  test("returns a collection face's data standing alone", async () => {
    const faces = await listInstalledFaces([await fontFolder()])
    const data = await loadInstalledFont(faces, 'Noto Naskh Arabic', 'Regular')
    expect(data && fontFaceName(data)).toEqual({ family: 'Noto Naskh Arabic', style: 'Regular' })
    expect(await loadInstalledFont(faces, 'Hiragino Sans', 'Regular')).toBeNull()
  })

  test('loads a face by the legacy family it is listed under', async () => {
    const faces = await listInstalledFaces([await fontFolder()])
    const data = await loadInstalledFont(faces, 'Inter SemiBold', 'Regular')
    expect(data && fontFaceName(data)).toEqual({ family: 'Inter', style: 'SemiBold' })
  })

  test('reports a family whose installed faces cannot be drawn', async () => {
    const faces: InstalledFileFace[] = [
      {
        family: 'PingFang SC',
        aliases: [],
        style: 'Regular',
        postscriptName: 'PingFangSC-Regular',
        listed: null,
        instances: [],
        weight: 400,
        italic: false,
        normalWidth: true,
        weightAxis: null,
        drawable: false,
        handle: { path: 'PingFang.ttc', face: { index: 0, offset: 0, tables: [] } }
      }
    ]
    await expect(loadInstalledFont(faces, 'PingFang SC', 'Regular')).rejects.toBeInstanceOf(
      UnsupportedFontFormatError
    )
  })
})
