# Auf eine neue Version aktualisieren

1. Lade das neue `tafel-server-<version>.tar.gz` von der [neuesten Version](https://github.com/itst/tafel/releases/latest) herunter.
2. Entpacke es über das alte:

   ```sh
   sudo tar -xzf tafel-server-v1.2.0.tar.gz -C /opt
   ```

3. Starte das Relay neu:

   ```sh
   sudo systemctl restart tafel
   ```

Boards und Einstellungen bleiben unberührt: Sie liegen in `DATA_DIR` und `/etc/tafel.env`, außerhalb von `/opt/tafel`.

Offene Seiten bemerken die neue Version und bieten an, neu zu laden. Wer während des Neustarts auf einem Board ist, verbindet sich von selbst wieder; die Änderungen bleiben in der Zwischenzeit im Browser.

Lies vor dem Aktualisieren die Versionshinweise.
