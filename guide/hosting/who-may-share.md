# Who may share boards

Anyone who can open Tafel on your server can **join** a board, if they have its link and password. Who may **share** a new board, and so store data on your server, is up to you.

## With a token (recommended)

Set `CREATE_TOKEN` in `/etc/tafel.env` and restart the relay. Whoever shares a board must then enter that token as the **Server access token** in the **Share** dialog. Participants never need it.

```sh
CREATE_TOKEN=put-a-long-random-text-here
```

`openssl rand -hex 16` makes a good token. It may be at most 256 characters. If the line is there but empty, the relay refuses to start, since an empty token would quietly mean an open server.

## One token per person or team

With `CREATE_TOKENS`, you hand out several tokens, each with a name:

```sh
CREATE_TOKENS=anna:long-random-text,team-b:other-random-text
```

Any of them allows sharing a new board, and the log says which one did, for example `Created board <id> (token "anna")`. To withdraw a token, remove it and restart the relay.

- Names: letters, digits, `_` and `-`, at most 32 characters.
- Tokens: no comma, at most 256 characters.
- `CREATE_TOKEN`, if also set, counts as the token named `default`.

## An open server

Without `CREATE_TOKEN` or `CREATE_TOKENS`, anyone who can reach the server can share boards on it. That is the point of a public server, and it has a price: strangers can use your disk. The relay holds them back in three ways:

- One address can create 30 boards per hour (`MAX_NEW_BOARDS_PER_HOUR`).
- A single board's stored changes cannot exceed 400 MB.
- Nothing is stored once less than 1 GB is free (`MIN_FREE_BYTES`), so the disk never fills completely.

Someone with many addresses can still use the space down to that reserve. If that worries you, set a token, or [restrict who reaches the server](./restrict-access).

## A notice for everyone

`NOTICE` shows a line from you on every shared board and in the **Share** and **Join** dialogs, for example:

```sh
NOTICE=For internal use only, no client data
```

It cannot be dismissed. Plain text, at most 300 characters.
