# Restrict who reaches the server

The password protects each board. If you also want to limit who can open Tafel at all, do it in the reverse proxy: Tafel has no user accounts.

Both examples extend the `location /tafel/` block from [Behind nginx](./nginx). All its lines stay, the `Host` and `Upgrade` lines included.

## Only certain networks

For example an office network and a VPN:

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

## Only people signed in with your single sign-on

This works through an identity-aware proxy that answers nginx's `auth_request`; oauth2-proxy and Authelia do. The paths below are oauth2-proxy's, listening on port 4180:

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

## What this does and does not do

Either way, this decides who can load the page and connect, and so who can share and join boards on your server.

- It does not replace the board password: everyone let through still needs it for each board, and the server still cannot read any board.
- The sign-in applies to guests too, so sharing a board with someone outside your organization means letting them through.
- Nothing here tells Tafel who a person is. Display names stay whatever people type.

## AI assistants

If you let [AI assistants prepare boards](./assistants), these rules apply to them too. Assistants in the browser, such as Claude and ChatGPT, connect from their provider's computers, so a network rule or a sign-in in front of Tafel locks them out. Assistants on a person's own computer, such as Claude Code, get through a network rule from inside your network, but cannot pass a sign-in page.
