# Tafel

A whiteboard in the browser for groups that need to think together: sticky notes, text, shapes, frames, freehand pen, images, SVG icons and arrow connectors on an infinite canvas.

More about Tafel: [tafel.itst.org](https://tafel.itst.org)

Tafel is made for facilitators, trainers, teachers and team leads who run sessions with people who have never seen it. Participants get a link and a password, type a name and are on the board: no account, no install. What the group writes is encrypted in the browser, so the server cannot read it.

- **Workshop templates** with numbered steps: check-in, brainstorm, retrospective, Lean Coffee and seven more.
- **Moderation** for the person running the session: a start frame, "Bring everyone here", frames hidden until their turn, a timer everyone sees.
- **Private writing**: everyone writes without seeing the others' notes until the time is up.
- **Dot voting** with hidden votes and a ranked result.
- **End-to-end encrypted sharing** through a small server you can host yourself.
- **Boards from your AI assistant**: ask Claude, ChatGPT or a coding assistant for a board, and open it by its link (MCP, optional on your own server).
- **Works offline and on tablets**, with touch and pen. A phone is enough to take part in a session. Boards export to JSON, SVG, PNG and PDF.

Tafel comes in two forms, built from the same code:

- **A single HTML file for your computer.** Download `tafel.html`, open it in your browser, done. No install, no account, no server. Boards stay in your browser.
- **A small server for working together.** Host Tafel for your team and share boards via a link plus password. Everything is encrypted in the browser before it leaves; the server stores only ciphertext.

Both are attached to every [release](../../releases/latest).

The [user guide](https://itst.github.io/tafel/) explains all of it in depth, in English and German ([Deutsch](https://itst.github.io/tafel/de/)).

## Use it on your computer

1. Download `tafel.html` from the [latest release](../../releases/latest).
2. Open it in a current browser: double-click it, or drag it into a browser window.

Boards are saved in your browser and work offline. Export them from the **Boards** menu to keep a copy or move them to another browser. Sharing needs a server. See [Get started](https://itst.github.io/tafel/start/open-tafel) and [Build a board](https://itst.github.io/tafel/build/notes-and-text).

## Join a board

Open the link you were sent, type a name and the password, and you are on the board: no account, nothing to install, a phone works. See [Join a board](https://itst.github.io/tafel/take-part/join) and [During a session](https://itst.github.io/tafel/take-part/during-a-session).

## Run a session

On a Tafel server, open **Boards** › **New board…** and pick a template, then **Share** the board with a password of at least 12 characters. Send the link and, separately, the password. Switch on **Moderate** to run a timer, private writing and dot voting, and to guide people from frame to frame. See [Run a workshop](https://itst.github.io/tafel/workshop/what-you-need).

## Have an AI assistant prepare a board

A Tafel server can offer an MCP endpoint. Connect your assistant to it and ask, for example, "Prepare a sailboat retrospective in Tafel for my team, in shades of blue and green" or "Prepare the checkout flow in this repository as a Tafel board". You get a link that opens the board. In Claude Code:

```sh
claude mcp add --transport http tafel https://example.com/tafel/mcp
```

It is off until whoever runs the server sets `MCP=on` and `PUBLIC_URL`. See [With an AI assistant](https://itst.github.io/tafel/build/with-an-assistant) and [Boards from AI assistants](https://itst.github.io/tafel/hosting/assistants).

## Host it for your team

You need a Linux server that a domain name points to, Node.js 22.18 or newer, and a reverse proxy that provides HTTPS. To try it first:

```sh
tar -xzf tafel-server-v1.13.0.tar.gz        # from the latest release; creates tafel/
DATA_DIR=/tmp/tafel-data node tafel/server.js
```

Then open `http://127.0.0.1:8787`. Installing it for real, with systemd, Caddy or nginx, tokens, settings and maintenance, is in [Run your own server](https://itst.github.io/tafel/hosting/requirements). If you run it for others, set `PRIVACY_URL` to the address of your privacy policy, and the app links to it.

## Security

Shared boards are encrypted in the browser with the board's password (AES-256-GCM, key from PBKDF2-SHA256 with 600,000 iterations). The server stores only ciphertext and never learns the password; it sees board ids, the size and timing of changes, and IP addresses. Boards that an AI assistant prepares are the exception: the server sees such a draft while the assistant writes it, until you share the board. Moderation features hide things in the interface only, not from people who have the password. See [Sharing and privacy](https://itst.github.io/tafel/privacy/how-sharing-works) for what is protected and what is not, and `docs/security.md` for the details.

## Develop

Requires Node.js 22.18 or newer.

```sh
npm ci
npm run dev                    # Vite dev server; local boards only, sharing needs the relay
npm run build                  # typecheck, then dist/: page, relay, package.json, licenses
npm start                      # node dist/server.js, http://127.0.0.1:8787
npm run check                  # linter, typecheck, all tests and the browser tests in Chromium
npm run test:e2e               # browser tests; once before: npx playwright install chromium
```

`npm run build` makes both forms of Tafel: `dist/index.html` is the single-file app (the `tafel.html` of a release), and `dist/` as a whole is the server (what the release's `tar.gz` holds). `AGENTS.md` has the conventions and says which page in `docs/` describes the architecture, the invariants, the sharing protocol and the security model.

### Templates

The templates live in `templates/`. A template is an ordinary exported board. To add or change one, build it in Tafel, use **Boards → JSON (Tafel board)**, save it as `templates/NN-name.tafel.json` (the number sets the order; `00-welcome` is the first board in new browsers) and rebuild. Build the English template first. A translation is the same board with translated text, saved under the same file name in `templates/<language>/` (for example `templates/de/`); a template that has none is offered in English.

### Releasing

Set `version` in `package.json` and commit, then tag and push:

```sh
git tag v1.13.0
git push origin v1.13.0
```

The release workflow (`.github/workflows/release.yml`) checks that the tag matches `package.json` and that the Test workflow has passed for the commit, builds and publishes a GitHub release with `tafel.html`, `tafel-server-<version>.tar.gz` and `SHA256SUMS`, made by `scripts/package-release.sh`.

## License

Tafel is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE), version 3 or (at your option) any later version. If you run a modified version on a server for others to use, you must offer them its source code.

### Third-party code

The browser app bundles Yjs, y-protocols and lib0 (all MIT). The build lists every bundled package with its copyright and full license text under "Open-source libraries" in the "What is Tafel?" dialog, generated from the installed packages so it stays current. The server additionally uses `ws` (MIT); the server package lists all bundled packages in `THIRD-PARTY-LICENSES.txt`.
