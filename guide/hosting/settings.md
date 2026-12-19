# Settings reference

The relay reads its settings from environment variables; with systemd, from `/etc/tafel.env` (see [Install](./install)). Restart the relay after a change. It refuses to start with a setting it cannot use, and names it in the log. That includes a number left empty: remove the line to get the default.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | Listen port. |
| `HOST` | `127.0.0.1` | Listen address. Keep it local behind a reverse proxy. |
| `DATA_DIR` | `./data` | Where the encrypted boards are stored. |
| `CREATE_TOKEN` | unset | If set, sharing a new board requires this token, so strangers cannot store data on your server. At most 256 characters. Recommended. If set but empty, the relay refuses to start. See [Who may share boards](./who-may-share). |
| `CREATE_TOKENS` | unset | Several named tokens: `anna:long-random-text,team-b:other-random-text`. Any of them allows sharing a new board, and the log says which one did. Names: letters, digits, `_`, `-`, at most 32. Tokens: no comma, at most 256 characters. `CREATE_TOKEN`, if also set, counts as the name `default`. |
| `MAX_AGE_DAYS` | `7` | Days without changes after which shared boards are deleted. Shown to everyone under **What is Tafel?**. See [Storage and deletion](./storage). |
| `TRASH_DAYS` | `7` | Days a removed board stays in `DATA_DIR/trash/` before it is deleted for good. `0` deletes at once. |
| `ADMIN_TOKEN` | unset | If set (at least 20 characters), lets its holder list, remove and restore boards. See [Look after the server](./maintenance). |
| `NOTICE` | unset | A line from you to everyone using the server, for example "For internal use, no client data". Shown on every shared board and in the **Share** and **Join** dialogs; it cannot be dismissed. Plain text, at most 300 characters. |
| `MOVED_TO` | unset | The full new address when your server moves, for example `https://new.example.org/app/`. Let both addresses reach the server for a while: people at the old one see a notice with **Export all boards** and a link to the new one. Browsers keep boards per address, so redirect the old address only once people have had time to take theirs along. |
| `PRIVACY_URL` | unset | The full address of your privacy policy, for example `https://example.org/privacy.html`. Tafel links to it under **What is Tafel?** and in the **Share** and **Join** dialogs, so that people who open a board by its link find it too. Unset, no link is shown. |
| `FONTS_DIR` | unset | A folder with fonts to offer in the **Font** menu, one folder for each. See [Your own fonts](./fonts). |
| `PUBLIC_URL` | unset | The full address at which people open Tafel, for example `https://example.org/tafel/`. The links that AI assistants hand out begin with it. Needed for `MCP=on`. |
| `MCP` | `off` | `on` lets AI assistants prepare boards. See [Boards from AI assistants](./assistants). |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the relay, usually `1`, so that the limits on wrong passwords and new boards count per real visitor. Each proxy must append the address it saw to `X-Forwarded-For`. Too low, and everyone shares one limit (the relay says so in its log); too high, and visitors can fake their address. |
| `MIN_FREE_BYTES` | `1073741824` (1 GB) | When the disk holding `DATA_DIR` has less free space than this, the relay stores no more changes and creates no boards. People can still open their boards and are told the server is full. `0` never checks. |
| `MAX_NEW_BOARDS_PER_HOUR` | `30` | How many boards one address may create per hour while no create token is set. `0` sets no limit. |
| `MAX_ADDRESS_BYTES` | `2147483648` (2 GB) | How much the boards one address has open may hold together. Boards in use are in the server's memory, so this keeps one address from filling it. Past it, the address gets "server is full" for further boards and changes. Raise it for an office where many people work on large boards behind one address; `0` sets no limit. |
