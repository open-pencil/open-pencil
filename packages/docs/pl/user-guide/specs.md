---
pageClass: guide
title: Specyfikacje
description: Pisz dokumentację projektu na płótnie w Markdown, z prawdziwymi instancjami komponentów, i przekazuj ją ludziom i agentom jako plik .md.
---

# Specyfikacje

Specyfikacja to dokument, który leży na płótnie obok projektów, które opisuje. Jej tekst to Markdown, a każdy jej blok jest warstwą: nagłówki, akapity, listy, cytaty, kod i instancje twoich komponentów.

<GuideImage name="specs/spec" alt="Specyfikacja obok zestawu komponentów Button: nagłówek, akapit z wartościami dwóch zmiennych, działająca instancja Button, lista zadań i kolekcja Theme jako tabela" />

## Dodawanie specyfikacji

Naciśnij <Keys mac="D" other="D" />, a potem kliknij miejsce, w którym ma się zaczynać specyfikacja. Otworzy się z nagłówkiem gotowym do nadpisania.

Aby zacząć od pliku, upuść plik `.md` na płótno albo wybierz **Plik → Umieść…**. Otwarcie pliku `.md` przez **Plik → Otwórz…** tworzy nowy dokument ze specyfikacją w środku.

## Pisanie w specyfikacji

Kliknij dwukrotnie blok, aby w nim pisać. Kursor trafia tam, gdzie kliknięto, a kliknięcie innego bloku tej samej specyfikacji przenosi do niego. Pogrubienie, kursywa, odnośniki i listy działają tak jak w każdym tekście.

Każdy zmieniony blok zapisuje z powrotem swój Markdown. Bloki, których nie ruszano, zachowują Markdown dokładnie w takiej postaci, w jakiej został napisany.

Podczas pisania klawiatura przenosi między blokami tak jak w dokumencie:

- <Keys mac="Enter" other="Enter" /> dzieli akapit lub nagłówek w miejscu kursora; po nagłówku reszta staje się akapitem. W liście lub cytacie zaczyna nowy element albo wiersz, a w pustym ostatnim wierszu wychodzi do nowego akapitu.
- <Keys mac="⌫" other="Backspace" /> na początku bloku dołącza go do końca bloku powyżej.
- Klawisze strzałek przechodzą do bloku powyżej lub poniżej z pierwszego lub ostatniego wiersza bloku, a do następnego bloku z jego początku lub końca.
- <Keys mac="Tab" other="Tab" /> zagnieżdża element listy pod elementem powyżej, a <Keys mac="⇧ Tab" other="Shift Tab" /> go z powrotem wyciąga.

Wpisz `/` na początku bloku albo po spacji, aby otworzyć menu bloków do wstawienia: typy bloków, separator i komponenty dokumentu. Pisz dalej, aby je filtrować, na przykład `/head` dla nagłówków albo `/butt` dla komponentu Button, a potem naciśnij <Keys mac="Enter" other="Enter" /> albo kliknij wiersz. Pusty blok staje się tym, co wybierzesz; w przeciwnym razie wybór trafia za niego. Po separatorze albo komponencie pojawia się nowy akapit do pisania. <Keys mac="Esc" other="Esc" /> zamyka menu i zostawia wpisany `/`.

<GuideImage name="specs/insert" alt="Menu / specyfikacji: Akapit, trzy nagłówki, listy punktowane, numerowane i lista zadań, Cytat oraz Blok kodu" />

Wpisz skrót na początku akapitu, a po nim spację, aby zamienić akapit w inny blok:

| Wpisz | Aby otrzymać |
| --- | --- |
| `#`, `##`, `###` | Nagłówek 1, 2 lub 3 |
| `-` lub `*` | Lista punktowana |
| `1.` | Lista numerowana |
| `[]` lub `[ ]` | Lista zadań (`[x]` dla odhaczonego elementu) |
| `>` | Cytat |

Podczas pisania w bloku sekcja **Specyfikacja** w panelu **Design** formatuje go tym, co Markdown potrafi zapisać: **Blok** zamienia go w akapit, nagłówek, listę, listę zadań, cytat albo blok kodu, a **Formatowanie tekstu** zmienia zaznaczone słowa na pogrubione, pochylone, przekreślone albo kod. **Odnośnik** tworzy z nich odnośnik. Czcionka, rozmiar i kolor należą do specyfikacji, więc nie są tu dostępne.

Kliknij pole elementu listy zadań, aby go odhaczyć albo odznaczyć; jego Markdown zmienia się na `- [x]` lub `- [ ]`.

Markdown w tekście dostaje swój styl, gdy wpiszesz znak zamykający: `**bold**`, `*italic*`, `~~strikethrough~~` i `` `code` ``. Dalej pisze się już stylem akapitu.

Wpisz ```` ``` ````, opcjonalnie z językiem, na przykład ```` ```ts ````, i naciśnij <Keys mac="Enter" other="Enter" />, aby utworzyć blok kodu. Każda z tych zmian to osobny krok cofania, następujący po wcześniejszym pisaniu, więc cofnięcie zaraz po skrócie przywraca wpisane znaki.

## Edytowanie Markdown

Zaznacz specyfikację i otwórz kartę **Kod** albo kliknij **Edytuj Markdown** w sekcji **Specyfikacja** w panelu **Design**. Karta **Kod** pokazuje Markdown specyfikacji z podświetlaniem i numerami wierszy, a specyfikacja zmienia się na bieżąco podczas pisania. Bloki, które się nie zmieniły, zachowują swoje warstwy, więc komentarze i zaznaczenia na nich zostają na miejscu, a jedno cofnięcie wycofuje wszystko, co wpisano od zaznaczenia specyfikacji. Wpisz `::`, aby wstawić blok taki jak `::instance`, wewnątrz `component=""`, aby zobaczyć komponenty dokumentu, albo po znaczniku bloku kodu, aby wybrać jego język. Gdy specyfikacja zmieni się na płótnie, przez agenta albo przez współpracownika, jej Markdown na karcie **Kod** też się zmienia. To, co wpisujesz i co jeszcze nie zostało zastosowane, jest nakładane ponownie na taką zmianę, więc edycja innego bloku przez współpracownika zostaje zachowana. Blok, w którym jest kursor, jest obrysowany na płótnie, tak jak element Design JSX.

<GuideImage name="specs/code" alt="Karta Kod z Markdown zaznaczonej specyfikacji i numerami wierszy, obok specyfikacji na płótnie" />

## Pokazywanie komponentu

Blok instancji pokazuje prawdziwą instancję komponentu z dokumentu:

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` wskazuje komponent albo zestaw komponentów. Pozostałe atrybuty wybierają wariant i ustawiają właściwości, tak jak `<Instance>` w design JSX. Blok wskazujący komponent, którego nie ma w dokumencie, pokazuje zamiast niego swój Markdown.

Instancja jest taką samą instancją jak każda inna na płótnie: kliknij ją dwukrotnie, aby zaznaczać jej warstwy, zmieniaj jej wariant i właściwości w panelu **Design** albo edytuj jej tekst. Markdown bloku nadąża za tymi zmianami, a wszystko, co instancja nadpisuje, zapisuje się w jej właściwościach. Podmiana zagnieżdżonej w niej instancji też jest zapisywana, jako nadpisanie `Icon:component`. Zmiana, której właściwości nie potrafią opisać, na przykład wartość powiązana ze zmienną, jest widoczna na płótnie, ale Markdown bloku zostaje bez zmian; udostępnij taką warstwę jako właściwość komponentu, aby zachować ją w Markdown.

## Pokazywanie zmiennych

Token pokazuje wartość zmiennej w tekście bloku:

```md
Buttons use :token{name="color/primary"} on a :token{name="radius/md"} corner.
```

Specyfikacja pokazuje wartość w swoim bieżącym trybie, kolor z próbką przed nim, i odświeża ją przy każdej zmianie zmiennej, a jej Markdown dalej wskazuje zmienną. Wskaż zmienną jej nazwą albo nazwą kolekcji i nazwą zmiennej, na przykład `Colors/color/primary`, gdy dwie zmienne mają tę samą nazwę. Token, którego zmiennej nie ma, pokazuje jej nazwę.

Blok tokenów pokazuje całą kolekcję jako tabelę, z wierszem dla każdej zmiennej i kolumną dla każdego trybu:

```md
::tokens{collection="Colors"}
::
```

Wpisz `/` i nazwę zmiennej albo kolekcji, aby wstawić jedno z nich. Sekcja **Specyfikacja** w panelu **Design** wymienia zmienne, które pokazuje specyfikacja; otwórz tam jedną z nich, aby edytować ją w oknie **Zmienne**.

## Udostępnianie specyfikacji

- **Kopiuj Markdown** w sekcji **Specyfikacja** albo **Kopiuj/Wklej jako → Kopiuj jako Markdown** w menu płótna kopiuje Markdown specyfikacji.
- W sekcji **Eksport** dodaj eksport i wybierz **MD**, aby zapisać ją jako plik `.md`, albo **Spec bundle**, aby zapisać plik `.spec.json`, który zawiera też wartości jej tokenów i obrazy jej instancji, a [`@open-pencil/comark`](https://www.npmjs.com/package/@open-pencil/comark) wyświetla go na stronie zbudowanej z VitePress, Nuxt Content albo Vue.

Bloki skopiowane ze Spec w Figmie wklejają się na płótno jako specyfikacja z ich Markdown, a specyfikacja skopiowana przez **Kopiuj jako Markdown** wkleja się do Spec w Figmie jako jej bloki.

Komentarz przypięty do specyfikacji zostaje przy bloku, na którym go zostawiono, gdy bloki nad nim się zmieniają, a przy samej specyfikacji, jeśli ten blok zostanie usunięty.

Agenci umieszczają, odczytują i edytują specyfikacje w ten sam sposób, narzędziami `create_spec`, `get_spec`, `edit_spec` i `set_spec`. Zobacz [Serwer MCP](/developers/mcp-server#specs).

## Prowadzenie systemu projektowego w DESIGN.md

[DESIGN.md](https://github.com/google-labs-code/design.md) opisuje system projektowy dla agentów programistycznych: jego tokeny są w front matter na początku pliku, a po nich następuje tekst o tym, jak ich używać. Specyfikacja, która jest DESIGN.md, utrzymuje ten front matter oraz zmienne i style tekstu dokumentu w zgodzie.

1. Otwórz albo upuść plik o nazwie `DESIGN.md` lub zaznacz specyfikację i wybierz **Zamień na DESIGN.md** w sekcji Spec; **Zatrzymaj synchronizację** przywraca zwykły Markdown. Aby zacząć od dokumentu, wybierz **Umieść specyfikację DESIGN.md** w menu kopiowania okna zmiennych: wypisuje kolory, długości, ruch, style tekstu i komponenty dokumentu w sekcjach DESIGN.md.
2. Zmień zmienną albo styl tekstu, a front matter pokaże nową wartość.
3. Zmień wartość we front matter, na płótnie albo w karcie Code, a zmienna lub styl tekstu, z którego pochodzi, zmieni się razem z nią. Nowy token koloru, długości lub ruchu staje się zmienną w kolekcji nazwanej od systemu projektowego, a nowy token typografii stylem tekstu. Krzywa easingu, która nie jest sześcienną krzywą Béziera, na przykład `steps(4, end)`, zostaje tylko we front matter. **Cofnij** wycofuje zmianę.

Aby zapisać plik, dodaj eksport w sekcji **Eksport** specyfikacji i wybierz **DESIGN.md**. DESIGN.md nie ma trybów, więc zawiera domyślny tryb każdej kolekcji; zmienne, dla których nie ma w nim miejsca, takie jak teksty czy wartości logiczne, są pomijane, a usunięcie tokena z front matter nie rusza jego zmiennej.

W tekście odwołanie takie jak `{colors.primary}` pokazuje wartość zmiennej, którą nazywa, przy kolorze z próbką, i nadąża za jej zmianami. Odwołanie do tokena typografii zostaje tak, jak je zapisano, bo style tekstu nie są zmiennymi.
