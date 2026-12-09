---
pageClass: guide
title: Statusy
description: Oznaczaj, na jakim etapie jest każdy ekran lub komponent, na przykład Draft, In review albo Ready for dev, i wybierz statusy, których używa twój zespół.
---

# Statusy

Status pokazuje wszystkim, na jakim etapie jest część projektu: wciąż szkic, czeka na przegląd albo jest gotowa do wdrożenia. Sekcje, ramki, komponenty i instancje mogą pokazywać go obok nazwy na obszarze roboczym.

<GuideImage name="statuses/canvas" alt="Sekcja Cart z etykietą In review obok tytułu, ramka Payment z zieloną kropką po nazwie i sekcja Status w panelu Design pokazująca In review" />

## Nadawanie statusu warstwie

1. Zaznacz sekcję, ramkę, komponent lub instancję, która leży bezpośrednio na stronie albo w sekcji.
2. W panelu **Design** kliknij **+** obok **Status** i wybierz status.

Sekcja pokazuje status jako etykietę obok tytułu; ramka lub komponent pokazuje kolorową kropkę po nazwie.

Gdy zaznaczonych jest kilka warstw, status dotyczy wszystkich. Jeśli tylko niektóre mogą go mieć, panel podaje, ilu go nadano.

## Zmiana lub usuwanie statusu

Wybierz inny status z menu w sekcji **Status** albo kliknij **−**, aby go usunąć. Na obszarze roboczym te same opcje daje kliknięcie etykiety sekcji lub kropki ramki.

Ramka w innej ramce albo w sekcji, która pokazuje własny status, nie pokazuje żadnego. Jeśli miała już status, panel podaje warstwę, która go ukrywa, a status wraca, gdy warstwa zostanie z niej przeniesiona.

## Wybieranie własnych statusów

Każdy plik ma własną listę statusów. Nowy plik zaczyna od figmowych **Ready for dev** i **Completed**.

1. Bez zaznaczenia kliknij przycisk obok **Statusy** w panelu **Design**. **Edytuj statusy…** w sekcji Status warstwy lub w jej menu na obszarze roboczym otwiera to samo okno.
2. Aby zacząć od gotowej listy, wybierz **Szablon**; zastępuje on całą listę: **Przekazanie w Figmie**, **Prosty** (Draft, In progress, Done) lub **Przegląd projektu** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Zmień nazwę statusu, kliknij jego kropkę, aby zmienić kolor, przeciągnij go, aby zmienić kolejność, albo wpisz nazwę pod listą i naciśnij Enter, aby dodać nowy.
4. Kliknij **Zastosuj**, a potem zamknij okno.

Przed zastosowaniem okno pokazuje, ile warstw przeszłoby z jednego statusu do innego. Gdy usuwasz status używany przez warstwy, wybierz, dokąd trafią: do innego statusu albo bez statusu. Zastosowanie to jeden krok cofania.

## Praca z plikami Figmy

**Ready for dev** i **Completed** otwierają się i zapisują jako statusy samej Figmy, więc widać je w Figmie i w Dev Mode. Pozostają statusami Figmy także po zmianie nazwy, więc **Done** i **Shipped** z szablonów zapisują się jako Completed; okno oznacza te statusy. Pozostałe statusy zostają w pliku dla OpenPencil, a status zmieniony w Figmie wygrywa po ponownym otwarciu pliku.

## Statusy dla agentów

Czat AI i agenci programistyczni mogą wypisać warstwy z każdym statusem i nadawać statusy, na przykład aby znaleźć wszystko, co wciąż czeka na przegląd. Skrypty używają `openpencil.statuses` i `openpencil.setStatus`; zobacz [Skrypty](/pl/developers/cli/scripting) i [narzędzia serwera MCP](/developers/mcp-server#statuses).
