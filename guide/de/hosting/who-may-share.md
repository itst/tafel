# Wer Boards teilen darf

Alle, die Tafel auf deinem Server öffnen können, können einem Board **beitreten**, wenn sie Link und Passwort haben. Wer ein neues Board **teilen** und damit Daten auf deinem Server speichern darf, entscheidest du.

## Mit einem Token (empfohlen)

Setze `CREATE_TOKEN` in `/etc/tafel.env` und starte das Relay neu. Wer ein Board teilt, muss dann dieses Token im Dialog **Teilen** als **Zugangstoken des Servers** eingeben. Teilnehmende brauchen es nie.

```sh
CREATE_TOKEN=hier-ein-langer-zufaelliger-text
```

`openssl rand -hex 16` erzeugt ein gutes Token. Es darf höchstens 256 Zeichen lang sein. Steht die Zeile in der Datei, ist aber leer, startet das Relay nicht: Ein leeres Token würde sonst stillschweigend einen offenen Server bedeuten.

## Ein Token pro Person oder Team

Mit `CREATE_TOKENS` gibst du mehrere Tokens aus, jedes mit einem Namen:

```sh
CREATE_TOKENS=anna:langer-zufaelliger-text,team-b:anderer-zufaelliger-text
```

Mit jedem davon lassen sich neue Boards teilen, und das Protokoll verrät, mit welchem, zum Beispiel `Created board <id> (token "anna")`. Um ein Token zurückzuziehen, entferne es und starte das Relay neu.

- Namen: Buchstaben, Ziffern, `_` und `-`, höchstens 32 Zeichen.
- Tokens: kein Komma, höchstens 256 Zeichen.
- `CREATE_TOKEN` zählt, falls ebenfalls gesetzt, als Token mit dem Namen `default`.

## Ein offener Server

Ohne `CREATE_TOKEN` oder `CREATE_TOKENS` können alle, die den Server erreichen, Boards darauf teilen. Für einen öffentlichen Server ist das so gewollt, hat aber seinen Preis: Fremde können deinen Speicherplatz nutzen. Das Relay bremst sie auf drei Arten:

- Eine Adresse kann 30 Boards pro Stunde anlegen (`MAX_NEW_BOARDS_PER_HOUR`).
- Die gespeicherten Änderungen eines einzelnen Boards dürfen 400 MB nicht überschreiten.
- Sobald weniger als 1 GB frei ist, wird nichts mehr gespeichert (`MIN_FREE_BYTES`), sodass die Platte nie ganz voll wird.

Wer viele Adressen hat, kann den Platz trotzdem bis zu dieser Reserve nutzen. Wenn dir das Sorgen macht, setze ein Token oder [beschränke den Zugang](./restrict-access).

## Ein Hinweis für alle

`NOTICE` zeigt eine Zeile von dir auf jedem geteilten Board und in den Dialogen **Teilen** und **Beitreten**, zum Beispiel:

```sh
NOTICE=Nur für den internen Gebrauch, keine Kundendaten
```

Er lässt sich nicht wegklicken. Reiner Text, höchstens 300 Zeichen.
