# Was du brauchst

Wer allein arbeitet, braucht keinen Server: Tafel läuft dann als einzelne Datei auf dem Computer, und die Boards bleiben im Browser. Erst ein Server macht es möglich, gemeinsam an einem Board zu arbeiten. Er liefert die Seite aus und reicht verschlüsselte Änderungen zwischen den Browsern weiter; den Inhalt eines Boards sieht er nie.

Um einen zu betreiben, brauchst du:

- **Einen Linux-Server**, auf den ein Domainname zeigt, zum Beispiel `tafel.example.com`.
- **Node.js 22.18 oder neuer.**
- **Einen Reverse Proxy, der HTTPS bereitstellt**, etwa Caddy oder nginx.

Alles andere steckt im Server-Paket: die Seite, das Relay, das die Änderungen zwischen den Browsern weiterreicht (seine einzige Abhängigkeit ist schon eingebaut), und die Lizenzhinweise. Keine Datenbank, kein Build-Schritt.

## Warum HTTPS nötig ist

Browser stellen die Verschlüsselung, die Tafel braucht, nur auf HTTPS-Seiten und auf `localhost` bereit. Öffnest du Tafel über `http://<ip>:<port>`, funktionieren die Boards auf diesem Computer, aber **Teilen** und **Beitreten** sind gesperrt, und ein Hinweis erklärt, warum.

## Was der Server leisten muss

Tafel ist klein. Das Relay speichert jedes geteilte Board als verschlüsselte Dateien und löscht Boards nach einer Zeit ohne Änderungen (siehe [Speicher und Löschen](./storage)). Ein einzelnes Board fasst höchstens 5.000 Elemente und 50 MB, sein gespeicherter Verlauf höchstens 400 MB. Für ein Team reicht ein kleiner virtueller Server.

## Weiter

[Installieren](./install) richtet Tafel mit systemd und Caddy ein, Schritt für Schritt.
