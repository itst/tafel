# Den Server pflegen

## Das Protokoll

Das Relay schreibt auf die Standardausgabe, die systemd sammelt:

```sh
journalctl -u tafel
```

Es protokolliert neue Boards (mit dem Namen des Tokens, das sie angelegt hat), Löschungen, Entfernungen und Wiederherstellungen, Probleme mit seinen Einstellungen und wenn die Platte zu voll wird. Außerdem warnt es einmal, wenn Anfragen über einen Proxy kommen, während `TRUST_PROXY` auf `0` steht.

## Boards auflisten, entfernen und wiederherstellen

Setze `ADMIN_TOKEN`, um Boards aufzulisten, zu entfernen und wiederherzustellen, ohne Dateien anzufassen. Es muss mindestens 20 Zeichen lang sein; `openssl rand -hex 24` erzeugt eines. Ohne es gibt es diese Adressen nicht.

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

Die Liste enthält für jedes Board die Kennung, die Größe in Bytes, den Zeitpunkt der letzten Änderung, die Zahl der Verbundenen und ob es im Papierkorb liegt. Mehr weiß der Server nicht: Er hat keine Namen, Titel oder Inhalte. Die Kennung ist die aus dem Link des Boards; wer ein Board entfernt haben möchte, kann dir also den Link schicken.

Falsche Admin-Tokens sind begrenzt: Nach 10 von einer Adresse muss diese Adresse 10 Minuten warten. Sie werden getrennt von falschen Board-Passwörtern gezählt, damit eine teilnehmende Person, die sich beim Passwort vertippt, dich nicht aussperrt, und umgekehrt. Entfernungen und Wiederherstellungen werden protokolliert.
