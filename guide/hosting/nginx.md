# Behind nginx

nginx needs a certificate from elsewhere, for example from Let's Encrypt with `certbot --nginx`.

This example serves Tafel at `https://example.com/tafel/`. Put it inside the `server` block that handles HTTPS:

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

- The `Upgrade` and `Connection` lines let the browsers' live connections (WebSockets) through.
- The `Host` line is required: the relay accepts connections only from pages of its own host, so without it sharing fails with 403. If the address has a port, as in `https://example.com:8443`, use `$http_host` instead of `$host`.
- `X-Forwarded-For` passes on the visitor's address, so that the limits on wrong passwords count per visitor. Set `TRUST_PROXY=1` for it; see the [Settings reference](./settings).
- `proxy_read_timeout 1h` keeps quiet connections open during a long session.
- The `gzip` lines compress the page, so it opens faster; see [How fast the page opens](./maintenance#how-fast-the-page-opens).

Tafel works under a path such as `/tafel/` as well as at the root of a domain.
