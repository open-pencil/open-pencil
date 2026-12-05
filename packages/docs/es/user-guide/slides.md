---
pageClass: guide
title: Diapositivas
description: Crea una presentación en OpenPencil, organiza sus diapositivas, añade notas del orador y animaciones, preséntala, y abre o exporta archivos de Figma Slides.
---

# Diapositivas

Una presentación es un documento de diapositivas, hecho con las mismas capas, componentes, variables y bibliotecas que tus diseños. OpenPencil abre y guarda archivos de Figma Slides (`.deck`), y exporta presentaciones como PDF y PowerPoint.

<GuideImage name="slides/grid" alt="Una presentación en Vista de cuadrícula: la tira de diapositivas de la izquierda muestra cinco diapositivas en dos secciones, y el lienzo las muestra en filas" />

## Crear una presentación

En **Inicio**, haz clic en **Diapositivas**. La nueva presentación empieza con una diapositiva.

Para trabajar en una presentación de Figma Slides, abre su archivo `.deck` como cualquier otro archivo. Sus secciones, el tamaño de diapositiva, las notas del orador, las diapositivas omitidas, las transiciones y las animaciones vienen con él, y al guardar se vuelven a escribir.

## Añadir y ordenar diapositivas

La tira de diapositivas, donde un diseño muestra sus páginas, muestra las diapositivas en orden.

- Haz clic en **+** en la parte superior de la tira, o pulsa <Keys mac="⇧ S" other="Shift S" />, para añadir una diapositiva después de la seleccionada. Una diapositiva nueva toma el tamaño de la diapositiva anterior.
- Arrastra una diapositiva en la tira, o en el lienzo por su número, para moverla. Suéltala entre dos filas del lienzo para empezar una sección nueva.
- Haz clic derecho en una diapositiva para ver más opciones:

<GuideImage name="slides/slide-menu" alt="El menú de una diapositiva: Nueva diapositiva, Duplicar, Omitir diapositiva, Mover a una sección nueva y Eliminar" />

**Omitir diapositiva** mantiene la diapositiva en la presentación, pero la deja fuera al presentar y del PDF. Las diapositivas omitidas pierden su número en la tira. **Mover a una sección nueva** empieza una sección con las diapositivas seleccionadas, y la flecha junto a la primera diapositiva de una sección la contrae.

Selecciona varias diapositivas con <Keys mac="⇧" other="Shift" /> o <Keys mac="⌘" other="Ctrl" /> para duplicarlas, omitirlas, moverlas o eliminarlas a la vez.

## Trabajar en una diapositiva

El botón de la parte superior de la tira cambia entre dos vistas:

- **Vista de cuadrícula** muestra toda la presentación, una sección por fila.
- **Vista de diapositiva** ajusta una sola diapositiva al lienzo, la seleccionada en la tira. La selección, el pegado y la lista de capas se quedan en esa diapositiva. Pulsa <kbd>↑</kbd> y <kbd>↓</kbd> en la tira para ir a la diapositiva anterior o siguiente.

<GuideImage name="slides/slide-view" alt="Vista de diapositiva: la diapositiva de la agenda llena el lienzo, con sus notas del orador debajo" />

## Añadir notas del orador

Escribe en el campo que hay debajo de la diapositiva, en Vista de diapositiva. Arrastra la línea de encima para dar más espacio a las notas. Las notas se muestran en la ventana del presentador y se incluyen en los archivos de PowerPoint.

## Cambiar el tamaño de diapositiva

Haz clic en una zona vacía del lienzo para que no haya nada seleccionado. En **Tamaño de diapositiva**, en el panel Diseño, elige **16:9**, **4:3**, **Cuadrado** o **Vertical**, o escribe un ancho y un alto. Todas las diapositivas de la presentación toman el nuevo tamaño.

Con **Escalar contenido** activado, lo que hay en cada diapositiva se escala para que encaje. Desactívalo para que las capas sigan sus restricciones, como cuando cambias el tamaño de un marco.

## Animar una diapositiva

Pon una diapositiva en Vista de diapositiva y abre la pestaña **Animar**, la varita junto a **Diseño** en la parte superior de la barra lateral derecha.

<GuideImage name="slides/animate" alt="La pestaña Animar: la transición Empujar de la diapositiva de la agenda, y sus pasos con los ajustes del segundo abiertos" />

**Transición de diapositiva** define cómo pasa la presentación a esta diapositiva. Haz clic en **+** para añadir una y elige su estilo: Disolver, Animación inteligente, Empujar, Deslizar hacia dentro, Deslizar hacia fuera, Mover hacia dentro o Mover hacia fuera. Animación inteligente se reproduce como Disolver por ahora, y conserva su ajuste en los archivos de Figma Slides. Define su dirección, su duración y su aceleración, y si espera un clic o avanza sola tras un retraso.

**Animaciones** hace entrar las capas de la diapositiva, o las hace salir, paso a paso:

1. Selecciona capas en la diapositiva.
2. Haz clic en **+** junto a **Animaciones**. Cada capa se convierte en un paso.
3. Haz clic en un paso para abrir sus ajustes: entrada o salida, un fundido o un deslizamiento y en qué sentido, su duración y su aceleración, y si empieza al hacer clic o después del paso anterior.

Arrastra los pasos para cambiar su orden, y haz clic en **−** para quitar uno. **Reproducir animaciones** muestra los pasos de la diapositiva en el lienzo, uno tras otro.

Las duraciones y las aceleraciones pueden usar [variables de tiempo y aceleración](./variables), así que un solo cambio actualiza todas las diapositivas que las usan.

## Presentar una presentación

Haz clic en el botón **Presentar** en la parte superior de la barra lateral derecha.

<GuideImage name="slides/present-menu" alt="El menú Presentar: Presentar, Presentar desde el principio y Presentar con notas del orador" />

- **Presentar** empieza en la diapositiva en la que estás, o en la seleccionada.
- **Presentar desde el principio** empieza en la primera diapositiva.
- **Presentar con notas del orador** también abre la ventana del presentador, para tenerla en tu propia pantalla.

La presentación ocupa toda la pantalla, y las diapositivas omitidas se dejan fuera. Los botones, interruptores y otros controles con [comportamientos](./components#hacer-que-un-componente-funcione-como-un-control) siguen funcionando en las diapositivas.

| Para | Pulsa |
| --- | --- |
| Reproducir el siguiente paso o diapositiva | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd> o <kbd>N</kbd>, o haz clic |
| Volver atrás | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd> o <kbd>P</kbd> |
| Ir a la primera o a la última diapositiva | <kbd>Home</kbd> o <kbd>End</kbd> |
| Dejar de presentar | <kbd>Esc</kbd> |

### La ventana del presentador

<GuideImage name="slides/presenter" alt="La ventana del presentador: la diapositiva de la agenda, la siguiente diapositiva, las notas del orador de la agenda y todas las diapositivas en la parte inferior" />

La ventana del presentador muestra la diapositiva que está en pantalla, la siguiente, tus notas para esta diapositiva y qué paso de sus animaciones se ha reproducido. Arriba están el número de diapositiva, un reloj y un temporizador, que **Reiniciar temporizador** vuelve a poner a cero, y abajo todas las diapositivas, para saltar a cualquiera de ellas.

Las mismas teclas funcionan en ella, y también las flechas que hay debajo de la diapositiva. Agranda o reduce las notas con los botones que tienen al lado. En la app de escritorio, la ventana del presentador es una ventana propia; en el navegador se abre en una ventana nueva, que el navegador puede pedirte que permitas.

## Exportar una presentación

Haz clic en una zona vacía del lienzo para que no haya nada seleccionado y [exporta la página](./exporting):

- **PDF** crea una página por diapositiva, en el orden de la presentación, dejando fuera las diapositivas omitidas.
- **PPTX** crea una diapositiva de PowerPoint por diapositiva, con sus notas del orador. Las diapositivas omitidas se incluyen, ocultas.

Selecciona primero unas diapositivas para exportar solo esas, como imágenes o en cualquier otro formato.

Para dar la presentación en sí a alguien que usa Figma, guárdala como archivo `.deck`.

## Usar la IA con una presentación

El [chat IA](./ai-chat) y los [agentes de programación](./coding-agents) tienen herramientas para presentaciones mientras hay una abierta. Pueden leer el esquema de la presentación, añadir y mover diapositivas, escribir notas del orador, omitir diapositivas y definir transiciones y animaciones, y diseñan cada diapositiva con las mismas herramientas que usan en los diseños.
