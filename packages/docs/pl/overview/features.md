# Funkcje

## Pliki Figma

OpenPencil otwiera i zapisuje pliki `.fig` bez wcześniejszej konwersji. Import i eksport korzystają z binarnego kodeka Kiwi używanego przez Figmę: 194 definicje schematu i około 390 pól dla każdego obiektu. Zapisz: <kbd>⌘</kbd><kbd>S</kbd>; Zapisz jako: <kbd>⇧</kbd><kbd>⌘</kbd><kbd>S</kbd>.

**Kopiowanie między Figmą a OpenPencil:** skopiuj obiekty w jednym edytorze i wklej w drugim. Zachowywane są zalewy, obwiednie, automatyczny układ, tekst, efekty, promienie narożników i sieci wektorowe. Wymiana działa w obie strony.

## Rysowanie i edycja

- **Figury:** prostokąt, elipsa, linia, wielokąt i gwiazda.
- **Pióro:** sieci wektorowe, krzywe Béziera i uchwyty stycznych.
- **Tekst:** edycja bezpośrednio na obszarze roboczym i obsługa IME.
- **Formatowanie tekstu:** pogrubienie, kursywa, podkreślenie i przekreślenie wybranych zakresów.
- **Automatyczny układ:** Flexbox i CSS Grid przez Taffy WASM; kierunek, odstępy, wypełnienie, wyrównanie, rozmiary i ścieżki siatki.
- **Komponenty:** tworzenie komponentów i zestawów, egzemplarze, nadpisania oraz automatyczna synchronizacja.
- **Zmienne:** tokeny projektu z kolekcjami, trybami Light i Dark, typami Color, Float, String i Boolean oraz powiązaniami.
- **Sekcje:** kontenery najwyższego poziomu przejmujące przecinające się obiekty.

## Panel właściwości

Zawartość kart „Design”, „Kod”, „AI” i „Sprawdź” zależy od zaznaczenia.

- **Wygląd:** przezroczystość, wspólny lub osobny promień narożników i widoczność.
- **Zalew:** kolor jednolity, gradient liniowy, radialny, kątowy lub diamentowy oraz obraz.
- **Obwiednia:** kolor, grubość, wyrównanie, osobna grubość boków, zakończenia, łączenia i kreskowanie.
- **Efekty:** cień zewnętrzny i wewnętrzny, rozmycie warstwy, tła i pierwszego planu.
- **Typografia:** wybór czcionki z wyszukiwaniem i wirtualnym przewijaniem, odmiana, rozmiar, wyrównanie i formatowanie.
- **Układ:** ustawienia automatycznego układu.
- **Eksport:** skala, format PNG/JPG/WEBP/SVG i podgląd.
- **Kod:** Design JSX i Tailwind JSX dla zaznaczenia; dwukierunkowa edycja Design JSX na żywo aktualizuje kod wraz ze zmianami warstw. Element pod kursorem obrysowuje swoją warstwę na obszarze roboczym, a problemy projektowe są podkreślone przy właściwości, która je powoduje.
- **Sprawdź:** lint projektu na żywo dla strony lub zaznaczenia: niski kontrast, małe obszary dotykowe, niepowiązane kolory, odstępy spoza skali. Znaczniki problemów widać na obszarze roboczym, a zmienną można powiązać jednym kliknięciem ([Checking Designs](/pl/user-guide/checking-designs)).

## Renderowanie

OpenPencil używa Skia przez CanvasKit WASM — tego samego silnika graficznego co Figma:

- gradienty liniowe, radialne, kątowe i diamentowe;
- zalewy obrazami z różnymi trybami skalowania i korektami (ekspozycja, kontrast, nasycenie, temperatura, odcień, światła, cienie);
- pamięć podręczna efektów osobnych obiektów;
- łuki, częściowe elipsy i pierścienie;
- pomijanie obiektów poza widokiem i ponowne użycie pędzli;
- prowadnice przyciągania z uwzględnieniem obrotu;
- linijki z zakresem zaznaczenia;
- minimapa strony w rogu płótna, rysowana z zapisanych miniatur warstw;
- podświetlenie zgodne z rzeczywistą geometrią.

## Cofanie i ponawianie

Można cofnąć tworzenie, usuwanie, przesuwanie, zmianę rozmiaru, właściwości i rodzica, układ oraz zmienne. Skróty: <kbd>⌘</kbd><kbd>Z</kbd> i <kbd>⇧</kbd><kbd>⌘</kbd><kbd>Z</kbd>.

## Strony i dokumenty

Strony można dodawać, usuwać i przemianowywać; każda zachowuje własne położenie i skalę widoku. Wiele dokumentów można otworzyć w kartach.

## Eksport

- **Obrazy:** PNG, JPG i WEBP w skali od 0,5× do 4×.
- **SVG:** figury, tekst z zakresami stylów, gradienty, efekty i tryby mieszania.
- **Tailwind JSX:** HTML z klasami Tailwind v4 dla React lub Vue.
- **Kopiuj jako:** tekst, SVG, PNG albo JSX przez menu kontekstowe.

```sh
openpencil export design.fig -f jsx --style tailwind
```

## Czat AI

Naciśnij <kbd>⌘</kbd><kbd>J</kbd>. Ponad 100 narzędzi tworzy figury, zmienia style i układ, pracuje z komponentami i zmiennymi, wykonuje operacje logiczne, analizuje tokeny projektu i eksportuje zasoby. Można podłączyć Anthropic, OpenAI, Google AI, OpenRouter albo zgodny punkt końcowy. Podstawowy zestaw narzędzi jest domyślnie włączony; pozostałe włączysz w **Ustawienia → Dostęp do narzędzi**.

Wywołania narzędzi pojawiają się na zwijanej osi czasu. Do kontroli wizualnej asystent eksportuje wynik i porównuje go z poleceniem. Wszystkie zmiany AI można cofnąć.

## Serwer MCP

Claude Code, Cursor, Windsurf i inni klienci MCP łączą się z uruchomioną aplikacją, aby odczytywać i zmieniać otwarty dokument. Dostępnych jest ponad 100 narzędzi oraz transporty stdio i HTTP. Do pracy z plikami `.fig` bez aplikacji służy [CLI](/pl/developers/cli/inspecting).

```sh
npm install -g @open-pencil/mcp
```

## CLI

```sh
openpencil tree design.fig              # Drzewo obiektów
openpencil find design.fig --type TEXT  # Wyszukiwanie
openpencil export design.fig -f png     # Eksport
openpencil analyze colors design.fig    # Analiza kolorów
openpencil analyze clusters design.fig  # Powtarzające się struktury
openpencil eval design.fig -c "..."     # Figma Plugin API
```

Wszystkie polecenia obsługują `--json`. Instalacja: `npm install -g @open-pencil/cli` albo `bun add -g @open-pencil/cli`.

## Współpraca w czasie rzeczywistym

Połączenie równorzędne WebRTC nie wymaga centralnego serwera. Udostępnij odnośnik i edytuj dokument wspólnie z innymi osobami, korzystając z kursorów, informacji o obecności, trybu śledzenia i rozmów głosowych z osobami w pokoju.

## Wersja komputerowa i internetowa

**Komputer:** Tauri v2, z instalatorami około 20 MB (AppImage dla Linuksa zawiera więcej i jest większy), dla macOS, Windows i Linux, z menu systemowymi, pracą bez sieci i automatycznym zapisem.

**Internet:** [cloud.openpencil.dev](https://cloud.openpencil.dev), możliwość instalacji jako PWA i interfejs dotykowy.

## Zastępcze ładowanie Google Fonts

Jeśli czcionka nie jest dostępna lokalnie, OpenPencil automatycznie pobiera ją z Google Fonts. Ręczna instalacja nie jest potrzebna.
