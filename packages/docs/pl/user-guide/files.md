---
pageClass: guide
title: Otwieranie i zapisywanie
description: Otwieraj dokumenty i strony internetowe, umieszczaj pliki w projekcie i zapisuj swoją pracę.
---

# Otwieranie i zapisywanie

OpenPencil otwiera i zapisuje pliki `.fig`, czyli w tym samym formacie, którego używa Figma. Otwiera też strony internetowe, pliki `.pen` z pen.dev oraz pliki Sketcha.

## Otwieranie dokumentu

Naciśnij <Keys mac="⌘ O" other="Ctrl O" /> i wybierz plik albo przeciągnij go na okno. Plik otworzy się w nowej karcie.

## Otwieranie pliku Sketcha

Otwórz plik `.sketch` tak jak każdy inny. Jego strony i warstwy przechodzą razem z symbolami i ich instancjami, łącznie z nadpisaniami, symbolami z bibliotek, współdzielonymi stylami warstw i tekstu oraz zmiennymi koloru. Smart Layout i stosy stają się auto-layoutem wszędzie tam, gdzie auto-layout układa warstwy tak samo jak Sketch.

Tekst korzysta z czcionek osadzonych w pliku, a jeśli ich nie ma, z zainstalowanej, lokalnej albo wbudowanej czcionki o tej samej nazwie. Czcionki, której nie ma nigdzie, [brakuje](./text-editing#gdy-brakuje-czcionki), jak w każdym pliku. Plik w formacie zbyt starym, by go otworzyć, trzeba najpierw zapisać ponownie w aktualnym Sketchu.

W aplikacji desktopowej na macOS warstwy skopiowane w Sketchu wklejają się jako warstwy, razem z symbolami, stylami i zmiennymi koloru, których używają.

## Otwieranie strony internetowej

<GuideLegend>

<GuideImage name="files/open-url" alt="Okno Otwórz z adresu URL z adresem i trzema rozmiarami okna" />

1. Wybierz **Plik → Otwórz z adresu URL**.
2. Wpisz adres.
3. Wybierz rozmiar okna, dla którego ma zostać ułożona strona.
4. Kliknij **Otwórz**.

</GuideLegend>

Strona zamienia się w warstwy, które możesz edytować. Adres może też prowadzić do obrazu albo pliku projektu.

Aplikacja desktopowa otwiera dowolny adres i najpierw uruchamia skrypty strony. Jeśli wczytywanie zatrzyma się na banerze cookies albo stronie logowania, wyłącz **Uruchom skrypty strony**. W przeglądarce można otworzyć tylko te witryny, które na to pozwalają, a ich skrypty nie są uruchamiane.

W aplikacji desktopowej tekst w fontach systemu je zachowuje, tak jak pokazywała go strona: SF Pro, Helvetica i Times na Macu, Segoe UI i Arial w Windows oraz fonty wybrane przez twój system Linux.

Aby przerwać, zamknij kartę.

## Dodawanie pliku do projektu

Wybierz **Plik → Umieść** albo przeciągnij plik na płótno. Możesz umieszczać obrazy, pliki SVG i strony HTML.

## Zapisywanie

- **Zapisz** (<Keys mac="⌘ S" other="Ctrl S" />) aktualizuje otwarty plik. Przeglądarki, które nie mogą zapisywać plików na dysku, takie jak Firefox i Safari, zamiast tego go pobierają.
- **Zapisz jako** (<Keys mac="⇧ ⌘ S" other="Ctrl Shift S" />) pozwala wybrać nową nazwę lub miejsce.

Pliki w innych formatach, na przykład `.pen` i `.sketch`, są zapisywane jako nowy plik `.fig`, a oryginał pozostaje bez zmian. Zapisane pliki otwierają się w Figmie.

## Zmniejszanie pliku

1. Kliknij puste miejsce na płótnie, aby nic nie było zaznaczone.
2. W panelu **Design** znajdź sekcję **Dokument**.
3. Wybierz **Mniejszy plik** lub **Najmniejszy plik**.

Mniejsze pliki zapisują się dłużej. Opcja **Szybka** zapisuje plik tak jak Figma, a Figma otwiera pliki zapisane każdą z trzech opcji.

## Odzyskiwanie niezapisanej pracy

OpenPencil przechowuje kopię dokumentów, których nigdy nie zapisano do pliku, nawet po zamknięciu ich kart. Strona główna pokazuje je w sekcji **Niezapisana praca**: otwórz jedną, aby dalej nad nią pracować, albo wybierz **Odrzuć**, aby usunąć kopię.

Kopie pozostają na tym komputerze, w tej przeglądarce lub aplikacji, i nie zastępują zapisywania. Aby przestać je przechowywać, wyłącz **Automatycznie zachowuj niezapisaną pracę** w **Ustawienia → Ogólne → Odzyskiwanie**.
