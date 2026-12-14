# So funktioniert das Teilen

## Boards bleiben auf deinem Gerät

Deine Boards werden in deinem Browser gespeichert. Solange du ein Board nicht teilst, verlässt es dein Gerät nie. Tafel hat keine Konten, keine Werbung, keine Statistik und keine Tracker, und es lädt nichts von anderen Websites.

## Ein Link und ein Passwort

**Teilen** erstellt einen Link, geschützt durch ein Passwort, das du wählst. Alle, die beides haben, können das Board sehen und ändern, gemeinsam und live. Verschicke beides getrennt, damit niemand, der eines sieht, auch das andere hat.

Das Passwort ist das einzige Geheimnis, das ein geteiltes Board schützt. Deshalb verlangt Tafel mindestens 12 Zeichen. Länger ist besser.

## Verschlüsselt, bevor es geht

Bevor ein geteiltes Board deinen Browser verlässt, verschlüsselt dein Browser es mit dem Passwort. Der Server speichert das verschlüsselte Board nur und gibt es weiter. Er erfährt das Passwort nie und kann das Board deshalb nicht lesen. Das können nur Browser, die das Passwort kennen.

Für alle, die es genau wissen wollen: Verschlüsselt wird mit AES-256-GCM, mit einem Schlüssel, der per PBKDF2-SHA256 mit 600.000 Iterationen aus dem Passwort abgeleitet wird.

Weil der Server das Passwort nie hat, **kann niemand ein verlorenes Passwort wiederherstellen**: weder du noch die Leute, die den Server betreiben.

## Was der Server sieht

Der Server sieht:

- die Kennung des Boards, die Teil des Links ist;
- Größe und Zeitpunkt von Änderungen;
- die IP-Adressen der Browser, die sich verbinden.

Den Inhalt, den Namen des Boards und die Namen der Leute sieht er nicht.

## Was unverschlüsselt bleibt

Die Kopien der Boards in deinem Browser sind nicht verschlüsselt. Alle, die denselben Browser auf demselben Gerät benutzen, können sie öffnen. Lösche deine Boards auf einem gemeinsam genutzten Computer, wenn du fertig bist (**Boards** › **Board löschen…**).

## Bilder, die du hinzufügst

Bilder, die du hinzufügst, werden neu kodiert, bevor sie aufs Board kommen. Das entfernt versteckte Metadaten, etwa den Ort, an dem ein Foto aufgenommen wurde. Tafel speichert nur PNG- und JPEG-Bilder, im Board selbst, und lädt nie Bilder von anderen Websites.

## Schutz gegen Raten

Nach 10 falschen Passwörtern für ein Board innerhalb von 10 Minuten muss die Adresse, von der sie kamen, 10 Minuten warten, bevor sie es bei diesem Board wieder versuchen kann. Andere Boards bleiben für sie offen, damit die Tippfehler einer Person nicht einen ganzen Raum aussperren.
