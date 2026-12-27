import type { LandingMessages } from './types'

export const pl: LandingMessages = {
  hero: {
    title: 'Projektuj bez uzależnienia od dostawcy.',
    lede: 'Edytor graficzny open source, który otwiera pliki Figmy, działa na Twoim komputerze i pozwala Tobie lub Twojemu agentowi AI sterować każdą warstwą.',
    open: 'Rozpocznij przewodnik',
    download: 'Pobierz',
    github: 'GitHub',
    productHunt: '#4 Produkt dnia na Product Hunt'
  },
  connect: {
    title: 'Projektuj z Claude, ChatGPT lub swoim agentem programistycznym',
    detail: 'Dodaj ten adres jako konektor, a potem poproś o projekt. Za darmo, bez konta.',
    guide: 'Instrukcja konfiguracji'
  },
  loading: 'Ładowanie edytora',
  features: {
    figma: {
      title: 'Otwórz to, co już masz',
      detail:
        'OpenPencil czyta pliki .fig bezpośrednio: strony, komponenty, instancje, zmienne i auto layout trafiają jako edytowalne warstwy, a zapisać możesz znowu do .fig. Otwierają się też pliki Sketch, z symbolami i wspólnymi stylami. Wklej SVG albo otwórz HTML i CSS, a one też stają się warstwami, ułożonymi tak, jak układa je przeglądarka.',
      hint: 'To przewodnik samej aplikacji, prawdziwy plik .fig. Otwórz rozdział w warstwach i poklikaj.'
    },
    design: {
      title: 'Projektuj prawdziwymi narzędziami',
      detail:
        'Auto layout, ograniczenia, wypełnienia, obrysy, efekty i typografia, z kontrolkami tam, gdzie ich szukasz. Komponenty mają sloty: instancja zachowuje projekt i wnosi własną treść. Wszystko da się cofnąć i nic nie czeka na serwer.',
      hint: 'Najedź na zaznaczoną okładkę i przeciągnij róg, aby go zaokrąglić. Pozostałe odtwarzacze wnoszą własne okładki przez slot Artwork.'
    },
    board: {
      title: 'Planuj na tablicach',
      detail:
        'Tablice dają notatki samoprzylepne, kształty, łączniki i sekcje z FigJam oraz otwierają i zapisują pliki .jam, które czyta Figma. Wklej schemat blokowy Mermaid albo otwórz diagram draw.io, a stanie się kształtami do przesuwania; agenci szkicują tablice tymi samymi narzędziami.',
      hint: 'Przeciągnij notatkę lub kształt: jej łączniki podążają za nią. Wybierz narzędzie z paska, aby dodać własne.'
    },
    interactive: {
      title: 'Komponenty, które działają',
      detail:
        'Nadaj komponentowi zachowanie, na przykład przełącznika, suwaka, kart, pola tekstowego, listy wyboru, popovera lub okna dialogowego, a podgląd uruchomi go jako prawdziwą kontrolkę Reka UI. Warianty stają się jego stanami, a te same komponenty eksportują się do Storybooka z klikalnymi kontrolkami.',
      hint: 'To płótno jest w podglądzie: naciśnij play, przeciągnij pasek postępu, włącz losowanie. Wyjdź z podglądu, by edytować.'
    },
    tokens: {
      title: 'Zmienne to tokeny projektowe',
      detail:
        'Kolory, odstępy, typografia, krzywe przejść i czasy trwania żyją w kolekcjach z trybami i edytuje się je jako tokeny. Wyeksportowany kod zapisuje powiązane wartości jako niestandardowe właściwości CSS, więc kod używa tych samych nazw co projekt.',
      hint: 'Każdy odtwarzacz czyta kolekcję Theme we własnym trybie. Zmień wartość tokena, a oba podążą.'
    },
    shaders: {
      title: 'Wypełnienia, które się ruszają',
      detail:
        'Shader to wypełnienie jak każde inne: wybierz go w selektorze wypełnień, nakładaj efekty, ustawiaj ich suwaki albo wklej preset z shaders.com. Dodany jako efekt, shader filtruje warstwę i wszystko, co w niej jest. Pliki zachowują jego nieruchomą klatkę, więc otwierają się wszędzie, a podgląd go odtwarza.',
      hint: 'To płótno jest w podglądzie, dlatego shadery się ruszają. Wyjdź z podglądu, zaznacz kwadrat i otwórz jego wypełnienie.'
    },
    slides: {
      title: 'Prezentuj i animuj',
      detail:
        'Prezentacje to też dokumenty: pliki Figma Slides otwierają się, edytują i zapisują, z notatkami prelegenta, przejściami, animacjami wejścia i oknem prezentera. Każda ramka może mieć oś czasu animacji z klatkami kluczowymi i presetami Figmy, eksportowaną jako klatki kluczowe CSS albo kod Motion dla Reacta i Vue.',
      hint: 'Wybierz slajd na pasku, a potem przesuń lub edytuj cokolwiek na nim.'
    },
    linting: {
      title: 'Linting',
      detail:
        'OpenPencil sprawdza projekt w trakcie pracy: kontrast, zbyt mały tekst, domyślne nazwy, ukryte i puste warstwy, zbędne grupy. Problemy są oznaczane na obszarze roboczym, wiele z nich naprawisz jednym kliknięciem, a te same reguły działają w CLI i dla agentów.',
      hint: 'Kliknij znacznik na obszarze roboczym albo zastosuj poprawkę z listy.'
    },
    ai: {
      title: 'Projektuj z AI, na własnych kluczach',
      detail:
        'Opisz zadanie zwykłym językiem, a agent edytuje dokument tymi samymi narzędziami co Ty i pokazuje efekty na obszarze roboczym już w trakcie generowania. Podłącz dowolnego dostawcę własnym kluczem albo użyj agenta programistycznego, z którego już korzystasz.',
      hint: 'Nagrana tura przechodzi przez prawdziwą pętlę agenta. Zobacz, jak obszar roboczy powstaje w trakcie strumieniowania.'
    },
    collab: {
      title: 'Współpraca ludzi i agentów',
      detail:
        'Udostępnij link, a wszyscy edytują ten sam dokument, peer-to-peer, z kursorami na żywo, trybem śledzenia, komentarzami przypiętymi do warstw i rozmowami głosowymi. Agenci AI dołączają tak samo: wszyscy w pokoju widzą, jak budują, gdy strumieniują.',
      hint: 'Oba ekrany są Twoje. Przeciągnij warstwę na jednym i zobacz, jak przesuwa się na drugim, a potem poproś agenta.'
    },
    code: {
      title: 'Od projektu do kodu',
      detail:
        'Każde zaznaczenie to komponent Vue lub React, z wariantami jako propsami i Reka UI lub Radix za tymi interaktywnymi, albo HTML, Tailwind i design JSX ze zmiennymi zapisanymi jako tokeny. Komponenty eksportują się jako historie Storybooka, a design JSX pozostaje powiązany z płótnem: edytuj go, a płótno podąży.',
      hint: 'Przełącz na React, HTML lub design JSX albo zaznacz inną warstwę.'
    },
    script: {
      title: 'Wszystko da się oskryptować',
      detail:
        'CLI openpencil pracuje na pliku bez uruchomionej aplikacji albo steruje otwartą aplikacją. Przejrzyj dokument, odpytaj go przez XPath, sprawdź linterem, wyeksportuj albo uruchom na nim kod wtyczek Figmy przez eval. Serwer MCP daje agentom te same możliwości przez stdio lub HTTP.',
      hint: 'Uruchom polecenie i obserwuj obszar roboczy.'
    },
    sdk: {
      title: 'Wbuduj go we własny produkt',
      detail:
        'OpenPencil to nie tylko aplikacja, ale też zestaw narzędzi: silnik niezależny od frameworka, SDK Vue bez interfejsu oraz osobne pakiety dla grafu sceny i formatów plików. Osadź obszar roboczy w swoim produkcie, renderuj i sprawdzaj projekty w CI albo zbuduj inny edytor na tym samym silniku. Każdy obszar roboczy na tej stronie to właśnie to SDK działające w witrynie z dokumentacją.',
      hint: 'Kod obok obszaru roboczego wystarczy, żeby go zamontować.'
    }
  },
  agents: {
    heading: 'Działa z',
    rest: 'i każdym klientem MCP'
  },
  commands: {
    cli: 'Polecenia CLI: {count}',
    mcp: 'Narzędzia MCP: {count}',
    mcpDetail:
      'Tworzenie, stylowanie, układ, inspekcja i eksport. Każde z nich jest też dostępne dla wbudowanego agenta.'
  },
  ownership: {
    title: 'Twoje pliki pozostają Twoje',
    items: [
      {
        title: 'Najpierw lokalnie',
        detail:
          'Dokumenty to pliki na Twoim dysku. Bez konta, bez serwera, bez dostępu do internetu.'
      },
      {
        title: 'Twoja pamięć masowa',
        detail: 'Synchronizuj przez własny zasobnik zgodny z S3, kiedy tego potrzebujesz.'
      },
      {
        title: 'Otwarte formaty',
        detail:
          'Otwiera pliki .fig, Sketch i .pen. Eksport do .fig, PDF, PPTX, SVG, HTML i JSX. Zawsze możesz odejść.'
      },
      {
        title: 'Licencja MIT',
        detail: 'Edytor, silnik renderujący, kodek .fig i CLI.'
      }
    ]
  },
  roadmap: {
    title: 'Plan rozwoju',
    more: 'Pełny plan rozwoju',
    shipped: {
      label: 'Wydane',
      entries: [
        { title: 'OpenPencil Cloud, także na własnym serwerze' },
        { title: 'Tablice w stylu FigJam' },
        { title: 'Strony WWW z adresu URL jako warstwy' },
        { title: 'Agent Skills i subagenci' },
        { title: 'Formuły w zmiennych' },
        { title: 'Fonty zmienne, Material Symbols i SF Symbols' },
        { title: 'Szkło, rozmycie progresywne, szum i tekstura' },
        { title: 'Korekty obrazów' },
        { title: 'Narzędzie Skalowanie' },
        { title: 'Szybsze płótno, także na ogromnych stronach' },
        { title: 'Komentarze i rozmowy głosowe we wspólnych pokojach' },
        { title: 'Interaktywne komponenty i podgląd' },
        { title: 'Linting z poprawkami jednym kliknięciem' },
        { title: 'Prezentacje zgodne z Figma Slides' },
        { title: 'Specyfikacje w Markdown na płótnie' },
        { title: 'Osie czasu animacji, jak w Figmie' },
        { title: 'Pliki Sketch' },
        { title: 'Kolory Display P3' },
        { title: 'Gradienty siatkowe i efekty shaderów' },
        { title: 'Biblioteki w Cloud i od społeczności' },
        { title: 'ChatGPT, Claude i Grok połączone z Cloud' },
        { title: 'Edytor i udostępnione dokumenty osadzone na Twojej stronie' },
        { title: 'Minimapa płótna' },
        { title: 'Import i eksport Lottie' },
        { title: 'Systemy projektowe z DESIGN.md' },
        { title: 'Tryb planowania dla AI' },
        { title: 'Obrazy i ikony z Cloud lub w ramach planu ChatGPT' },
        { title: 'Przeglądarka komponentów' },
        { title: 'Biblioteki jako pliki' },
        { title: 'Rozmiary względne i calc()' },
        { title: 'Pochylenie' },
        { title: 'Znajdź i zamień' }
      ]
    },
    now: {
      label: 'Teraz',
      entries: [
        {
          title: 'Zgodność z Figmą',
          detail:
            'W stronę pełnej zgodności: pliki .fig, które otwierają się, wyglądają i zapisują jak w Figmie.'
        },
        {
          title: 'Szybszy renderer',
          detail: 'Napisany w Rust, z myślą o największych plikach.'
        },
        {
          title: 'Motywy i nowocześniejszy wygląd',
          detail: 'Odświeżony interfejs z motywami do wyboru.'
        },
        {
          title: 'Agenci, którzy pracują jak projektanci',
          detail: 'Miejsce, by zbierać inspiracje, porównywać warianty obok siebie i dopracowywać.'
        },
        {
          title: 'Webhooki',
          detail: 'Zdarzenia przestrzeni, dokumentów, komentarzy i wersji wysyłane do Twoich usług.'
        },
        {
          title: 'Referencje dla agentów',
          detail: 'Referencje i inny kontekst dla agentów, za kredyty Cloud.'
        },
        {
          title: 'Szablony prezentacji',
          detail: 'Szablony i motywy prezentacji oraz prezentowanie na żywo w pokoju Cloud.'
        },
        {
          title: 'Import stron internetowych',
          detail: 'Strony z adresu URL bliższe przeglądarce, w kilku rozmiarach okna.'
        }
      ]
    },
    next: {
      label: 'Następnie',
      leads: [],
      entries: [
        {
          title: 'Komponenty z React i Vue',
          detail: 'Importuj, podglądaj i edytuj komponenty prosto z projektów React i Vue.'
        },
        {
          title: 'Wersje projektu i Git',
          detail: 'Czytelne różnice między zmianami w projekcie, z gałęziami i scalaniem w Git.'
        },
        {
          title: 'Logowanie jednokrotne',
          detail: 'OIDC i SSO dla zespołów, z kontami usług.'
        },
        {
          title: 'Projekty i foldery',
          detail:
            'Porządkuj duże projekty, biblioteki komponentów i przestrzenie Cloud, z szablonami i wyszukiwaniem.'
        },
        {
          title: 'Aplikacja towarzysząca na iOS',
          detail:
            'Otwieraj i prezentuj dokumenty, śledź pokój, odpowiadaj na komentarze i dostawaj powiadomienia.'
        }
      ]
    },
    later: {
      label: 'Później',
      entries: [
        {
          title: 'Edytor na telefonach i tabletach',
          detail: 'Sam edytor na Androidzie i iPadOS oraz aplikacja towarzysząca na Androida.'
        },
        {
          title: 'Zarządzane systemy projektowe',
          detail: 'Proponowanie, przegląd, publikacja i migracja.'
        },
        {
          title: 'Zaawansowane prototypowanie',
          detail:
            'Przepływy między ekranami, stan i logika, aż prototyp stanie się Twoją aplikacją.'
        },
        {
          title: 'Obsługa Svelte',
          detail: 'Komponenty Svelte obok React i Vue.'
        },
        {
          title: 'Animacje 3D',
          detail: 'Warstwy, które poruszają się i obracają w 3D na osi czasu.'
        }
      ]
    }
  },
  cloud: {
    badge: 'Już dostępne',
    title: 'OpenPencil Cloud',
    lede: 'Przestrzeń projektowa twojego zespołu, hostowana za ciebie. Wszyscy edytują te same pliki na żywo, udostępniają je linkiem i projektują z AI opłacaną kredytami planu, bez instalowania i utrzymywania czegokolwiek. Zacznij za darmo z 300 MB i eksportuj pliki jako .fig, kiedy chcesz.',
    signUp: 'Wypróbuj OpenPencil Cloud',
    plans: 'Zobacz plany',
    community: 'Pliki społeczności',
    features: [
      {
        title: 'Synchronizacja na żywo',
        detail: 'Każda zmiana trafia do całego zespołu od razu, na każdym urządzeniu.'
      },
      {
        title: 'Linki i komentarze',
        detail: 'Wyślij link do przeglądu projektu i omawiaj go bezpośrednio na płótnie.'
      },
      {
        title: 'Historia wersji',
        detail: 'Nazwane wersje i autozapisy do podglądu, przywrócenia lub skopiowania.'
      },
      {
        title: 'AI w twoim planie',
        detail: 'Agenci projektujący z tobą, opłacani kredytami planu, bez kluczy API.'
      },
      {
        title: 'Własny serwer',
        detail: 'Uruchom ten sam serwer na własnej infrastrukturze, na licencji Apache 2.0.'
      }
    ]
  },
  faq: {
    title: 'Pytania',
    items: [
      {
        question: 'Czy może zastąpić Figmę?',
        answer:
          'Do projektowania interfejsów tak: ramki, auto layout, komponenty, zmienne, tablice, prezentacje i animacje działają jak w Figmie, a pliki .fig otwierają się i zapisują w obie strony, więc możesz przenosić projekty po jednym; otwierają się też pliki Sketch. Komponenty działają jak prawdziwe kontrolki, nakładki się otwierają, a osie czasu grają w podglądzie; pełniejsze przepływy prototypów są w planach.',
        more: 'Przejście z Figmy'
      },
      {
        question: 'Czy to jest darmowe?',
        answer:
          'Aplikacja jest darmowa i otwartoźródłowa na licencji MIT, bez konta i bez okresu próbnego. OpenPencil Cloud jest opcjonalny: zaczyna się za darmo od 300 MB, a płatne plany dodają miejsce i kredyty AI.',
        more: 'Zobacz plany'
      },
      {
        question: 'Czy potrzebuję klucza API albo kredytów AI?',
        answer:
          'Nie, jeśli już płacisz za agenta. Claude Code, Codex, Cursor i inne klienty MCP sterują OpenPencil w ramach Twojej subskrypcji, a OpenPencil nic nie nalicza. Wbudowany czat korzysta z Twojego klucza od dowolnego dostawcy albo z kredytów planu Cloud.',
        more: 'Modele i dostawcy'
      },
      {
        question:
          'Czy mogę używać go z Claude lub ChatGPT zamiast ich własnych narzędzi do projektowania?',
        answer:
          'Tak. Dodaj adres Cloud jako konektor, a asystent projektuje na prawdziwym płótnie: tworzy edytowalne warstwy, które możesz zmieniać ręcznie, zachować jako plik i wyeksportować do .fig, kodu lub PDF.',
        more: 'Podłącz agenta'
      },
      {
        question: 'Gdzie trafiają moje pliki?',
        answer:
          'Nigdzie, chyba że tak zdecydujesz. Dokumenty to pliki na Twoim dysku. Agent sparowany bez konta edytuje dokument otwarty w Twojej przeglądarce, a serwer nie przechowuje żadnego projektu. Pliki trafiają do Cloud tylko wtedy, gdy je tam zapiszesz, a ten serwer możesz hostować sam.',
        more: 'Prywatność'
      },
      {
        question: 'Z jakimi agentami działa?',
        answer:
          'Z Claude Code, Cursorem, Windsurfem, Codexem, Gemini CLI i każdym innym klientem MCP, a także z ChatGPT, Claude i Grokiem przez konektor. Dostają te same narzędzia co wbudowany agent.',
        more: 'Agenci programistyczni'
      },
      {
        question: 'Jak projekt trafia do mojego kodu?',
        answer:
          'Zaznacz warstwę i skopiuj ją jako komponent Vue lub React, HTML, Tailwind albo design JSX, ze zmiennymi zapisanymi jako niestandardowe właściwości CSS. Komponenty eksportują się jako historie Storybooka, a CLI eksportuje ten sam kod w CI.',
        more: 'Eksport'
      },
      {
        question: 'Gdzie działa?',
        answer:
          'Jako aplikacja desktopowa na macOS, Windowsie i Linuksie oraz w każdej aktualnej przeglądarce, bez instalacji.',
        more: 'Pobierz'
      },
      {
        question: 'Jak wypada na tle Penpota, Papera czy pen.dev?',
        answer:
          'Każde z nich ma osobną stronę, napisaną na podstawie tego, co te narzędzia potrafią dziś, także tam, gdzie są lepsze.',
        more: 'Porównania'
      }
    ]
  },
  closing: {
    title: 'Zabierz swoje projekty ze sobą.',
    download: 'Pobierz OpenPencil',
    docs: 'Czytaj dokumentację',
    cloud: 'Wypróbuj OpenPencil Cloud'
  },
  clipboard: {
    copy: 'Kopiuj',
    copied: 'Skopiowano'
  },
  stage: {
    activate: 'Wypróbuj na żywo',
    terminal: {
      tree: 'Drzewo warstw',
      restyle: 'Zmień kolor akcentu',
      addPlayer: 'Dodaj odtwarzacz',
      selection: 'Zaznaczenie',
      export: 'Eksport do Tailwind'
    },
    ai: {
      recorded: 'Nagrana tura',
      play: 'Odtwórz',
      replay: 'Odtwórz ponownie',
      request: 'Dodaj obok odtwarzacza kolejkę „Up next”.',
      reasoning:
        'Odtwarzacz stoi sam w ramce hero, która układa dzieci w rzędzie, więc dodana tam karta trafi tuż obok. Powiążę tło, promień i kolory tekstu karty ze zmiennymi Theme, których używa odtwarzacz, żeby przełączała się razem z nim między ciemnym a jasnym, i wypiszę trzy utwory, każdy z małą okładką, tytułem i wykonawcą.',
      reply:
        'Obok odtwarzacza jest teraz karta **Up next** z trzema utworami. Kolory i promień pochodzą ze zmiennych Theme, więc podąża za odtwarzaczem między ciemnym a jasnym.'
    },
    collab: {
      you: 'Ty',
      yourScreen: 'Twój ekran',
      theirScreen: 'Ekran Sama',
      askAgent: 'Poproś agenta'
    },
    sdk: {
      install: 'Instalacja'
    }
  },
  download: {
    title: 'Pobierz OpenPencil',
    lede: 'Aplikacja desktopowa na macOS, Windows i Linux. Darmowa i otwartoźródłowa, bez rejestracji.',
    version: 'Wersja {version}, wydana {date}',
    forPlatform: 'Pobierz na {platform}',
    moreFiles: 'Więcej plików dla {platform}',
    releaseNotes: 'Informacje o wydaniu',
    yourSystem: 'Twój system',
    arch: {
      appleSilicon: 'Apple Silicon',
      intel: 'Intel',
      x64: 'x64',
      arm: 'ARM'
    },
    formats: {
      dmg: 'Obraz dysku',
      exe: 'Instalator',
      msi: 'Do instalacji zarządzanych',
      appimage: 'Działa na większości dystrybucji',
      deb: 'Debian, Ubuntu',
      rpm: 'Fedora, openSUSE'
    },
    requirements: 'Wymagania systemowe',
    allTitle: 'Wszystkie pliki',
    checksums: 'Sumy kontrolne SHA-256',
    onGitHub: 'Wydanie na GitHubie',
    unavailable:
      'Nie udało się wczytać listy plików. Wszystkie pliki są na stronie wydań na GitHubie.',
    others: {
      title: 'Inne sposoby',
      homebrew: {
        title: 'Homebrew',
        detail:
          'Podpisana aplikacja na macOS z oficjalnego casku. Homebrew sprawdza każdą aktualizację, więc może trafić tam nieco później niż tutaj.'
      },
      web: {
        title: 'W przeglądarce',
        detail: 'Ten sam edytor na cloud.openpencil.dev, bez instalacji.',
        action: 'Otwórz aplikację webową'
      },
      cli: {
        title: 'Wiersz poleceń',
        detail: 'Przeglądaj, eksportuj, sprawdzaj i skryptuj pliki .fig bez otwierania aplikacji.'
      },
      source: {
        title: 'Ze źródeł',
        detail: 'Zbuduj aplikację samodzielnie z Bun i Rust.',
        action: 'Instrukcja budowania'
      }
    },
    nightly: {
      badge: 'Nightly',
      title: 'Wypróbuj to, co nadchodzi',
      lede: 'Wersje nightly powstają każdej nocy z najnowszego kodu, więc nowe funkcje trafiają do nich od razu.',
      caveats: [
        'Wersja nightly nie przechodzi testów wydania i może nie działać; rób kopie swojej pracy.',
        'Masz już aplikację? Zamiast pobierać, wybierz Nightly w Ustawienia → Aktualizacje → Kanał aktualizacji.',
        'Wersja nightly aktualizuje się do kompilacji z następnej nocy. Aby wrócić, wybierz tam Stabilna.'
      ],
      onGitHub: 'Najnowsza wersja nightly na GitHubie'
    }
  }
}
