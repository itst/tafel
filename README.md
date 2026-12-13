# Tafel

A whiteboard in the browser for groups that need to think together: sticky notes, text, shapes, frames, freehand pen, images, SVG icons and arrow connectors on an infinite canvas.

More about Tafel: [tafel.itst.org](https://tafel.itst.org)

Tafel is made for facilitators, trainers, teachers and team leads who run sessions with people who have never seen it. Participants get a link and a password, type a name and are on the board: no account, no install. What the group writes is encrypted in the browser, so the server cannot read it.

- **Workshop templates** with numbered steps: check-in, brainstorm, retrospective, Lean Coffee and seven more.
- **Moderation** for the person running the session: a start frame, "Bring everyone here", frames hidden until their turn, a timer everyone sees.
- **Private writing**: everyone writes without seeing the others' notes until the time is up.
- **Dot voting** with hidden votes and a ranked result.
- **End-to-end encrypted sharing** through a small server you can host yourself.
- **Works offline and on phones and tablets**, with touch and pen. Boards export to JSON, SVG, PNG and PDF.

Tafel comes in two forms, built from the same code:

- **A single HTML file for your computer.** Download `tafel.html`, open it in your browser, done. No install, no account, no server. Boards stay in your browser.
- **A small server for working together.** Host Tafel for your team and share boards via a link plus password. Everything is encrypted in the browser before it leaves; the server stores only ciphertext.

Both are attached to every [release](../../releases/latest).

## Use it on your computer

1. Download `tafel.html` from the [latest release](../../releases/latest).
2. Open it in a current browser: double-click it, or drag it into a browser window.

Boards are saved in your browser's storage (IndexedDB) and work offline. Use the exports in the **Boards** menu to keep a board as a file or to move it to another browser. Sharing needs the server.

## Run a session

You need a Tafel server: your own (see "Host it for your team") or one someone runs for you.

1. Open Tafel on that server, open **Boards**, choose **New board…** and pick a template, or build your own board.
2. Click **Share**, enter your name and a password of at least 12 characters, and create the link. The dialog says at which frame people will arrive.
3. Send the link. Send the password through a different channel.
4. Participants open the link, type a name and the password, and are on the board. They need no account and install nothing; a phone works.
5. Switch on **Moderate** to run a timer, private writing and voting, and to guide people from frame to frame.
6. When you are done, export the board from the **Boards** menu to keep it as a file. A shared board is deleted from the server after a period without changes; Tafel shows how long under **What is Tafel?** (under the **?** at the top right) and warns on the board before it happens.

If the connection or the server fails during a session, a red bar at the bottom says what happened and what to do. Changes are kept in each browser meanwhile. The details are under "Sharing a board" and "Moderation, timer and voting" below.

## Host it for your team

You need a Linux server that a domain name points to, Node.js 22.18 or newer, and a reverse proxy that provides HTTPS. The server package holds everything else: the page, the relay with its dependency bundled, and the license notices. The steps below set up Tafel at `https://tafel.example.com` with systemd and Caddy; nginx is covered further down.

1. Download `tafel-server-<version>.tar.gz` from the [latest release](../../releases/latest) and unpack it to `/opt`:

   ```sh
   sudo tar -xzf tafel-server-v1.0.1.tar.gz -C /opt      # creates /opt/tafel/
   ```

2. Create a user for the relay and a folder for its data:

   ```sh
   sudo useradd --system --home-dir /var/lib/tafel --shell /usr/sbin/nologin tafel
   sudo mkdir -p /var/lib/tafel
   sudo chown tafel: /var/lib/tafel
   ```

3. Write the settings to `/etc/tafel.env`, readable by root only, since it holds a secret (`sudo install -m 600 /dev/null /etc/tafel.env`, then edit it):

   ```sh
   DATA_DIR=/var/lib/tafel
   TRUST_PROXY=1
   CREATE_TOKEN=put-a-long-random-text-here
   ```

   `CREATE_TOKEN` is the text people must enter to share a new board, so strangers cannot store data on your server; `openssl rand -hex 16` makes one. Leave the line out if anyone who reaches the server may share boards (see "An open server" below). `TRUST_PROXY=1` tells the relay that one reverse proxy sits in front of it.

4. Save this as `/etc/systemd/system/tafel.service`:

   ```ini
   [Unit]
   Description=Tafel
   After=network.target

   [Service]
   WorkingDirectory=/opt/tafel
   ExecStart=/usr/bin/node /opt/tafel/server.js
   EnvironmentFile=/etc/tafel.env
   Restart=on-failure
   User=tafel

   [Install]
   WantedBy=multi-user.target
   ```

5. Start it, now and at every boot, and check that it answers:

   ```sh
   sudo systemctl enable --now tafel
   curl http://127.0.0.1:8787/config
   ```

   The answer is a line like `{"createTokenRequired":true,"boardRetentionDays":7,"build":"…"}`. If there is none, `journalctl -u tafel` shows why: the relay refuses to start with a setting it cannot use and names it.

6. Put HTTPS in front. With [Caddy](https://caddyserver.com), which gets and renews the certificate by itself, the whole configuration (`/etc/caddy/Caddyfile`) is:

   ```
   tafel.example.com {
       reverse_proxy 127.0.0.1:8787
   }
   ```

   Reload Caddy (`sudo systemctl reload caddy`).

7. Open `https://tafel.example.com`, click **Share** on a board and enter the token. If the link opens in a second browser with the password, you are done.

The relay listens on `127.0.0.1:8787` only, so it is reachable through the proxy and not directly. To update, unpack the new release over `/opt/tafel` and run `sudo systemctl restart tafel`; open pages notice the new version and offer a reload.

To try the relay without any of this: `DATA_DIR=/tmp/tafel-data node /opt/tafel/server.js`, then open `http://127.0.0.1:8787`. Sharing works there because the address is local; from another computer it needs HTTPS.

### Server settings (environment variables)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | Listen port |
| `HOST` | `127.0.0.1` | Listen address; keep it local behind a reverse proxy |
| `DATA_DIR` | `./data` | Where encrypted board logs are stored |
| `CREATE_TOKEN` | unset | If set, sharing a new board requires this token, so strangers cannot store data on your server. At most 256 characters. Recommended. Set but empty, the relay refuses to start |
| `CREATE_TOKENS` | unset | Several tokens, each with a name: `anna:long-random-text,team-b:other-random-text`. Any of them allows sharing a new board, and the log says which one did (`Created board <id> (token "anna")`), so you can hand out one per person or team and withdraw one by removing it and restarting. Names: letters, digits, `_`, `-`, at most 32. Tokens: no comma, at most 256 characters. `CREATE_TOKEN`, if also set, counts as the name `default` |
| `MAX_AGE_DAYS` | `7` | Days without changes after which shared boards are deleted. Shown to users in the help text |
| `TRASH_DAYS` | `7` | Days a removed board stays in `DATA_DIR/trash/` before it is deleted for good. `0` deletes at once |
| `ADMIN_TOKEN` | unset | If set (at least 20 characters), lets its holder list, remove and restore boards, see "Looking after the server" |
| `NOTICE` | unset | A line from you to everyone using the server, for example "For internal use, no client data". Shown on every shared board and in the Share and Join dialogs; it cannot be dismissed. Plain text, at most 300 characters |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the relay, usually `1`, so the limits on wrong passwords and new boards count per real client address. Each proxy must append the address it saw to `X-Forwarded-For`, as below. If it is too low, everyone shares one limit, and the relay says so in its log; if too high, clients can fake their address |
| `MIN_FREE_BYTES` | `1073741824` (1 GB) | When the disk holding `DATA_DIR` has less free space than this, the relay stores no more changes and creates no boards, and says so in its log; people can still open their boards and are told the server is full. `0` never checks |
| `MAX_NEW_BOARDS_PER_HOUR` | `30` | How many boards one address may create per hour while no create token is set. `0` sets no limit |

### An open server

Without `CREATE_TOKEN` or `CREATE_TOKENS`, anyone who can reach the server can share boards on it. That is the point of a public server, and it has a price: strangers can use your disk. The relay holds them back in three ways. One address can create 30 boards per hour (`MAX_NEW_BOARDS_PER_HOUR`), a single board's stored changes cannot exceed 400 MB, and nothing is stored once less than 1 GB is free (`MIN_FREE_BYTES`), so the disk never fills completely. Someone with many addresses can still use the space down to that reserve. If that worries you, set a token, or limit who reaches the server (see "Restricting who reaches the server").

### Why HTTPS is required

Browsers only provide the encryption API on HTTPS pages (and on `localhost`). Opened via `http://<ip>:<port>`, Tafel works for local boards, but Share and Join are disabled with a hint.

### Behind nginx

nginx needs a certificate from elsewhere, for example from Let's Encrypt with `certbot --nginx`. Example for `https://example.com/tafel/`, inside the `server` block that handles HTTPS:

```nginx
location /tafel/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
}
```

The `Host` line is required: the relay accepts connections only from pages of its own host, so without it sharing fails with 403. If the address has a port, as in `https://example.com:8443`, use `$http_host` instead of `$host`.

### Restricting who reaches the server

The board password protects each board. If you also want to limit who can open Tafel at all, do it in the reverse proxy: Tafel has no user accounts. Both examples extend the `location /tafel/` block above; all its lines stay, the `Host` and `Upgrade` lines included.

Only certain networks, for example an office and a VPN:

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

Only people signed in with your single sign-on, through an identity-aware proxy that answers nginx's `auth_request` (oauth2-proxy and Authelia do; the paths below are oauth2-proxy's, listening on port 4180):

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

Either way this decides who can load the page and connect to `/tafel/sync`, and so who can share and join boards on your server. It does not replace the board password: everyone let through still needs it for each board, and the server still cannot read any board. The sign-in applies to guests too, so a board shared with someone outside your organisation needs them let through. Nothing here tells Tafel who a person is; display names stay whatever people type.

### Removing inactive boards

The relay deletes shared boards that nobody has changed for 7 days (`MAX_AGE_DAYS` to change), checking every hour, first an hour after it starts. Opening or viewing a board is not a change, but a board is never deleted while someone has it open. Each deletion is logged. People on a board see a warning with the date during its last two days (or the second half of a shorter period).

A removed board is not gone at once: its two files move to `DATA_DIR/trash/` and are deleted for good 7 days later (`TRASH_DAYS`). Its link answers as if the board did not exist. To bring one back, see "Looking after the server" below. Sharing a new board under an id that is in the trash deletes the trashed copy. If you must be able to say that data is deleted after `MAX_AGE_DAYS`, set `TRASH_DAYS=0`.

Removing takes the board off the server only. Participants keep their local copy and are told in a red bar that the board is no longer on the server. Anyone of them can put it back under a new link and password with **Share again**, in that bar or on the Share button.

### Looking after the server

Set `ADMIN_TOKEN` (at least 20 characters, for example from `openssl rand -hex 24`) to list, remove and restore boards without touching files. Without it these addresses do not exist. The examples assume Tafel at `https://example.com/tafel/`:

```bash
# Every board, live and in the trash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards

# Remove a board: it goes to the trash, and everyone on it is told it no longer exists.
# The same call on a board in the trash deletes it for good.
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>

# Put a board back from the trash; it then counts as changed now
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://example.com/tafel/admin/boards/<id>/restore
```

The list holds ids, sizes in bytes, times of the last change, the number of people connected and whether the board is in the trash. That is all the server knows: it has no names, titles or content, and the id is the one in the board's link. Wrong tokens are limited: after 10 from one address, that address has to wait 10 minutes. They are counted apart from wrong board passwords, so a participant mistyping a board password does not lock you out, nor the other way round. Removals and restores are logged.

## Sharing a board

1. Open a board and click **Share**. Enter your display name, a password (at least 12 characters; longer is better) and the server token if your server requires one.
2. Copy the link and send it. Send the password through a different channel.
3. Whoever opens the link is asked for a display name and the password. After joining, the board is kept in their browser and stays in sync. It opens at the start frame a moderator chose, or else at the board's first frame, zoomed so that notes are readable, also on a phone.

Everyone with the link and password can view and edit. You see who is online, their cursors and edits live. Undo only reverts your own changes. Edits made while offline sync when the connection returns.

The dot next to the Share button is green while the board is live. When it is not for more than a few seconds, a red bar at the bottom says why: no connection (changes are kept and sent later), the server is full, or the board is no longer on the server. In the last case the bar and the Share button offer **Share again**, which puts the board back under a new link and password.

After 10 wrong passwords for one board within 10 minutes, the address they came from has to wait 10 minutes before it can try that board again. Other boards stay open to it, so one person's typos do not lock a whole room out.

What the server can see: board ids, the size and timing of changes, and IP addresses. It cannot read content, board names or display names. Deleting a shared board in the app only removes your local copy. Passwords cannot be recovered.

To change the password or shut someone out, click **Shared**, then **Share again with a new password…**. The board gets a new link and the new password, and is deleted from the server under its old link, for everyone and at once; people on it see that it no longer exists there and keep their local copy. Send the new link and password to everyone who should stay. Anyone with the board password can do this, as they can already change everything on the board. On a server older than this feature the old link keeps working until the board expires, and Tafel says so.

## Moderation, timer and voting

These tools work on shared boards only.

- **Moderation.** Anyone can switch on **Moderate**; everyone sees who is moderating. Moderators can run the timer and voting rounds. On phones (640 px wide or less), **Moderate** and **Start timer...** are in the moderation menu (the flag in the top bar) and moderators show as an "M" badge. Leaving the board ends your moderation.
- **Timer.** One timer per board. Pick 1, 3, 5 or 10 minutes, or type minutes (up to 99). Moderators can pause, resume, add one minute or stop it, and any moderator can take it over. The last minute is highlighted and zero gives a visual signal. A beep is optional and off by default; each person turns it on for themselves. The timer is not saved in the board. It disappears when it ends, is stopped, or its moderator leaves the board, and it survives a reload.
- **Voting.** A moderator starts a round and sets votes per person (1 to 20, default 3), whether several votes may go on one item (only when more than one vote is allowed), and the scope: the whole board or one frame, preset to the frame you are looking at. Sticky notes, shapes, images and icons can be voted on, unless they are locked: lock what belongs to the board itself, such as headings drawn as shapes, to keep it out of the vote. Click **+** below an item to vote; click **-** or Shift-click to take a vote back. You see only your own votes. Moderators see how many people have used all their votes. Only a moderator ends the round; then totals appear on the items and as a ranked list.
- **Results.** The last 50 results are kept on the board. SVG, PNG and PDF exports show the badges of the newest result you have not hidden, at board scale whatever your zoom; `.tafel.json` files carry no results. Hiding a result only affects your own view; only moderators can delete one.
- **Guiding participants.** While you moderate, the **Guide** menu and the **Frames** panel offer five things. They apply to *participants*: everyone on the shared board who is not moderating.
  - **Start frame.** **Start** next to a frame makes it the place where the board opens for people who join. Click it again to clear it.
  - **Bring everyone here.** Moves everyone else's view to what you see now, once. Someone who is typing is not interrupted.
  - **Hide a frame.** **Hide** next to a frame covers it for participants and hides everything fully inside it, with connectors to those items, on screen and in their SVG, PNG and PDF exports (a `.tafel.json` export always holds the whole board). Participants cannot select the covered frame or add anything inside it. **Show** reveals it, **Show all** reveals every frame. A hidden frame stays hidden when everybody leaves, until a moderator shows it. Voting rounds are not changed by hiding, but participants get no vote controls on hidden items.
  - **Lock layout.** Participants cannot unlock locked items. They can still lock items.
  - **Participants' tools.** **Everything**, **Notes only**, or **Notes, text and arrows**. Other tools disappear from participants' toolbars, and a hint there says why. Pasting and double-click still work. The choice applies only while a moderator is on the board: when the last one stops moderating or leaves, participants get every tool back, and it applies again when a moderator returns.
- **Private writing.** In the timer dialog, tick **Private writing** to let everyone write without seeing each other's notes. Until the phase ends, each participant's browser keeps all of that person's board changes to itself; they see their own notes and whatever moderators change. Under **Write in**, choose the frame to write in (preset to the one you are looking at) or the whole board; participants are brought to that frame. The phase ends when your timer runs out or when you click **Show notes now**; then everyone's notes appear at once. **Guide ▾ Spread out notes** lays the notes in the frame you are looking at out in rows as wide as the frame, leaving headings and locked notes free, since notes written blind often lie on top of each other. Notes that do not fit continue below the frame. Limits:
  - Everything a participant changes is kept back, not only new notes, so ask people to write and not to rearrange.
  - No voting round can start during a phase, and no phase during a round.
  - Kept notes live only in that participant's browser. Someone who closes the tab and never comes back takes their notes along; reloading keeps them.
  - A participant who switches on **Moderate** sends their notes at once. So does a participant whose page is older than this feature, and one who has the board open in a second tab that is moderating.
  - If nobody ends the phase, every browser ends it by itself 99 minutes after its start.

Votes are hidden only in the interface until the reveal, and the same goes for everything under "Guiding participants": the interface keeps to it, but anyone who switches on **Moderate** is no longer bound, and anyone with the board password can read a hidden frame with developer tools. See "Security model" in `AGENTS.md`.

## Templates

New browsers start on **Welcome to Tafel**, a board that explains Tafel by letting people try it. Empty boards show a short hint.

**New board…** in the **Boards** menu offers a blank board, the welcome board again, or one of the workshop templates: check-in, brainstorm, retrospective, Lean Coffee, impact/effort, Now/Next/Later, journey map, root cause, pre-mortem, decision board and stakeholder map.

## Shortcuts

The same list is in the app: **Keyboard shortcuts** under the **?** at the top right, or Ctrl/⌘ + /.

| Key | Action |
| --- | --- |
| ? | What is Tafel? (short explanation) |
| V N T R O F P C | Select, sticky, text, rectangle, ellipse, frame, pen, connector |
| Double-click | Edit text, label an arrow, or add a sticky on empty canvas or inside a frame |
| Drag an arrow's label | Move it along the arrow |
| Enter / Esc / Ctrl+Enter | Edit selected item / finish editing |
| Space + drag, middle mouse, wheel | Pan |
| Ctrl/⌘ + wheel, pinch | Zoom |
| Ctrl/⌘ + / − / 0, Shift+1 | Zoom in / out / 100 %, fit content |
| Ctrl/⌘ Z, Shift Z, Y | Undo / redo |
| Ctrl/⌘ A, D, C, X, V | Select all, duplicate, copy, cut, paste |
| Delete / Backspace | Delete selection |
| Alt while dragging or resizing | Turn off snapping (edges, centers and equal spacing) |
| Arrow keys (+Shift) | Nudge 1 px (10 px) |
| ] / [ | Bring to front / send to back |

You can paste or drop images (files up to 25 MB; each is shrunk to at most 2048 px and must then be under 4 MB, which photos are) and paste plain text (it becomes a sticky). SVGs made only of filled paths in a single color, such as most icons from The Noun Project, stay sharp at any size and can be recolored like text. Other SVGs become ordinary pictures, for example icons drawn with outlines (strokes), in several colors or with text in them. Boards export (**Export** menu) to `.tafel.json` (re-importable), SVG, PNG and PDF. PNG and PDF are made in the browser without libraries, so they work offline and from a page opened from disk: the SVG export is drawn into a canvas at twice its size (less for boards beyond 16 megapixels); the PDF is one page at the board's size holding that image losslessly, compressed with the browser's `CompressionStream`. Text in the PDF is therefore not selectable.

## Security

- The password is the only secret protecting a shared board, so Tafel refuses passwords under 12 characters.
- Shared boards are end-to-end encrypted (AES-256-GCM, key derived from the password with PBKDF2-SHA256, 600,000 iterations). The server stores only ciphertext.
- The server sends a strict Content Security Policy with Trusted Types and other standard security headers, rejects WebSocket connections from other websites, and limits wrong passwords per address and board.
- Board data from other participants, imported files and the clipboard is validated before it is shown. Boards only hold genuine PNG and JPEG images stored inside the board (checked by their file signature, not just their label); external image links are not loaded. SVG files are never stored: Tafel keeps only the checked path data and color of simple icons and turns any other SVG into a PNG picture.
- Uploaded and imported images are re-encoded as PNG or JPEG (at most 2048 px), which removes metadata such as GPS location. Photos (JPEG, and WebP or AVIF without transparency) become JPEG; images with transparency, PNG and GIF become PNG. GIF animations become still images.
- A board holds at most 5,000 items and 50 MB, so no participant can overload others' browsers.
- See "Security model" in `AGENTS.md` for details and known limits.

## Develop

Requires Node.js 22.18 or newer.

```sh
npm ci
npm run dev                    # Vite dev server; local boards only, sharing needs the relay
npm run build                  # typecheck, then dist/: page, relay, package.json, licenses
npm start                      # node dist/server.js, http://127.0.0.1:8787
npm run check                  # typecheck and all tests
npm run test:e2e               # browser test of a shared session; once before: npx playwright install chromium
```

`npm run build` makes both forms of Tafel: `dist/index.html` is the single-file app (the `tafel.html` of a release), and `dist/` as a whole is the server (what the release's `tar.gz` holds). `AGENTS.md` describes the architecture, invariants and conventions.

### Templates

The templates live in `templates/`. A template is an ordinary exported board. To add or change one, build it in Tafel, use **Boards → JSON (Tafel board)**, save it as `templates/NN-name.tafel.json` (the number sets the order; `00-welcome` is the first board in new browsers) and rebuild. Build the English template first. A translation is the same board with translated text, saved under the same file name in `templates/<language>/` (for example `templates/de/`); a template that has none is offered in English.

### Releasing

Set `version` in `package.json` and commit, then tag and push:

```sh
git tag v1.1.0
git push origin v1.1.0
```

The release workflow (`.github/workflows/release.yml`) checks that the tag matches `package.json`, builds, runs the tests and publishes a GitHub release with `tafel.html`, `tafel-server-<version>.tar.gz` and `SHA256SUMS`, made by `scripts/package-release.sh`.

## License

Tafel is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE), version 3 or (at your option) any later version. If you run a modified version on a server for others to use, you must offer them its source code.

### Third-party code

The browser app bundles Yjs, y-protocols and lib0 (all MIT). The build lists every bundled package with its copyright and full license text under "Open-source libraries" in the "What is Tafel?" dialog, generated from the installed packages so it stays current. The server additionally uses `ws` (MIT); the server package lists all bundled packages in `THIRD-PARTY-LICENSES.txt`.
