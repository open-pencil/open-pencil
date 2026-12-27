---
title: Figma-Alternativen im Vergleich
description: Open-Source- und kostenlose Alternativen zu Figma nebeneinander – OpenPencil, Penpot, Lunacy, Grida, Graphite, Quant-UX, pen.dev und Paper – nach Lizenz, Plattformen, Unterstützung für Figma-Dateien, Offline-Nutzung, Self-Hosting und KI.
---

# Figma-Alternativen im Vergleich

Teams verlassen Figma aus unterschiedlichen Gründen: um ihre Dateien selbst zu besitzen, um offline oder unter Linux zu arbeiten, um einen eigenen Server zu betreiben, um ihre KI selbst zu wählen oder um nicht mehr pro Platz zu zahlen. Die folgenden Werkzeuge beantworten diese Anforderungen unterschiedlich. Die Tabelle gibt die Dokumentation der jeweiligen Produkte vom November 2026 wieder; die Links führen zu ausführlichen Vergleichen.

|                                   | Lizenz          | Plattformen                         | Figma-Dateien                              | Offline                  | Self-Hosting  | KI und Agenten                                     |
| --------------------------------- | --------------- | ----------------------------------- | ------------------------------------------ | ------------------------ | ------------- | -------------------------------------------------- |
| **OpenPencil**                    | MIT, Apache 2.0 | macOS, Windows, Linux, Web          | Öffnet und speichert `.fig`                | Ja                       | Ja            | Integrierter Assistent, MCP-Server, CLI            |
| [Penpot](./penpot)                | MPL 2.0         | Web                                 | Über ein Plugin, das in Figma läuft        | Nein                     | Ja            | MCP-Server                                         |
| [Lunacy](./lunacy)                | Proprietär      | macOS, Windows, Linux, Web          | Öffnet `.fig`                              | Ja                       | Kostenpflichtige Lizenz | KI-Chat, MCP-Server                      |
| [Grida](https://grida.co)         | Apache 2.0      | macOS, Windows, Linux, Web          | Importiert `.fig`                          | —                        | —             | KI mit Guthaben oder eigenem Schlüssel; MCP in Vorabversionen |
| [Graphite](https://graphite.art)  | Apache 2.0      | Web; Desktop im Test                | Nein                                       | Ja                       | Nicht nötig   | —                                                  |
| [Quant-UX](https://quant-ux.com)  | GPL 3.0         | Web                                 | Importiert über die API von Figma          | Nein                     | Ja            | KI-Designassistent                                 |
| [pen.dev](./pen-dev)                | Proprietär      | macOS, Windows, Linux, Web, VS Code | Importiert `.fig`                          | —                        | Nein          | Agenten auf der Arbeitsfläche, MCP-Server          |
| [Paper](./paper)                  | Proprietär      | macOS, Windows, Linux, Web          | Einfügen aus Figma                         | —                        | Nein          | MCP-Server                                         |
| [Figma](./figma)                  | Proprietär      | macOS, Windows, Web                 | Nativ                                      | Nur bereits offene Dateien | Nein        | Figma AI mit Guthaben, MCP-Server                  |

Ein Gedankenstrich bedeutet, dass die Dokumentation des Produkts dazu nichts sagt.

## Wofür sie gedacht sind

- **OpenPencil** ist ein Design-Editor, der weiter mit Figma-Dateien arbeitet: Er öffnet und speichert `.fig`, läuft auf allen Desktop-Plattformen offline und ist darauf ausgelegt, von KI und Skripten gesteuert zu werden. Cloud ist optional und lässt sich selbst hosten.
- **[Penpot](./penpot)** ist die etablierteste Open-Source-Designplattform: webbasiert, mit eigenem Format, Prototyping und einem Server, den man selbst hosten kann.
- **[Lunacy](./lunacy)** ist ein kostenloser Closed-Source-Desktop-Editor von Icons8 mit einer großen integrierten Grafikbibliothek.
- **[Grida](https://grida.co)** ist eine Open-Source-Arbeitsfläche für Design, Bilder und Folien in einem frühen Entwicklungsstadium.
- **[Graphite](https://graphite.art)** ist ein Open-Source-Vektor- und Rastereditor auf Basis eines Knotengraphen, gedacht für Illustration und prozedurale Grafik statt für Interface-Design.
- **[Quant-UX](https://quant-ux.com)** ist ein Open-Source-Werkzeug für Prototyping und Usability-Tests.
- **[pen.dev](./pen-dev)** und **[Paper](./paper)** sind kommerzielle Designwerkzeuge für die Arbeit mit KI-Coding-Agenten.
