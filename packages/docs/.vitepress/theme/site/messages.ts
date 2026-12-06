import type { docsLocales } from '#docs/locales/docs.ts'

/** What the site header and footer say, in each docs locale. */
export interface SiteMessages {
  tagline: string
  product: string
  openApp: string
  download: string
  cloud: string
  resources: string
  docs: string
  sdk: string
  legal: string
  terms: string
  privacy: string
  security: string
  reportAbuse: string
  /** `{year}` is replaced. */
  copyright: string
  license: string
  /** The header's theme button, named for what it switches to. */
  lightTheme: string
  darkTheme: string
  /** The header's GitHub button; `{stars}` is replaced. */
  githubStars: string
  /** The sidebar's choice of the keyboard whose shortcuts pages show. */
  shortcuts: string
  automatic: string
  /** The banner above the header that asks for donations, its link, and its close button. */
  supportBanner: string
  supportLink: string
  dismiss: string
  /** The footer's link to the donation page. */
  donate: string
}

const en: SiteMessages = {
  tagline: 'The open-source design editor. Open your Figma files, own your work.',
  product: 'Product',
  openApp: 'Open the app',
  download: 'Download',
  cloud: 'OpenPencil Cloud',
  resources: 'Resources',
  docs: 'Docs',
  sdk: 'SDK',
  legal: 'Legal',
  terms: 'Terms of service',
  privacy: 'Privacy policy',
  security: 'Security',
  reportAbuse: 'Report abuse',
  copyright: '© {year} OpenPencil',
  license: 'Released under the MIT License.',
  lightTheme: 'Switch to light theme',
  darkTheme: 'Switch to dark theme',
  githubStars: 'OpenPencil on GitHub, {stars} stars',
  shortcuts: 'Shortcuts',
  automatic: 'Automatic',
  supportBanner: 'OpenPencil is independent and funded by its users.',
  supportLink: 'Help keep development going',
  dismiss: 'Dismiss',
  donate: 'Donate'
}

const de: SiteMessages = {
  tagline: 'Der Open-Source-Design-Editor. Öffne deine Figma-Dateien, behalte deine Arbeit.',
  product: 'Produkt',
  openApp: 'App öffnen',
  download: 'Herunterladen',
  cloud: 'OpenPencil Cloud',
  resources: 'Ressourcen',
  docs: 'Dokumentation',
  sdk: 'SDK',
  legal: 'Rechtliches',
  terms: 'Nutzungsbedingungen',
  privacy: 'Datenschutzerklärung',
  security: 'Sicherheit',
  reportAbuse: 'Missbrauch melden',
  copyright: '© {year} OpenPencil',
  license: 'Veröffentlicht unter der MIT-Lizenz.',
  lightTheme: 'Zum hellen Design wechseln',
  darkTheme: 'Zum dunklen Design wechseln',
  githubStars: 'OpenPencil auf GitHub, {stars} Sterne',
  shortcuts: 'Tastenkürzel',
  automatic: 'Automatisch',
  supportBanner: 'OpenPencil ist unabhängig und wird von seinen Nutzern finanziert.',
  supportLink: 'Hilf, die Entwicklung am Laufen zu halten',
  dismiss: 'Schließen',
  donate: 'Spenden'
}

const es: SiteMessages = {
  tagline: 'El editor de diseño de código abierto. Abre tus archivos de Figma, tu trabajo es tuyo.',
  product: 'Producto',
  openApp: 'Abrir la app',
  download: 'Descargar',
  cloud: 'OpenPencil Cloud',
  resources: 'Recursos',
  docs: 'Documentación',
  sdk: 'SDK',
  legal: 'Legal',
  terms: 'Términos del servicio',
  privacy: 'Política de privacidad',
  security: 'Seguridad',
  reportAbuse: 'Denunciar abusos',
  copyright: '© {year} OpenPencil',
  license: 'Publicado bajo la licencia MIT.',
  lightTheme: 'Cambiar al tema claro',
  darkTheme: 'Cambiar al tema oscuro',
  githubStars: 'OpenPencil en GitHub, {stars} estrellas',
  shortcuts: 'Atajos',
  automatic: 'Automático',
  supportBanner: 'OpenPencil es independiente y lo financian sus usuarios.',
  supportLink: 'Ayuda a mantener el desarrollo',
  dismiss: 'Cerrar',
  donate: 'Donar'
}

const fr: SiteMessages = {
  tagline: 'L’éditeur de design open source. Ouvrez vos fichiers Figma, gardez votre travail.',
  product: 'Produit',
  openApp: 'Ouvrir l’app',
  download: 'Télécharger',
  cloud: 'OpenPencil Cloud',
  resources: 'Ressources',
  docs: 'Documentation',
  sdk: 'SDK',
  legal: 'Mentions légales',
  terms: 'Conditions d’utilisation',
  privacy: 'Politique de confidentialité',
  security: 'Sécurité',
  reportAbuse: 'Signaler un abus',
  copyright: '© {year} OpenPencil',
  license: 'Publié sous licence MIT.',
  lightTheme: 'Passer au thème clair',
  darkTheme: 'Passer au thème sombre',
  githubStars: 'OpenPencil sur GitHub, {stars} étoiles',
  shortcuts: 'Raccourcis',
  automatic: 'Automatique',
  supportBanner: 'OpenPencil est indépendant et financé par ses utilisateurs.',
  supportLink: 'Aidez à poursuivre le développement',
  dismiss: 'Fermer',
  donate: 'Faire un don'
}

const it: SiteMessages = {
  tagline: 'L’editor di design open source. Apri i tuoi file Figma, il tuo lavoro resta tuo.',
  product: 'Prodotto',
  openApp: 'Apri l’app',
  download: 'Scarica',
  cloud: 'OpenPencil Cloud',
  resources: 'Risorse',
  docs: 'Documentazione',
  sdk: 'SDK',
  legal: 'Note legali',
  terms: 'Termini di servizio',
  privacy: 'Informativa sulla privacy',
  security: 'Sicurezza',
  reportAbuse: 'Segnala un abuso',
  copyright: '© {year} OpenPencil',
  license: 'Rilasciato con licenza MIT.',
  lightTheme: 'Passa al tema chiaro',
  darkTheme: 'Passa al tema scuro',
  githubStars: 'OpenPencil su GitHub, {stars} stelle',
  shortcuts: 'Scorciatoie',
  automatic: 'Automatico',
  supportBanner: 'OpenPencil è indipendente e finanziato dai suoi utenti.',
  supportLink: 'Aiuta a portare avanti lo sviluppo',
  dismiss: 'Chiudi',
  donate: 'Dona'
}

const pl: SiteMessages = {
  tagline: 'Edytor projektów open source. Otwieraj pliki Figmy, Twoja praca należy do Ciebie.',
  product: 'Produkt',
  openApp: 'Otwórz aplikację',
  download: 'Pobierz',
  cloud: 'OpenPencil Cloud',
  resources: 'Zasoby',
  docs: 'Dokumentacja',
  sdk: 'SDK',
  legal: 'Informacje prawne',
  terms: 'Warunki korzystania',
  privacy: 'Polityka prywatności',
  security: 'Bezpieczeństwo',
  reportAbuse: 'Zgłoś nadużycie',
  copyright: '© {year} OpenPencil',
  license: 'Udostępniono na licencji MIT.',
  lightTheme: 'Przełącz na jasny motyw',
  darkTheme: 'Przełącz na ciemny motyw',
  githubStars: 'OpenPencil na GitHubie, gwiazdki: {stars}',
  shortcuts: 'Skróty',
  automatic: 'Automatycznie',
  supportBanner: 'OpenPencil jest niezależny i finansowany przez użytkowników.',
  supportLink: 'Pomóż w dalszym rozwoju',
  dismiss: 'Zamknij',
  donate: 'Wesprzyj'
}

const ru: SiteMessages = {
  tagline: 'Редактор дизайна с открытым кодом. Открывайте файлы Figma, ваша работа остаётся вашей.',
  product: 'Продукт',
  openApp: 'Открыть приложение',
  download: 'Скачать',
  cloud: 'OpenPencil Cloud',
  resources: 'Ресурсы',
  docs: 'Документация',
  sdk: 'SDK',
  legal: 'Правовая информация',
  terms: 'Условия использования',
  privacy: 'Политика конфиденциальности',
  security: 'Безопасность',
  reportAbuse: 'Сообщить о нарушении',
  copyright: '© {year} OpenPencil',
  license: 'Распространяется по лицензии MIT.',
  lightTheme: 'Включить светлую тему',
  darkTheme: 'Включить тёмную тему',
  githubStars: 'OpenPencil на GitHub, звёзд: {stars}',
  shortcuts: 'Сочетания клавиш',
  automatic: 'Автоматически',
  supportBanner: 'OpenPencil независим и существует на средства пользователей.',
  supportLink: 'Помогите продолжить разработку',
  dismiss: 'Закрыть',
  donate: 'Поддержать'
}

/** Keyed by the docs locale index, as `useData().localeIndex` gives it; `root` is English. */
export const SITE_MESSAGES: Record<keyof typeof docsLocales, SiteMessages> = {
  root: en,
  de,
  es,
  fr,
  it,
  pl,
  ru
}
