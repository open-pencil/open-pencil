import { describe, expect, test } from 'bun:test'

import { resolveBrowserLocale } from '#vue/i18n/locale'

describe('browser locale matching', () => {
  test('matches a primary regional locale before secondary languages', () => {
    expect(resolveBrowserLocale(['en-US', 'it-IT', 'it', 'es-ES', 'es', 'en'])).toBe('en')
  })

  test('preserves browser language preference order', () => {
    expect(resolveBrowserLocale(['it-IT', 'en-US'])).toBe('it')
  })

  test('prefers exact supported regional locales', () => {
    expect(resolveBrowserLocale(['zh-CN', 'en-US'])).toBe('zh-CN')
    expect(resolveBrowserLocale(['ZH-cn', 'en-US'])).toBe('zh-CN')
  })

  test('reads a language in the script the locale is written in', () => {
    expect(resolveBrowserLocale(['zh'])).toBe('zh-CN')
    expect(resolveBrowserLocale(['zh-SG'])).toBe('zh-CN')
    expect(resolveBrowserLocale(['zh-Hans-HK'])).toBe('zh-CN')
    expect(resolveBrowserLocale(['zh-TW', 'fr-CA'])).toBe('fr')
    expect(resolveBrowserLocale(['zh-Hant'])).toBe('en')
  })

  test('matches Brazilian and European Portuguese to pt-BR', () => {
    expect(resolveBrowserLocale(['pt-BR', 'en-US'])).toBe('pt-BR')
    expect(resolveBrowserLocale(['pt-PT'])).toBe('pt-BR')
    expect(resolveBrowserLocale(['pt'])).toBe('pt-BR')
    expect(resolveBrowserLocale(['en-US', 'pt-BR'])).toBe('en')
    expect(resolveBrowserLocale(['fr-CA', 'pt-PT'])).toBe('fr')
  })

  test('matches regional Arabic to ar', () => {
    expect(resolveBrowserLocale(['ar-EG', 'en-US'])).toBe('ar')
    expect(resolveBrowserLocale(['ar-SA'])).toBe('ar')
    expect(resolveBrowserLocale(['en-US', 'ar'])).toBe('en')
  })

  test('matches Korean to ko', () => {
    expect(resolveBrowserLocale(['ko-KR', 'en-US'])).toBe('ko')
    expect(resolveBrowserLocale(['ko'])).toBe('ko')
    expect(resolveBrowserLocale(['en-US', 'ko-KR'])).toBe('en')
  })

  test('matches regional Turkish to tr', () => {
    expect(resolveBrowserLocale(['tr-TR', 'en-US'])).toBe('tr')
    expect(resolveBrowserLocale(['tr'])).toBe('tr')
    expect(resolveBrowserLocale(['TR-tr'])).toBe('tr')
    expect(resolveBrowserLocale(['tr-CY', 'fr-CA'])).toBe('tr')
    expect(resolveBrowserLocale(['en-US', 'tr-TR'])).toBe('en')
    expect(resolveBrowserLocale(['az-AZ'])).toBe('en')
  })

  test('falls back to English when no locale matches', () => {
    expect(resolveBrowserLocale(['nl-NL'])).toBe('en')
  })
})
