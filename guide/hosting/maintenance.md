# Look after the server

## The log

The relay writes to standard output, which systemd collects:

```sh
journalctl -u tafel
```

It logs new boards (with the name of the token that created them), deletions, removals and restores, problems with its settings, and when the disk gets too full. It also warns once if requests arrive through a proxy while `TRUST_PROXY` is `0`.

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
