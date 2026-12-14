# Speicher und Löschen

Das Relay speichert jedes geteilte Board verschlüsselt als zwei Dateien in `DATA_DIR`. Es kennt keine Namen, Titel oder Inhalte: nur das, was die Browser schicken, und das kann es nicht lesen.

## Inaktive Boards werden gelöscht

Das Relay löscht geteilte Boards, die 7 Tage lang niemand geändert hat. Mit `MAX_AGE_DAYS` änderst du den Zeitraum. Tafel zeigt ihn allen unter **Was ist Tafel?**.

- Das Relay prüft stündlich, zum ersten Mal eine Stunde nach dem Start.
- Ein Board zu öffnen oder anzusehen ist keine Änderung, aber solange jemand ein Board offen hat, wird es nie gelöscht.
- Wer auf einem Board ist, sieht in den letzten zwei Tagen vor dem Löschen eine Warnung mit dem Datum, bei einem kürzeren Zeitraum in dessen zweiter Hälfte.
- Jede Löschung wird protokolliert.

## Der Papierkorb

Ein entferntes Board ist nicht sofort weg. Seine zwei Dateien wandern nach `DATA_DIR/trash/` und werden 7 Tage später endgültig gelöscht; mit `TRASH_DAYS` änderst du das. In der Zwischenzeit antwortet sein Link, als gäbe es das Board nicht. Wie du eines zurückholst, steht unter [Den Server pflegen](./maintenance).

- Wird ein neues Board unter einer Kennung geteilt, die im Papierkorb liegt, wird die Kopie im Papierkorb gelöscht.
- Wenn du zusichern musst, dass Daten nach `MAX_AGE_DAYS` gelöscht sind, setze `TRASH_DAYS=0`.

## Was die Leute auf dem Board sehen

Entfernen nimmt ein Board nur vom Server. Die Teilnehmenden behalten ihre lokale Kopie, und ein roter Balken weist sie darauf hin, dass das Board nicht mehr auf dem Server ist. Alle können es mit **Neu teilen** wieder auf den Server stellen, mit neuem Link und neuem Passwort.

## Wenn die Platte voll wird

Hat die Platte mit `DATA_DIR` weniger freien Platz als `MIN_FREE_BYTES` (standardmäßig 1 GB), speichert das Relay keine Änderungen mehr, legt keine Boards an und schreibt das ins Protokoll. Die Leute können ihre Boards weiter öffnen und erfahren, dass der Server voll ist; ihre Änderungen bleiben in ihren Browsern, bis wieder Platz ist.
