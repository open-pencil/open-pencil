---
pageClass: guide
title: Abrir y guardar
description: Abre documentos y páginas web, coloca archivos y guarda tu trabajo.
---

# Abrir y guardar

OpenPencil abre y guarda archivos `.fig`, el mismo formato que usa Figma. También abre páginas web, archivos `.pen` de pen.dev y archivos de Sketch.

## Abrir un documento

Pulsa <Keys mac="⌘ O" other="Ctrl O" /> y elige un archivo, o arrastra uno a la ventana. Se abre en una pestaña nueva.

## Abrir un archivo de Sketch

Abre un archivo `.sketch` como cualquier otro. Sus páginas y capas llegan con sus símbolos y sus instancias, anulaciones incluidas, los símbolos de bibliotecas, los estilos de capa y de texto compartidos y las variables de color. Smart Layout y las pilas se convierten en auto-layout allí donde el auto-layout coloca las capas igual que Sketch.

El texto usa las fuentes que incrusta el archivo o, si no, la fuente instalada, local o incluida con el mismo nombre. Una fuente que no está en ninguno de ellos [falta](./text-editing#cuando-falta-una-fuente), como en cualquier archivo. Un archivo en un formato demasiado antiguo para abrirse pide que primero lo vuelvas a guardar en un Sketch actual.

En la app de escritorio en macOS, las capas copiadas en Sketch se pegan como capas, con los símbolos, estilos y variables de color que usan.

## Abrir una página web

<GuideLegend>

<GuideImage name="files/open-url" alt="El diálogo Abrir desde URL con una dirección y tres tamaños de ventana" />

1. Elige **Archivo → Abrir desde URL**.
2. Escribe la dirección.
3. Elige el tamaño de ventana para el que se maqueta la página.
4. Haz clic en **Abrir**.

</GuideLegend>

La página se convierte en capas que puedes editar. Una dirección también puede llevar a una imagen o a un archivo de diseño.

La app de escritorio abre cualquier dirección y antes ejecuta los scripts de la página. Si eso se detiene en un aviso de cookies o en una página de inicio de sesión, desactiva **Ejecutar los scripts de la página**. En el navegador, solo se pueden abrir los sitios que lo permiten, y sus scripts no se ejecutan.

En la app de escritorio, el texto en las fuentes del sistema las conserva, tal como lo mostraba la página: SF Pro, Helvetica y Times en un Mac, Segoe UI y Arial en Windows, y las fuentes que elige tu sistema Linux.

Para detenerlo, cierra la pestaña.

## Añadir un archivo a tu diseño

Elige **Archivo → Colocar**, o arrastra el archivo al lienzo. Puedes colocar imágenes, archivos SVG y páginas HTML.

## Guardar

- **Guardar**, con <Keys mac="⌘ S" other="Ctrl S" />, actualiza el archivo que abriste. Los navegadores que no pueden escribir en tus archivos, como Firefox y Safari, lo descargan en su lugar.
- **Guardar como**, con <Keys mac="⇧ ⌘ S" other="Ctrl Shift S" />, te permite elegir un nombre o una ubicación nuevos.

Los archivos en otros formatos, como `.pen` y `.sketch`, se guardan como un archivo `.fig` nuevo, y el original se queda como estaba. Los archivos guardados se abren en Figma.

## Reducir el tamaño de un archivo

1. Haz clic en una zona vacía del lienzo para que no haya nada seleccionado.
2. En el panel Diseño, busca **Documento**.
3. Elige **Menor** o **Mínima**.

Los archivos más pequeños tardan más en guardarse. **Rápida** guarda como lo hace Figma, y Figma abre los tres.

## Recuperar el trabajo sin guardar

OpenPencil guarda una copia de los documentos que nunca guardaste en un archivo, incluso después de cerrar sus pestañas. Inicio las muestra en **Trabajo sin guardar**: abre una para seguir trabajando en ella, o elige **Descartar** para eliminar la copia.

Las copias se quedan en este ordenador, en este navegador o en esta app, y no sustituyen a guardar. Para dejar de conservarlas, desactiva **Conservar automáticamente el trabajo no guardado** en **Ajustes → General → Recuperación**.
