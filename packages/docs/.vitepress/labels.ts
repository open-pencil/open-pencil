export interface SidebarLabels {
  getStarted: string
  draw: string
  designSystem: string
  designWithAI: string
  checkAndShare: string
  about: string
  canvasNav: string
  selection: string
  shapes: string
  text: string
  specs: string
  motion: string
  pen: string
  vectorEditing: string
  icons: string
  photos: string
  layers: string
  exporting: string
  slides: string
  autoLayout: string
  components: string
  behaviours: string
  variables: string
  checkingDesigns: string
  statuses: string
  files: string
  componentLibraries: string
  cloudStorage: string
  gettingStarted: string
  responsiveCard: string
  comingFromFigma: string
  comingFromPenDev: string
  features: string
  architecture: string
  techStack: string
  comparison: string
  privacy: string
  figmaMatrix: string
  codingAgents: string
  modelsAndProviders: string
  keyboardShortcuts: string
}

export interface ProgrammableLabels {
  overview: string
  cli: string
  inspecting: string
  exporting: string
  analyzing: string
  comparing: string
  appControl: string
  scripting: string
  jsxRenderer: string
  mcpServer: string
  aiChat: string
  collaboration: string
  /** Heads the CLI's command list. */
  commandReference: string
  aiAgents: string
  libraries: string
  /** Heads the collapsed list of how parts of the editor work inside. */
  internals: string
  urlScheme: string
}

/** The theme's own words around a page: its outline, footer, and menus. */
export interface PageLabels {
  outline: string
  previous: string
  next: string
  editPage: string
  lastUpdated: string
  returnToTop: string
  menu: string
  language: string
  theme: string
}

export interface NavLabels {
  docs: string
  developers: string
  download: string
  /** Heads the reference pages in each section's sidebar. */
  reference: string
  /** Heads the contributor pages in the Developers sidebar. */
  development: string
  cloud: string
}

export const EN_PROG: ProgrammableLabels = {
  overview: 'Overview',
  cli: 'CLI',
  inspecting: 'Inspecting Files',
  exporting: 'Exporting',
  analyzing: 'Analyzing Designs',
  comparing: 'Comparing Designs',
  appControl: 'Controlling the App',
  scripting: 'Scripting',
  jsxRenderer: 'JSX Renderer',
  mcpServer: 'MCP Server',
  aiChat: 'AI Chat',
  collaboration: 'Collaboration',
  commandReference: 'Command Reference',
  aiAgents: 'AI Agents',
  libraries: 'Libraries',
  internals: 'Internals',
  urlScheme: 'URL Scheme'
}
export const DE_PROG: ProgrammableLabels = {
  overview: 'Überblick',
  cli: 'CLI',
  inspecting: 'Dateien inspizieren',
  exporting: 'Exportieren',
  analyzing: 'Designs analysieren',
  comparing: 'Designs vergleichen',
  appControl: 'App steuern',
  scripting: 'Skripte',
  jsxRenderer: 'JSX-Renderer',
  mcpServer: 'MCP-Server',
  aiChat: 'KI-Chat',
  collaboration: 'Zusammenarbeit',
  commandReference: 'Befehlsreferenz',
  aiAgents: 'KI-Agenten',
  libraries: 'Bibliotheken',
  internals: 'Interna',
  urlScheme: 'URL-Schema'
}
export const IT_PROG: ProgrammableLabels = {
  overview: 'Panoramica',
  cli: 'CLI',
  inspecting: 'Ispezione file',
  exporting: 'Esportazione',
  analyzing: 'Analisi design',
  comparing: 'Confronto dei design',
  appControl: 'Controllare l’app',
  scripting: 'Scripting',
  jsxRenderer: 'Renderer JSX',
  mcpServer: 'Server MCP',
  aiChat: 'Chat IA',
  collaboration: 'Collaborazione',
  commandReference: 'Riferimento comandi',
  aiAgents: 'Agenti IA',
  libraries: 'Librerie',
  internals: 'Dettagli interni',
  urlScheme: 'Schema URL'
}
export const FR_PROG: ProgrammableLabels = {
  overview: 'Vue d’ensemble',
  cli: 'CLI',
  inspecting: 'Inspecter les fichiers',
  exporting: 'Exporter',
  analyzing: 'Analyser les designs',
  comparing: 'Comparer des designs',
  appControl: 'Piloter l’application',
  scripting: 'Scripts',
  jsxRenderer: 'Moteur JSX',
  mcpServer: 'Serveur MCP',
  aiChat: 'Chat IA',
  collaboration: 'Collaboration',
  commandReference: 'Référence des commandes',
  aiAgents: 'Agents IA',
  libraries: 'Bibliothèques',
  internals: 'Fonctionnement interne',
  urlScheme: 'Schéma d’URL'
}
export const ES_PROG: ProgrammableLabels = {
  overview: 'Resumen',
  cli: 'CLI',
  inspecting: 'Inspeccionar archivos',
  exporting: 'Exportar',
  analyzing: 'Analizar diseños',
  comparing: 'Comparar diseños',
  appControl: 'Controlar la app',
  scripting: 'Scripts',
  jsxRenderer: 'Renderizador JSX',
  mcpServer: 'Servidor MCP',
  aiChat: 'Chat IA',
  collaboration: 'Colaboración',
  commandReference: 'Referencia de comandos',
  aiAgents: 'Agentes de IA',
  libraries: 'Bibliotecas',
  internals: 'Funcionamiento interno',
  urlScheme: 'Esquema de URL'
}
export const PL_PROG: ProgrammableLabels = {
  overview: 'Przegląd',
  cli: 'CLI',
  inspecting: 'Inspekcja plików',
  exporting: 'Eksportowanie',
  analyzing: 'Analiza projektów',
  comparing: 'Porównywanie projektów',
  appControl: 'Sterowanie aplikacją',
  scripting: 'Skrypty',
  jsxRenderer: 'Renderer JSX',
  mcpServer: 'Serwer MCP',
  aiChat: 'Czat AI',
  collaboration: 'Współpraca',
  commandReference: 'Opis poleceń',
  aiAgents: 'Agenci AI',
  libraries: 'Biblioteki',
  internals: 'Szczegóły wewnętrzne',
  urlScheme: 'Schemat URL'
}
export const RU_PROG: ProgrammableLabels = {
  overview: 'Обзор',
  cli: 'CLI',
  inspecting: 'Инспекция файлов',
  exporting: 'Экспорт',
  analyzing: 'Анализ дизайна',
  comparing: 'Сравнение дизайнов',
  appControl: 'Управление приложением',
  scripting: 'Скрипты',
  jsxRenderer: 'JSX-рендерер',
  mcpServer: 'MCP-сервер',
  aiChat: 'ИИ-чат',
  collaboration: 'Совместная работа',
  commandReference: 'Справочник команд',
  aiAgents: 'ИИ-агенты',
  libraries: 'Библиотеки',
  internals: 'Внутреннее устройство',
  urlScheme: 'Схема URL'
}

export const EN: SidebarLabels = {
  getStarted: 'Get Started',
  draw: 'Draw',
  designSystem: 'Build a Design System',
  designWithAI: 'Design with AI',
  checkAndShare: 'Check and Share',
  about: 'About OpenPencil',
  canvasNav: 'Canvas Navigation',
  selection: 'Selection & Manipulation',
  shapes: 'Drawing Shapes',
  text: 'Text Editing',
  specs: 'Specs',
  motion: 'Motion',
  pen: 'Pen Tool',
  vectorEditing: 'Vector Editing',
  layers: 'Layers & Pages',
  exporting: 'Exporting',
  autoLayout: 'Auto Layout',
  components: 'Components',
  behaviours: 'Behaviours',
  variables: 'Variables',
  checkingDesigns: 'Checking Designs',
  statuses: 'Statuses',
  files: 'Opening and Saving',
  componentLibraries: 'Component Libraries',
  cloudStorage: 'Bucket Storage',
  icons: 'Icons',
  photos: 'Photos',
  slides: 'Slides',
  gettingStarted: 'Getting Started',
  responsiveCard: 'Build a Responsive Card',
  comingFromFigma: 'Coming from Figma',
  comingFromPenDev: 'Coming from pen.dev',
  features: 'Features',
  architecture: 'Architecture',
  techStack: 'Tech Stack',
  comparison: 'Comparison',
  privacy: 'Privacy',
  figmaMatrix: 'Figma Feature Matrix',
  codingAgents: 'Coding Agents',
  modelsAndProviders: 'Models and Providers',
  keyboardShortcuts: 'Keyboard Shortcuts'
}
export const DE: SidebarLabels = {
  getStarted: 'Loslegen',
  draw: 'Zeichnen',
  designSystem: 'Designsystem aufbauen',
  designWithAI: 'Mit KI gestalten',
  checkAndShare: 'Prüfen und teilen',
  about: 'Über OpenPencil',
  canvasNav: 'Canvas-Navigation',
  selection: 'Auswahl & Bearbeitung',
  shapes: 'Formen zeichnen',
  text: 'Textbearbeitung',
  specs: 'Specs',
  motion: 'Motion',
  pen: 'Stiftwerkzeug',
  vectorEditing: 'Vektorbearbeitung',
  layers: 'Ebenen & Seiten',
  exporting: 'Exportieren',
  autoLayout: 'Auto-Layout',
  components: 'Komponenten',
  behaviours: 'Verhalten',
  variables: 'Variablen',
  checkingDesigns: 'Designs prüfen',
  statuses: 'Status',
  files: 'Öffnen und speichern',
  componentLibraries: 'Komponentenbibliotheken',
  cloudStorage: 'Bucket-Speicher',
  icons: 'Symbole',
  photos: 'Fotos',
  slides: 'Folien',
  gettingStarted: 'Erste Schritte',
  responsiveCard: 'Eine responsive Karte bauen',
  comingFromFigma: 'Umstieg von Figma',
  comingFromPenDev: 'Umstieg von pen.dev',
  features: 'Funktionen',
  architecture: 'Architektur',
  techStack: 'Tech-Stack',
  comparison: 'Vergleich',
  privacy: 'Datenschutz',
  figmaMatrix: 'Figma-Funktionsmatrix',
  codingAgents: 'Coding-Agents',
  modelsAndProviders: 'Modelle und Anbieter',
  keyboardShortcuts: 'Tastenkürzel'
}
export const IT: SidebarLabels = {
  getStarted: 'Primi passi',
  draw: 'Disegnare',
  designSystem: 'Creare un design system',
  designWithAI: 'Progettare con l’IA',
  checkAndShare: 'Verificare e condividere',
  about: 'Informazioni su OpenPencil',
  canvasNav: 'Navigazione canvas',
  selection: 'Selezione e manipolazione',
  shapes: 'Disegno forme',
  text: 'Modifica testo',
  specs: 'Specifiche',
  motion: 'Movimento',
  pen: 'Strumento penna',
  vectorEditing: 'Modifica vettoriale',
  layers: 'Livelli e pagine',
  exporting: 'Esportazione',
  autoLayout: 'Auto-layout',
  components: 'Componenti',
  behaviours: 'Comportamenti',
  variables: 'Variabili',
  checkingDesigns: 'Verificare i design',
  statuses: 'Stati',
  files: 'Aprire e salvare',
  componentLibraries: 'Librerie di componenti',
  cloudStorage: 'Archiviazione su bucket',
  icons: 'Icone',
  photos: 'Foto',
  slides: 'Diapositive',
  gettingStarted: 'Per iniziare',
  responsiveCard: 'Creare una scheda adattiva',
  comingFromFigma: 'Arrivare da Figma',
  comingFromPenDev: 'Arrivare da pen.dev',
  features: 'Funzionalità',
  architecture: 'Architettura',
  techStack: 'Stack tecnologico',
  comparison: 'Confronto',
  privacy: 'Privacy',
  figmaMatrix: 'Matrice funzionalità Figma',
  codingAgents: 'Agenti di programmazione',
  modelsAndProviders: 'Modelli e provider',
  keyboardShortcuts: 'Scorciatoie da tastiera'
}
export const FR: SidebarLabels = {
  getStarted: 'Bien démarrer',
  draw: 'Dessiner',
  designSystem: 'Créer un design system',
  designWithAI: 'Concevoir avec l’IA',
  checkAndShare: 'Vérifier et partager',
  about: 'À propos d’OpenPencil',
  canvasNav: 'Navigation sur le canevas',
  selection: 'Sélection et manipulation',
  shapes: 'Dessiner des formes',
  text: 'Édition de texte',
  specs: 'Spécifications',
  motion: 'Animation',
  pen: 'Outil plume',
  vectorEditing: 'Édition vectorielle',
  layers: 'Calques et pages',
  exporting: 'Exportation',
  autoLayout: 'Mise en page auto',
  components: 'Composants',
  behaviours: 'Comportements',
  variables: 'Variables',
  checkingDesigns: 'Vérifier les designs',
  statuses: 'Statuts',
  files: 'Ouvrir et enregistrer',
  componentLibraries: 'Bibliothèques de composants',
  cloudStorage: 'Stockage sur bucket',
  icons: 'Icônes',
  photos: 'Photos',
  slides: 'Diapositives',
  gettingStarted: 'Premiers pas',
  responsiveCard: 'Créer une carte adaptative',
  comingFromFigma: 'Venir de Figma',
  comingFromPenDev: 'Venir de pen.dev',
  features: 'Fonctionnalités',
  architecture: 'Architecture',
  techStack: 'Stack technique',
  comparison: 'Comparaison',
  privacy: 'Confidentialité',
  figmaMatrix: 'Matrice des fonctionnalités Figma',
  codingAgents: 'Agents de code',
  modelsAndProviders: 'Modèles et fournisseurs',
  keyboardShortcuts: 'Raccourcis clavier'
}
export const ES: SidebarLabels = {
  getStarted: 'Primeros pasos',
  draw: 'Dibujar',
  designSystem: 'Crear un sistema de diseño',
  designWithAI: 'Diseñar con IA',
  checkAndShare: 'Revisar y compartir',
  about: 'Acerca de OpenPencil',
  canvasNav: 'Navegación del lienzo',
  selection: 'Selección y manipulación',
  shapes: 'Dibujar formas',
  text: 'Edición de texto',
  specs: 'Especificaciones',
  motion: 'Movimiento',
  pen: 'Herramienta pluma',
  vectorEditing: 'Edición vectorial',
  layers: 'Capas y páginas',
  exporting: 'Exportar',
  autoLayout: 'Auto-layout',
  components: 'Componentes',
  behaviours: 'Comportamientos',
  variables: 'Variables',
  checkingDesigns: 'Revisar diseños',
  statuses: 'Estados',
  files: 'Abrir y guardar',
  componentLibraries: 'Bibliotecas de componentes',
  cloudStorage: 'Almacenamiento en bucket',
  icons: 'Iconos',
  photos: 'Fotos',
  slides: 'Diapositivas',
  gettingStarted: 'Primeros pasos',
  responsiveCard: 'Crear una tarjeta adaptable',
  comingFromFigma: 'Si vienes de Figma',
  comingFromPenDev: 'Si vienes de pen.dev',
  features: 'Características',
  architecture: 'Arquitectura',
  techStack: 'Stack tecnológico',
  comparison: 'Comparación',
  privacy: 'Privacidad',
  figmaMatrix: 'Matriz de funcionalidades Figma',
  codingAgents: 'Agentes de programación',
  modelsAndProviders: 'Modelos y proveedores',
  keyboardShortcuts: 'Atajos de teclado'
}
export const PL: SidebarLabels = {
  getStarted: 'Pierwsze kroki',
  draw: 'Rysowanie',
  designSystem: 'Budowanie systemu projektowego',
  designWithAI: 'Projektowanie z AI',
  checkAndShare: 'Sprawdzanie i udostępnianie',
  about: 'O OpenPencil',
  canvasNav: 'Nawigacja po płótnie',
  selection: 'Zaznaczanie i edycja',
  shapes: 'Rysowanie kształtów',
  text: 'Edycja tekstu',
  specs: 'Specyfikacje',
  motion: 'Ruch',
  pen: 'Narzędzie pióro',
  vectorEditing: 'Edycja wektorów',
  layers: 'Warstwy i strony',
  exporting: 'Eksportowanie',
  autoLayout: 'Auto-layout',
  components: 'Komponenty',
  behaviours: 'Zachowania',
  variables: 'Zmienne',
  checkingDesigns: 'Sprawdzanie projektów',
  statuses: 'Statusy',
  files: 'Otwieranie i zapisywanie',
  componentLibraries: 'Biblioteki komponentów',
  cloudStorage: 'Przechowywanie w buckecie',
  icons: 'Ikony',
  photos: 'Zdjęcia',
  slides: 'Slajdy',
  gettingStarted: 'Rozpoczęcie pracy',
  responsiveCard: 'Tworzenie responsywnej karty',
  comingFromFigma: 'Przejście z Figmy',
  comingFromPenDev: 'Przejście z pen.dev',
  features: 'Funkcje',
  architecture: 'Architektura',
  techStack: 'Stack technologiczny',
  comparison: 'Porównanie',
  privacy: 'Prywatność',
  figmaMatrix: 'Matryca funkcji Figma',
  codingAgents: 'Agenci programistyczni',
  modelsAndProviders: 'Modele i dostawcy',
  keyboardShortcuts: 'Skróty klawiszowe'
}
export const RU: SidebarLabels = {
  getStarted: 'Начало работы',
  draw: 'Рисование',
  designSystem: 'Дизайн-система',
  designWithAI: 'Дизайн с ИИ',
  checkAndShare: 'Проверка и публикация',
  about: 'Об OpenPencil',
  canvasNav: 'Навигация по холсту',
  selection: 'Выделение и редактирование',
  shapes: 'Рисование фигур',
  text: 'Редактирование текста',
  specs: 'Спецификации',
  motion: 'Анимация',
  pen: 'Инструмент «Перо»',
  vectorEditing: 'Редактирование векторов',
  layers: 'Слои и страницы',
  exporting: 'Экспорт',
  autoLayout: 'Авто-раскладка',
  components: 'Компоненты',
  behaviours: 'Поведение',
  variables: 'Переменные',
  checkingDesigns: 'Проверка дизайна',
  statuses: 'Статусы',
  files: 'Открытие и сохранение',
  componentLibraries: 'Библиотеки компонентов',
  cloudStorage: 'Хранение в бакете',
  icons: 'Иконки',
  photos: 'Фото',
  slides: 'Слайды',
  gettingStarted: 'Начало работы',
  responsiveCard: 'Адаптивная карточка',
  comingFromFigma: 'Переход с Figma',
  comingFromPenDev: 'Переход с pen.dev',
  features: 'Возможности',
  architecture: 'Архитектура',
  techStack: 'Технологии',
  comparison: 'Сравнение',
  privacy: 'Конфиденциальность',
  figmaMatrix: 'Матрица функций Figma',
  codingAgents: 'Агенты для программирования',
  modelsAndProviders: 'Модели и провайдеры',
  keyboardShortcuts: 'Горячие клавиши'
}

export const DE_PAGE: PageLabels = {
  outline: 'Auf dieser Seite',
  previous: 'Vorherige Seite',
  next: 'Nächste Seite',
  editPage: 'Diese Seite bearbeiten',
  lastUpdated: 'Zuletzt aktualisiert',
  returnToTop: 'Nach oben',
  menu: 'Menü',
  language: 'Sprache',
  theme: 'Design wechseln'
}

export const IT_PAGE: PageLabels = {
  outline: 'In questa pagina',
  previous: 'Pagina precedente',
  next: 'Pagina successiva',
  editPage: 'Modifica questa pagina',
  lastUpdated: 'Ultimo aggiornamento',
  returnToTop: 'Torna su',
  menu: 'Menu',
  language: 'Lingua',
  theme: 'Cambia tema'
}

export const FR_PAGE: PageLabels = {
  outline: 'Sur cette page',
  previous: 'Page précédente',
  next: 'Page suivante',
  editPage: 'Modifier cette page',
  lastUpdated: 'Dernière mise à jour',
  returnToTop: 'Retour en haut',
  menu: 'Menu',
  language: 'Langue',
  theme: 'Changer de thème'
}

export const ES_PAGE: PageLabels = {
  outline: 'En esta página',
  previous: 'Página anterior',
  next: 'Página siguiente',
  editPage: 'Editar esta página',
  lastUpdated: 'Última actualización',
  returnToTop: 'Volver arriba',
  menu: 'Menú',
  language: 'Idioma',
  theme: 'Cambiar tema'
}

export const PL_PAGE: PageLabels = {
  outline: 'Na tej stronie',
  previous: 'Poprzednia strona',
  next: 'Następna strona',
  editPage: 'Edytuj tę stronę',
  lastUpdated: 'Ostatnia aktualizacja',
  returnToTop: 'Do góry',
  menu: 'Menu',
  language: 'Język',
  theme: 'Zmień motyw'
}

export const RU_PAGE: PageLabels = {
  outline: 'На этой странице',
  previous: 'Предыдущая страница',
  next: 'Следующая страница',
  editPage: 'Редактировать страницу',
  lastUpdated: 'Обновлено',
  returnToTop: 'Наверх',
  menu: 'Меню',
  language: 'Язык',
  theme: 'Сменить тему'
}
