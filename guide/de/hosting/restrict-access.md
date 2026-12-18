# Den Zugang beschränken

Das Passwort schützt jedes Board. Wenn du außerdem einschränken willst, wer Tafel überhaupt öffnen kann, tu das im Reverse Proxy: Tafel hat keine Benutzerkonten.

Beide Beispiele erweitern den Block `location /tafel/` aus [Hinter nginx](./nginx). Alle Zeilen von dort bleiben erhalten, auch `Host` und `Upgrade`.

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

## Nur mit Anmeldung über Single Sign-on

Das geht über einen Identity-Aware Proxy, der auf `auth_request` von nginx antwortet; oauth2-proxy und Authelia können das. Die Pfade unten gelten für oauth2-proxy auf Port 4180:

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

In beiden Fällen legst du fest, wer die Seite laden und sich verbinden kann, und damit auch, wer auf deinem Server Boards teilen und ihnen beitreten kann.

- Das ersetzt nicht das Passwort des Boards: Alle, die durchgelassen werden, brauchen es trotzdem für jedes Board, und der Server kann weiterhin kein Board lesen.
- Die Anmeldung gilt auch für Gäste. Willst du ein Board mit jemandem außerhalb deiner Organisation teilen, musst du diese Person also durchlassen.
- Nichts davon sagt Tafel, wer jemand ist. Die angezeigten Namen bleiben, was die Leute eintippen.

## KI-Assistenten

Wenn du [KI-Assistenten Boards vorbereiten lässt](./assistants), gelten diese Regeln auch für sie. Assistenten im Browser, etwa Claude und ChatGPT, verbinden sich von den Rechnern ihres Anbieters aus. Eine Netzregel oder eine Anmeldung vor Tafel sperrt sie also aus. Assistenten auf dem eigenen Computer, etwa Claude Code, kommen aus eurem Netz durch eine Netzregel, aber nicht an einer Anmeldeseite vorbei.
