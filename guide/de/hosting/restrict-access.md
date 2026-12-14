# Den Zugang beschränken

Das Passwort schützt jedes Board. Wenn du außerdem einschränken willst, wer Tafel überhaupt öffnen kann, tu das im Reverse Proxy: Tafel hat keine Benutzerkonten.

Beide Beispiele erweitern den Block `location /tafel/` aus [Hinter nginx](./nginx). Alle seine Zeilen bleiben, auch die Zeilen `Host` und `Upgrade`.

## Nur bestimmte Netze

Zum Beispiel ein Büronetz und ein VPN:

```nginx
location /tafel/ {
    allow 203.0.113.0/24;
    allow 10.8.0.0/16;
    deny all;

    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
}
```

## Nur Leute, die über dein Single Sign-on angemeldet sind

Das geht über einen identitätsbewussten Proxy, der auf nginx' `auth_request` antwortet; oauth2-proxy und Authelia können das. Die Pfade unten sind die von oauth2-proxy, auf Port 4180:

```nginx
location /tafel/ {
    auth_request /oauth2/auth;
    error_page 401 = /oauth2/sign_in;

    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
}

location /oauth2/ {
    proxy_pass http://127.0.0.1:4180;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /oauth2/auth {
    internal;
    proxy_pass http://127.0.0.1:4180;
    proxy_set_header Host $host;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
}
```

## Was das bewirkt und was nicht

So oder so entscheidet das, wer die Seite laden und sich verbinden kann, und damit, wer auf deinem Server Boards teilen und ihnen beitreten kann.

- Das Passwort des Boards ersetzt es nicht: Alle, die durchgelassen werden, brauchen es trotzdem für jedes Board, und der Server kann weiterhin kein Board lesen.
- Die Anmeldung gilt auch für Gäste. Ein Board mit jemandem außerhalb deiner Organisation zu teilen, heißt, diese Person durchzulassen.
- Nichts davon sagt Tafel, wer jemand ist. Die angezeigten Namen bleiben, was die Leute eintippen.
