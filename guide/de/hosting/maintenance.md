# Den Server pflegen

## Das Protokoll

Das Relay schreibt sein Protokoll auf die Standardausgabe; systemd sammelt es:

```sh
journalctl -u tafel
```

Es protokolliert neue Boards (mit dem Namen des Tokens, das sie angelegt hat), Löschungen, Entfernungen und Wiederherstellungen, Probleme mit seinen Einstellungen und knappen Speicherplatz. Außerdem warnt es einmal, wenn Anfragen über einen Proxy kommen, während `TRUST_PROXY` auf `0` steht.

## Wie schnell die Seite lädt

Ganz Tafel ist eine einzige Seite von etwa 740 KB. Ein Browser lädt sie beim ersten Besuch herunter. Danach fragt er nur noch, ob sie sich geändert hat, und lädt sie erst wieder, wenn du eine neue Version installiert hast; so bekommen alle sie sofort. Der erste Besuch macht sich vor allem bemerkbar, wenn eine ganze Gruppe gleichzeitig ein Board öffnet, auf Handys oder in einem gemeinsamen WLAN.

Das Relay sendet die Seite unkomprimiert und überlässt das Komprimieren dem Proxy; damit sind es weniger als 300 KB. Die Beispiele für [Caddy](./install#_6-https-davorschalten) und [nginx](./nginx) schalten es ein. Hast du deinen Server nach einer älteren Fassung dieser Anleitung eingerichtet, ergänze `encode` bei Caddy oder die beiden `gzip`-Zeilen bei nginx, und lade den Proxy neu.

So prüfst du deinen Server:

```sh
curl -so /dev/null -H "Accept-Encoding: gzip" -w "%{size_download}\n" https://tafel.example.com/
```

Der Befehl zeigt, wie viele Bytes gesendet wurden: weniger als 300.000 mit Komprimierung, etwa 740.000 ohne. Manche Hosting-Anbieter komprimieren Seiten von sich aus; dann ist nichts zu tun.

## Boards auflisten, entfernen und wiederherstellen

Setze `ADMIN_TOKEN`, um Boards aufzulisten, zu entfernen und wiederherzustellen, ohne Dateien anzufassen. Es muss mindestens 20 Zeichen lang sein; `openssl rand -hex 24` erzeugt eines. Ohne dieses Token gibt es die folgenden Adressen nicht.

Die Beispiele gehen von Tafel unter `https://example.com/tafel/` aus:

```bash
# Alle Boards, aktive und im Papierkorb
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards

# Ein Board entfernen: Es kommt in den Papierkorb, und alle darauf erfahren, dass es nicht mehr existiert.
# Derselbe Aufruf für ein Board im Papierkorb löscht es endgültig.
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>

# Ein Board aus dem Papierkorb zurückholen; es gilt dann als gerade geändert
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>/restore
```

Die Liste enthält für jedes Board die Kennung, die Größe in Bytes, den Zeitpunkt der letzten Änderung, die Zahl der verbundenen Personen und ob es im Papierkorb liegt. Mehr weiß der Server nicht: Er hat keine Namen, Titel oder Inhalte. Die Kennung ist die aus dem Link des Boards; wer ein Board entfernt haben möchte, kann dir also den Link schicken.

Fehlversuche mit dem Admin-Token sind begrenzt: Nach 10 falschen Versuchen von einer Adresse muss diese 10 Minuten warten. Sie werden getrennt von falschen Board-Passwörtern gezählt, damit eine teilnehmende Person, die sich beim Passwort vertippt, dich nicht aussperrt, und umgekehrt. Entfernungen und Wiederherstellungen werden protokolliert.
