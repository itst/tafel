# What you need

People can use Tafel on their own without a server: as a single file on their computer, with boards that stay in their browser. A server is what lets people work on a board together. It serves the page and passes encrypted changes between browsers; it never sees a board's content.

To run one, you need:

- **A Linux server** that a domain name points to, for example `tafel.example.com`.
- **Node.js 22.18 or newer.**
- **A reverse proxy that provides HTTPS**, such as Caddy or nginx.

The server package holds everything else: the page, the relay that passes changes between browsers (its one dependency is bundled), and the license notices. No database, no build step.

## Why HTTPS is required

Browsers provide the encryption Tafel needs only on HTTPS pages and on `localhost`. Opened via `http://<ip>:<port>`, Tafel works for boards on that computer, but **Share** and **Join** are disabled, and a hint says why.

## How much it needs

Tafel is small. The relay stores each shared board as encrypted files, and deletes boards after a period without changes (see [Storage and deletion](./storage)). A single board holds at most 5,000 items and 50 MB, and its stored history at most 400 MB. A small virtual server is enough for a team.

## Next

[Install](./install) sets up Tafel with systemd and Caddy, step by step.
