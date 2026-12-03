---
pageClass: guide
title: Ruch
description: Animuj warstwy ramki na osi czasu w OpenPencil, zmieniaj czas klatek kluczowych i presetów oraz przenoś ruch do Figmy i eksportowanego kodu.
---

# Ruch

Ruch animuje warstwy ramki na osi czasu, tak jak Motion w Figmie. Warstwa przesuwa się, obraca, skaluje, zanika oraz zmienia rozmiar i narożniki zgodnie ze swoimi klatkami kluczowymi, a presety ruchu z Figmy wprowadzają warstwy albo je usuwają. Pliki Figmy zachowują swój ruch, gdy je otwierasz, zapisujesz lub kopiujesz.

<GuideImage name="motion/timeline" alt="Karta Ruch obok płótna i oś czasu pod nim: klatki kluczowe krycia i pozycji warstwy Card oraz presety Skala i Krycie warstw Badge i Button" />

## Otwieranie osi czasu

Zaznacz ramkę albo dowolną warstwę w niej i otwórz kartę **Ruch**, romb obok **Design** u góry prawego panelu. Oś czasu ramki otworzy się pod płótnem. Przeciągnij linię nad nią, aby dać jej więcej miejsca.

Oś czasu wymienia warstwy, które się poruszają. Pod każdą warstwą są pola, które animuje, każde ze swoimi klatkami kluczowymi, oraz presety, które odtwarza, jako paski. Strzałka obok warstwy ją zwija, a ostatni przycisk paska narzędzi osi czasu zwija lub rozwija wszystkie. Kliknij wiersz, aby zaznaczyć jego warstwę.

Gdy karta **Ruch** jest otwarta, płótno pokazuje ramkę w chwili, w której stoi głowica. Po wyjściu z karty warstwy są pokazywane i edytowane w stanie spoczynku.

## Odtwarzanie i przewijanie

Kliknij **Odtwórz**, aby odtworzyć oś czasu od głowicy, i kliknij ponownie, aby wstrzymać. Przeciągnij głowicę wzdłuż linijki, aby zobaczyć dowolną chwilę, a czas odczytasz obok **Odtwórz**.

Gdy głowica ma fokus, <kbd>←</kbd> i <kbd>→</kbd> przesuwają o jedną klatkę, a <kbd>Home</kbd> przechodzi na początek. Przyciski na końcu linijki powiększają i pomniejszają oś czasu; możesz też zsuwać i rozsuwać palce na gładziku oraz przesuwać w bok, aby poruszać się w czasie. W wierszu każdego pola strzałki przechodzą do poprzedniej lub następnej klatki kluczowej.

Przycisk ustawień obok czasu ustawia **Czas trwania** osi czasu i jej **Odtwarzanie**: raz albo w pętli.

<GuideImage name="motion/settings" alt="Ustawienia osi czasu: czas trwania 1600 ms i Odtwarzanie ustawione na raz albo w pętli" />

## Animowanie warstwy

Ustaw głowicę tam, gdzie ma nastąpić zmiana, a potem zmień warstwę:

- Na karcie **Ruch** zmień jej pole **Pozycja**, **Skala**, **Obrót**, **Rozmiar**, **Krycie** albo **Promień narożnika**.
- Na płótnie przesuń ją albo zmień rozmiar lub obróć warstwę, która nie ma dzieci.

Każda zmiana dodaje klatkę kluczową w miejscu głowicy. Gdy pole zmienia się po raz pierwszy po początku, jego stara wartość zostaje też zapisana w klatce kluczowej w miejscu poprzedniej klatki kluczowej warstwy albo na początku, więc pole animuje się od tego, gdzie było. Jeśli zmienisz je na samym początku, pole przyjmuje nową wartość od tego miejsca.

Romb obok wiersza karty **Ruch** zapisuje klatkę kluczową dla każdego pola tego wiersza w bieżącym stanie, na przykład X i Y w wierszu **Pozycja**. Jest wypełniony, gdy głowica stoi na klatce kluczowej wiersza; kliknij go wtedy, aby usunąć tę klatkę.

## Zmienianie czasu i wygładzania

- Przeciągnij klatkę kluczową wzdłuż jej wiersza, aby zmienić, kiedy się odtwarza. Zatrzymuje się na klatkach kluczowych po obu stronach, a <kbd>Esc</kbd> podczas przeciągania przywraca ją na miejsce.
- Kliknij odcinek między dwiema klatkami kluczowymi, aby na karcie **Ruch** ustawić, z jakim wygładzaniem dochodzi do drugiej. Wygładzanie może być jedną z twoich [zmiennych wygładzania](./variables), więc jedna zmiana aktualizuje każdy odcinek, który z niej korzysta.

<GuideImage name="motion/easing" alt="Wygładzanie Pozycji Y na karcie Ruch dla odcinka wybranego na osi czasu: Łagodna" />

## Presety

Presety to gotowe animacje z Figmy: **Pozycja**, **Skala**, **Obrót**, **Rozmiar**, **Krycie**, **Ścieżka**, która rysuje, wymazuje albo przesuwa się wzdłuż obrysu warstwy, oraz **Tekst**, który wprowadza tekst ruchem, zanikaniem albo rozmyciem, literami, słowami, wierszami lub akapitami. Warstwy zachowują presety, z którymi przychodzą z plików Figmy, a [agent AI](#animowanie-z-pomoca-ai) może je dodawać.

- Przeciągnij pasek presetu, aby go przesunąć, albo przeciągnij dowolny koniec paska, aby go skrócić lub wydłużyć.
- Kliknij pasek, aby zaznaczyć jego warstwę i otworzyć preset na karcie **Ruch**: jego **Opóźnienie**, **Czas trwania** i wygładzanie.

<GuideImage name="motion/preset" alt="Preset Skala warstwy Badge na karcie Ruch: opóźnienie 500 ms, czas trwania 500 ms i Łagodne wyjście" />

Sekcja **Animacje** na karcie **Ruch** wymienia presety zaznaczonej warstwy. Kliknij jeden, aby go otworzyć, i kliknij **−**, aby go usunąć.

## Odtwarzanie ruchu poza edytorem

- **Podgląd.** Naciśnij <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> albo kliknij ▶ obok **Udostępnij**, a każda ramka na stronie odtwarza swoją oś czasu jak na stronie internetowej, w pętli tam, gdzie się powtarza. Przycisk pauzy obok **Podgląd** zatrzymuje je wszystkie tam, gdzie są, i wznawia; **Resetuj** odtwarza je od początku i uruchamia też osie czasu, które nie startują same.
- **Figma.** Zapisywanie i kopiowanie zachowuje klatki kluczowe, presety i sposób odtwarzania każdej osi czasu. Presety dodane lub zmienione w OpenPencil odtwarzają się w Figmie, z ustawieniami w jej panelu Motion.
- **Prezentacje.** Prezentowanie slajdu odtwarza jego oś czasu. Aby animować slajdy prezentacji krok po kroku, użyj [karty Animuj](./slides#animowanie-slajdu).
- **Kod.** Na karcie **Kod** HTML i Tailwind odtwarzają oś czasu jako animacje CSS, a komponenty React i Vue odtwarzają ją biblioteką Motion: `motion/react` w React i `motion-v` w Vue. Eksportowane są też animacje wypełnienia i obrysu warstw wektorowych, przycięcia ścieżek oraz presety Tekst i Ścieżka; nie eksportuje się jeszcze tylko pól 3D. Zobacz [Ruch w eksportowanym kodzie](/developers/cli/exporting#motion-in-exported-code).

## Animowanie z pomocą AI

[Czat AI](./ai-chat) i [agenci programistyczni](./coding-agents) zapisują ruch w design JSX: klatki kluczowe na dowolnej warstwie, presety i oś czasu ramki. Poproś ich o animowanie ramki, a to, co zrobili, zmieniaj na osi czasu.
