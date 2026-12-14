# Hinter nginx

nginx braucht ein Zertifikat von anderswo, zum Beispiel von Let's Encrypt mit `certbot --nginx`.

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
}
```

- Die Zeilen `Upgrade` und `Connection` lassen die Live-Verbindungen der Browser (WebSockets) durch.
- Die Zeile `Host` ist nötig: Das Relay nimmt Verbindungen nur von Seiten seines eigenen Hosts an, ohne sie scheitert das Teilen mit 403. Hat die Adresse einen Port, wie `https://example.com:8443`, nimm `$http_host` statt `$host`.
- `X-Forwarded-For` gibt die Adresse der Besuchenden weiter, damit die Grenzen für falsche Passwörter pro Person zählen. Setze dafür `TRUST_PROXY=1`; siehe [Alle Einstellungen](./settings).
- `proxy_read_timeout 1h` hält ruhige Verbindungen während einer langen Sitzung offen.

Tafel funktioniert unter einem Pfad wie `/tafel/` ebenso wie an der Wurzel einer Domain.
