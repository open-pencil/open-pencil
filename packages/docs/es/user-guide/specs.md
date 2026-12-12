---
pageClass: guide
title: Especificaciones
description: Escribe documentación de diseño en el lienzo en Markdown, con instancias reales de componentes, y entrégasela a personas y agentes como archivo .md.
---

# Especificaciones

Una especificación es un documento que está en el lienzo junto a los diseños que describe. Su texto es Markdown, y cada uno de sus bloques es una capa: títulos, párrafos, listas, citas, código e instancias de tus componentes.

<GuideImage name="specs/spec" alt="Una especificación junto al conjunto de componentes Button: un título, un párrafo que muestra los valores de dos variables, una instancia viva de Button, una lista de tareas y la colección Theme como tabla" />

## Añadir una especificación

Pulsa <Keys mac="D" other="D" /> y haz clic donde deba empezar la especificación. Se abre con un título listo para escribir encima.

Para empezar desde un archivo, suelta un archivo `.md` en el lienzo, o elige **Archivo → Colocar…**. Abrir un archivo `.md` con **Archivo → Abrir…** crea un documento nuevo con la especificación dentro.

## Escribir en una especificación

Haz doble clic en un bloque para escribir en él. El cursor se coloca donde hiciste clic, y al hacer clic en otro bloque de la misma especificación pasas a él. La negrita, la cursiva, los enlaces y las listas funcionan como en cualquier texto.

Cada bloque que cambias vuelve a escribir su Markdown. Los bloques que no tocaste conservan el Markdown exactamente como se escribió.

Mientras escribes, el teclado se mueve entre bloques como en un documento:

- <Keys mac="Enter" other="Enter" /> divide un párrafo o un título en el cursor; después de un título, el resto pasa a ser un párrafo. En una lista o una cita empieza un elemento o una línea nuevos, y en una última línea vacía sale a un párrafo nuevo.
- <Keys mac="⌫" other="Backspace" /> al principio de un bloque lo une al final del bloque de arriba.
- Las flechas pasan al bloque de arriba o de abajo desde la primera o la última línea de un bloque, y al bloque siguiente desde su principio o su final.
- <Keys mac="Tab" other="Tab" /> anida un elemento de lista bajo el de arriba, y <Keys mac="⇧ Tab" other="Shift Tab" /> lo vuelve a sacar.

Escribe `/` al principio de un bloque, o después de un espacio, para abrir un menú de bloques que insertar: los tipos de bloque, un separador y los componentes del documento. Sigue escribiendo para filtrarlo, como `/head` para los títulos o `/butt` para un componente Button, y pulsa <Keys mac="Enter" other="Enter" /> o haz clic en una fila. Un bloque que se ha quedado vacío se convierte en el que eliges; si no, lo elegido va después. Un separador o un componente va seguido de un párrafo nuevo en el que escribir. <Keys mac="Esc" other="Esc" /> cierra el menú y deja la `/` tal como la escribiste.

<GuideImage name="specs/insert" alt="El menú / de una especificación: Párrafo, tres títulos, listas con viñetas, numeradas y de tareas, Cita y Bloque de código" />

Escribe un atajo al principio de un párrafo, seguido de un espacio, para convertirlo en otro bloque:

| Escribe | Para obtener |
| --- | --- |
| `#`, `##`, `###` | Título 1, 2 o 3 |
| `-` o `*` | Lista con viñetas |
| `1.` | Lista numerada |
| `[]` o `[ ]` | Lista de tareas (`[x]` para un elemento marcado) |
| `>` | Cita |

Mientras escribes en un bloque, la sección Especificación del panel Diseño le da formato con lo que Markdown puede contener: **Bloque** lo convierte en un párrafo, un título, una lista, una lista de tareas, una cita o un bloque de código, y **Formato de texto** pone las palabras seleccionadas en negrita, cursiva, tachadas o como código. **Enlace** las enlaza. La fuente, el tamaño y el color pertenecen a la especificación, así que no se ofrecen.

Haz clic en la casilla de un elemento de tarea para marcarlo o desmarcarlo; su Markdown cambia a `- [x]` o `- [ ]`.

El Markdown en línea toma su estilo en cuanto escribes su marca de cierre: `**bold**`, `*italic*`, `~~strikethrough~~` y `` `code` ``. Después se sigue escribiendo con el estilo propio del párrafo.

Escribe ```` ``` ````, opcionalmente con un lenguaje como ```` ```ts ````, y pulsa <Keys mac="Enter" other="Enter" /> para obtener un bloque de código. Cada uno de estos cambios es un paso de deshacer, después de lo escrito antes, así que deshacer justo después de un atajo recupera los caracteres escritos.

## Editar el Markdown

Selecciona la especificación y abre la pestaña **Código**, o haz clic en **Editar Markdown** en la sección Especificación del panel Diseño. La pestaña Código muestra el Markdown de la especificación, resaltado y con las líneas numeradas, y la especificación sigue lo que escribes. Los bloques que no cambian conservan sus capas, así que los comentarios y las selecciones sobre ellos se mantienen, y un solo deshacer revierte todo lo escrito desde que se seleccionó la especificación. Escribe `::` para un bloque como `::instance`, dentro de `component=""` para los componentes del documento, o después de una valla de código para su lenguaje. Cuando la especificación cambia en el lienzo, por un agente o por un colaborador, su Markdown en la pestaña Código lo sigue. Lo que estás escribiendo y aún se está aplicando se vuelve a aplicar encima de ese cambio, así que la edición de otro bloque hecha por un colaborador se conserva. El bloque en el que está el cursor se resalta con un contorno en el lienzo, como un elemento de Design JSX.

<GuideImage name="specs/code" alt="La pestaña Código con el Markdown de la especificación seleccionada, con líneas numeradas, junto a la especificación en el lienzo" />

## Mostrar un componente

Un bloque de instancia muestra una instancia real de un componente del documento:

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` nombra el componente o el conjunto de componentes. Los demás atributos eligen su variante y definen sus propiedades, como hace `<Instance>` en design JSX. Un bloque que nombra un componente que el documento no tiene muestra su Markdown en su lugar.

La instancia es una instancia como cualquier otra en el lienzo: haz doble clic dentro para seleccionar sus capas, cambia su variante y sus propiedades en el panel Diseño o edita su texto. El Markdown del bloque lo sigue, con todo lo que la instancia anula escrito en sus props. El intercambio de una instancia anidada dentro de ella también se escribe, como una anulación `Icon:component`. Un cambio que sus props no pueden describir, como un valor vinculado a una variable, se ve en el lienzo pero deja el Markdown del bloque como estaba; expón esa capa como propiedad de componente para conservarla en el Markdown.

## Mostrar variables

Un token muestra el valor de una variable en el texto de un bloque:

```md
Buttons use :token{name="color/primary"} on a :token{name="radius/md"} corner.
```

La especificación muestra el valor en el modo en el que está, un color después de una muestra, y lo vuelve a mostrar cada vez que la variable cambia, mientras su Markdown sigue nombrando la variable. Nombra una variable por su propio nombre, o por el nombre de su colección y su nombre, como `Colors/color/primary`, cuando dos variables comparten nombre. Un token cuya variable falta muestra su nombre.

Un bloque de tokens muestra una colección entera como tabla, una fila por variable y una columna por modo:

```md
::tokens{collection="Colors"}
::
```

Escribe `/` y el nombre de una variable o colección para insertar cualquiera de los dos. La sección Especificación del panel Diseño muestra las variables que enseña una especificación; abre una ahí para editarla en la ventana Variables.

## Compartir una especificación

- **Copiar Markdown** en la sección Especificación, o **Copiar/Pegar como → Copiar como Markdown** en el menú del lienzo, copia el Markdown de la especificación.
- En la sección **Exportar**, añade una exportación y elige **MD** para guardarla como archivo `.md`, o **Spec bundle** para guardar un archivo `.spec.json` que también contiene los valores de sus tokens e imágenes de sus instancias, que [`@open-pencil/comark`](https://www.npmjs.com/package/@open-pencil/comark) muestra en un sitio web hecho con VitePress, Nuxt Content o Vue.

Los bloques copiados de una Spec de Figma se pegan en el lienzo como una especificación de su Markdown, y una especificación copiada con **Copiar como Markdown** se pega en una Spec de Figma como sus bloques.

Un comentario fijado a una especificación se queda en el bloque en el que se dejó aunque cambien los bloques de arriba, y en la especificación si ese bloque se elimina.

Los agentes colocan, leen y editan especificaciones de la misma forma, con las herramientas `create_spec`, `get_spec`, `edit_spec` y `set_spec`. Consulta [Servidor MCP](/developers/mcp-server#specs).

## Mantener un sistema de diseño en DESIGN.md

Un [DESIGN.md](https://github.com/google-labs-code/design.md) describe un sistema de diseño para agentes de programación: sus tokens están en el front matter al principio del archivo, y después viene el texto sobre cómo usarlos. Una especificación que es un DESIGN.md mantiene ese front matter y las variables y estilos de texto del documento sincronizados.

1. Abre o arrastra un archivo llamado `DESIGN.md`, o selecciona una especificación y elige **Convertir en DESIGN.md** en la sección Spec; **Dejar de sincronizar** la vuelve Markdown simple. Para empezar desde el documento, elige **Colocar una especificación DESIGN.md** en el menú de copia de la ventana de variables: enumera los colores, longitudes, movimientos, estilos de texto y componentes del documento bajo las secciones de DESIGN.md.
2. Cambia una variable o un estilo de texto, y el front matter muestra el valor nuevo.
3. Cambia un valor en el front matter, en el lienzo o en la pestaña Code, y la variable o el estilo de texto del que viene cambia con él. Un token nuevo de color, longitud o movimiento se convierte en una variable de la colección con el nombre del sistema de diseño, y uno nuevo de tipografía en un estilo de texto. Una curva de easing que no es una Bézier cúbica, como `steps(4, end)`, queda solo en el front matter. **Deshacer** revierte el cambio.

Para guardar el archivo, añade una exportación en la sección **Exportar** de la especificación y elige **DESIGN.md**. Un DESIGN.md no tiene modos, así que contiene el modo predeterminado de cada colección; las variables para las que no tiene lugar, como textos o booleanos, se omiten, y quitar un token del front matter no toca su variable.

En el texto, una referencia como `{colors.primary}` muestra el valor de la variable que nombra, con una muestra si es un color, y lo sigue cuando cambia. Una referencia a un token de tipografía queda tal como está escrita, porque los estilos de texto no son variables.
