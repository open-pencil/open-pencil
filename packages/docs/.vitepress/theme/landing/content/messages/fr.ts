import type { LandingMessages } from './types'

export const fr: LandingMessages = {
  hero: {
    title: 'Le design sans verrouillage.',
    lede: 'Un éditeur de design open source qui ouvre vos fichiers Figma, tourne sur votre machine et vous laisse, vous ou votre agent AI, piloter chaque calque.',
    open: 'Faire la visite',
    download: 'Télécharger',
    github: 'GitHub',
    productHunt: '#4 Produit du jour sur Product Hunt'
  },
  connect: {
    title: 'Designez depuis Claude, ChatGPT ou votre agent de code',
    detail:
      'Ajoutez cette adresse comme connecteur, puis demandez un design. Gratuit, sans compte.',
    guide: 'Guide de configuration'
  },
  loading: 'Chargement de l’éditeur',
  features: {
    figma: {
      title: 'Ouvrez ce que vous avez déjà',
      detail:
        'OpenPencil lit directement les fichiers .fig : pages, composants, instances, variables et auto layout arrivent en calques modifiables, et vous pouvez réenregistrer en .fig. Les fichiers Sketch s’ouvrent aussi, avec leurs symboles et leurs styles partagés. Collez du SVG ou ouvrez du HTML et du CSS, et ils deviennent aussi des calques, disposés comme un navigateur les dispose.',
      hint: 'Voici la visite de l’app elle-même, un vrai fichier .fig. Ouvrez un chapitre dans les calques et explorez.'
    },
    design: {
      title: 'Concevez avec de vrais outils',
      detail:
        'Auto layout, contraintes, remplissages, contours, effets et typographie, avec les réglages là où vous les attendez. Les composants ont des slots : une instance garde le design et apporte son propre contenu. Tout s’annule, et rien n’attend un serveur.',
      hint: 'Survolez la pochette sélectionnée et faites glisser un coin pour l’arrondir. Les autres lecteurs apportent leur pochette par le slot Artwork.'
    },
    board: {
      title: 'Planifiez sur des tableaux',
      detail:
        'Les tableaux apportent les notes adhésives, formes, connecteurs et sections de FigJam, et ouvrent et enregistrent les fichiers .jam que Figma lit. Collez un organigramme Mermaid ou ouvrez un diagramme draw.io : il devient des formes que vous pouvez déplacer, et les agents esquissent des tableaux avec les mêmes outils.',
      hint: 'Faites glisser une note ou une forme : ses connecteurs suivent. Choisissez un outil dans la barre pour ajouter les vôtres.'
    },
    interactive: {
      title: 'Des composants qui fonctionnent',
      detail:
        'Donnez un comportement à un composant, comme un interrupteur, un curseur, des onglets, un champ de texte, une liste déroulante, un popover ou une boîte de dialogue, et l’aperçu l’exécute comme un vrai contrôle Reka UI. Les variantes deviennent ses états, et les mêmes composants s’exportent vers Storybook avec des contrôles cliquables.',
      hint: 'Ce canevas est en aperçu : lancez la lecture, faites glisser la barre de progression, activez la lecture aléatoire. Quittez l’aperçu pour modifier.'
    },
    tokens: {
      title: 'Les variables sont des design tokens',
      detail:
        'Couleurs, espacements, typographie, courbes d’accélération et durées vivent dans des collections avec des modes et se modifient comme des tokens. Le code exporté écrit les valeurs liées comme propriétés personnalisées CSS, si bien que le code reprend les noms du design.',
      hint: 'Chaque lecteur lit la collection Theme dans son propre mode. Changez la valeur d’un token et les deux suivent.'
    },
    shaders: {
      title: 'Des remplissages qui bougent',
      detail:
        'Un shader est un remplissage comme un autre : choisissez-le dans le sélecteur de remplissage, empilez des effets, réglez leurs curseurs ou collez un preset de shaders.com. Ajouté comme effet, un shader filtre le calque et tout ce qu’il contient. Les fichiers en gardent une image fixe, pour s’ouvrir partout, et l’aperçu le joue.',
      hint: 'Ce canevas est en aperçu, c’est pourquoi les shaders bougent. Quittez l’aperçu, sélectionnez un carré et ouvrez son remplissage.'
    },
    slides: {
      title: 'Présentez et animez',
      detail:
        'Les présentations sont aussi des documents : les fichiers Figma Slides s’ouvrent, se modifient et s’enregistrent, avec notes de l’orateur, transitions, apparitions et fenêtre du présentateur. Chaque cadre accepte une timeline d’animation avec des keyframes et les presets de Figma, exportée en keyframes CSS ou en code Motion pour React et Vue.',
      hint: 'Choisissez une diapositive dans le bandeau, puis déplacez ou modifiez ce que vous voulez.'
    },
    linting: {
      title: 'Linting',
      detail:
        'OpenPencil vérifie le design pendant que vous travaillez : contraste, texte trop petit, noms par défaut, calques masqués et vides, groupes superflus. Les problèmes sont signalés sur le canevas, beaucoup se corrigent en un clic, et les mêmes règles tournent dans la CLI et pour les agents.',
      hint: 'Cliquez sur un repère du canevas, ou appliquez une correction depuis la liste.'
    },
    ai: {
      title: 'Concevez avec l’AI, avec vos clés',
      detail:
        'Demandez en langage courant : l’agent modifie le document avec les mêmes outils que vous et affiche son travail sur le canevas au fil de la génération. Connectez le fournisseur de votre choix avec votre propre clé, ou utilisez l’agent de code que vous employez déjà.',
      hint: 'Un échange enregistré passe par la vraie boucle de l’agent. Regardez le canevas se construire au fil du flux.'
    },
    collab: {
      title: 'Travailler ensemble, humains et agents',
      detail:
        "Partagez un lien et tout le monde modifie le même document, de pair à pair, avec curseurs en direct, mode suivi, commentaires épinglés aux calques et appels vocaux. Les agents d'IA rejoignent la salle de la même façon : tout le monde les regarde construire pendant qu'ils diffusent.",
      hint: 'Les deux écrans sont à vous. Faites glisser un calque sur l’un et regardez-le bouger sur l’autre, puis sollicitez l’agent.'
    },
    code: {
      title: 'Du design au code',
      detail:
        "Chaque sélection est un composant Vue ou React, avec les variantes en props et Reka UI ou Radix derrière les composants interactifs, ou du HTML, du Tailwind et du design JSX avec les variables écrites en tokens. Les composants s'exportent en stories Storybook, et le design JSX reste lié au canevas : modifiez-le et le canevas suit.",
      hint: 'Passez à React, HTML ou design JSX, ou sélectionnez un autre calque.'
    },
    script: {
      title: 'Tout piloter par script',
      detail:
        'La CLI openpencil travaille sur un fichier sans que l’application soit lancée, ou pilote l’application ouverte. Inspectez un document, interrogez-le en XPath, vérifiez-le avec le linter, exportez-le ou exécutez du code de plugin Figma avec eval. Le serveur MCP donne aux agents la même portée via stdio ou HTTP.',
      hint: 'Lancez une commande et observez le canevas.'
    },
    sdk: {
      title: 'Intégrez-le à votre propre produit',
      detail:
        'OpenPencil est autant une boîte à outils qu’une application : un moteur indépendant de tout framework, un SDK Vue sans interface et des paquets distincts pour le graphe de scène et les formats de fichier. Intégrez un canevas à votre produit, générez et vérifiez des designs en CI, ou construisez un autre éditeur sur le même moteur. Chaque canevas de cette page est ce SDK, exécuté dans un site de documentation.',
      hint: 'Le code à côté du canevas suffit pour en monter un.'
    }
  },
  agents: {
    heading: 'Compatible avec',
    rest: 'et tout client MCP'
  },
  commands: {
    cli: '{count} commandes',
    mcp: '{count} outils MCP',
    mcpDetail:
      'Créer, styliser, mettre en page, inspecter et exporter. Chacun est aussi disponible pour l’agent intégré.'
  },
  ownership: {
    title: 'Vos fichiers restent les vôtres',
    items: [
      {
        title: 'Local d’abord',
        detail:
          'Les documents sont des fichiers sur votre disque. Pas de compte, pas de serveur, pas besoin d’internet.'
      },
      {
        title: 'Votre stockage',
        detail: 'Synchronisez via votre propre bucket compatible S3 quand vous le souhaitez.'
      },
      {
        title: 'Formats ouverts',
        detail:
          'Ouvre les fichiers .fig, Sketch et .pen. Exportez en .fig, PDF, PPTX, SVG, HTML et JSX. Partir reste toujours possible.'
      },
      {
        title: 'Sous licence MIT',
        detail: 'L’éditeur, le moteur de rendu, le codec .fig et la CLI.'
      }
    ]
  },
  roadmap: {
    title: 'Feuille de route',
    more: 'Feuille de route complète',
    shipped: {
      label: 'Livré',
      entries: [
        { title: 'OpenPencil Cloud, aussi auto-hébergé' },
        { title: 'Des tableaux à la FigJam' },
        { title: 'Des pages web en calques depuis une URL' },
        { title: 'Agent Skills et sous-agents' },
        { title: 'Des formules dans les variables' },
        { title: 'Polices variables, Material Symbols et SF Symbols' },
        { title: 'Verre, flou progressif, bruit et texture' },
        { title: 'Réglages d’image' },
        { title: 'L’outil Échelle' },
        { title: 'Un canevas plus rapide, même sur des pages immenses' },
        { title: 'Commentaires et appels vocaux dans les salles partagées' },
        { title: 'Composants interactifs et aperçu' },
        { title: 'Linting avec corrections en un clic' },
        { title: 'Présentations compatibles avec Figma Slides' },
        { title: 'Spécifications en Markdown sur le canevas' },
        { title: 'Timelines d’animation, comme dans Figma' },
        { title: 'Fichiers Sketch' },
        { title: 'Couleurs Display P3' },
        { title: 'Dégradés de maillage et effets de shader' },
        { title: 'Bibliothèques dans Cloud et issues de la communauté' },
        { title: 'ChatGPT, Claude et Grok connectés à Cloud' },
        { title: 'L’éditeur et les documents partagés, intégrés à votre site' },
        { title: 'Une mini-carte du canevas' },
        { title: 'Import et export Lottie' },
        { title: 'Design systems en DESIGN.md' },
        { title: 'Mode planification pour l’IA' },
        { title: 'Images et icônes via Cloud ou votre abonnement ChatGPT' },
        { title: 'Un navigateur de composants' },
        { title: 'Les bibliothèques comme fichiers' },
        { title: 'Tailles relatives et calc()' },
        { title: 'Inclinaison' },
        { title: 'Rechercher et remplacer' }
      ]
    },
    now: {
      label: 'En cours',
      entries: [
        {
          title: 'Fidélité à Figma',
          detail:
            'Vers une compatibilité complète : des fichiers .fig qui s’ouvrent, s’affichent et s’enregistrent comme dans Figma.'
        },
        {
          title: 'Un moteur de rendu plus rapide',
          detail: 'Écrit en Rust, pour les fichiers les plus lourds.'
        },
        {
          title: 'Thèmes et allure plus moderne',
          detail: 'Une interface repensée, avec des thèmes au choix.'
        },
        {
          title: 'Des agents qui travaillent comme des designers',
          detail:
            'Un espace pour rassembler des références, comparer des variantes côte à côte et affiner.'
        },
        {
          title: 'Webhooks',
          detail:
            'Les événements des espaces, documents, commentaires et versions, envoyés à vos propres services.'
        },
        {
          title: 'Des références pour les agents',
          detail: 'Références et autre contexte pour les agents, payés en crédits Cloud.'
        },
        {
          title: 'Modèles de présentation',
          detail:
            'Modèles et thèmes pour les présentations, et présentation en direct dans un salon Cloud.'
        },
        {
          title: 'Importer des sites web',
          detail:
            'Des pages ouvertes depuis une URL plus fidèles au navigateur, en plusieurs tailles de fenêtre.'
        }
      ]
    },
    next: {
      label: 'Ensuite',
      leads: [],
      entries: [
        {
          title: 'Composants React et Vue',
          detail:
            'Importer, prévisualiser et modifier des composants directement depuis des projets React et Vue.'
        },
        {
          title: 'Versions du design et Git',
          detail:
            'Des diffs structurés des modifications de design, avec branches et fusions dans Git.'
        },
        {
          title: 'Authentification unique',
          detail: 'OIDC et SSO pour les équipes, avec comptes de service.'
        },
        {
          title: 'Projets et dossiers',
          detail:
            'Organisez les gros projets, les bibliothèques de composants et les espaces Cloud, avec modèles et recherche.'
        },
        {
          title: 'Une application compagnon iOS',
          detail:
            'Ouvrir et présenter des documents, suivre un salon, répondre aux commentaires et recevoir des notifications.'
        }
      ]
    },
    later: {
      label: 'Plus tard',
      entries: [
        {
          title: 'L’éditeur sur téléphone et tablette',
          detail:
            'L’éditeur lui-même sur Android et iPadOS, et l’application compagnon sur Android.'
        },
        {
          title: 'Design systems gouvernés',
          detail: 'Proposer, relire, publier et migrer.'
        },
        {
          title: 'Prototypage avancé',
          detail:
            'Parcours entre écrans, état et logique, jusqu’à ce que le prototype soit votre application.'
        },
        {
          title: 'Prise en charge de Svelte',
          detail: 'Des composants Svelte, aux côtés de React et Vue.'
        },
        {
          title: 'Animation 3D',
          detail: 'Des calques qui se déplacent et pivotent en 3D sur la timeline.'
        }
      ]
    }
  },
  cloud: {
    badge: 'Disponible',
    title: 'OpenPencil Cloud',
    lede: 'L’espace de design de votre équipe, hébergé pour vous. Tout le monde modifie les mêmes fichiers en direct, les partage par un lien et designe avec l’IA payée par les crédits du forfait, sans rien installer ni administrer. Commencez gratuitement avec 300 Mo et exportez vos fichiers en .fig quand vous voulez.',
    signUp: 'Essayer OpenPencil Cloud',
    plans: 'Voir les forfaits',
    community: 'Parcourir les fichiers de la communauté',
    features: [
      {
        title: 'Synchronisation en temps réel',
        detail:
          'Chaque modification parvient à toute l’équipe immédiatement, sur tous les appareils.'
      },
      {
        title: 'Liens et commentaires',
        detail: 'Envoyez un lien pour relire un design et discutez-en directement sur le canevas.'
      },
      {
        title: 'Historique des versions',
        detail: 'Versions nommées et sauvegardes automatiques à consulter, restaurer ou copier.'
      },
      {
        title: 'L’IA de votre forfait',
        detail:
          'Des agents qui designent avec vous, payés par les crédits du forfait, sans clé d’API.'
      },
      {
        title: 'Auto-hébergez-le',
        detail: 'Faites tourner le même serveur sur votre infrastructure, sous licence Apache 2.0.'
      }
    ]
  },
  faq: {
    title: 'Questions',
    items: [
      {
        question: 'Peut-il remplacer Figma ?',
        answer:
          'Pour concevoir des interfaces, oui : cadres, auto layout, composants, variables, tableaux blancs, présentations et animations fonctionnent comme dans Figma, et les fichiers .fig s’ouvrent et s’enregistrent dans les deux sens, pour migrer un projet à la fois ; les fichiers Sketch s’ouvrent aussi. Les composants fonctionnent comme de vrais contrôles, les overlays s’ouvrent et les timelines se jouent dans l’aperçu ; des parcours de prototype plus complets sont sur la feuille de route.',
        more: 'Venir de Figma'
      },
      {
        question: 'Est-ce gratuit ?',
        answer:
          'L’app est gratuite et open source sous licence MIT, sans compte et sans période d’essai. OpenPencil Cloud est facultatif : il démarre gratuitement avec 300 Mo, et les offres payantes ajoutent du stockage et des crédits IA.',
        more: 'Voir les offres'
      },
      {
        question: 'Faut-il une clé d’API ou des crédits IA ?',
        answer:
          'Pas si vous payez déjà un agent. Claude Code, Codex, Cursor et les autres clients MCP pilotent OpenPencil avec votre abonnement, et OpenPencil ne facture rien. Le chat intégré prend votre propre clé chez n’importe quel fournisseur, ou les crédits d’une offre Cloud.',
        more: 'Modèles et fournisseurs'
      },
      {
        question:
          'Puis-je l’utiliser avec Claude ou ChatGPT plutôt qu’avec leurs propres outils de design ?',
        answer:
          'Oui. Ajoutez l’adresse de Cloud comme connecteur et l’assistant conçoit sur un vrai canevas : ce qu’il crée, ce sont des calques modifiables que vous pouvez retoucher à la main, garder comme fichier et exporter en .fig, en code ou en PDF.',
        more: 'Connecter un agent'
      },
      {
        question: 'Où vont mes fichiers ?',
        answer:
          'Nulle part, sauf si vous le décidez. Les documents sont des fichiers sur votre disque. Un agent associé sans compte modifie le document ouvert dans votre navigateur, et le serveur ne garde aucun design. Les fichiers n’arrivent dans Cloud que si vous les y enregistrez, et vous pouvez héberger ce serveur vous-même.',
        more: 'Confidentialité'
      },
      {
        question: 'Avec quels agents fonctionne-t-il ?',
        answer:
          'Claude Code, Cursor, Windsurf, Codex, Gemini CLI et tout autre client MCP, ainsi que ChatGPT, Claude et Grok via un connecteur. Ils ont les mêmes outils que l’agent intégré.',
        more: 'Agents de code'
      },
      {
        question: 'Comment un design arrive-t-il dans mon code ?',
        answer:
          'Sélectionnez un calque et copiez-le en composant Vue ou React, en HTML, en Tailwind ou en design JSX, avec les variables écrites en propriétés personnalisées CSS. Les composants s’exportent en stories Storybook, et la CLI exporte le même code en CI.',
        more: 'Exporter'
      },
      {
        question: 'Où fonctionne-t-il ?',
        answer:
          'En application de bureau sur macOS, Windows et Linux, et dans tout navigateur récent, sans rien installer.',
        more: 'Télécharger'
      },
      {
        question: 'Comment se compare-t-il à Penpot, Paper ou pen.dev ?',
        answer:
          'Chacun a sa propre page, écrite d’après ce que les outils font aujourd’hui, y compris là où ils sont en avance.',
        more: 'Comparatifs'
      }
    ]
  },
  closing: {
    title: 'Emportez vos designs avec vous.',
    download: 'Télécharger OpenPencil',
    docs: 'Lire la documentation',
    cloud: 'Essayer OpenPencil Cloud'
  },
  clipboard: {
    copy: 'Copier',
    copied: 'Copié'
  },
  stage: {
    activate: 'Essayer en direct',
    terminal: {
      tree: 'Arborescence des calques',
      restyle: 'Changer la couleur d’accent',
      addPlayer: 'Ajouter un lecteur',
      selection: 'Sélection',
      export: 'Export Tailwind'
    },
    ai: {
      recorded: 'Échange enregistré',
      play: 'Lire',
      replay: 'Rejouer',
      request: 'Ajoute une file « Up next » à côté du lecteur.',
      reasoning:
        'Le lecteur est seul dans le cadre du hero, qui aligne ses enfants en ligne : une carte ajoutée là se place juste à côté. Je lie le fond, le rayon et les couleurs de texte de la carte aux variables Theme qu’utilise le lecteur, pour qu’elle passe du sombre au clair avec lui, et j’y liste trois morceaux, chacun avec une petite pochette, un titre et un artiste.',
      reply:
        'J’ai ajouté une carte **Up next** à côté du lecteur, avec trois morceaux. Ses couleurs et son rayon viennent des variables Theme : elle suit le lecteur entre sombre et clair.'
    },
    collab: {
      you: 'Vous',
      yourScreen: 'Votre écran',
      theirScreen: 'L’écran de Sam',
      askAgent: 'Demander à l’agent'
    },
    sdk: {
      install: 'Installer'
    }
  },
  download: {
    title: 'Télécharger OpenPencil',
    lede: 'L’app de bureau pour macOS, Windows et Linux. Gratuite et open source, sans inscription.',
    version: 'Version {version}, publiée le {date}',
    forPlatform: 'Télécharger pour {platform}',
    moreFiles: 'Autres téléchargements pour {platform}',
    releaseNotes: 'Notes de version',
    yourSystem: 'Votre système',
    arch: {
      appleSilicon: 'Apple Silicon',
      intel: 'Intel',
      x64: 'x64',
      arm: 'ARM'
    },
    formats: {
      dmg: 'Image disque',
      exe: 'Programme d’installation',
      msi: 'Pour les installations gérées',
      appimage: 'Fonctionne sur la plupart des distributions',
      deb: 'Debian, Ubuntu',
      rpm: 'Fedora, openSUSE'
    },
    requirements: 'Configuration requise',
    allTitle: 'Tous les téléchargements',
    checksums: 'Sommes de contrôle SHA-256',
    onGitHub: 'Version sur GitHub',
    unavailable:
      'La liste des téléchargements n’a pas pu être chargée. Tous les fichiers sont sur la page des versions sur GitHub.',
    others: {
      title: 'Autres façons de l’obtenir',
      homebrew: {
        title: 'Homebrew',
        detail:
          'L’app macOS signée, depuis le cask officiel. Homebrew vérifie chaque mise à jour, qui peut donc arriver un peu plus tard qu’ici.'
      },
      web: {
        title: 'Dans le navigateur',
        detail: 'Le même éditeur sur cloud.openpencil.dev, sans rien installer.',
        action: 'Ouvrir l’app web'
      },
      cli: {
        title: 'Ligne de commande',
        detail: 'Inspectez, exportez, vérifiez et scriptez des fichiers .fig sans ouvrir l’app.'
      },
      source: {
        title: 'Depuis les sources',
        detail: 'Compilez l’app vous-même avec Bun et Rust.',
        action: 'Instructions de compilation'
      }
    },
    nightly: {
      badge: 'Nightly',
      title: 'Essayez la suite',
      lede: 'Les nightlies sont compilées chaque nuit à partir du code le plus récent : les nouveautés arrivent dès qu’elles sont prêtes.',
      caveats: [
        'Une nightly ne passe pas les tests d’une version et peut casser ; sauvegardez votre travail.',
        'Vous avez déjà l’app ? Choisissez Nightly dans Paramètres → Mises à jour → Canal de mise à jour au lieu de la télécharger.',
        'Une nightly se met à jour vers la compilation de la nuit suivante. Pour revenir, choisissez Stable au même endroit.'
      ],
      onGitHub: 'Dernière nightly sur GitHub'
    }
  }
}
