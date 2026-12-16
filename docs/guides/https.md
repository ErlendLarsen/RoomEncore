# HTTPS

With HTTPS you can install the web app on a phone and use it offline at start, and the token and pairing codes are no longer sent in clear text. RoomEncore serves HTTPS with a certificate you provide. It does not get or renew certificates and never asks for your DNS provider's token.

You need three things:

1. A name, such as `roomencore.example.com`, that points at the server.
2. A certificate for that name.
3. The two settings that name its files.

**System › HTTPS** in the web app says whether it works and what to fix. The row is hidden inside Home Assistant, so open `http://<ha-host>:8584` in a browser, not the panel or the cards.

Keep the server inside your network. Don't forward port 8584 on your router. The steps below use a DNS challenge, which needs no open port.

## 1. A name that points at the server

1. Give the server a fixed address: a DHCP reservation in your router, for example `192.168.1.10`. If the address changes, the name stops working.
2. Choose a name in a domain whose DNS you can change, or, on Home Assistant only, a free DuckDNS name such as `yourname.duckdns.org`. With Docker you need your own domain: the steps below don't cover DuckDNS.
3. Point the name at the server's address on your network, in one of two places:
   - **A public DNS record**: an `A` record `roomencore.example.com` → `192.168.1.10` at your DNS provider. On Cloudflare, set the record to **DNS only**. For DuckDNS, enter the local address on duckdns.org, and don't run a DuckDNS updater for that name, because it would replace it with your public address.
   - **Your router's DNS**: a local record with the same name and address, if the router supports it.
4. Some routers drop public names that point to local addresses (**DNS rebinding protection**). If the name doesn't resolve at home, add it to the router's exceptions, or use a router DNS record.
5. Check from a computer on your network:

   ```bash
   nslookup roomencore.example.com
   ```

   The answer should be the server's address. Also try a phone: phones with "private DNS" or a VPN may bypass your router.

## 2a. Certificate on Home Assistant

Use the **Let's Encrypt** app. It writes the files to Home Assistant's `ssl` folder, and RoomEncore reads them from the same folder, so you copy nothing.

1. Open **Settings › Apps › Install app**, find **Let's Encrypt** and install it.
2. On its **Configuration** page, use **Edit in YAML** (the three-dot menu) and enter one of these.

   Cloudflare, with an API token limited to the `Zone:DNS:Edit` permission on your zone:

   ```yaml
   email: you@example.com
   domains:
     - roomencore.example.com
   certfile: fullchain.pem
   keyfile: privkey.pem
   challenge: dns
   dns:
     provider: dns-cloudflare
     cloudflare_api_token: your-token
   ```

   DuckDNS, with the token from your DuckDNS account page:

   ```yaml
   email: you@example.com
   domains:
     - yourname.duckdns.org
   certfile: fullchain.pem
   keyfile: privkey.pem
   challenge: dns
   dns:
     provider: dns-duckdns
     duckdns_token: your-token
   ```

   The app supports many other providers; see [its documentation](https://github.com/home-assistant/addons/blob/master/letsencrypt/DOCS.md). If something else already writes `fullchain.pem` there (for example for Home Assistant itself), either add your name to its `domains` or use other `certfile` and `keyfile` names here.
3. **Start** the app and read its **Log**. It stops by itself when the certificate is written.
4. Open the **RoomEncore** app's **Configuration** tab, set **Certificate file** to `fullchain.pem` and **Key file** to `privkey.pem` (file names only, no path), save and restart RoomEncore.

### Renew it

The Let's Encrypt app does not renew by itself. It checks and renews each time it runs, so run it on a schedule. Create an automation, open it in YAML mode and paste:

```yaml
alias: Renew the Let's Encrypt certificate
triggers:
  - trigger: time
    at: "04:00:00"
actions:
  - action: hassio.app_restart
    data:
      app: core_letsencrypt
```

A run before the certificate is due changes nothing. RoomEncore picks up a renewed certificate within about a minute, without a restart. On an older Home Assistant that lacks `hassio.app_restart`, use `hassio.addon_restart` with `addon: core_letsencrypt`.

## 2b. Certificate with Docker

This gets the certificate with certbot in a container, using a Cloudflare DNS challenge. Other providers have their own images and options; see [certbot's DNS plugins](https://eff-certbot.readthedocs.io/en/stable/using.html#dns-plugins).

1. You need your own domain for this; the DuckDNS route is for Home Assistant only. Next to your compose file, create `cloudflare.ini` with an API token limited to `Zone:DNS:Edit` on your zone, and protect it with `chmod 600 cloudflare.ini`:

   ```ini
   dns_cloudflare_api_token = your-token
   ```

2. Save this as `compose.yml` in the same folder as your `compose.example.yml`, and use it instead of that file. Keep the same folder, so `./data` and with it your token stay, and copy over `ROOMENCORE_TOKEN` and any other settings you had:

   ```yaml
   services:
     roomencore:
       image: ghcr.io/erlendlarsen/roomencore:latest
       network_mode: host
       restart: unless-stopped
       volumes:
         - ./data:/data
         - ./letsencrypt:/etc/letsencrypt:ro
       environment:
         ROOMENCORE_CERTFILE: /etc/letsencrypt/live/roomencore.example.com/fullchain.pem
         ROOMENCORE_KEYFILE: /etc/letsencrypt/live/roomencore.example.com/privkey.pem

     certbot:
       image: certbot/dns-cloudflare
       restart: unless-stopped
       volumes:
         - ./letsencrypt:/etc/letsencrypt
         - ./cloudflare.ini:/cloudflare.ini:ro
       # Checks twice a day; renews only when the certificate is due.
       entrypoint: /bin/sh -c 'trap exit TERM; while :; do certbot renew; sleep 12h & wait $$!; done'
   ```

3. Get the first certificate, then start both:

   ```bash
   docker compose run --rm --entrypoint certbot certbot certonly \
     --dns-cloudflare --dns-cloudflare-credentials /cloudflare.ini \
     -d roomencore.example.com \
     --agree-tos -m you@example.com --non-interactive
   docker compose up -d
   ```

Renewal needs nothing else: RoomEncore picks up the new files within about a minute. Mount the whole `letsencrypt` folder, not only `live/`, because the files in `live/` are links into `archive/`.

### A certificate or reverse proxy you already have

- **Existing certificate:** mount the folder that holds the files and point `ROOMENCORE_CERTFILE` at the full chain and `ROOMENCORE_KEYFILE` at the key (PEM, no password). On Home Assistant, put them in the `ssl` folder.
- **Reverse proxy:** leave both settings empty, let the proxy serve HTTPS and forward to port 8584 (WebSockets included), and set **Settings › Address for QR codes** to the `https` address. **System › HTTPS** then shows **On**.

## 3. Install on the phone and pair

1. Set **Settings › Address for QR codes** to the `https` address, for example `https://roomencore.example.com:8584`.
2. On the phone, open that address. Use the name, not the IP address.
3. Add it to the Home Screen: in Safari, **Share › Add to Home Screen**; in Chrome on Android, the menu, then **Install app** or **Add to Home screen**.
4. Open it from the new icon. On a device that is already connected, open **Settings › Add a phone**, and type the 6 digits in **Code** on the phone. Type the code in the installed app: it may not share the browser's sign-in. See [Adding a phone](web-app.md#adding-a-phone).

## Troubleshooting

Open **System › HTTPS**, fix what it says, and press **Check again**. **Test from this device** shows whether this phone can open the address (it is hidden while HTTPS is down).

### HTTPS is down, or the old certificate is still served

The page names one of these causes. It says **HTTPS is down because …** when the files were bad at start: fix them, **then restart RoomEncore**. It says **The old certificate is still served because, in the renewed files, …** when a renewal went wrong: fix them; no restart is needed.

| Code | The page says | Fix |
| --- | --- | --- |
| `cert_missing` | the certificate file is missing | Check `certfile` or `ROOMENCORE_CERTFILE`. On Home Assistant it is a file name in the `ssl` folder. |
| `key_missing` | the key file is missing | Check `keyfile` or `ROOMENCORE_KEYFILE`. |
| `cert_unreadable` | the certificate or key can't be read | Both must be valid PEM files that RoomEncore may read. A damaged chain or a too-weak key also causes this. In Docker, check the mount. |
| `key_mismatch` | the key doesn't belong to the certificate | Use the two files that were issued together. |
| `key_encrypted` | the key is protected by a password | Use a key without one. |

The log says `HTTPS off:` with the same code at start (`certificate not found` for a missing file).

### Warnings

| Code | The page says | Fix |
| --- | --- | --- |
| `expired` | The certificate expired on (date), so devices reject it: renew it. | Run the Let's Encrypt app, or `docker compose run --rm --entrypoint certbot certbot renew`, and read its log. |
| `expires_soon` | The certificate expires on (date): check that its renewal runs. | Shown 21 days ahead. Check the automation or the `certbot` container. |
| `not_covered` | The certificate doesn't cover your public address: change the address for QR codes in Settings, or get a certificate for that name. | A wildcard `*.example.com` covers one level only. |
| `wrong_port` | The public address doesn't use the server's port: add the port to the address for QR codes in Settings (for example https://roomencore.example.com:8584), or ignore this if a port mapping (such as Docker's) or a reverse proxy on the same machine forwards that port. | Phones try port 443 when the address names none. |
| `no_address` | There is no address to open: set the address for QR codes in Settings to an https name the certificate covers. | Needed with a wildcard certificate. |
| `no_address` | The certificate names no host, so there is no address to open: get a certificate for a name such as roomencore.example.com. | Issue it for a name, not an IP address. |
| `no_resolve` | The server can't look up (name). Some routers hide names that point to private addresses, so if Test from this device works, your devices are fine; if not, add a DNS record that points the name at this server's network address. | A note, not a Problem. Common when your devices use another DNS server than the server does. See [the name](#1-a-name-that-points-at-the-server). |
| `elsewhere` | (name) points to (addresses), not to this server: change its DNS record to the server's network address. | Often a DuckDNS updater that set the public address. |

### This device can't open the address

- The certificate isn't trusted on the device: a test (staging) or self-signed certificate, or a certificate file without the chain. Use `fullchain.pem`.
- The router blocks names that point to local addresses (DNS rebinding protection).
- The device doesn't know the name: a router DNS record is not seen over a VPN or private DNS.
- The address lacks the port: it is `:8584` unless you changed it.

### Couldn't check HTTPS

The server is older than the web app, or did not answer. Update it, or try again.
