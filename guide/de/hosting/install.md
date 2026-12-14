# Installieren

Diese Schritte richten Tafel unter `https://tafel.example.com` mit systemd und Caddy ein. Für nginx siehe [Hinter nginx](./nginx).

## 1. Herunterladen und entpacken

Lade `tafel-server-<version>.tar.gz` von der [neuesten Version](https://github.com/itst/tafel/releases/latest) herunter und entpacke es nach `/opt`:

```sh
sudo tar -xzf tafel-server-v1.1.0.tar.gz -C /opt      # legt /opt/tafel/ an
```

Zu jeder Version gehört eine Datei `SHA256SUMS`, mit der du den Download prüfen kannst.

## 2. Einen Benutzer und einen Datenordner anlegen

```sh
sudo useradd --system --home-dir /var/lib/tafel --shell /usr/sbin/nologin tafel
sudo mkdir -p /var/lib/tafel
sudo chown tafel: /var/lib/tafel
```

## 3. Die Einstellungen schreiben

Schreibe die Einstellungen nach `/etc/tafel.env`, nur für root lesbar, da sie ein Geheimnis enthält:

```sh
sudo install -m 600 /dev/null /etc/tafel.env
```

Dann bearbeite sie:

```sh
DATA_DIR=/var/lib/tafel
TRUST_PROXY=1
CREATE_TOKEN=hier-ein-langer-zufaelliger-text
```

- `CREATE_TOKEN` ist der Text, den man eingeben muss, um ein neues Board zu teilen, damit Fremde keine Daten auf deinem Server speichern können. `openssl rand -hex 16` erzeugt einen. Lass die Zeile weg, wenn alle, die den Server erreichen, Boards teilen dürfen; siehe [Wer Boards teilen darf](./who-may-share).
- `TRUST_PROXY=1` sagt dem Relay, dass ein Reverse Proxy davor sitzt.

Alle Einstellungen stehen unter [Alle Einstellungen](./settings).

## 4. Den Dienst anlegen

Speichere dies als `/etc/systemd/system/tafel.service`:

```ini
[Unit]
Description=Tafel
After=network.target

[Service]
WorkingDirectory=/opt/tafel
ExecStart=/usr/bin/node /opt/tafel/server.js
EnvironmentFile=/etc/tafel.env
Restart=on-failure
User=tafel

[Install]
WantedBy=multi-user.target
```

## 5. Starten

Starte ihn, jetzt und bei jedem Hochfahren, und prüfe, ob er antwortet:

```sh
sudo systemctl enable --now tafel
curl http://127.0.0.1:8787/config
```

Die Antwort ist eine Zeile wie `{"createTokenRequired":true,"boardRetentionDays":7,"build":"…"}`. Kommt keine, zeigt `journalctl -u tafel` den Grund: Das Relay startet nicht mit einer Einstellung, die es nicht verwenden kann, und nennt sie.

## 6. HTTPS davorsetzen

[Caddy](https://caddyserver.com) holt und erneuert das Zertifikat selbst. Die ganze Konfiguration, in `/etc/caddy/Caddyfile`, lautet:

```
tafel.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Lade Caddy neu:

```sh
sudo systemctl reload caddy
```

## 7. Testen

Öffne `https://tafel.example.com`, klicke auf einem Board auf **Teilen** und gib das Token ein. Öffnet sich der Link in einem zweiten Browser mit dem Passwort, bist du fertig.

Das Relay lauscht nur auf `127.0.0.1:8787`; es ist also über den Proxy erreichbar und nicht direkt.

## Nur ausprobieren

Um das Relay ohne all das auszuprobieren:

```sh
DATA_DIR=/tmp/tafel-data node /opt/tafel/server.js
```

Öffne dann `http://127.0.0.1:8787`. Teilen funktioniert dort, weil die Adresse lokal ist; von einem anderen Computer aus braucht es HTTPS.
