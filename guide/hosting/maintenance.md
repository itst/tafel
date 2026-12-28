# Look after the server

## The log

The relay writes to standard output, which systemd collects:

```sh
journalctl -u tafel
```

It logs new boards (with the name of the token that created them), deletions, removals and restores, problems with its settings, and when the disk gets too full. It also warns once if requests arrive through a proxy while `TRUST_PROXY` is `0`.

## How fast the page opens

All of Tafel is one page of about 740 KB. A browser downloads it on the first visit. After that it only asks whether the page has changed, and downloads it again when you have installed a new release, so everyone gets that at once. The first visit matters most when a whole group opens a board at the same time, on phones or a shared Wi-Fi.

The relay sends the page uncompressed and leaves compression to the proxy, which brings it down to less than 300 KB. The examples for [Caddy](./install#_6-put-https-in-front) and [nginx](./nginx) turn it on. If you set up your server from an older version of this guide, add `encode` for Caddy, or the two `gzip` lines for nginx, and reload the proxy.

To check your server:

```sh
curl -so /dev/null -H "Accept-Encoding: gzip" -w "%{size_download}\n" https://tafel.example.com/
```

It prints the number of bytes sent: less than 300,000 with compression, about 740,000 without. Some hosting providers compress pages by themselves; then there is nothing to do.

## List, remove and restore boards

Set `ADMIN_TOKEN` to list, remove and restore boards without touching files. It must be at least 20 characters; `openssl rand -hex 24` makes one. Without it, these addresses do not exist.

The examples assume Tafel at `https://example.com/tafel/`:

```bash
# Every board, live and in the trash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards

# Remove a board: it goes to the trash, and everyone on it is told it no longer exists.
# The same call on a board in the trash deletes it for good.
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>

# Put a board back from the trash; it then counts as changed now
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>/restore
```

The list holds each board's id, its size in bytes, the time of its last change, the number of people connected, and whether it is in the trash. That is all the server knows: it has no names, titles or content. The id is the one in the board's link, so someone who wants their board removed can send you the link.

Wrong admin tokens are limited: after 10 from one address, that address has to wait 10 minutes. They are counted apart from wrong board passwords, so a participant mistyping a board password does not lock you out, nor the other way round. Removals and restores are logged.
