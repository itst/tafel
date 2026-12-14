# Alle Einstellungen

Das Relay liest seine Einstellungen aus Umgebungsvariablen; mit systemd aus `/etc/tafel.env` (siehe [Installieren](./install)). Starte das Relay nach einer Änderung neu. Mit einer Einstellung, die es nicht verwenden kann, startet es nicht und nennt sie im Protokoll.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `8787` | Port, auf dem das Relay lauscht. |
| `HOST` | `127.0.0.1` | Adresse, auf der es lauscht. Hinter einem Reverse Proxy lokal lassen. |
| `DATA_DIR` | `./data` | Wo die verschlüsselten Boards gespeichert werden. |
| `CREATE_TOKEN` | nicht gesetzt | Wenn gesetzt, braucht es dieses Token, um ein neues Board zu teilen, damit Fremde keine Daten auf deinem Server speichern. Höchstens 256 Zeichen. Empfohlen. Gesetzt, aber leer, startet das Relay nicht. Siehe [Wer Boards teilen darf](./who-may-share). |
| `CREATE_TOKENS` | nicht gesetzt | Mehrere Tokens mit Namen: `anna:langer-zufaelliger-text,team-b:anderer-zufaelliger-text`. Jedes erlaubt, ein neues Board zu teilen, und das Protokoll sagt, welches es war. Namen: Buchstaben, Ziffern, `_`, `-`, höchstens 32. Tokens: kein Komma, höchstens 256 Zeichen. `CREATE_TOKEN` zählt, falls ebenfalls gesetzt, als Name `default`. |
| `MAX_AGE_DAYS` | `7` | Tage ohne Änderung, nach denen geteilte Boards gelöscht werden. Wird allen unter **Was ist Tafel?** angezeigt. Siehe [Speicher und Löschen](./storage). |
| `TRASH_DAYS` | `7` | Tage, die ein entferntes Board in `DATA_DIR/trash/` bleibt, bevor es endgültig gelöscht wird. `0` löscht sofort. |
| `ADMIN_TOKEN` | nicht gesetzt | Wenn gesetzt (mindestens 20 Zeichen), kann, wer es hat, Boards auflisten, entfernen und wiederherstellen. Siehe [Den Server pflegen](./maintenance). |
| `NOTICE` | nicht gesetzt | Eine Zeile von dir an alle auf dem Server, zum Beispiel „Nur für den internen Gebrauch, keine Kundendaten“. Erscheint auf jedem geteilten Board und in den Dialogen **Teilen** und **Beitreten**; lässt sich nicht wegklicken. Reiner Text, höchstens 300 Zeichen. |
| `TRUST_PROXY` | `0` | Zahl der Reverse Proxies vor dem Relay, meist `1`, damit die Grenzen für falsche Passwörter und neue Boards pro tatsächlich besuchender Adresse zählen. Jeder Proxy muss die Adresse, die er gesehen hat, an `X-Forwarded-For` anhängen. Zu niedrig, und alle teilen sich eine Grenze (das Relay sagt es im Protokoll); zu hoch, und Besuchende können ihre Adresse fälschen. |
| `MIN_FREE_BYTES` | `1073741824` (1 GB) | Hat die Platte mit `DATA_DIR` weniger freien Platz als diesen, speichert das Relay keine Änderungen mehr und legt keine Boards an. Die Leute können ihre Boards weiter öffnen und erfahren, dass der Server voll ist. `0` prüft nie. |
| `MAX_NEW_BOARDS_PER_HOUR` | `30` | Wie viele Boards eine Adresse pro Stunde anlegen darf, solange kein Token gesetzt ist. `0` setzt keine Grenze. |
