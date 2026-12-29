---
pageClass: guide
title: Zachowania
description: Spraw, by komponent działał jak prawdziwy przycisk, przełącznik, suwak, menu, lista wyboru lub okno dialogowe, wypróbuj go w podglądzie i wyeksportuj jako kod Vue lub React.
---

# Zachowania

Zachowanie sprawia, że w podglądzie projektu komponent działa jak prawdziwa kontrolka: przełączniki się przełączają, suwaki dają się przeciągać, w polach tekstowych można pisać, a listy wyboru otwierają swoje pozycje. Nie wymaga nowych warstw.

Określa, które właściwości komponentu przechowują wartość kontrolki, a które sloty rysują jej części. Kontrolki pochodzą z [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="Karta Billing w podglądzie z listą wyboru planu ustawioną na Free, nad wierszami z liczbą miejsc, odnowieniem, fakturami i płatnością" caption="W podglądzie" />
<GuideImage name="behaviours/open" alt="Ta sama karta z listą wyboru otwartą nad wierszami: Free i Pro pod Personal, linia podziału i Team" caption="Kliknij listę wyboru, a jej pozycje się otworzą" />

</GuidePair>

## Wybór kontrolki

1. Zaznacz komponent główny lub zestaw komponentów. Jak go utworzyć, opisuje strona [Komponenty](./components).
2. W panelu **Design** kliknij **+** obok **Zachowanie**.
3. Wybierz kontrolkę albo wpisz nazwę, by ją znaleźć.

<GuideImage name="behaviours/picker" alt="Lista Dodaj zachowanie z pierwszymi kontrolkami, każda z wierszem o tym, co robi" />

Do wyboru są: Przycisk, Pole tekstowe, Obszar tekstowy, Pole liczbowe, Przycisk przełączany, Przełącznik, Pole wyboru, Opcja, Grupa opcji, Grupa przełączników, Suwak, Postęp, Karty, Karta, Zwijany panel, Akordeon, Popover, Podpowiedź, Karta po najechaniu, Menu rozwijane, Lista wyboru i Okno dialogowe. Aby usunąć zachowanie, kliknij **−** obok **Zachowanie**.

## Uzupełnianie tego, czego potrzebuje

Każda kontrolka prosi o to, z czym pracuje. Przełącznik potrzebuje właściwości, która mówi, czy jest włączony; suwak — slotów rysujących jego tor i uchwyt; lista wyboru — wyzwalacza i zawartości, którą otwiera.

<GuideImage name="behaviours/missing" alt="Sekcja Zachowanie przełącznika z wierszem Jeszcze potrzebne: Zaznaczony i polem Zaznaczony bez wybranej właściwości" />

Dopóki kontrolka nie działa, wiersz pod jej nazwą mówi, czego jeszcze brakuje. Kliknij nazwę w tym wierszu, aby przejść do odpowiedniego pola.

W każdym polu wybierz właściwość lub slot, który pełni tę funkcję. Aby część kontrolki rysowała narysowana przez ciebie warstwa, na przykład gałka przełącznika, najpierw zrób z niej slot poleceniem **Utwórz slot** (zob. [Komponenty](./components)). Pole może też utworzyć to, czego brakuje: **Dodaj warianty Off i On** dodaje warianty potrzebne wartości, a **Dodaj slot Uchwyt** dodaje pusty slot w każdym wariancie.

W **Więcej opcji** są pola, bez których kontrolka się obejdzie, na przykład uchwyt przełącznika albo właściwość, która go wyłącza. Gdy niczego nie brakuje, sekcja pokazuje **Gotowe**. Okno dialogowe jest gotowe bez **Tytuł**, ale wiersz zaleca go dodać, bo tytuł nazywa okno dla czytników ekranu.

## Rysowanie stanów: najechania, wciśnięcia i innych

Kontrolka może wyglądać inaczej pod kursorem, w trakcie wciskania, z fokusem klawiatury, gdy jest wyłączona, a pola i inne kontrolki formularzy także wtedy, gdy wartość jest nieprawidłowa. Każdy z tych wyglądów to wariant.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="Sekcja Zachowanie przełącznika oznaczona jako Gotowe, z Zaznaczony powiązanym ze State, Uchwyt, Stany powiązane z Interaction i przejściem 200 ms z Ease out" />

- **Stany** to właściwość wariantu, która je rysuje. Pod nią wybierz, która jej wartość odpowiada któremu stanowi; stan ustawiony na **Brak** wygląda jak domyślny. Jeśli komponent nie ma jeszcze wariantów, **Dodaj warianty stanów** utworzy po jednym dla każdego stanu, do narysowania.
- **Przejście** łagodzi zmianę z jednego stanu w drugi. Kliknij **+**, aby je dodać, i ustaw czas trwania oraz krzywą. Obie wartości mogą korzystać ze [zmiennych krzywych i czasu](./variables).

</GuideLegend>

## Tworzenie menu, list wyboru i okien dialogowych

Popovery, podpowiedzi, karty po najechaniu, menu rozwijane, listy wyboru i okna dialogowe otwierają zawartość z wyzwalacza. Narysuj je jako zestaw komponentów z właściwością **Open**:

1. W wariancie **Open=Off** narysuj wyzwalacz w spoczynku.
2. W wariancie **Open=On** narysuj też zawartość tam, gdzie się pojawia: pod wyzwalaczem lub obok niego, a w oknie dialogowym nad ramką. Nadaj jej pozycję bezwzględną, żeby wystawała poza komponent zamiast go powiększać.
3. W sekcji Zachowanie wybierz właściwość **Open** oraz sloty **Wyzwalacz** i **Zawartość**.

<GuideImage name="behaviours/open-variant" alt="Zestaw Plan select: wariant Open=Off pokazuje tylko wyzwalacz, a wariant Open=On wyzwalacz z listą pod nim" />

Wariant zamknięty nie musi w ogóle rysować zawartości. Aby lista wyboru pokazywała wybraną pozycję, ustaw jej **Wartość** w **Więcej opcji** na właściwość tekstową, którą pokazuje wyzwalacz.

## Nagłówki i separatory na liście

Każda warstwa na liście menu lub listy wyboru to pozycja do wybrania. Aby zrobić z niej nagłówek lub linię podziału albo zgrupować pozycje pod nagłówkiem:

1. Zaznacz warstwę na liście komponentu głównego. Zaznacz samą pozycję, nie warstwę w jej wnętrzu.
2. W sekcji **Zachowanie** ustaw **Rola** na **Etykieta**, **Separator** lub **Grupa**. **Pozycja** z powrotem robi z niej pozycję.

<GuideImage name="behaviours/role" alt="Sekcja Zachowanie warstwy z listy wyboru, z Rolą ustawioną na Separator i wskazówką, że wybrać można tylko pozycje" />

Warstwy grupy też są pozycjami, etykietami i separatorami, a grupa nosi nazwę swojej etykiety. Etykiet i separatorów nigdy nie da się wybrać w podglądzie.

## Wypróbowanie w podglądzie

Umieść [instancję](./components) komponentu w ramce, a potem naciśnij <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> albo kliknij ▶ obok **Udostępnij**. Podgląd uruchamia instancje na stronie jako prawdziwe kontrolki, w narysowanych przez ciebie stanach; same komponenty główne pozostają bez zmian.

- Przełączniki się przełączają, suwaki dają się przeciągać, karty otwierają swoje panele, a w polach tekstowych można pisać; klawiatura działa jak w przeglądarce.
- Popovery, menu, listy wyboru i okna dialogowe otwierają się z wyzwalacza i zamykają klawiszem <Keys mac="Esc" other="Esc" /> albo kliknięciem obok. Okno dialogowe przyciemnia ramkę, w której się znajduje.
- **Resetuj** przywraca każdą kontrolkę do narysowanego stanu.

Podgląd nigdy nie zmienia pliku. Ramki z [animacją](./motion) odtwarzają też swoje osie czasu, a kontrolki działają dalej, gdy [prezentujesz slajdy](./slides). Naciśnij <Keys mac="Esc" other="Esc" />, gdy nic nie jest otwarte, aby wrócić do edycji.

## Przeniesienie do kodu

Zaznacz komponent i otwórz kartę **Kod**, aby zobaczyć go jako komponent Vue oparty na Reka UI albo komponent React oparty na Radix. Jego stany stają się CSS dla najechania, wciśnięcia, fokusu i wyłączenia, a przejście także jest zapisane jako CSS. [Wyeksportowane](/developers/cli/exporting) komponenty Vue i React działają tak samo, podobnie jak historie Storybook dla Vue lub React; historie HTML pokazują każdy wariant, ale nie reagują na kliknięcia.

Zachowania zapisują się razem z komponentem w plikach `.fig` i idą za nim, gdy go kopiujesz lub publikujesz w [bibliotece](/user-guide/component-libraries).

## Poproś agenta

[Czat AI](./ai-chat) i [agenci programistyczni](./coding-agents) mogą dodać zachowanie za ciebie, na przykład „zrób z tego przełącznik” albo „zamień zestaw Plan w listę wyboru”, i powiedzieć, czego komponentowi jeszcze brakuje.
