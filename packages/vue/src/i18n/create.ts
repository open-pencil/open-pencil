import { createI18n } from '@nanostores/i18n'
import type { ComponentsJSON } from '@nanostores/i18n'

import { directedTranslations } from '#vue/i18n/direction'
import { locale } from '#vue/i18n/locale'
import type { Locale, TranslatedLocale } from '#vue/i18n/locale'

const localeLoaders = {
  ar: () => import('#vue/i18n/locales/ar'),
  de: () => import('#vue/i18n/locales/de'),
  es: () => import('#vue/i18n/locales/es'),
  fr: () => import('#vue/i18n/locales/fr'),
  it: () => import('#vue/i18n/locales/it'),
  ja: () => import('#vue/i18n/locales/ja'),
  ko: () => import('#vue/i18n/locales/ko'),
  pl: () => import('#vue/i18n/locales/pl'),
  'pt-BR': () => import('#vue/i18n/locales/pt-br'),
  ru: () => import('#vue/i18n/locales/ru'),
  tr: () => import('#vue/i18n/locales/tr'),
  'zh-CN': () => import('#vue/i18n/locales/zh-cn')
} satisfies Record<TranslatedLocale, () => Promise<{ default: ComponentsJSON }>>

export const i18n = createI18n<Locale, 'en'>(locale, {
  baseLocale: 'en',
  async get(code) {
    if (code === 'en') return {}
    const mod = await localeLoaders[code]()
    return directedTranslations(code, mod.default)
  }
})
