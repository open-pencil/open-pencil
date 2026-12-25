import type { LandingMessages } from './types'

export const es: LandingMessages = {
  hero: {
    title: 'Diseña sin ataduras.',
    lede: 'Un editor de diseño de código abierto que abre tus archivos de Figma, funciona en tu equipo y permite que tú o tu agente de IA controléis cada capa.',
    open: 'Hacer el recorrido',
    download: 'Descargar',
    github: 'GitHub',
    productHunt: '#4 Producto del día en Product Hunt'
  },
  connect: {
    title: 'Diseña desde Claude, ChatGPT o tu agente de programación',
    detail: 'Añade esta dirección como conector y pide un diseño. Gratis y sin cuenta.',
    guide: 'Guía de configuración'
  },
  loading: 'Cargando el editor',
  features: {
    figma: {
      title: 'Abre lo que ya tienes',
      detail:
        'OpenPencil lee archivos .fig directamente: páginas, componentes, instancias, variables y auto layout llegan como capas editables, y puedes volver a guardar en .fig. Los archivos de Sketch también se abren, con sus símbolos y estilos compartidos. Pega SVG o abre HTML y CSS, y también se convierten en capas, dispuestas como las dispone un navegador.',
      hint: 'Este es el propio tour de la app, un archivo .fig real. Abre un capítulo en las capas y explora.'
    },
    design: {
      title: 'Diseña con herramientas de verdad',
      detail:
        'Auto layout, restricciones, rellenos, trazos, efectos y tipografía, con los controles donde los esperas. Los componentes tienen slots: una instancia conserva el diseño y aporta su propio contenido. Todo se puede deshacer y nada espera a un servidor.',
      hint: 'Pasa el puntero por la portada seleccionada y arrastra una esquina para redondearla. Los otros reproductores traen su propia portada por el slot Artwork.'
    },
    board: {
      title: 'Planifica en pizarras',
      detail:
        'Las pizarras traen las notas adhesivas, formas, conectores y secciones de FigJam, y abren y guardan los archivos .jam que lee Figma. Pega un diagrama de flujo de Mermaid o abre un diagrama de draw.io y se convierte en formas que puedes mover; los agentes dibujan pizarras con las mismas herramientas.',
      hint: 'Arrastra una nota o una forma: sus conectores la siguen. Elige una herramienta de la barra para añadir las tuyas.'
    },
    interactive: {
      title: 'Componentes que funcionan',
      detail:
        'Dale a un componente un comportamiento, como un interruptor, un deslizador, pestañas, un campo de texto, un selector, un popover o un diálogo, y la vista previa lo ejecuta como un control real de Reka UI. Las variantes pasan a ser sus estados, y los mismos componentes se exportan a Storybook con controles en los que se puede hacer clic.',
      hint: 'Este lienzo está en vista previa: pulsa play, arrastra la barra de progreso, activa el modo aleatorio. Sal de la vista previa para editar.'
    },
    tokens: {
      title: 'Las variables son tokens de diseño',
      detail:
        'Colores, espaciados, tipografía, curvas de aceleración y duraciones viven en colecciones con modos y se editan como tokens. El código exportado escribe los valores vinculados como propiedades personalizadas de CSS, así que el código usa los mismos nombres que el diseño.',
      hint: 'Cada reproductor lee la colección Theme en su propio modo. Cambia el valor de un token y ambos lo siguen.'
    },
    shaders: {
      title: 'Rellenos que se mueven',
      detail:
        'Un shader es un relleno como cualquier otro: elígelo en el selector de relleno, apila efectos, ajusta sus controles o pega un preset de shaders.com. Añadido como efecto, un shader filtra la capa y todo lo que contiene. Los archivos guardan un fotograma fijo, así que se abren en cualquier parte, y la vista previa lo reproduce.',
      hint: 'Este lienzo está en vista previa, por eso los shaders se mueven. Sal de la vista previa, selecciona un cuadrado y abre su relleno.'
    },
    slides: {
      title: 'Presenta y anima',
      detail:
        'Las presentaciones también son documentos: los archivos de Figma Slides se abren, se editan y se guardan, con notas del orador, transiciones, apariciones y una ventana del presentador. Cualquier marco admite una línea de tiempo de movimiento con keyframes y los presets de Figma, y se exporta como keyframes de CSS o como código de Motion para React y Vue.',
      hint: 'Elige una diapositiva en la tira y mueve o edita lo que quieras en ella.'
    },
    linting: {
      title: 'Linting',
      detail:
        'OpenPencil revisa el diseño mientras trabajas: contraste, texto demasiado pequeño, nombres por defecto, capas ocultas y vacías, grupos sobrantes. Los problemas se marcan en el lienzo, muchos se corrigen con un clic, y las mismas reglas funcionan en la CLI y para los agentes.',
      hint: 'Haz clic en una marca del lienzo o aplica una corrección de la lista.'
    },
    ai: {
      title: 'Diseña con IA, con tus claves',
      detail:
        'Pide lo que necesitas con tus propias palabras y el agente edita el documento con las mismas herramientas que tú, mostrando su trabajo en el lienzo a medida que llega. Conecta cualquier proveedor con tu propia clave o usa el agente de programación que ya utilizas.',
      hint: 'Un turno grabado se reproduce con el bucle real del agente. Mira cómo se construye el lienzo mientras llega.'
    },
    collab: {
      title: 'Trabajad juntos, personas y agentes',
      detail:
        'Comparte un enlace y todos editan el mismo documento, de igual a igual, con cursores en vivo, modo seguir, comentarios fijados a las capas y llamadas de voz. Los agentes de IA se unen igual: todos en la sala los ven construir mientras transmiten.',
      hint: 'Las dos pantallas son tuyas. Arrastra una capa en una y mira cómo se mueve en la otra; después pregunta al agente.'
    },
    code: {
      title: 'Del diseño al código',
      detail:
        'Cada selección es un componente de Vue o React, con las variantes como props y Reka UI o Radix detrás de los interactivos, o HTML, Tailwind y design JSX con las variables escritas como tokens. Los componentes se exportan como historias de Storybook, y el design JSX sigue vinculado al lienzo: edítalo y el lienzo lo sigue.',
      hint: 'Cambia a React, HTML o design JSX, o selecciona otra capa.'
    },
    script: {
      title: 'Automatízalo todo',
      detail:
        'La CLI openpencil trabaja sobre un archivo sin que la aplicación esté abierta, o controla la aplicación que tienes en marcha. Inspecciona un documento, consúltalo con XPath, revísalo con el linter, expórtalo o ejecuta código de plugins de Figma con eval. El servidor MCP da a los agentes el mismo alcance por stdio o HTTP.',
      hint: 'Ejecuta un comando y observa el lienzo.'
    },
    sdk: {
      title: 'Intégralo en tu propio producto',
      detail:
        'OpenPencil es tanto un conjunto de herramientas como una aplicación: un motor independiente del framework, un SDK de Vue sin interfaz y paquetes separados para el grafo de escena y los formatos de archivo. Incrusta un lienzo en tu producto, renderiza y revisa diseños en CI o crea otro editor sobre el mismo motor. Cada lienzo de esta página es ese SDK funcionando dentro de un sitio de documentación.',
      hint: 'El código junto al lienzo es todo lo que hace falta para montar uno.'
    }
  },
  agents: {
    heading: 'Funciona con',
    rest: 'y cualquier cliente MCP'
  },
  commands: {
    cli: '{count} comandos',
    mcp: '{count} herramientas MCP',
    mcpDetail:
      'Crear, dar estilo, maquetar, inspeccionar y exportar. Todas están también disponibles para el agente integrado.'
  },
  ownership: {
    title: 'Tus archivos siguen siendo tuyos',
    items: [
      {
        title: 'Primero en local',
        detail:
          'Los documentos son archivos en tu disco. Sin cuenta, sin servidor y sin necesidad de internet.'
      },
      {
        title: 'Tu almacenamiento',
        detail: 'Sincroniza mediante tu propio bucket compatible con S3 cuando lo necesites.'
      },
      {
        title: 'Formatos abiertos',
        detail:
          'Abre archivos .fig, Sketch y .pen. Exporta a .fig, PDF, PPTX, SVG, HTML y JSX. Siempre puedes irte.'
      },
      {
        title: 'Licencia MIT',
        detail: 'El editor, el motor de renderizado, el códec .fig y la CLI.'
      }
    ]
  },
  roadmap: {
    title: 'Hoja de ruta',
    more: 'Hoja de ruta completa',
    shipped: {
      label: 'Publicado',
      entries: [
        { title: 'OpenPencil Cloud, también autoalojado' },
        { title: 'Pizarras al estilo de FigJam' },
        { title: 'Páginas web desde una URL como capas' },
        { title: 'Agent Skills y subagentes' },
        { title: 'Fórmulas en variables' },
        { title: 'Fuentes variables, Material Symbols y SF Symbols' },
        { title: 'Vidrio, desenfoque progresivo, ruido y textura' },
        { title: 'Ajustes de imagen' },
        { title: 'La herramienta Escalar' },
        { title: 'Un lienzo más rápido, incluso en páginas enormes' },
        { title: 'Comentarios y llamadas de voz en salas compartidas' },
        { title: 'Componentes interactivos y vista previa' },
        { title: 'Linting con correcciones en un clic' },
        { title: 'Presentaciones compatibles con Figma Slides' },
        { title: 'Especificaciones en Markdown sobre el lienzo' },
        { title: 'Líneas de tiempo de movimiento, como en Figma' },
        { title: 'Archivos de Sketch' },
        { title: 'Color Display P3' },
        { title: 'Degradados de malla y efectos de shader' },
        { title: 'Bibliotecas en Cloud y de la comunidad' },
        { title: 'ChatGPT, Claude y Grok conectados a Cloud' },
        { title: 'El editor y los documentos compartidos, incrustados en tu sitio' },
        { title: 'Un minimapa del lienzo' },
        { title: 'Importación y exportación de Lottie' },
        { title: 'Sistemas de diseño en DESIGN.md' },
        { title: 'Modo de planificación para la IA' },
        { title: 'Imágenes e iconos con Cloud o tu plan de ChatGPT' },
        { title: 'Un explorador de componentes' },
        { title: 'Bibliotecas como archivos' },
        { title: 'Tamaños relativos y calc()' },
        { title: 'Inclinación' },
        { title: 'Buscar y reemplazar' }
      ]
    },
    now: {
      label: 'Ahora',
      entries: [
        {
          title: 'Fidelidad con Figma',
          detail:
            'Hacia la compatibilidad total: archivos .fig que se abren, se ven y se guardan como en Figma.'
        },
        {
          title: 'Un renderizador más rápido',
          detail: 'Escrito en Rust, para los archivos más grandes.'
        },
        {
          title: 'Temas y un aspecto más moderno',
          detail: 'Una interfaz renovada, con temas para elegir.'
        },
        {
          title: 'Agentes que trabajan como diseñadores',
          detail:
            'Un espacio para reunir referencias, comparar variantes lado a lado y seguir puliendo.'
        },
        {
          title: 'Webhooks',
          detail:
            'Eventos de espacios, documentos, comentarios y versiones, enviados a tus propios servicios.'
        },
        {
          title: 'Referencias para agentes',
          detail: 'Referencias y más contexto para los agentes, con créditos de Cloud.'
        },
        {
          title: 'Plantillas para presentaciones',
          detail:
            'Plantillas y temas para presentaciones, y presentar en directo en una sala de Cloud.'
        },
        {
          title: 'Importar sitios web',
          detail: 'Páginas desde una URL más fieles al navegador, en varios tamaños de ventana.'
        }
      ]
    },
    next: {
      label: 'Después',
      leads: [],
      entries: [
        {
          title: 'Componentes de React y Vue',
          detail:
            'Importa, previsualiza y edita componentes directamente desde proyectos de React y Vue.'
        },
        {
          title: 'Versiones de diseño y Git',
          detail: 'Diferencias estructuradas entre cambios de diseño, con ramas y fusiones en Git.'
        },
        {
          title: 'Inicio de sesión único',
          detail: 'OIDC y SSO para equipos, con cuentas de servicio.'
        },
        {
          title: 'Proyectos y carpetas',
          detail:
            'Organiza proyectos grandes, bibliotecas de componentes y espacios de Cloud, con plantillas y búsqueda.'
        },
        {
          title: 'Una app complementaria para iOS',
          detail:
            'Abre y presenta documentos, sigue una sala, responde a comentarios y recibe notificaciones.'
        }
      ]
    },
    later: {
      label: 'Más adelante',
      entries: [
        {
          title: 'El editor en móviles y tabletas',
          detail: 'El propio editor en Android y iPadOS, y la app complementaria para Android.'
        },
        {
          title: 'Sistemas de diseño gobernados',
          detail: 'Proponer, revisar, publicar y migrar.'
        },
        {
          title: 'Prototipado avanzado',
          detail: 'Flujos entre pantallas, estado y lógica, hasta que el prototipo sea tu app.'
        },
        {
          title: 'Compatibilidad con Svelte',
          detail: 'Componentes de Svelte, junto a React y Vue.'
        },
        {
          title: 'Animación 3D',
          detail: 'Capas que se mueven y giran en 3D en la línea de tiempo.'
        }
      ]
    }
  },
  cloud: {
    badge: 'Ya disponible',
    title: 'OpenPencil Cloud',
    lede: 'El espacio de diseño de tu equipo, alojado por nosotros. Todos editan los mismos archivos en directo, los comparten con un enlace y diseñan con IA pagada con los créditos del plan, sin nada que instalar ni mantener. Empieza gratis con 300 MB y exporta tus archivos como .fig cuando quieras.',
    signUp: 'Prueba OpenPencil Cloud',
    plans: 'Ver planes',
    community: 'Ver archivos de la comunidad',
    features: [
      {
        title: 'Sincronización en tiempo real',
        detail: 'Cada cambio llega a todo el equipo al instante, en cualquier dispositivo.'
      },
      {
        title: 'Enlaces y comentarios',
        detail: 'Envía un enlace para revisar un diseño y coméntalo directamente en el lienzo.'
      },
      {
        title: 'Historial de versiones',
        detail: 'Versiones con nombre y guardados automáticos para ver, restaurar o copiar.'
      },
      {
        title: 'IA incluida en tu plan',
        detail:
          'Agentes que diseñan contigo, pagados con los créditos de tu plan, sin claves de API.'
      },
      {
        title: 'Autoalójalo',
        detail: 'Ejecuta el mismo servidor en tu propia infraestructura, con licencia Apache 2.0.'
      }
    ]
  },
  faq: {
    title: 'Preguntas',
    items: [
      {
        question: '¿Puede sustituir a Figma?',
        answer:
          'Para diseñar interfaces, sí: marcos, auto layout, componentes, variables, pizarras, presentaciones y movimiento funcionan como en Figma, y los archivos .fig se abren y se guardan en ambos sentidos, así que puedes mudar un proyecto cada vez; los archivos de Sketch también se abren. Los componentes funcionan como controles reales, los overlays se abren y las líneas de tiempo se reproducen en la vista previa; los flujos de prototipo más completos están en la hoja de ruta.',
        more: 'Si vienes de Figma'
      },
      {
        question: '¿Es gratis?',
        answer:
          'La app es gratuita y de código abierto bajo la licencia MIT, sin cuenta y sin periodo de prueba. OpenPencil Cloud es opcional: empieza gratis con 300 MB, y los planes de pago añaden almacenamiento y créditos de IA.',
        more: 'Ver planes'
      },
      {
        question: '¿Necesito una clave de API o créditos de IA?',
        answer:
          'No si ya pagas un agente. Claude Code, Codex, Cursor y otros clientes MCP manejan OpenPencil con la suscripción que ya tienes, y OpenPencil no cobra nada. El chat integrado usa tu propia clave de cualquier proveedor, o créditos de un plan de Cloud.',
        more: 'Modelos y proveedores'
      },
      {
        question:
          '¿Puedo usarlo con Claude o ChatGPT en lugar de sus propias herramientas de diseño?',
        answer:
          'Sí. Añade la dirección de Cloud como conector y el asistente diseña sobre un lienzo real: lo que crea son capas editables que puedes cambiar a mano, guardar como archivo y exportar a .fig, código o PDF.',
        more: 'Conectar un agente'
      },
      {
        question: '¿Adónde van mis archivos?',
        answer:
          'A ningún sitio, salvo que tú lo decidas. Los documentos son archivos en tu disco. Un agente emparejado sin cuenta edita el documento abierto en tu navegador, y el servidor no guarda ningún diseño. Los archivos llegan a Cloud solo cuando los guardas allí, y ese servidor puedes alojarlo tú mismo.',
        more: 'Privacidad'
      },
      {
        question: '¿Con qué agentes funciona?',
        answer:
          'Claude Code, Cursor, Windsurf, Codex, Gemini CLI y cualquier otro cliente MCP, además de ChatGPT, Claude y Grok mediante un conector. Reciben las mismas herramientas que el agente integrado.',
        more: 'Agentes de programación'
      },
      {
        question: '¿Cómo llega un diseño a mi código?',
        answer:
          'Selecciona una capa y cópiala como componente de Vue o React, HTML, Tailwind o design JSX, con las variables escritas como propiedades personalizadas de CSS. Los componentes se exportan como historias de Storybook, y la CLI exporta el mismo código en CI.',
        more: 'Exportar'
      },
      {
        question: '¿Dónde funciona?',
        answer:
          'Como app de escritorio en macOS, Windows y Linux, y en cualquier navegador actual sin instalar nada.',
        more: 'Descargar'
      },
      {
        question: '¿Cómo se compara con Penpot, Paper o pen.dev?',
        answer:
          'Cada uno tiene su propia página, escrita a partir de lo que hacen hoy las herramientas, incluido dónde van por delante.',
        more: 'Comparativas'
      }
    ]
  },
  closing: {
    title: 'Llévate tus diseños contigo.',
    download: 'Descargar OpenPencil',
    docs: 'Leer la documentación',
    cloud: 'Prueba OpenPencil Cloud'
  },
  clipboard: {
    copy: 'Copiar',
    copied: 'Copiado'
  },
  stage: {
    activate: 'Pruébalo en vivo',
    terminal: {
      tree: 'Árbol de capas',
      restyle: 'Cambiar el color de acento',
      addPlayer: 'Añadir un reproductor',
      selection: 'Selección',
      export: 'Exportar a Tailwind'
    },
    ai: {
      recorded: 'Turno grabado',
      play: 'Reproducir',
      replay: 'Repetir',
      request: 'Añade una cola «Up next» junto al reproductor.',
      reasoning:
        'El reproductor está solo en el marco del hero, que coloca a sus hijos en fila, así que una tarjeta añadida ahí queda justo a su lado. Vincularé el fondo, el radio y los colores de texto de la tarjeta a las variables Theme que usa el reproductor, para que cambie con él entre oscuro y claro, y listaré tres pistas, cada una con una portada pequeña, un título y un artista.',
      reply:
        'He añadido una tarjeta **Up next** junto al reproductor con tres pistas. Sus colores y su radio vienen de las variables Theme, así que sigue al reproductor entre oscuro y claro.'
    },
    collab: {
      you: 'Tú',
      yourScreen: 'Tu pantalla',
      theirScreen: 'Pantalla de Sam',
      askAgent: 'Preguntar al agente'
    },
    sdk: {
      install: 'Instalar'
    }
  },
  download: {
    title: 'Descargar OpenPencil',
    lede: 'La app de escritorio para macOS, Windows y Linux. Gratuita y de código abierto, sin registro.',
    version: 'Versión {version}, publicada el {date}',
    forPlatform: 'Descargar para {platform}',
    moreFiles: 'Más descargas para {platform}',
    releaseNotes: 'Notas de la versión',
    yourSystem: 'Tu sistema',
    arch: {
      appleSilicon: 'Apple Silicon',
      intel: 'Intel',
      x64: 'x64',
      arm: 'ARM'
    },
    formats: {
      dmg: 'Imagen de disco',
      exe: 'Instalador',
      msi: 'Para instalaciones gestionadas',
      appimage: 'Funciona en la mayoría de distribuciones',
      deb: 'Debian, Ubuntu',
      rpm: 'Fedora, openSUSE'
    },
    requirements: 'Requisitos del sistema',
    allTitle: 'Todas las descargas',
    checksums: 'Sumas de comprobación SHA-256',
    onGitHub: 'Versión en GitHub',
    unavailable:
      'No se pudo cargar la lista de descargas. Todos los archivos están en la página de versiones en GitHub.',
    others: {
      title: 'Otras formas de obtenerlo',
      homebrew: {
        title: 'Homebrew',
        detail:
          'La app de macOS firmada, desde el cask oficial. Homebrew revisa cada actualización, así que puede llegar un poco más tarde que aquí.'
      },
      web: {
        title: 'En el navegador',
        detail: 'El mismo editor en cloud.openpencil.dev, sin instalar nada.',
        action: 'Abrir la app web'
      },
      cli: {
        title: 'Línea de comandos',
        detail: 'Inspecciona, exporta, revisa y automatiza archivos .fig sin abrir la app.'
      },
      source: {
        title: 'Desde el código fuente',
        detail: 'Compila la app tú mismo con Bun y Rust.',
        action: 'Instrucciones de compilación'
      }
    },
    nightly: {
      badge: 'Nocturna',
      title: 'Prueba lo que viene',
      lede: 'Las versiones nocturnas se compilan cada noche con el código más reciente, así que las novedades llegan en cuanto están listas.',
      caveats: [
        'Una versión nocturna no pasa las pruebas de una versión final y puede fallar; guarda copia de tu trabajo.',
        '¿Ya tienes la app? Elige Nocturna en Ajustes → Actualizaciones → Canal de actualizaciones en lugar de descargarla.',
        'Una versión nocturna se actualiza a la compilación de la noche siguiente. Para volver, elige Estable allí.'
      ],
      onGitHub: 'Última nocturna en GitHub'
    }
  }
}
