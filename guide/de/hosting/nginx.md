# Hinter nginx

nginx besorgt sich kein Zertifikat selbst. Eines bekommst du zum Beispiel von Let's Encrypt, mit `certbot --nginx`.

Dieses Beispiel stellt Tafel unter `https://example.com/tafel/` bereit. Es gehört in den `server`-Block, der HTTPS bedient:

```nginx
location /tafel/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
    gzip on;
    gzip_vary on;
}
```

- Die Zeilen `Upgrade` und `Connection` lassen die Live-Verbindungen der Browser (WebSockets) durch.
- Die Zeile `Host` ist nötig: Das Relay nimmt Verbindungen nur von Seiten seines eigenen Hosts an; ohne diese Zeile scheitert das Teilen mit dem Fehler 403. Hat die Adresse einen Port, wie `https://example.com:8443`, nimm `$http_host` statt `$host`.
- `X-Forwarded-For` gibt die Adresse der Besuchenden weiter, damit die Sperre nach falschen Passwörtern für jede Adresse einzeln gilt. Setze dafür `TRUST_PROXY=1`; siehe [Alle Einstellungen](./settings).
- `proxy_read_timeout 1h` hält Verbindungen auch dann offen, wenn in einer langen Sitzung eine Weile nichts passiert.
- Die `gzip`-Zeilen komprimieren die Seite, damit sie schneller lädt; siehe [Wie schnell die Seite lädt](./maintenance#wie-schnell-die-seite-ladt).

Tafel funktioniert unter einem Pfad wie `/tafel/` ebenso wie direkt unter einer Domain.
