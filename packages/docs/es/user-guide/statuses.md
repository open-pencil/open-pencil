---
pageClass: guide
title: Estados
description: Marca en qué punto está cada pantalla o componente, como Draft, In review o Ready for dev, y elige los estados que usa tu equipo.
---

# Estados

Un estado indica a todos en qué punto está una parte del diseño: todavía un borrador, pendiente de revisión o lista para construir. Las secciones, los marcos, los componentes y las instancias pueden mostrar uno junto a su nombre en el lienzo.

<GuideImage name="statuses/canvas" alt="Una sección Cart con la etiqueta In review junto a su título, un marco Payment con un punto verde tras su nombre y la sección Estado del panel Diseño mostrando In review" />

## Dar un estado a una capa

1. Selecciona una sección, un marco, un componente o una instancia que esté directamente en la página o dentro de una sección.
2. En el panel Diseño, haz clic en **+** junto a **Estado** y elige un estado.

Una sección muestra su estado como una etiqueta junto a su título; un marco o un componente muestra un punto de color tras su nombre.

Con varias capas seleccionadas, el estado se aplica a todas. Si solo algunas pueden tenerlo, el panel indica a cuántas se aplicó.

## Cambiar o quitar un estado

Elige otro estado en el menú de la sección **Estado**, o haz clic en **−** para quitarlo. En el lienzo, haz clic en la etiqueta de una sección o en el punto de un marco para ver las mismas opciones.

Un marco dentro de otro marco, o dentro de una sección que muestra su propio estado, no muestra ninguno. Si ya tenía uno, el panel indica qué capa lo oculta, y el estado vuelve a mostrarse cuando la capa sale de ahí.

## Elegir tus estados

Cada archivo guarda su propia lista de estados. Un archivo nuevo empieza con **Ready for dev** y **Completed** de Figma.

1. Sin nada seleccionado, haz clic en el botón junto a **Estados** en el panel Diseño. **Editar estados…** en la sección Estado de una capa o en su menú del lienzo abre el mismo cuadro de diálogo.
2. Para empezar con una lista ya hecha, elige una **Plantilla**; sustituye toda la lista: **Entrega en Figma**, **Sencillo** (Draft, In progress, Done) o **Revisión de diseño** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Cambia el nombre de un estado, haz clic en su punto para cambiar el color, arrástralo para reordenarlo o escribe un nombre bajo la lista y pulsa Intro para añadir uno.
4. Haz clic en **Aplicar** y cierra el cuadro de diálogo.

Antes de aplicar, el cuadro de diálogo muestra cuántas capas pasarían de un estado a otro. Si eliminas un estado que usan algunas capas, elige adónde van: a otro estado o a ninguno. Aplicar es un solo paso de deshacer.

## Trabajar con archivos de Figma

**Ready for dev** y **Completed** se abren y se guardan como los estados propios de Figma, así que se ven en Figma y en Dev Mode. Siguen siendo de Figma aunque les cambies el nombre, así que **Done** y **Shipped** de las plantillas se guardan como Completed; el cuadro de diálogo marca estos estados. Los demás estados se quedan en el archivo para OpenPencil, y un estado cambiado en Figma prevalece cuando el archivo se vuelve a abrir.

## Dejar que los agentes lean y pongan estados

El chat de IA y los agentes de programación pueden listar las capas con cada estado y ponerles uno, por ejemplo para encontrar todo lo que sigue en revisión. Los scripts usan `openpencil.statuses` y `openpencil.setStatus`; consulta [Scripts](/es/developers/cli/scripting) y las [herramientas del servidor MCP](/developers/mcp-server#statuses).
