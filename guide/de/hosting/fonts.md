# Eigene Schriften

Das Menü **Schrift** bietet Standard, Serif, Handschrift und Mono. Du kannst weitere hinzufügen, zum Beispiel eure Hausschrift. Alle, die Tafel von deinem Server öffnen, finden sie dann im Menü und sehen sie auf jedem Gerät, ohne etwas zu installieren.

Für Handschrift musst du nichts einrichten: Der Server bringt dafür eine Schrift mit, Kalam, unter der SIL Open Font License. Sie deckt west- und mitteleuropäische Sprachen ab; andere Buchstaben erscheinen in einer Schrift des Geräts.

## Eine Schrift hinzufügen

Lege einen Ordner für deine Schriften an, mit einem eigenen Ordner für jede Schrift. Der Name dieses Ordners ist der Name im Menü:

```
/etc/tafel/fonts/
  Company Sans/
    regular.woff2
    bold.woff2
    italic.woff2
    bold-italic.woff2
  Unsere Handschrift/
    regular.woff2
```

- Nur `regular` ist nötig. Fehlt ein Schnitt, neigen oder verdicken Browser die Buchstaben selbst, was weniger gut aussieht.
- Die Formate sind `.woff2`, `.woff`, `.ttf` und `.otf`. WOFF2 ist am kleinsten und lädt am schnellsten.
- Eine Schrift kann nicht Standard, Serif, Handwriting oder Mono heißen, denn diese hat Tafel schon (Handwriting ist der englische Name von Handschrift). Jeder andere Ordnername geht.
- Nimm den echten Namen der Schrift. Wo die Schriften deines Servers fehlen, sucht Tafel nach einer installierten Schrift mit diesem Namen.

Das Relay läuft als Benutzer `tafel`, und dieser muss die Dateien lesen können:

```sh
sudo chmod -R a+rX /etc/tafel/fonts
```

Setze dann `FONTS_DIR` in `/etc/tafel.env` und starte das Relay neu:

```sh
FONTS_DIR=/etc/tafel/fonts
```

Das Protokoll listet die gefundenen Schriften auf und nennt jede Schrift und Datei, die es ausgelassen hat, mit dem Grund. Starte das Relay nach jeder Änderung am Ordner neu.

## Prüfe die Lizenz

::: warning
Wer die Adresse deines Servers öffnen kann, kann auch die Schriftdateien herunterladen, selbst ohne Board-Passwort. Verwende nur Schriften, deren Lizenz den Einsatz auf Websites erlaubt.
:::

## Wo die Schriften erscheinen

- **Auf deinem Server:** auf jedem Board, auch auf einem nicht geteilten. Ein Browser lädt eine Schrift erst, wenn ein Board sie verwendet oder das Menü geöffnet wird.
- **In PNG- und PDF-Exporten:** ja.
- **In SVG-Exporten:** nur dort, wo die Schrift installiert ist. Die Datei nennt die Schrift, enthält sie aber nicht, damit du die Schriftdateien nicht weitergibst.
- **In der lokalen Version oder auf einem anderen Server:** dieselbe Schrift, wenn jener Server eine mit gleichem Namen anbietet oder sie auf dem Gerät installiert ist. Sonst erscheint der Text in Standard. Das Board merkt sich den Namen, also ist die Schrift wieder da, sobald das Board von deinem Server geöffnet wird.

Entfernst du eine Schrift, erscheint ihr Text ebenfalls in Standard, bis du wieder eine mit diesem Namen hinzufügst.
