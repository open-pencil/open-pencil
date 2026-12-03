---
pageClass: guide
title: Slajdy
description: Twórz prezentacje w OpenPencil, układaj slajdy, dodawaj notatki prelegenta i animacje, prezentuj, a także otwieraj i eksportuj pliki Figma Slides.
---

# Slajdy

Prezentacja to dokument złożony ze slajdów, zbudowanych z tych samych warstw, komponentów, zmiennych i bibliotek co twoje projekty. OpenPencil otwiera i zapisuje pliki Figma Slides (`.deck`) oraz eksportuje prezentacje do PDF i PowerPointa.

<GuideImage name="slides/grid" alt="Prezentacja w widoku siatki: taśma slajdów po lewej pokazuje pięć slajdów w dwóch sekcjach, a płótno wyświetla je w wierszach" />

## Tworzenie prezentacji

Na stronie głównej kliknij **Slajdy**. Nowa prezentacja zaczyna się od jednego slajdu.

Aby pracować nad prezentacją Figma Slides, otwórz jej plik `.deck` tak jak każdy inny plik. Razem z nią przychodzą sekcje, rozmiar slajdów, notatki prelegenta, pominięte slajdy, przejścia i animacje, a zapisanie zapisuje je z powrotem.

## Dodawanie i układanie slajdów

Taśma slajdów, w miejscu, gdzie projekt pokazuje swoje strony, wyświetla slajdy po kolei.

- Kliknij **+** u góry taśmy albo naciśnij <Keys mac="⇧ S" other="Shift S" />, aby dodać slajd po zaznaczonym. Nowy slajd dostaje rozmiar slajdu, który go poprzedza.
- Przeciągnij slajd na taśmie albo na płótnie za jego numer, aby go przenieść. Upuść go między dwoma wierszami płótna, aby zacząć nową sekcję.
- Kliknij slajd prawym przyciskiem myszy, aby zobaczyć więcej opcji:

<GuideImage name="slides/slide-menu" alt="Menu slajdu: Nowy slajd, Duplikuj, Pomiń slajd, Przenieś do nowej sekcji i Usuń" />

**Pomiń slajd** zostawia slajd w prezentacji, ale pomija go podczas prezentowania i w PDF. Pominięte slajdy tracą numer na taśmie. **Przenieś do nowej sekcji** zaczyna sekcję od zaznaczonych slajdów, a strzałka obok pierwszego slajdu sekcji ją zwija.

Zaznacz kilka slajdów z <Keys mac="⇧" other="Shift" /> albo <Keys mac="⌘" other="Ctrl" />, aby razem je zduplikować, pominąć, przenieść lub usunąć.

## Praca nad jednym slajdem

Przycisk u góry taśmy przełącza między dwoma widokami:

- **Widok siatki** pokazuje całą prezentację, po jednej sekcji w wierszu.
- **Widok slajdu** dopasowuje do płótna jeden slajd, ten zaznaczony na taśmie. Zaznaczanie, wklejanie i lista warstw pozostają na tym slajdzie. Naciśnij <kbd>↑</kbd> i <kbd>↓</kbd> na taśmie, aby przejść do poprzedniego lub następnego slajdu.

<GuideImage name="slides/slide-view" alt="Widok slajdu: slajd z agendą wypełnia płótno, a pod nim są jego notatki prelegenta" />

## Dodawanie notatek prelegenta

Pisz w polu pod slajdem, w widoku slajdu. Przeciągnij linię nad nim, aby dać notatkom więcej miejsca. Notatki widać w oknie prelegenta i trafiają do plików PowerPointa.

## Zmienianie rozmiaru slajdów

Kliknij puste miejsce na płótnie, aby nic nie było zaznaczone. W sekcji **Rozmiar slajdu** w panelu **Design** wybierz **16:9**, **4:3**, **Kwadrat** lub **Pionowy** albo wpisz szerokość i wysokość. Każdy slajd prezentacji dostanie nowy rozmiar.

Gdy **Skaluj zawartość** jest włączone, zawartość każdego slajdu jest skalowana, aby się zmieściła. Wyłącz tę opcję, aby warstwy zamiast tego podążały za swoimi ograniczeniami, tak jak przy zmianie rozmiaru ramki.

## Animowanie slajdu

Otwórz slajd w widoku slajdu, a potem otwórz kartę **Animuj**, różdżkę obok **Design** u góry prawego panelu.

<GuideImage name="slides/animate" alt="Karta Animuj: przejście Wypchnięcie slajdu z agendą i jego kroki z otwartymi ustawieniami drugiego kroku" />

**Przejście slajdu** określa, jak prezentacja przechodzi do tego slajdu. Kliknij **+**, aby je dodać, a potem wybierz styl: Przenikanie, Inteligentna animacja, Wypchnięcie, Wsunięcie, Wysunięcie, Wjazd albo Wyjazd. Inteligentna animacja na razie odtwarza się jak Przenikanie i zachowuje swoje ustawienie w plikach Figma Slides. Ustaw kierunek, czas trwania i krzywą oraz to, czy przejście czeka na kliknięcie, czy następuje samo po opóźnieniu.

**Animacje** wprowadzają warstwy slajdu albo je usuwają, krok po kroku:

1. Zaznacz warstwy na slajdzie.
2. Kliknij **+** obok **Animacje**. Każda warstwa staje się krokiem.
3. Kliknij krok, aby otworzyć jego ustawienia: wejście lub wyjście, zanikanie albo przesunięcie i w którą stronę, czas trwania i krzywa oraz to, czy krok zaczyna się po kliknięciu, czy po poprzednim kroku.

Przeciągaj kroki, aby zmienić ich kolejność, i kliknij **−**, aby usunąć krok. **Odtwórz** pokazuje kroki slajdu na płótnie, jeden po drugim.

Czasy trwania i krzywe mogą korzystać ze [zmiennych wygładzania i czasu](./variables), więc jedna zmiana aktualizuje każdy slajd, który z nich korzysta.

## Prezentowanie

Kliknij przycisk **Prezentuj** u góry prawego panelu.

<GuideImage name="slides/present-menu" alt="Menu Prezentuj: Prezentuj, Prezentuj od początku i Prezentuj z notatkami prelegenta" />

- **Prezentuj** zaczyna od slajdu, na którym jesteś, albo od zaznaczonego.
- **Prezentuj od początku** zaczyna od pierwszego slajdu.
- **Prezentuj z notatkami prelegenta** otwiera też okno prelegenta, które możesz trzymać na swoim ekranie.

Prezentacja wypełnia ekran, a pominięte slajdy są pomijane. Przyciski, przełączniki i inne kontrolki z [zachowaniami](./components#zamiana-komponentu-w-kontrolke) dalej działają na slajdach.

| Aby | Naciśnij |
| --- | --- |
| Odtworzyć następny krok lub slajd | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd> lub <kbd>N</kbd> albo kliknij |
| Cofnąć się | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd> lub <kbd>P</kbd> |
| Przejść do pierwszego lub ostatniego slajdu | <kbd>Home</kbd> lub <kbd>End</kbd> |
| Zakończyć prezentację | <kbd>Esc</kbd> |

### Okno prelegenta

<GuideImage name="slides/presenter" alt="Okno prelegenta: slajd z agendą, następny slajd, notatki prelegenta do agendy i wszystkie slajdy na dole" />

Okno prelegenta pokazuje slajd widoczny na ekranie, następny slajd, twoje notatki do tego slajdu oraz to, który krok jego animacji został odtworzony. U góry są numer slajdu, zegar i stoper, który **Uruchom stoper od nowa** zeruje, a na dole wszystkie slajdy, aby przejść do dowolnego z nich.

Działają w nim te same klawisze, a także strzałki pod slajdem. Powiększ lub pomniejsz notatki przyciskami obok nich. W aplikacji desktopowej okno prelegenta jest osobnym oknem; w przeglądarce otwiera się w nowym oknie, na które przeglądarka może poprosić o zgodę.

## Eksportowanie prezentacji

Kliknij puste miejsce na płótnie, aby nic nie było zaznaczone, a potem [wyeksportuj stronę](./exporting):

- **PDF** tworzy jedną stronę na każdy slajd, w kolejności prezentacji, bez pominiętych slajdów.
- **PPTX** tworzy slajd PowerPointa na każdy slajd, z jego notatkami prelegenta. Pominięte slajdy zostają, ale są ukryte.

Najpierw zaznacz slajdy, aby wyeksportować tylko je, jako obrazy albo w dowolnym innym formacie.

Aby przekazać samą prezentację użytkownikowi Figmy, zapisz ją jako plik `.deck`.

## Korzystanie z AI w prezentacji

[Czat AI](./ai-chat) i [agenci programistyczni](./coding-agents) dostają narzędzia do prezentacji, gdy jakaś jest otwarta. Mogą odczytać konspekt prezentacji, dodawać i przenosić slajdy, pisać notatki prelegenta, pomijać slajdy oraz ustawiać przejścia i animacje, a każdy slajd projektują tymi samymi narzędziami, których używają w projektach.
