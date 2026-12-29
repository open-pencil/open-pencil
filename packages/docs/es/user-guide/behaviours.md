---
pageClass: guide
title: Comportamientos
description: Haz que un componente funcione como un botón, interruptor, control deslizante, menú, selector o diálogo de verdad, pruébalo en la vista previa y expórtalo como código Vue o React.
---

# Comportamientos

Un comportamiento hace que un componente funcione como un control de verdad cuando ves la vista previa de tu diseño: los interruptores cambian, los controles deslizantes se arrastran, los campos de texto aceptan escritura y los selectores abren su lista. No necesita capas nuevas.

Indica qué propiedades del componente guardan el valor del control y qué slots dibujan sus partes. Los controles vienen de [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="Una tarjeta Billing en la vista previa con un selector de plan en Free, sobre filas de puestos, renovación, facturas y pago" caption="En la vista previa" />
<GuideImage name="behaviours/open" alt="La misma tarjeta con el selector abierto sobre las filas: Free y Pro bajo Personal, una línea divisoria y Team" caption="Haz clic en el selector y se abre su lista" />

</GuidePair>

## Elegir un control

1. Selecciona un componente principal o un conjunto de componentes. En [Componentes](./components) se explica cómo crear uno.
2. En el panel Diseño, haz clic en **+** junto a **Comportamiento**.
3. Elige un control, o escribe para buscarlo.

<GuideImage name="behaviours/picker" alt="La lista Añadir comportamiento con los primeros controles, cada uno con una línea sobre lo que hace" />

Puedes elegir Botón, Campo de texto, Área de texto, Campo numérico, Interruptor de alternancia, Interruptor, Casilla, Opción, Grupo de opciones, Grupo de alternancia, Control deslizante, Progreso, Pestañas, Pestaña, Plegable, Acordeón, Popover, Tooltip, Tarjeta flotante, Menú desplegable, Selector y Diálogo. Para quitar un comportamiento, haz clic en **−** junto a **Comportamiento**.

## Completar lo que necesita

Cada control pide aquello con lo que trabaja. Un interruptor necesita una propiedad que diga si está encendido; un control deslizante, los slots que dibujan su pista y su control; un selector, un disparador y el contenido que abre.

<GuideImage name="behaviours/missing" alt="La sección Comportamiento de un Interruptor con la línea Falta: Marcado y un campo Marcado sin propiedad elegida" />

Mientras el control no funcione, una línea bajo su nombre dice lo que falta. Haz clic en un nombre de esa línea para ir a su fila.

En cada fila, elige la propiedad o el slot que hace ese trabajo. Para usar como parte una capa que dibujaste, como la bola de un interruptor, conviértela antes en slot con **Crear slot** (ver [Componentes](./components)). Una fila también puede crear lo que falta: **Añadir variantes Off y On** añade las variantes que necesita un valor, y **Añadir slot Control** añade un slot vacío en cada variante.

**Más opciones** reúne las filas de las que un control puede prescindir, como el control de un interruptor o la propiedad que lo desactiva. Cuando no falta nada, la sección muestra **Listo**. Un diálogo está listo sin **Título**, pero la línea recomienda uno, porque el título nombra el diálogo para los lectores de pantalla.

## Dibujar estados como hover y pulsado

Un control puede verse distinto bajo el puntero, mientras se pulsa, con el foco del teclado, desactivado y, en los campos y otros controles de formulario, cuando no es válido. Cada uno de esos aspectos es una variante.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="La sección Comportamiento de un Interruptor, marcada como Listo, con Marcado vinculado a State, Control, Estados vinculado a Interaction y una transición de 200 ms con Ease out" />

- **Estados** es la propiedad de variante que los dibuja. Debajo, elige qué valor suyo corresponde a cada estado; un estado en **Ninguno** se ve como el predeterminado. Si el componente aún no tiene variantes, **Añadir variantes de estado** crea una para cada estado, lista para dibujar.
- **Transición** suaviza el paso del control de un estado al siguiente. Haz clic en **+** para añadirla y ajusta su duración y su curva. Ambas pueden seguir [variables de curva y tiempo](./variables).

</GuideLegend>

## Crear menús, selectores y diálogos

Los popovers, tooltips, tarjetas flotantes, menús desplegables, selectores y diálogos abren su contenido desde un disparador. Dibújalos como un conjunto de componentes con una propiedad **Open**:

1. En la variante **Open=Off**, dibuja el disparador en reposo.
2. En la variante **Open=On**, dibuja también el contenido donde aparece: debajo o al lado del disparador, o sobre el marco en un diálogo. Dale posición absoluta, para que sobresalga del componente en vez de agrandarlo.
3. En la sección Comportamiento, elige la propiedad **Open** y los slots **Disparador** y **Contenido**.

<GuideImage name="behaviours/open-variant" alt="Un conjunto Plan select: la variante Open=Off muestra solo el disparador, y la variante Open=On el disparador con su lista debajo" />

La variante cerrada no tiene por qué dibujar el contenido. Para que un selector muestre el elemento elegido, ajusta su **Valor**, en **Más opciones**, a la propiedad de texto que muestra su disparador.

## Añadir encabezados y divisores a una lista

Cada capa de la lista de un menú o un selector es un elemento que se puede elegir. Para convertir una en encabezado o línea divisoria, o para agrupar elementos bajo un encabezado:

1. Selecciona la capa dentro de la lista del componente principal. Selecciona el elemento en sí, no una capa dentro de él.
2. En **Comportamiento**, ajusta **Función** a **Etiqueta**, **Separador** o **Grupo**. **Elemento** lo vuelve a convertir en elemento.

<GuideImage name="behaviours/role" alt="La sección Comportamiento de una capa de la lista de un Selector, con Función en Separador y la indicación de que solo se pueden elegir elementos" />

Las capas de un grupo también son elementos, etiquetas y separadores, y el grupo toma el nombre de su etiqueta. Las etiquetas y los separadores nunca se eligen en la vista previa.

## Probarlo en la vista previa

Coloca una [instancia](./components) del componente en un marco y pulsa <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> o haz clic en ▶ junto a **Compartir**. La vista previa ejecuta las instancias de la página como controles de verdad, en los estados que dibujaste; los componentes principales no cambian.

- Los interruptores cambian, los controles deslizantes se arrastran, las pestañas abren sus paneles y los campos de texto aceptan escritura, con el teclado funcionando como en un navegador.
- Los popovers, menús, selectores y diálogos se abren desde su disparador y se cierran con <Keys mac="Esc" other="Esc" /> o con un clic fuera. Un diálogo oscurece el marco en el que está.
- **Restablecer** devuelve cada control a como se dibujó.

La vista previa nunca cambia tu archivo. Los marcos con [movimiento](./motion) también reproducen sus líneas de tiempo, y los controles siguen funcionando cuando [presentas diapositivas](./slides). Pulsa <Keys mac="Esc" other="Esc" /> sin nada abierto para volver a editar.

## Llevarlo al código

Selecciona el componente y abre la pestaña **Código** para verlo como un componente Vue basado en Reka UI o un componente React basado en Radix. Sus estados se convierten en CSS para hover, pulsado, foco y desactivado, y su transición también se escribe como CSS. Los componentes Vue y React [exportados](/developers/cli/exporting) funcionan igual, y también las historias de Storybook para Vue o React; las historias HTML muestran cada variante, pero no responden a los clics.

Los comportamientos se guardan con el componente en los archivos `.fig`, y lo acompañan cuando lo copias o lo publicas en una [biblioteca](/user-guide/component-libraries).

## Pedírselo a un agente

El [chat con IA](./ai-chat) y los [agentes de código](./coding-agents) pueden añadir un comportamiento por ti, como «haz de esto un interruptor» o «convierte el conjunto Plan en un selector», y decirte qué le falta todavía a un componente.
