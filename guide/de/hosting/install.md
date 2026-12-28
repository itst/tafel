# Installieren

Diese Schritte richten Tafel unter `https://tafel.example.com` mit systemd und Caddy ein. Für nginx siehe [Hinter nginx](./nginx).

## 1. Herunterladen und entpacken

Lade `tafel-server-<version>.tar.gz` aus dem [neuesten Release](https://github.com/itst/tafel/releases/latest) herunter und entpacke es nach `/opt`:

```sh
sudo tar -xzf tafel-server-v1.12.1.tar.gz -C /opt      # legt /opt/tafel/ an
```

Zu jedem Release gehört eine Datei `SHA256SUMS`, mit der du den Download prüfen kannst.

## 2. Einen Benutzer und einen Datenordner anlegen

```sh
sudo useradd --system --home-dir /var/lib/tafel --shell /usr/sbin/nologin tafel
sudo mkdir -p /var/lib/tafel
sudo chown tafel: /var/lib/tafel
```

## 3. Die Einstellungen schreiben

Die Einstellungen kommen in die Datei `/etc/tafel.env`. Weil sie ein Geheimnis enthält, soll nur root sie lesen können. Lege sie so an:

```sh
sudo install -m 600 /dev/null /etc/tafel.env
```

Trag dann Folgendes ein:

```sh
DATA_DIR=/var/lib/tafel
TRUST_PROXY=1
CREATE_TOKEN=hier-ein-langer-zufaelliger-text
```

- `CREATE_TOKEN` ist der Text, den man zum Teilen eines neuen Boards eingeben muss. So können Fremde keine Daten auf deinem Server speichern. `openssl rand -hex 16` erzeugt ein passendes Token. Lass die Zeile weg, wenn alle, die den Server erreichen, Boards teilen dürfen; siehe [Wer Boards teilen darf](./who-may-share).
- `TRUST_PROXY=1` teilt dem Relay mit, dass ein Reverse Proxy davorsitzt.

Eine Übersicht über alle Einstellungen findest du unter [Alle Einstellungen](./settings).

## 4. Den Dienst anlegen

Speichere Folgendes als `/etc/systemd/system/tafel.service`:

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

Starte den Dienst sofort und bei jedem Systemstart, und prüfe, ob er antwortet:

```sh
sudo systemctl enable --now tafel
curl http://127.0.0.1:8787/config
```

Die Antwort ist eine Zeile wie `{"createTokenRequired":true,"boardRetentionDays":7,"build":"…"}`. Kommt keine Antwort, zeigt `journalctl -u tafel` den Grund: Mit einer Einstellung, die es nicht verwenden kann, startet das Relay nicht, und es nennt sie im Protokoll.

## 6. HTTPS davorschalten

[Caddy](https://caddyserver.com) holt und erneuert das Zertifikat selbst. Die ganze Konfiguration, in `/etc/caddy/Caddyfile`, lautet:

```
tafel.example.com {
    encode
    reverse_proxy 127.0.0.1:8787
}
```

`encode` komprimiert die Seite, damit sie schneller lädt; siehe [Wie schnell die Seite lädt](./maintenance#wie-schnell-die-seite-ladt).

Lade Caddy neu:

```sh
sudo systemctl reload caddy
```

## 7. Testen

Öffne `https://tafel.example.com`, klicke auf einem Board auf **Teilen** und gib das Token ein. Lässt sich der Link in einem zweiten Browser mit dem Passwort öffnen, bist du fertig.

Das Relay lauscht nur auf `127.0.0.1:8787`; von außen ist es also nur über den Proxy erreichbar.

## Nur ausprobieren

Um das Relay ohne all das auszuprobieren:

```sh
DATA_DIR=/tmp/tafel-data node /opt/tafel/server.js
```

Öffne dann `http://127.0.0.1:8787`. Teilen funktioniert dort, weil die Adresse lokal ist; von einem anderen Computer aus braucht es HTTPS.
