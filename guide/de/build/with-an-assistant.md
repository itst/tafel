# Mit einem KI-Assistenten

Ein KI-Assistent wie Claude oder ChatGPT kann ein Board für dich vorbereiten. Du sagst, was du brauchst, der Assistent entwirft es und gibt dir einen Link, der das fertige Board in Tafel öffnet. Ab da ist es ein Board wie jedes andere.

Das geht mit einem Tafel-Server, auf dem es [eingeschaltet ist](/de/hosting/assistants).

## Den Assistenten verbinden

Der Assistent braucht eine Adresse: die deines Tafel-Servers, gefolgt von `mcp`. Öffnest du Tafel unter `https://example.com/tafel/`, lautet sie

```
https://example.com/tafel/mcp
```

- **Claude oder ChatGPT im Browser:** Öffne die Einstellungen, such nach **Konnektoren** (manche Assistenten sagen Apps oder MCP-Server), füge einen eigenen hinzu und gib die Adresse ein. Eine Anmeldung ist nicht nötig. Nicht jeder Tarif bietet das an.
- **Claude Code:** Führe das einmal im Terminal aus:

  ```sh
  claude mcp add --transport http tafel https://example.com/tafel/mcp
  ```

Auch andere Assistenten, die MCP über HTTP unterstützen, brauchen nur die Adresse.

## Um ein Board bitten

Sag, wofür das Board ist, wer damit arbeitet und wie es aussehen soll. Zum Beispiel:

> Bereite in Tafel eine Segelboot-Retrospektive für mein sechsköpfiges Team vor. Gestalte sie in Blau- und Grüntönen.

> Stelle den Bestellablauf aus diesem Repository als Tafel-Board dar. Zeig auch, was passiert, wenn eine Zahlung fehlschlägt.

Für die zweite Bitte brauchst du einen Assistenten, der deine Dateien lesen kann, etwa einen Programmierassistenten. Er liest sie selbst und schickt Tafel nur das fertige Board.

## Das Board öffnen

Öffne den Link vom Assistenten. Das Board erscheint in deinem Browser, und eine Zeile am unteren Rand erinnert dich daran, dass es nur dort liegt.

Sieh dir das Board an, bevor du es verwendest. Der Assistent kennt die Regeln für ein ordentliches Board, aber er sieht das Ergebnis nicht, und er kann sich inhaltlich irren.

## Um Änderungen bitten

Sprich einfach weiter mit dem Assistenten: „Mach es grüner“ oder „Ergänze den Ablauf für Erstattungen“. Er ändert seinen Entwurf, der Link bleibt gleich. Öffne den Link noch einmal, um die neue Fassung zu sehen:

- Hast du dein Board nicht geändert, ersetzt die neue Fassung es.
- Hast du es geändert oder geteilt, bleibt deines erhalten, und die neue Fassung öffnet sich als zweites Board.

Der Assistent sieht nicht, was du in Tafel änderst. Sobald du selbst am Board arbeitest, machst du am einfachsten dort weiter.

## Andere einladen

Klicke auf **Teilen** und behalte das vorgeschlagene Passwort oder wähle ein eigenes, wie bei jedem Board. Siehe [Teilen und einladen](/de/workshop/share).

Schick den Teilnehmenden nicht den Link vom Assistenten. Alle, die ihn öffnen, bekommen eine eigene, getrennte Kopie, und niemand sieht, was die anderen schreiben.

## Wer was sehen kann

- **Der Anbieter des Assistenten** sieht alles, was du dem Assistenten sagst, das Board, das er schreibt, und den Link.
- **Der Tafel-Server** sieht das Board und seinen Schlüssel, während der Assistent es anlegt, liest oder ändert. Er speichert das Board nur verschlüsselt und ohne den Schlüssel.
- **Alle, die den Link haben**, können den Entwurf öffnen und ändern, bis er abläuft. Tafel entfernt den Schlüssel sofort aus der Adresszeile, aber der Verlauf deines Browsers kann den ganzen Link behalten. Denk daran, wenn du einen Computer mit anderen teilst.
- **Sobald du auf Teilen klickst**, schützt dein Passwort das geteilte Board wie jedes andere. Weder der Assistent noch der Server können lesen, was dort geschrieben wird, und der Link vom Assistenten führt nicht dorthin.

Ein Board über euren Quellcode oder andere interne Dinge kann vertraulich sein. Lass es auf dem Server deiner eigenen Organisation vorbereiten, mit einem Assistenten, den sie erlaubt.

## Grenzen

- Ein Entwurf läuft 24 Stunden nach der letzten Änderung ab. Ein Board, das du geöffnet hast, bleibt in deinem Browser.
- Ein Entwurf fasst höchstens 1.000 Elemente und 256 KB an Daten und keine Fotos. Die fügst du in Tafel hinzu.
- Der Server nimmt nur eine begrenzte Zahl von Entwürfen an. Hat er keinen Platz, sagt dir das der Assistent; versuch es dann später noch einmal.
