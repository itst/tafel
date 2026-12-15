# Exportieren und importieren

## Exportieren

**Boards** › **Dieses Board exportieren** speichert das ganze Board als Datei:

| Format | Wofür |
| --- | --- |
| **JSON (Tafel-Board)** | Eine Kopie, die du auf jedem Gerät wieder importieren kannst. Die Datei endet auf `.tafel.json`. |
| **SVG-Bild** | Ein Vektorbild: in jeder Größe scharf, für Dokumente und Folien. |
| **PNG-Bild** | Ein Bild zum Verschicken oder für eine Website. |
| **PDF** | Eine Seite in der Größe des Boards, zum Verschicken oder Drucken. |

Gut zu wissen:

- Exporte entstehen in deinem Browser. Sie funktionieren offline, und nichts wird irgendwohin geschickt.
- PNG und PDF werden in doppelter Größe des Boards gezeichnet, bei sehr großen Boards kleiner. Das PDF enthält ein Bild des Boards; sein Text lässt sich daher nicht markieren.
- SVG, PNG und PDF zeigen das neueste Abstimmungsergebnis, das du nicht ausgeblendet hast. JSON-Dateien enthalten keine Ergebnisse.
- In den Exporten der Teilnehmenden fehlen Rahmen, die die Moderation verborgen hat.
- Schlägt ein Bildexport fehl, etwa weil das Board sehr groß ist, versuche es mit **SVG-Bild**.

## Importieren

**Boards** › **Board importieren…** öffnet eine Datei als neues Board. Du kannst mehrere Dateien auf einmal wählen.

Tafel importiert:

- **Tafel-Boards** (`.tafel.json`), aus jeder Tafel exportiert;
- **Conceptboard-Boards**, aus der JSON-Datei, die Conceptboard als Download eines Boards anbietet. Tafel übernimmt, was es kann, als eigene Notizen, Texte, Formen, Linien und Bilder. In Conceptboard gedrehte Elemente kommen gerade an.

Alles in einer importierten Datei wird geprüft, wie alles, was von anderen kommt. Elemente, die Tafel nicht verwenden kann, bleiben draußen, und Tafel sagt, wie viele. Eine Datei, die mehr enthält, als ein Board fasst (5.000 Elemente oder 50 MB), wird nicht importiert.

## Wenn Tafel umgezogen ist

Hat dein Server eine neue Adresse, zeigt die alte einen Hinweis. Deine Boards ziehen nicht von selbst mit, weil Browser sie für jede Adresse getrennt speichern:

1. Wähle unter der alten Adresse im Hinweis **Alle Boards exportieren**. Du bekommst eine Datei mit allen Boards.
2. Öffne die neue Adresse und wähle **Boards** › **Board importieren…**, dann die Datei. Jedes Board kommt als eigenes Board zurück.

Geteilte Boards aus der Datei kommen als deine eigenen, nicht geteilten Kopien an. Um mit anderen an einem geteilten Board weiterzuarbeiten, öffne seinen Link unter der neuen Adresse und tritt mit dem Passwort bei.
