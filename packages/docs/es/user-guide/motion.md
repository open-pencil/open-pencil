---
pageClass: guide
title: Movimiento
description: Anima las capas de un marco en una línea de tiempo en OpenPencil, ajusta el tiempo de los fotogramas clave y los preajustes, y lleva el movimiento a Figma y al código exportado.
---

# Movimiento

El movimiento anima las capas de un marco en una línea de tiempo, como hace Motion en Figma. Una capa se mueve, gira, cambia de escala, se desvanece y cambia de tamaño y de esquinas según dicen sus fotogramas clave, y los preajustes de movimiento de Figma hacen entrar o salir las capas. Los archivos de Figma conservan su movimiento cuando los abres, los guardas o los copias.

<GuideImage name="motion/timeline" alt="La pestaña Movimiento junto al lienzo, y la línea de tiempo debajo: los fotogramas clave de opacidad y posición de la Card, y los preajustes Escala y Opacidad del Badge y del Button" />

## Abrir la línea de tiempo

Selecciona un marco, o cualquier capa que contenga, y abre la pestaña **Movimiento**, el rombo junto a **Diseño** en la parte superior de la barra lateral derecha. La línea de tiempo del marco se abre debajo del lienzo. Arrastra la línea de encima para darle más espacio.

La línea de tiempo muestra las capas que se mueven. Debajo de cada capa están los campos que anima, cada uno con sus fotogramas clave, y los preajustes que reproduce, como barras. La flecha junto a una capa la contrae, y el último botón de la barra de herramientas de la línea de tiempo las contrae o las expande todas. Haz clic en una fila para seleccionar su capa.

Mientras la pestaña Movimiento está abierta, el lienzo muestra el marco en el punto del cabezal. Sal de la pestaña, y las capas se muestran y se editan tal como están en reposo.

## Reproducir y recorrer

Haz clic en **Reproducir** para reproducir la línea de tiempo desde el cabezal, y otra vez para pausarla. Arrastra el cabezal por la regla para ver cualquier momento, y lee el tiempo junto a **Reproducir**.

Con el cabezal enfocado, <kbd>←</kbd> y <kbd>→</kbd> avanzan o retroceden un fotograma, y <kbd>Home</kbd> va al principio. Los botones del final de la regla acercan y alejan la línea de tiempo; también puedes pellizcar en un trackpad y deslizar en horizontal para moverte por el tiempo. En la fila de cada campo, las flechas van al fotograma clave anterior o siguiente.

El botón de ajustes junto al tiempo define la **Duración** de la línea de tiempo y su **Reproducción**: una vez o en bucle.

<GuideImage name="motion/settings" alt="Ajustes de la línea de tiempo: una duración de 1600 ms, y Reproducción en una vez o en bucle" />

## Animar una capa

Pon el cabezal donde deba producirse un cambio y cambia la capa:

- En la pestaña Movimiento, cambia su **Posición**, **Escala**, **Rotación**, **Tamaño**, **Opacidad** o **Radio de esquina**.
- En el lienzo, muévela, o cambia el tamaño o gira una capa que no tenga hijos.

Cada cambio añade un fotograma clave en el cabezal. La primera vez que un campo cambia después del principio, también guarda su valor anterior en un fotograma clave en el fotograma clave anterior de la capa, o en el principio, para que el campo se anime desde donde estaba. Si se cambia en el principio mismo, el campo toma el nuevo valor desde ahí en adelante.

El rombo junto a una fila de la pestaña Movimiento fija un fotograma clave de cada campo de esa fila donde están, como X e Y de **Posición**. Está relleno cuando el cabezal está en un fotograma clave de la fila; haz clic en él entonces para quitar ese fotograma clave.

## Ajustar el tiempo y suavizar

- Arrastra un fotograma clave por su fila para cambiar cuándo se reproduce. Se detiene en los fotogramas clave de ambos lados, y <kbd>Esc</kbd> lo devuelve a su sitio mientras lo arrastras.
- Haz clic en el tramo entre dos fotogramas clave para definir, en la pestaña Movimiento, cómo se suaviza hasta el segundo. Un suavizado puede ser una de tus [variables de aceleración](./variables), así que un solo cambio actualiza todos los tramos que la usan.

<GuideImage name="motion/easing" alt="El suavizado de Posición Y en la pestaña Movimiento para el tramo elegido en la línea de tiempo: Suave" />

## Preajustes

Los preajustes son las animaciones ya hechas de Figma: **Posición**, **Escala**, **Rotación**, **Tamaño**, **Opacidad**, **Trazado**, que dibuja, borra o recorre el trazo de una capa, y **Texto**, que hace entrar texto moviéndolo, con un fundido o desenfocándolo, por letra, palabra, línea o párrafo. Las capas conservan los preajustes con los que vienen de los archivos de Figma, y un [agente de IA](#usar-la-ia-con-el-movimiento) puede añadirlos.

- Arrastra la barra de un preajuste para moverlo, o arrastra cualquiera de sus extremos para acortarlo o alargarlo.
- Haz clic en la barra para seleccionar su capa y abrir el preajuste en la pestaña Movimiento: su **Retraso**, su **Duración** y su suavizado.

<GuideImage name="motion/preset" alt="El preajuste Escala del Badge en la pestaña Movimiento: un retraso de 500 ms, una duración de 500 ms y Salida suave" />

La sección **Animaciones** de la pestaña Movimiento muestra los preajustes de la capa seleccionada. Haz clic en uno para abrirlo, y haz clic en **−** para quitarlo.

## Reproducir el movimiento en otros sitios

- **Vista previa.** Pulsa <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> o haz clic en ▶ junto a **Compartir**, y cada marco de la página reproduce su línea de tiempo como lo haría en una página web, en bucle donde se repite. El botón de pausa junto a **Vista previa** las detiene donde están y las reanuda; **Restablecer** las reproduce desde el principio y también inicia las líneas de tiempo que no se reproducen solas.
- **Figma.** Al guardar o copiar se conservan los fotogramas clave, los preajustes y cómo se reproduce cada línea de tiempo. Los preajustes que añades o cambias en OpenPencil se reproducen en Figma, con sus ajustes en su panel Motion.
- **Presentaciones.** Presentar una diapositiva reproduce su línea de tiempo. Para animar las diapositivas de una presentación paso a paso, usa la [pestaña Animar](./slides#animar-una-diapositiva).
- **Código.** En la pestaña **Código**, HTML y Tailwind reproducen la línea de tiempo como animaciones CSS, y los componentes de React y Vue la reproducen con la biblioteca Motion: `motion/react` en React y `motion-v` en Vue. También se exportan las animaciones de relleno y trazo de las capas vectoriales, los recortes de trazado y los preajustes Texto y Trazado; solo los campos 3D todavía no. Consulta [Motion in exported code](/developers/cli/exporting#motion-in-exported-code).

## Usar la IA con el movimiento

El [chat IA](./ai-chat) y los [agentes de programación](./coding-agents) escriben movimiento en design JSX: fotogramas clave en cualquier capa, preajustes y la línea de tiempo de un marco. Pídeles que animen un marco, y cambia lo que hicieron en la línea de tiempo.
