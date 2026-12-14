# Wer Boards teilen darf

Alle, die Tafel auf deinem Server öffnen können, können einem Board **beitreten**, wenn sie Link und Passwort haben. Wer ein neues Board **teilen** und damit Daten auf deinem Server speichern darf, entscheidest du.

## Mit einem Token (empfohlen)

Setze `CREATE_TOKEN` in `/etc/tafel.env` und starte neu. Wer ein Board teilt, muss dann dieses Token im Dialog **Teilen** als **Zugangstoken des Servers** eingeben. Teilnehmende brauchen es nie.

```sh
CREATE_TOKEN=hier-ein-langer-zufaelliger-text
```

`openssl rand -hex 16` erzeugt ein gutes Token. Es darf höchstens 256 Zeichen lang sein. Steht die Zeile da, ist aber leer, startet das Relay nicht, denn ein leeres Token hieße stillschweigend: offener Server.

## Ein Token pro Person oder Team

Mit `CREATE_TOKENS` gibst du mehrere Tokens aus, jedes mit einem Namen:

```sh
CREATE_TOKENS=anna:langer-zufaelliger-text,team-b:anderer-zufaelliger-text
```

Jedes davon erlaubt, ein neues Board zu teilen, und das Protokoll sagt, welches es war, zum Beispiel `Created board <id> (token "anna")`. Um ein Token zurückzuziehen, entferne es und starte neu.

- Namen: Buchstaben, Ziffern, `_` und `-`, höchstens 32 Zeichen.
- Tokens: kein Komma, höchstens 256 Zeichen.
- `CREATE_TOKEN` zählt, falls ebenfalls gesetzt, als Token mit dem Namen `default`.

## Ein offener Server

Ohne `CREATE_TOKEN` oder `CREATE_TOKENS` können alle, die den Server erreichen, Boards darauf teilen. Genau das soll ein öffentlicher Server, und es hat seinen Preis: Fremde können deinen Speicher nutzen. Das Relay bremst sie auf drei Arten:

- Eine Adresse kann 30 Boards pro Stunde anlegen (`MAX_NEW_BOARDS_PER_HOUR`).
- Die gespeicherten Änderungen eines einzelnen Boards dürfen 400 MB nicht überschreiten.
- Sobald weniger als 1 GB frei ist, wird nichts mehr gespeichert (`MIN_FREE_BYTES`), sodass die Platte nie ganz voll wird.

Wer viele Adressen hat, kann den Platz trotzdem bis zu dieser Reserve nutzen. Wenn dich das stört, setze ein Token oder [beschränke den Zugang](./restrict-access).

## Ein Hinweis für alle

`NOTICE` zeigt eine Zeile von dir auf jedem geteilten Board und in den Dialogen **Teilen** und **Beitreten**, zum Beispiel:

```sh
NOTICE=Nur für den internen Gebrauch, keine Kundendaten
```

Er lässt sich nicht wegklicken. Reiner Text, höchstens 300 Zeichen.
