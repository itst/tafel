# Alle Einstellungen

Das Relay liest seine Einstellungen aus Umgebungsvariablen; mit systemd aus `/etc/tafel.env` (siehe [Installieren](./install)). Starte das Relay nach einer Änderung neu. Mit einer Einstellung, die es nicht verwenden kann, startet es nicht und nennt sie im Protokoll. Dazu zählt auch eine Zahl ohne Wert: Entferne die Zeile, damit der Standard gilt.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `8787` | Port, auf dem das Relay lauscht. |
| `HOST` | `127.0.0.1` | Adresse, auf der es lauscht. Hinter einem Reverse Proxy lokal lassen. |
| `DATA_DIR` | `./data` | Wo die verschlüsselten Boards gespeichert werden. |
| `CREATE_TOKEN` | nicht gesetzt | Wenn gesetzt, ist dieses Token nötig, um ein neues Board zu teilen. So können Fremde keine Daten auf deinem Server speichern. Höchstens 256 Zeichen. Empfohlen. Ist die Variable gesetzt, aber leer, startet das Relay nicht. Siehe [Wer Boards teilen darf](./who-may-share). |
| `CREATE_TOKENS` | nicht gesetzt | Mehrere Tokens mit Namen: `anna:langer-zufaelliger-text,team-b:anderer-zufaelliger-text`. Mit jedem lassen sich neue Boards teilen, und das Protokoll verrät, mit welchem. Namen: Buchstaben, Ziffern, `_`, `-`, höchstens 32. Tokens: kein Komma, höchstens 256 Zeichen. `CREATE_TOKEN` zählt, falls ebenfalls gesetzt, als Name `default`. |
| `MAX_AGE_DAYS` | `7` | Tage ohne Änderung, nach denen geteilte Boards gelöscht werden. Wird allen unter **Was ist Tafel?** angezeigt. Siehe [Speicher und Löschen](./storage). |
| `TRASH_DAYS` | `7` | Tage, die ein entferntes Board in `DATA_DIR/trash/` bleibt, bevor es endgültig gelöscht wird. `0` löscht sofort. |
| `ADMIN_TOKEN` | nicht gesetzt | Wenn gesetzt (mindestens 20 Zeichen), lassen sich damit Boards auflisten, entfernen und wiederherstellen. Siehe [Den Server pflegen](./maintenance). |
| `NOTICE` | nicht gesetzt | Eine Zeile von dir an alle auf dem Server, zum Beispiel „Nur für den internen Gebrauch, keine Kundendaten“. Erscheint auf jedem geteilten Board und in den Dialogen **Teilen** und **Beitreten**; lässt sich nicht wegklicken. Reiner Text, höchstens 300 Zeichen. |
| `MOVED_TO` | nicht gesetzt | Die vollständige neue Adresse, wenn dein Server umzieht, zum Beispiel `https://neu.example.org/app/`. Lass eine Zeit lang beide Adressen auf den Server zeigen: Wer die alte öffnet, sieht einen Hinweis mit **Alle Boards exportieren** und einem Link zur neuen. Browser speichern Boards je Adresse. Leite die alte Adresse deshalb erst um, wenn alle Zeit hatten, ihre Boards mitzunehmen. |
| `PRIVACY_URL` | nicht gesetzt | Die vollständige Adresse deiner Datenschutzerklärung, zum Beispiel `https://example.org/datenschutz.html`. Tafel verlinkt sie unter **Was ist Tafel?** und in den Dialogen **Teilen** und **Beitreten**. So finden sie auch alle, die ein Board direkt über seinen Link öffnen. Ohne diese Angabe erscheint kein Link. |
| `FONTS_DIR` | nicht gesetzt | Ein Ordner mit Schriften für das Menü **Schrift**, mit einem Ordner für jede. Siehe [Eigene Schriften](./fonts). |
| `PUBLIC_URL` | nicht gesetzt | Die vollständige Adresse, unter der die Leute Tafel öffnen, zum Beispiel `https://example.org/tafel/`. Mit ihr beginnen die Links, die KI-Assistenten ausgeben. Nötig für `MCP=on`. |
| `MCP` | `off` | Mit `on` können KI-Assistenten Boards vorbereiten. Siehe [Boards von KI-Assistenten](./assistants). |
| `TRUST_PROXY` | `0` | Zahl der Reverse Proxies vor dem Relay, meist `1`, damit die Grenzen für falsche Passwörter und neue Boards für jede besuchende Adresse einzeln gelten. Jeder Proxy muss die Adresse, die er gesehen hat, an `X-Forwarded-For` anhängen. Ist der Wert zu niedrig, teilen sich alle eine Grenze (das Relay meldet das im Protokoll); ist er zu hoch, können Besuchende ihre Adresse fälschen. |
| `MIN_FREE_BYTES` | `1073741824` (1 GB) | Hat die Platte mit `DATA_DIR` weniger freien Platz als angegeben, speichert das Relay keine Änderungen mehr und legt keine Boards an. Die Leute können ihre Boards weiter öffnen und erfahren, dass der Server voll ist. `0` prüft nie. |
| `MAX_NEW_BOARDS_PER_HOUR` | `30` | Wie viele Boards eine Adresse pro Stunde anlegen darf, solange kein Token gesetzt ist. `0` setzt keine Grenze. |
| `MAX_ADDRESS_BYTES` | `2147483648` (2 GB) | Wie viel die Boards, die eine Adresse geöffnet hat, zusammen enthalten dürfen. Boards in Benutzung liegen im Arbeitsspeicher des Servers; so kann eine Adresse ihn nicht füllen. Darüber bekommt die Adresse für weitere Boards und Änderungen „Server ist voll“. Erhöhe den Wert für ein Büro, in dem viele Personen hinter einer Adresse an großen Boards arbeiten; `0` setzt keine Grenze. |
