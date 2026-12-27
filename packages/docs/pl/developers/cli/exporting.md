---
title: Eksport
description: Eksport zawartości dokumentu do obrazów, PDF, PowerPointa, `.fig`, JSX, HTML lub historyjek Storybook, z zasadami podmiany czcionek dla eksportu rastrowego i PDF.
---

# Eksport

Eksportuj projekty z terminala — jako obrazy rastrowe, grafikę wektorową, PDF, edytowalny PowerPoint, wycinki `.fig`, kod JSX, HTML albo historyjki Storybook.

## Eksport obrazów {#image-export}

```sh
openpencil export design.fig                           # PNG (domyślnie)
openpencil export design.fig -f jpg -s 2 -q 90        # JPG, skala 2×, jakość 90
openpencil export design.fig -f webp -s 3             # WEBP, skala 3×
openpencil export design.fig -f svg                   # wektorowy SVG
openpencil export design.fig -f pdf                   # PDF
openpencil export design.fig -f pptx                  # edytowalny PowerPoint
openpencil export design.fig -f fig --page "Page 1"   # jedna strona jako .fig
openpencil export design.fig -f fig --node 1:23        # jeden węzeł jako .fig
openpencil export design.fig -f html --css tailwind    # fragment HTML z klasami Tailwind
openpencil export design.fig -f react --node 1:23      # jedna warstwa jako komponent React
```

Opcje:

- `-f` — format: `png`, `jpg`, `webp`, `svg`, `pdf`, `pptx`, `jsx`, `html`, `vue`, `react`, `fig`, `storybook`
- `-s` — skala eksportu (domyślnie `1`)
- `-q` — jakość: `0`–`100` (tylko JPG i WEBP)
- `-o` — ścieżka wynikowa
- `--page` — nazwa strony albo `--page-id` — identyfikator strony
- `--node` — identyfikator konkretnego węzła

## Zasady podmiany czcionek {#font-substitution-policy}

Przy eksporcie z pliku do PNG, JPG, WEBP i PDF oraz w `openpencil convert` możesz wybrać, co się dzieje z brakującymi lub podmienionymi czcionkami:

```sh
openpencil export design.fig -f pdf --font-policy strict
openpencil export design.fig -f png --font-policy warn
openpencil export design.fig -f webp --font-policy allow
openpencil convert design.pen --font-policy strict
```

- `warn` (domyślnie) — zgłasza podmiany i kontynuuje eksport.
- `strict` — kończy działanie z niezerowym kodem wyjścia, jeśli przygotowanie czcionek nie potrafi wiernie odnaleźć żądanych krojów.
- `allow` — eksportuje bez dodatkowego sprawdzania wierności czcionek.

Najpierw uruchom [`openpencil fonts`](/developers/cli/inspecting#font-diagnostics), aby sprawdzić, których krojów to dotyczy. Przygotowanie eksportu może korzystać ze skonfigurowanych dostawców czcionek, więc jego wynik może różnić się od diagnostyki samego pliku offline.

`convert` wczytuje czcionki dla plików `.pen`, draw.io i Mermaid, które zapisują zamiar układu, a nie rozmiary: przed zapisem układa je ponownie, mierząc tekst ich własnymi czcionkami, więc `strict` zatrzymuje polecenie, zanim cokolwiek zostanie zapisane. Schemat blokowy Mermaid (`.mmd` lub `.mermaid`) jest układany podczas odczytu, a jego tekst mierzony czcionkami, którymi jest rysowany.

Te zasady nie dotyczą eksportu z uruchomionej aplikacji ani eksportu do SVG, PowerPointa, JSX, HTML i `.fig`. Sprawdzają, czy czcionki zostały odnalezione, a nie pełną zgodność wizualną z Figmą.

## Eksport JSX {#jsx-export}

Eksport jako JSX z klasami narzędziowymi Tailwind:

```sh
openpencil export design.fig -f tailwind-jsx    # albo: -f jsx --style tailwind
```

Wynik:

```html
<div className="flex flex-col gap-4 p-6 bg-white rounded-xl">
  <p className="text-2xl font-bold text-[#1D1B20]">Card Title</p>
  <p className="text-sm text-[#49454F]">Description text</p>
</div>
```

Obsługiwany jest też `--style openpencil`, czyli własny format JSX OpenPencil (zobacz [JSX renderer](../jsx-renderer)).

## Eksport HTML {#html-export}

Eksport jako fragment HTML, domyślnie ze stylami inline, albo z klasami narzędziowymi Tailwind:

```sh
openpencil export design.fig -f html
openpencil export design.fig -f html --css tailwind
```

`--html standalone` tworzy dokument HTML, który można otworzyć w przeglądarce, ze stylami resetującymi i opakowaniem strony. Samodzielny HTML służy do wygodnego przekazania wyglądu i kodu, a nie do zastąpienia renderera z dokładnością co do piksela:

```sh
openpencil export design.fig -f html --html standalone --css inline
openpencil export design.fig -f html --html standalone --css tailwind
openpencil export design.fig -f html --html standalone --css tailwind --assets external
```

Samodzielny wynik z Tailwind jest kompilowany podczas eksportu, więc nie zależy od przeglądarkowego środowiska Tailwind. `--assets external` zapisuje CSS i wyodrębnione obrazy obok pliku HTML. `--fonts assets` razem z zewnętrznymi zasobami wyszukuje czcionki tekstu SceneGraph wykryte w dokumencie przez skonfigurowanych w OpenPencil dostawców czcionek internetowych i tworzy lokalne pliki `@font-face`.

Eksport HTML jest dostępny w trybie pliku.

### Ruch w eksportowanym kodzie {#motion-in-exported-code}

HTML i Tailwind JSX odtwarzają oś czasu Motion ramki jako CSS: każda animowana warstwa dostaje `animation` trwającą tyle, co oś czasu, powtarzaną, gdy oś czasu się zapętla, i wstrzymaną, gdy nie rusza sama. Wskazywane przez nią `@keyframes` trafiają do arkusza stylów samodzielnej strony, do elementu `<style>` przed fragmentem albo do elementu `<style>` przed JSX. Przesunięcia, obroty i skalowania to właściwości `translate`, `rotate` i `scale`; krycie, rozmiar, narożniki, dopełnienie i odstępy, wypełnienia i efekty to CSS, z którym warstwa jest eksportowana w każdej klatce kluczowej. Każdy odcinek ma wygładzanie swojej klatki kluczowej, a zmienna typu Easing jest zapisywana jako jej token (`var(--ease-out, …)`); odcinek, którego CSS nie potrafi tak wygładzić, na przykład odcinek jednej ścieżki przecięty klatką kluczową innej ścieżki tej samej właściwości, jest zapisywany jako próbki. Wektor, którego kształty mają jedno wspólne pełne wypełnienie i jeden obrys, animuje je na swoim `<svg>`, po którym kształty je dziedziczą. Przycięcie ścieżki na wektorze lub linii rysuje część obrysu tak jak płótno: obrys biegnie wzdłuż ścieżki, wyśrodkowany, a nie z obrysu zapisanego dla całej linii, z kreskami na długości 1, które obrys z własnymi kreskami traktuje jako maskę. Stagger tekstu porusza każdy fragment (znak, słowo albo akapit) jako osobny blok inline od jego kroku; stagger linii porusza tekst jako całość, bo linie są znane dopiero wtedy, gdy strona ułoży tekst. Pola 3D (głębia, obrót wokół osi X i Y, perspektywa) nie są eksportowane, bo płótno też ich jeszcze nie rysuje.

Odtwarzają się też animacje slajdu. Krok każdej warstwy (zanikanie albo wsunięcie lub wysunięcie z boku) ma własne klatki kluczowe na czas kroku: krok odtwarzany przy pojawieniu się slajdu rusza od razu, a krok czekający na prelegenta jest wstrzymany, dopóki kliknięcie slajdu albo →, Space lub Enter nie uruchomi następnego kroku. Eksport HTML zawiera do obsługi tych kliknięć mały skrypt inline; Tailwind JSX odtwarza tylko pierwszy krok.

Prezentacja wyeksportowana w całości jako samodzielna strona (`openpencil export deck.deck -f html --html standalone`) jest stroną, która ją prezentuje: slajdy niepominięte, po jednym, dopasowane do okna, począwszy od slajdu wskazanego w adresie (`#3`). Kliknięcie, →, Space lub Enter odtwarza następny krok animacji slajdu albo przechodzi dalej przez przejście slajdu (wypchnięcie, przeniesienie, wsunięcie i wysunięcie albo przenikanie, z ustawionym wygładzaniem; Smart animate odtwarza się jak przenikanie); ← wraca do poprzedniego slajdu w stanie, w jakim się skończył. Przejście z opóźnieniem After delay przechodzi dalej samo, a przy ograniczonym ruchu każde przejście jest cięciem. Prezentacja wyeksportowana jako fragment albo pojedynczy slajd to slajdy w obecnej postaci, z których każdy odtwarza swoje animacje.

### Tokeny w eksportowanym kodzie {#tokens-in-exported-code}

HTML i Tailwind JSX zapisują właściwości powiązane ze zmiennymi jako tokeny projektowe, z których pochodzą: wypełnienie powiązane z `Primary` to `background-color: var(--color-primary)`, a w Tailwind `bg-primary` albo `bg-(--name)` dla tokenu spoza przestrzeni nazw Tailwind. Warstwa ustawiona na inny tryb dostaje atrybut tego trybu, na przykład `data-theme="dark"`, dzięki czemu tokeny rozwiązują się tak, jak rysuje je płótno.

Wartość pozostaje dosłowna tam, gdzie CSS by jej nie odtworzył: warstwa nie rysuje już wartości zmiennej, token nie ma jednostki tam, gdzie potrzebna jest długość, albo warstwa leży w trybie, który może wybrać tylko jego własny warunek, na przykład zapytanie `@media`. Samodzielny HTML zawiera arkusz stylów z używanymi tokenami; dla fragmentów i JSX wygeneruj go poleceniem `openpencil tokens` (poniżej).

## Tokeny projektowe {#design-tokens}

Zapisz zmienne dokumentu jako niestandardowe właściwości CSS:

```sh
openpencil tokens design.fig > tokens.css
openpencil tokens design.fig --format tailwind > theme.css
openpencil tokens design.fig --collection Theme --type COLOR
```

Tryb domyślny każdej kolekcji trafia do `:root`. Każdy inny tryb nadpisuje różniące się wartości pod swoim warunkiem: `[data-theme="dark"]` dla trybu Dark kolekcji Theme albo selektorem lub zapytaniem `@media`, które wskazuje tryb. Aliasy pozostają odwołaniami `var()` i są deklarowane ponownie w każdym trybie, który zmienia ich cel, więc przełączenie `data-theme` na dowolnym elemencie zmienia styl wszystkiego, co na nim zbudowano.

```css
:root {
  --color-blue-500: #3b82f5;
  --color-primary: var(--color-blue-500);
}

/* Theme: Dark */
[data-theme='dark'] {
  --color-primary: var(--color-blue-300);
}
```

`--format tailwind` umieszcza tokeny z przestrzenią nazw Tailwind v4 (`--color-*`, `--spacing-*`, `--radius-*`, `--text-*`, …) w `@theme`, dzięki czemu działają `bg-primary` i `rounded-card`, oraz dodaje `@custom-variant` dla każdego trybu, więc `dark:bg-surface` podlega temu samemu warunkowi. Zaimportuj plik po `@import "tailwindcss";`. Nazwy pochodzą ze składni kodu zmiennej, gdy wskazuje ona niestandardową właściwość (`--x` lub `var(--x)`), a w przeciwnym razie z nazwy i typu zmiennej: kolor `Blue/500` to `--color-blue-500`.

Tokeny, których nie da się zapisać, na przykład zmienne logiczne albo warunek niebędący selektorem ani zapytaniem, są wypisywane na stderr i pomijane. Polecenie działa w trybie pliku i z uruchomioną aplikacją.

### Tokeny projektowe W3C {#w3c-design-tokens}

`--format dtcg` zapisuje zmienne i style jako [tokeny projektowe W3C](https://www.designtokens.org/tr/2025.10/format/) do folderu:

```sh
openpencil tokens design.fig --format dtcg --out tokens
```

Każdy tryb kolekcji to jeden plik, `Theme/Light.tokens.json` i `Theme/Dark.tokens.json`, w kształcie, który Figma importuje jako tryb: długości w `px`, czasy w `s`, wartości logiczne jako liczby oznaczone `com.figma.type`, a aliasy do innej kolekcji wskazują ją w `com.figma.aliasData`. Style tekstu i efektów stają się tokenami typografii i cienia w `styles.tokens.json`, trzymanymi osobno, bo import Figmy odrzuca tokeny złożone; pole stylu powiązane ze zmienną, na przykład rozmycie cienia, jest zapisywane jako odwołanie do tokenu tej zmiennej i odczytywane z powrotem jako powiązanie. OpenPencil zapisuje też, w której kolekcji jest zmienna każdego powiązanego pola, więc ścieżka wspólna dla dwóch kolekcji wraca do właściwej; eksport ostrzega o takich odwołaniach, bo inne narzędzia nie potrafią odróżnić tych zmiennych. Styl efektu bez widocznego cienia nie ma tokenu, więc jego powiązane rozmycie nie jest zapisywane. `tokens.resolver.json` to resolver DTCG, który przełącza tryby każdej kolekcji i nakłada pozostałe, dla narzędzi takich jak Style Dictionary. Własne pola OpenPencil, takie jak jednostka `rem` tokenu, nazwa CSS, zakresy czy wyrażenie `clamp()`, oraz warunek każdego trybu trafiają do `$extensions["dev.openpencil"]`, więc eksport wczytuje się z powrotem dokładnie.

Pliki tokenów zaimportujesz do dokumentu narzędziem `import_design_tokens`, przekazując ścieżkę i treść każdego pliku:

```sh
openpencil tool call import_design_tokens design.fig --args-file tokens.json --write
```

Narzędzie wczytuje pliki trybów pogrupowane w folderach, resolver razem z plikami, do których się odwołuje, albo plik Tokens Studio z `$themes`. Kolekcje i tryby o istniejących nazwach oraz zmienne i style o tych samych nazwach są aktualizowane; reszta jest dodawana, a nic nie jest usuwane. Wynik wymienia, co dodano, zaktualizowano i pominięto, z powodem każdego pominięcia.

## Eksport komponentów {#component-export}

Zapisz warstwy jako komponenty Vue lub React, czyli kod pokazywany w panelu Kod, do folderu:

```sh
openpencil export design.fig -f vue                          # każda warstwa najwyższego poziomu pierwszej strony w ./design-vue/
openpencil export design.fig -f react --node 1:23 -o src/components
openpencil export design.fig -f react --css tailwind --page "Components"
```

Zestaw komponentów staje się jednym komponentem z wariantami jako właściwościami (props); komponent z zachowaniem jest zbudowany na Reka UI (Vue) lub Radix (React). `--css inline` (domyślnie) daje każdemu komponentowi arkusz stylów: `<style>` z zakresem w Vue i moduł CSS w React; `--css tailwind` zapisuje klasy narzędziowe; `--css tailwind-variants` zapisuje je w jednym wywołaniu `tv()`, które wybiera je według właściwości komponentu (jego kształt opisuje [Eksport do Storybook](#storybook-export)). Tokeny i ruch są zapisywane tak jak w [eksporcie HTML](#tokens-in-exported-code). W trybie aplikacji podaj `--node`. Narzędzie MCP `export_code` zwraca te same pliki.

## Eksport do Storybook {#storybook-export}

Polecenie generuje jeden plik CSF3 `.stories.ts` dla każdego zestawu komponentów lub komponentu:

```sh
openpencil export design.fig -f storybook                      # historyjki React w ./design-stories/
openpencil export design.fig -f storybook --framework vue -o src/stories
openpencil export design.fig -f storybook --css tailwind     # komponenty ze stylami Tailwind
openpencil export design.fig -f storybook --css tailwind-variants  # klasy wybierane według props przez tv()
openpencil export design.fig -f storybook --framework html --page "Components"
openpencil export design.pen -f storybook -o src/stories --watch  # ponowny eksport po każdym zapisie
openpencil export 'src/**/*.pen' -f storybook --beside --watch    # historyjki obok każdego projektu
openpencil export design.fig -f storybook --rules stories.json    # historyjki i tytuły według reguł
```

### Mniej historyjek na pasku bocznym {#fewer-stories-in-the-sidebar}

Każdy plik historyjek zaczyna się od historyjki `Default`, czyli wariantu, który projekt pokazuje w spoczynku, ze wszystkimi kontrolkami. Każda inna historyjka wariantu lub stanu ma tag `variant`, a każdy plik — tagi `openpencil` i `page:<page>`, na przykład `page:icons`. Filtr paska bocznego Storybooka wybiera według tych tagów, a `.storybook/main.ts` może ustawić, co jest domyślnie widoczne, na przykład jedna historyjka na komponent i bez strony ikon:

```ts
const config: StorybookConfig = {
  // …
  tags: {
    variant: { defaultFilterSelection: 'exclude' },
    'page:icons': { excludeFromSidebar: true }
  }
}
```

### Historyjki i tytuły według reguł {#stories-and-titles-by-rule}

O tym, czego nie załatwią tagi, na przykład o pominięciu komponentów albo rozłożeniu zestawu ikon jako galerii, decyduje plik reguł. Eksport wczytuje `openpencil.stories.json` z katalogu roboczego, jeśli tam jest, albo plik wskazany przez `--rules`, a podczas obserwacji robi to przy każdym eksporcie:

```json
{
  "rules": [
    { "match": "**", "title": "Design system/{page}/{name}" },
    { "match": "Icons/**", "stories": "gallery" },
    { "match": "**/_*", "stories": "none" }
  ]
}
```

Reguła dotyczy każdego pliku historyjek, którego ścieżka `<page>/<name>` pasuje do jej wzorca glob, według nazw w dokumencie: nazwy strony i nazwy zestawu komponentów lub komponentu albo przedrostka komponentów nazwanych z ukośnikami, na przykład `Icons/icon`. Każda pasująca reguła jest stosowana po kolei, więc późniejsza reguła nadpisuje wcześniejszą, każde pole osobno. `generate: false` zachowuje statyczne historyjki w eksporcie Vue lub React tam, gdzie wygenerowany zostałby komponent, na przykład dla zestawu ikon. `stories` może mieć wartość `variants` — historyjka na każdy wariant lub stan, tak jak bez reguł; `single` — sama historyjka `Default`; `gallery` — `Default` oraz historyjka `Gallery`, która rozkłada wszystkie warianty z ich nazwami, dla statycznych historyjek; albo `none`, które pomija plik. `title` to tytuł pliku, w którym `{document}`, `{page}`, `{name}` i `{path}` (tytuł, jaki plik miałby bez reguły) są wypełniane; tytuły, które wyjdą takie same, są rozróżniane tak jak zawsze. Reguły dopasowują nazwy z dokumentu, nigdy zmieniony tytuł, więc zmiana tytułu pliku nie zmienia tego, które reguły go dotyczą.

### Projekty obok historyjek {#designs-next-to-their-stories}

Trzymaj plik projektu komponentu w folderze komponentu i eksportuj z `--beside`: historyjki każdego dokumentu, obrazy projektu i manifest `.openpencil-stories.json` trafiają do folderu tego dokumentu, obok kodu komponentu. Wzorzec `stories` w `.storybook/main.ts`, na przykład `../src/**/*.stories.ts`, znajdzie je wtedy bez dodatkowej konfiguracji.

Możesz podać kilka dokumentów albo ujęty w cudzysłów wzorzec, na przykład `'src/**/*.pen'`, który OpenPencil rozwija samodzielnie (Node.js 22 lub nowszy). Kilka dokumentów wymaga `--beside` albo `--output`, a `--page` działa tylko z jednym dokumentem. Dokumenty są eksportowane kolejno, a gdy któryś się nie powiedzie, pozostałe nadal są eksportowane, po czym polecenie kończy się błędem. `--watch` obserwuje każdy dopasowany dokument; dokument utworzony po rozpoczęciu obserwacji wymaga ponownego uruchomienia polecenia.

Tytuły historyjek pochodzą z nazwy pliku dokumentu, a potem ze strony, gdy komponenty są na więcej niż jednej stronie: `pricing.fig` daje `pricing/Plan picker`, więc dokumenty eksportowane razem nie mieszają swoich historyjek. Każdy wariant zestawu komponentów staje się historyjką, a jego właściwości wariantów — kontrolkami `select`, więc zmiana kontrolki pokazuje odpowiedni wariant. Zestaw z zachowaniem dostaje zamiast tego własne właściwości kontrolki: Switch lub Checkbox ma wartość logiczną `checked`, Toggle — `pressed`, Collapsible — `open`, `disabled`, gdy zestaw rysuje stan wyłączony, oraz `invalid`, gdy zestaw kontrolki formularza rysuje stan nieprawidłowy; najechanie, naciśnięcie i fokus pozostają osobnymi historyjkami. Samodzielne komponenty nazwane z ukośnikami, takie jak `Button/Primary` i `Button/Secondary`, trafiają do jednego pliku `Button` z kontrolką `Variant`. Kombinacja, dla której projekt nie ma wariantu, zgłasza w Storybooku nazwany błąd zamiast pokazywać inny wariant.

Historyjki renderują komponent jako HTML ze stylami inline, tak jak `-f html`, więc nie potrzebują środowiska OpenPencil; `--framework` (`react`, `vue` lub `html`) zmienia tylko opakowanie oraz import `Meta`/`StoryObj` z `@storybook/react-vite`, `@storybook/vue3-vite` lub `@storybook/html-vite`. Tekst używa rodzin czcionek dokumentu: eksport pobiera ich pliki od dostawców czcionek internetowych używanych przez edytor do `openpencil/<document>/` razem z plikiem `fonts.css`, który importuje każdy plik historyjek, więc historyjki rysują tymi czcionkami, nigdy najpierw czcionką zastępczą. Trafiają tam też zmienne projektu, jako niestandardowe właściwości w pliku `tokens.css` importowanym przez każdy plik historyjek, więc style powiązane ze zmiennymi rozwiązują się tak, jak rysuje je projekt. Rodzina, której nie ma żaden dostawca, na przykład Menlo, przechodzi na czcionki przeglądarki, o czym eksport ostrzega; `--fonts none` nie dołącza plików czcionek. Statyczne historyjki nie eksportują jeszcze właściwości tekstowych, logicznych ani zamiany instancji.

Z `--framework vue` lub `--framework react` każdy zestaw komponentów i samodzielny komponent staje się zamiast tego prawdziwym komponentem: `<Name>.vue` lub `<Name>.tsx` z `<Name>.module.css` (z `--css tailwind` — klasy narzędziowe Tailwind w znacznikach, a stany jako warianty, na przykład `data-[state=checked]:`, dla projektu budującego Tailwind v4; z `--css tailwind-variants` — te same klasy w jednym wywołaniu `tv()` z `tailwind-variants` obok komponentu, ze slotem na każdą warstwę, zmianami wprowadzanymi przez każdą wartość właściwości wariantu w `variants` i wyglądem narysowanym dla kilku właściwości naraz w `compoundVariants`, więc komponent wybiera klasy według swoich właściwości i dołącza klasę od wywołującego do swojego korzenia). Wyjątkiem są komponenty nazwane z ukośnikami, zgrupowane w jednym pliku, oraz te, dla których reguła ustawia `"generate": false` — one zachowują statyczne historyjki. Komponent bez zachowania składa się z własnych elementów projektu: jego korzeniem jest element, który rysuje projekt, `div` dla ramki, i przyjmuje on właściwości tego elementu, takie jak `onClick` i `class`. Jego właściwości wariantów są właściwościami ustawianymi jako atrybuty `data-*`, więc wariant `State=hover` jest właściwością jak każda inna; jego właściwości logiczne to właściwości typu boolean, które pokazują lub ukrywają powiązane z nimi warstwy; a jego właściwości slotów to treść wyświetlana zamiast treści projektu: nazwany `<slot>` w Vue i właściwość `ReactNode` w React, z treścią projektu jako wartością zastępczą. Komponent, którego zachowaniem jest Button, Switch, Checkbox, Toggle, Collapsible, Tabs, Radio group, Toggle group, Accordion, Slider, Progress, Number field, Text field lub Textarea, jest zbudowany na Reka UI albo na pakiecie `radix-ui` od Radix UI, a jego stany interakcji, takie jak najechanie i wyłączenie, stają się prawdziwymi stylami `:hover` i `data-disabled`. Kontrolka formularza, której zestaw rysuje stan nieprawidłowy, przyjmuje właściwość `invalid`, która ustawia `aria-invalid` na kontrolce wypełnianej przez użytkownika (polu input albo korzeniu przełącznika, pola wyboru lub przycisku opcji) i `data-invalid` na korzeniu, od którego zależą jej style stanu nieprawidłowego. Jej warianty są kompilowane do arkusza stylów opartego na stanach ustawianych przez Reka i Radix (`data-state`, `data-disabled`, najechanie i fokus), a każda inna właściwość wariantu jest właściwością, którą komponent ustawia jako atrybut `data-*`. W Vue wartość kontrolki to `v-model`, na przykład `checked` lub `open`; w React komponent przyjmuje właściwości korzenia Radix, takie jak `checked`, `defaultChecked` i `onCheckedChange`. Pole tekstowe lub Textarea w obu frameworkach umieszcza przekazane atrybuty, takie jak `name`, `required` czy `aria-invalid`, na swoim polu input, a `class` na korzeniu. Jego właściwości tekstowe to właściwości typu string z domyślną wartością w postaci słów z projektu, rysowane przez powiązane z nimi warstwy, z kontrolką tekstową w historyjkach.

Tabs przyjmują otwartą kartę jako `value` (`v-model:value` albo `defaultValue` i `onValueChange` w React), nazwaną słowami każdego wyzwalacza w postaci sluga, na przykład `account` lub `password`, i zaczynają od pierwszej. Każdy wyzwalacz i jego panel to części `Tabs` z Reka lub Radix otaczające warstwy projektu; każdy wyzwalacz wygląda jak pozostałe wyzwalacze w projekcie i przyjmuje wygląd pierwszego, gdy jego karta jest aktywna, a historyjki dostają kontrolkę `select` i historyjkę na każdą kartę. Radio group, Toggle group lub Accordion zapisuje dwa komponenty: grupę, która wybiera jeden element w ten sam sposób, zaczynając od elementu włączonego w projekcie, oraz `<Group>Item` z zestawu komponentów jej elementów, zbudowany jako prymityw elementu grupy (`RadioGroupItem`, `ToggleGroupItem` albo `AccordionItem` z wyzwalaczem w nagłówku) i przyjmujący reprezentowaną przez siebie wartość `value`. Grupa używa go raz na każdy element w swoim slocie elementów, z wartością każdego elementu, nazwaną według jego właściwości etykiety, a w przeciwnym razie według jego słów, oraz z jego wartościami tekstowymi. Slider, Progress lub Number field wiąże swoją liczbę jako `value` (`v-model:value` albo `defaultValue` w React, lista dla suwaka Radix) w zakresie ustawionym przez zachowanie, zaczynając od wartości z projektu; zakres i uchwyt suwaka oraz wskaźnik postępu pomijają położenie, w którym rysuje je projekt, bo ustala je wartość, a historyjki dostają kontrolkę zakresu i historyjkę na każdym końcu. Text field lub Textarea rysuje swoją warstwę tekstową jako natywny `input` lub `textarea` wiążący `value`, który w React przyjmuje właściwości komponentu; gdy projekt rysuje pole wypełnione i puste, słowa pustego pola stają się placeholderem, a jego wygląd wyglądem placeholdera, a wygląd wypełniony jest widoczny, gdy pole zawiera tekst. W Vue pole input i przyciski krokowe rysuje number field z Reka UI; Radix go nie ma, więc w React jest to natywne pole liczbowe, którego przyciski krokowe zmieniają wartość o krok i które po opuszczeniu wraca w swój zakres. Fokus na uchwycie suwaka lub polu input rysuje stan fokusu kontrolki. Radio jest generowany tylko jako element grupy; Toggle lub Collapsible użyty samodzielnie nadal staje się osobnym komponentem.

Wewnątrz wygenerowanego komponentu instancja innego komponentu wygenerowanego w tym samym eksporcie używa tego komponentu, zamiast rysować jego warstwy: `<Switch>` importowany z `./Switch.vue` lub `./Switch`, ustawiony na wariant, tekst oraz wartości `disabled` i `invalid`, które pokazuje instancja. Kontrolka, którą projekt rysuje jako włączoną, na przykład zaznaczony przełącznik, zaczyna włączona i pozostaje interaktywna: lokalny `ref` powiązany przez `v-model` w Vue, `defaultChecked` w React. Rodzic tylko ją umieszcza, więc kontrolka zachowuje własny wygląd i style stanów. Komponentu używa tylko instancja, która rysuje się dokładnie jak jej wariant, poza wartościami właściwości i miejscem, w którym umieszcza ją rodzic; instancja z tekstem zmienionym bez właściwości, własnym wypełnieniem lub innymi zmianami rysuje własne warstwy, więc historyjka zachowuje to, co pokazuje projekt. Instancje komponentów, które nie są eksportowane albo są eksportowane tylko jako statyczne historyjki, są rysowane jak dotąd. Właściwość wariantu, której wartość domyślną dokument zostawia pustą, zaczyna od wariantu domyślnego, czyli tego w lewym górnym rogu zestawu, od którego zaczynają się jego historyjki. Ikona umieszczona z zestawu, o ile jej ścieżki nie były edytowane, to komponent Iconify, `<Icon icon="lucide:bell">` z `@iconify/vue` lub `@iconify/react`, który wczytuje ikonę, gdy jest wyświetlana.

Warstwa wypełniona shaderem odtwarza go za swoją zawartością przez `<Shader>` z biblioteki `shaders`, z `shaders/vue` lub `shaders/react`, gdzie każdy efekt jest elementem potomnym z właściwościami presetu i wyłączoną telemetrią (`disableTelemetry`); przeglądarki bez WebGPU nie pokazują w tym miejscu niczego.

Warstwa poruszająca się na osi czasu Motion swojej ramki odtwarza ją biblioteką Motion: `motion.div` (albo własny znacznik warstwy) z `motion-v` w Vue lub `motion/react` w React, z `animate` zawierającym klatki kluczowe każdej wartości i `transition` z ich czasami, wygładzaniem i czasem trwania osi czasu, powtarzanym, gdy oś czasu się zapętla. Przesunięcia, obroty i skalowania to własne właściwości Motion `x`, `y`, `rotate`, `scaleX` i `scaleY`, każda z własnym czasem; sprężyna między klatkami kluczowymi jest funkcją wygładzania `(t) => …`, czyli oscylatorem, który oś czasu dopasowuje do tego odcinka. Warstwa rysowana przez część Reka lub Radix zachowuje tę część i nie jest animowana. Farba wektora animuje się na jego `motion.svg`, przycięcie ścieżki jako `strokeDasharray` tego rysunku na kształtach o długości 1, a każdy fragment staggera tekstu to `motion.span` odtwarzający swój krok. Żadna warstwa nie zachowuje CSS `animation`, bo komponent nie zapisuje `@keyframes`. Pola 3D nie są eksportowane także tutaj.

Jego historyjki renderują komponent, a funkcja play klika kontrolkę i sprawdza jej stan; funkcja play nakładki otwiera ją z wyzwalacza — naciśnięciem albo, dla podpowiedzi i karty po najechaniu, wskaźnikiem — znajduje jej zawartość na stronie, z elementem dla menu lub listy wyboru, i zamyka ją klawiszem Escape. Projekt Storybook wymaga więc zainstalowanego `reka-ui` lub `radix-ui`, a także `@iconify/vue` lub `@iconify/react`, gdy komponenty zawierają ikony, `shaders`, gdy warstwy są wypełnione shaderami, oraz `motion-v` lub `motion`, gdy warstwy poruszają się na osi czasu Motion.

Historyjki zawierają wpisy `parameters.design` dla [`@storybook/addon-designs`](https://github.com/storybookjs/addon-designs):

- **OpenPencil** — gdy ścieżka dokumentu leży w bieżącym katalogu, [odnośnik `openpencil://`](../url-scheme), który otwiera dokument w aplikacji na komputer i zaznacza wariant albo jego zestaw komponentów, gdy inna warstwa ma taką samą nazwę jak wariant. Schemat adresuje warstwy po nazwie, więc historyjka, której nazwy wariantu i komponentu są współdzielone z innymi warstwami, nie dostaje odnośnika.
- **Design** — obraz PNG wariantu w skali 2×, zapisany w `<Name>.design/` obok historyjki i wskazany przez `new URL(…, import.meta.url)`, dzięki czemu Vite dołącza go do paczki. Skopiuj ten parametr do historyjki własnego komponentu, aby porównać implementację z projektem. `--no-design-images` pomija renderowanie; podmiana czcionek podlega `--font-policy`, tak jak w eksporcie rastrowym.

`-o` wskazuje katalog wyjściowy. Znajdujący się tam manifest `.openpencil-stories.json` zapisuje, który dokument (jako ścieżkę względną względem katalogu wyjściowego) i która strona wygenerowały każdą historyjkę i obraz projektu; zatwierdzaj go razem z historyjkami. Eksport zastępuje pliki wygenerowane tam wcześniej z tego samego dokumentu, także dla komponentów usuniętych lub przemianowanych od tego czasu; z `--page` tylko pliki tej strony. Zanim cokolwiek zmieni, odmawia nadpisania każdego innego pliku — ręcznie napisanej historyjki, historyjki innego dokumentu lub zbłąkanego obrazu. Eksport jednej strony, w którym nazwy plików przesunęły się na historyjki innej strony, wymaga pełnego eksportu. Bez manifestu istniejące historyjki są traktowane jak cudze, więc usuń je przed ponownym eksportem. `--watch` utrzymuje działanie polecenia i ponawia eksport po każdym zapisie dokumentu, dzięki czemu gorące przeładowanie Storybooka podąża za projektem; zapis, którego nie da się odczytać, jest zgłaszany, a obserwacja trwa dalej. Brakująca strona z `--page` lub podmiana czcionki przy `--font-policy strict` nadal kończy polecenie.

## Tryb aplikacji {#live-app-mode}

Nie podawaj pliku, aby eksportować z uruchomionej aplikacji:

```sh
openpencil export -f png                       # każda warstwa pierwszej strony aktywnego dokumentu
openpencil export --page "Components" -f png   # każda warstwa innej strony
openpencil export --node 1:23 -f png           # jedna warstwa, na dowolnej stronie
```

`--page` przyjmuje nazwę strony, a `--page-id` identyfikator strony z `openpencil pages`; oba eksportują tę stronę bez przełączania na nią aplikacji. Dodaj `--document-id`, aby eksportować z dokumentu innego niż aktywny.

Tryb aplikacji obsługuje PNG, JPG, WEBP, SVG i PDF. PowerPoint, JSX, HTML, Storybook i `.fig` wymagają podania pliku. Eksport miniatury w trybie pliku nie jest obecnie obsługiwany.
