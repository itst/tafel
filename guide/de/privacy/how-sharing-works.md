# So funktioniert das Teilen

## Boards bleiben auf deinem Gerät

Deine Boards werden in deinem Browser gespeichert. Solange du ein Board nicht teilst, verlässt es dein Gerät nie. Tafel hat keine Konten, keine Werbung, keine Nutzungsstatistik und keine Tracker und lädt nichts von anderen Websites.

## Ein Link und ein Passwort

**Teilen** erstellt einen Link, geschützt durch ein Passwort. Alle, die beides haben, können das Board sehen und ändern, gemeinsam und live. Verschick beides auf getrennten Wegen, damit niemand, der das eine mitliest, auch das andere hat.

Das Passwort ist das einzige Geheimnis, das ein geteiltes Board schützt. Tafel schlägt eines vor: vier Wörter, die dein Browser zufällig aus einer Liste von rund 7.776 wählt, kleingeschrieben und mit Bindestrichen dazwischen. Das ergibt 3,7 × 10¹⁵ mögliche Passwörter. Wer das verschlüsselte Board vom Server mitnimmt und das Passwort erraten will, bräuchte im Schnitt rund 3.900 Jahre mit einer schnellen Grafikkarte oder rund 4 Jahre mit tausend, und zwar für jedes Board einzeln. Das ist eine Schätzung, keine Messung.

Du kannst stattdessen ein eigenes Passwort eingeben. Tafel verlangt mindestens 12 Zeichen, kann aber nicht erkennen, wie leicht es zu erraten ist: Ein Passwort, das sich Menschen ausdenken, ist meist viel schwächer als vier zufällige Wörter.

Tafel zeigt das Passwort einmal, direkt nach dem Teilen. Dein Browser behält nur den daraus abgeleiteten Schlüssel, nie das Passwort selbst.

## Verschlüsselt, bevor es deinen Browser verlässt

Bevor ein geteiltes Board deinen Browser verlässt, verschlüsselt der Browser es mit dem Passwort. Der Server speichert das verschlüsselte Board nur und reicht es weiter. Er erfährt das Passwort nie und kann das Board deshalb nicht lesen. Das können nur Browser, die das Passwort kennen.

Für alle, die es genau wissen wollen: Verschlüsselt wird mit AES-256-GCM, mit einem Schlüssel, der per PBKDF2-SHA256 mit 600.000 Iterationen aus dem Passwort abgeleitet wird.

Weil der Server das Passwort nie hat, **kann niemand ein verlorenes Passwort wiederherstellen**: weder du noch die Leute, die den Server betreiben.

## Was der Server sieht

Der Server sieht:

- die Kennung des Boards, die Teil des Links ist;
- Größe und Zeitpunkt von Änderungen;
- die IP-Adressen der Browser, die sich verbinden.

Den Inhalt, den Namen des Boards und die Namen, die die Leute eingeben, sieht er nicht.

Er kann auch nichts auf einem Board ändern oder hinzufügen: Browser verwerfen alles, was nicht mit dem Passwort verschlüsselt wurde. Er kann aber Änderungen zurückhalten oder alte noch einmal weitergeben. Ein Server, der nicht ehrlich betrieben wird, könnte dir also ein Board zeigen, dem die letzten Änderungen von jemandem fehlen, oder jemanden als anwesend zeigen, der schon gegangen ist.

## Was unverschlüsselt bleibt

Die Kopien der Boards in deinem Browser sind nicht verschlüsselt. Alle, die denselben Browser auf demselben Gerät benutzen, können sie öffnen. Lösche deine Boards auf einem gemeinsam genutzten Computer, wenn du fertig bist (**Boards** › **Board löschen…**).

## Bilder, die du hinzufügst

Bilder, die du hinzufügst, werden neu codiert, bevor sie aufs Board kommen. Das entfernt versteckte Metadaten, etwa den Ort, an dem ein Foto aufgenommen wurde. Tafel speichert Bilder nur als PNG oder JPEG im Board selbst und lädt nie Bilder von anderen Websites.

## Boards, die ein KI-Assistent vorbereitet

Wenn der Server es erlaubt, kann ein [KI-Assistent ein Board vorbereiten](/de/build/with-an-assistant). So ein Entwurf ist nicht geschützt wie ein geteiltes Board: Der Server sieht den Inhalt, während der Assistent ihn schreibt, der Anbieter des Assistenten sieht ihn auch, und alle, die den Link vom Assistenten haben, können ihn öffnen, bis er abläuft. Sobald du auf **Teilen** klickst, schützt dein Passwort das geteilte Board wie jedes andere.

## Schutz gegen Raten

Nach 10 falschen Passwörtern für ein Board innerhalb von 10 Minuten muss die Adresse, von der sie kamen, 10 Minuten warten, bevor sie es bei diesem Board wieder versuchen kann. Andere Boards bleiben für sie offen, damit die Tippfehler einer Person nicht einen ganzen Raum aussperren.
