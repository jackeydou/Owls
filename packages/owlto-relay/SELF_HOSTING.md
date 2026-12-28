# Run your own Owlto relay

The relay lets your iPhone and your other Macs reach a Mac that is on another network. Owlto
uses its own relay (`relay.owlto.dev`) by default. You can deploy the same relay on your own
Cloudflare account instead, so your connections never pass through Owlto's servers.

The relay only ever sees encrypted frames: your messages are end-to-end encrypted between
your devices either way. Running your own relay changes who runs the server, who pays for
it, and who can use it.

## What you need

- A Cloudflare account. The Workers Free plan is enough for a few devices.
- Node.js 22 or newer and pnpm (`corepack enable`).
- This repository.

## Deploy

```bash
git clone https://github.com/jackeydou/Owls.git
cd Owls
pnpm install
cd packages/owlto-relay
pnpm exec wrangler login          # opens Cloudflare in your browser
```

Open `wrangler.self-host.toml` and set two values under `[vars]`:

- `RELAY_NAME`: the name Owlto shows for this relay, for example `"Home relay"`. The
  iPhone app shows it next to every Mac reached through it.
- `ALLOWED_LOGINS`: your GitHub login (several are separated by commas). Macs sign in to the
  relay with GitHub; only these accounts may use it. Left empty, any GitHub account can use
  your relay and your Cloudflare quota.

Then deploy:

```bash
pnpm run deploy:self
```

Wrangler prints the relay's address, such as
`https://owlto-relay.your-subdomain.workers.dev`. Check it:

```bash
curl https://owlto-relay.your-subdomain.workers.dev/v1/info
# {"service":"owlto-relay","protocol":1,"name":"Home relay","accounts":true,"push":false}
```

To serve it on your own domain (the domain's zone must be on the same Cloudflare account),
uncomment the `routes` line in `wrangler.self-host.toml` and deploy again.

## Use it in Owlto

On each Mac:

1. Open **Settings → Devices → Connection details**.
2. Next to **Relay server**, click **Change**, paste the address, and click **Use**. Owlto
   checks that an Owlto relay answers there.
3. If the relay asks for a sign-in, sign in with GitHub as before.

On a Linux server: `owlto relay server owlto-relay.your-subdomain.workers.dev`, then
`owlto relay login` and `owlto relay on`.

Then pair your iPhone by **scanning the QR code** (or opening the invite link) the Mac shows.
The QR code carries the relay's address and name. Typed pairing codes only work on the Owlto
relay, so the Mac hides them while it uses yours.

### Moving from the Owlto relay

Switching signs the Mac out of the old relay. Devices that also reach the Mac on the same
network pick up the new relay the next time they connect there. A phone that only ever
reached the Mac through the old relay needs to pair again; the Mac names your paired phones
before it switches. Macs on one GitHub account find each other only when they use the same
relay.

## Limits

- **No push notifications.** Notifications to the iPhone app are sent with Owlto's Apple
  key, which only the Owlto relay has. On your relay the app still updates while it is open.
- **Updates.** When a new Owlto version changes the relay protocol, Owlto tells you the relay
  "runs another version". Pull this repository and run `pnpm run deploy:self` again.
- **Cost.** Every connection and message is a Workers request and Durable Object time on
  your account. The same rate limits and caps as on the Owlto relay apply (see `README.md`).

## Without a sign-in

Set `REQUIRE_GITHUB = "false"` to let Macs use the relay without any sign-in. Then anyone
who learns the address can use it, so do this only for an address you keep private. For a
relay on your own network or Tailscale, the plain Node relay is simpler:

```bash
pnpm --filter @owlto/relay serve -- --port 8787 --host 0.0.0.0 --name "Home relay"
```

It keeps everything in memory and has no TLS of its own. A Mac can use `ws://<address>:8787`
directly; for the iPhone, serve it over `wss://` behind a TLS proxy (Tailscale Serve, Caddy)
and enter that address.
