# Install

These steps set up Tafel at `https://tafel.example.com` with systemd and Caddy. For nginx, see [Behind nginx](./nginx).

## 1. Download and unpack

Download `tafel-server-<version>.tar.gz` from the [latest release](https://github.com/itst/tafel/releases/latest) and unpack it to `/opt`:

```sh
sudo tar -xzf tafel-server-v1.13.0.tar.gz -C /opt      # creates /opt/tafel/
```

The release also lists a `SHA256SUMS` file to check the download against.

## 2. Create a user and a data folder

```sh
sudo useradd --system --home-dir /var/lib/tafel --shell /usr/sbin/nologin tafel
sudo mkdir -p /var/lib/tafel
sudo chown tafel: /var/lib/tafel
```

## 3. Write the settings

Write the settings to `/etc/tafel.env`, readable by root only, since it holds a secret:

```sh
sudo install -m 600 /dev/null /etc/tafel.env
```

Then edit it:

```sh
DATA_DIR=/var/lib/tafel
TRUST_PROXY=1
CREATE_TOKEN=put-a-long-random-text-here
```

- `CREATE_TOKEN` is the text people must enter to share a new board, so strangers cannot store data on your server. `openssl rand -hex 16` makes one. Leave the line out if anyone who reaches the server may share boards; see [Who may share boards](./who-may-share).
- `TRUST_PROXY=1` tells the relay that one reverse proxy sits in front of it.

All settings are listed in the [Settings reference](./settings).

## 4. Create the service

Save this as `/etc/systemd/system/tafel.service`:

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

## 5. Start it

Start it, now and at every boot, and check that it answers:

```sh
sudo systemctl enable --now tafel
curl http://127.0.0.1:8787/config
```

The answer is a line like `{"createTokenRequired":true,"boardRetentionDays":7,"build":"…"}`. If there is none, `journalctl -u tafel` shows why: the relay refuses to start with a setting it cannot use, and names it.

## 6. Put HTTPS in front

[Caddy](https://caddyserver.com) gets and renews the certificate by itself. The whole configuration, in `/etc/caddy/Caddyfile`, is:

```
tafel.example.com {
    encode
    reverse_proxy 127.0.0.1:8787
}
```

`encode` compresses the page, so it opens faster; see [How fast the page opens](./maintenance#how-fast-the-page-opens).

Reload Caddy:

```sh
sudo systemctl reload caddy
```

## 7. Test it

Open `https://tafel.example.com`, click **Share** on a board and enter the token. If the link opens in a second browser with the password, you are done.

The relay listens on `127.0.0.1:8787` only, so it can be reached through the proxy and not directly.

## Just trying it out

To try the relay without any of this:

```sh
DATA_DIR=/tmp/tafel-data node /opt/tafel/server.js
```

Then open `http://127.0.0.1:8787`. Sharing works there because the address is local; from another computer it needs HTTPS.
