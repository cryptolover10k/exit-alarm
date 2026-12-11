# Deploy Exit Alarm on the VPS (Docker Compose)

Target: Ubuntu 24.04 VPS, Docker 29. The app runs as its own Compose
project in `/opt/exit-alarm`, behind the shared Caddy proxy
(`deploy-proxy-1`, project `deploy` in `/opt/janus/deploy`) that already
owns ports 80/443. **Do not touch other projects on this server**
(Janus, Ikenga worker, Ariadne, Inquest, Styx leftovers): own project,
own volumes, own network, Postgres internal-only, and only one route
block appended to the shared Caddyfile (backup first, graceful reload).

## 0. DNS first

`exitalarm.govmind.xyz` must resolve to the VPS IP before Caddy can
issue a certificate. govmind.xyz DNS is Vercel-managed: add an A record
`exitalarm` → `<VPS IP>` (or move the subdomain off the Vercel project
to that A record). Verify: `dig +short exitalarm.govmind.xyz` returns
the VPS IP.

## 1. Clone

```bash
sudo mkdir -p /opt/exit-alarm
sudo chown ubuntu:ubuntu /opt/exit-alarm
cd /opt/exit-alarm
git clone https://github.com/cryptolover10k/exit-alarm.git .
```

## 2. `.env` (on the server only, never committed)

Create `/opt/exit-alarm/.env`:

```bash
# Postgres (local to this Compose project; password generated on the server)
POSTGRES_USER=exit_alarm
POSTGRES_PASSWORD=<generated, e.g. openssl rand -hex 24>
POSTGRES_DB=exit_alarm
DATABASE_URL=postgres://exit_alarm:<same password>@db:5432/exit_alarm

# CoinGecko Pro API key (Analyst plan)
COINGECKO_API_KEY=<from the CoinGecko dashboard>
# Helius RPC (full URL, key included)
SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=<key>
# Telegram bot
TELEGRAM_BOT_TOKEN=<from @BotFather>
TELEGRAM_BOT_USERNAME=ExitAlarmGovMindBot
# Optional Jupiter API key (keyless works at 0.5 rps)
JUPITER_API_KEY=
APP_BASE_URL=https://exitalarm.govmind.xyz
```

The three secrets (CoinGecko key, Telegram token, Helius key) cannot be
read back out of Muse's secure storage — the person deploying fills
them in on the server.

## 3. Build and start

```bash
cd /opt/exit-alarm
docker compose up -d --build
docker compose ps
docker compose logs -f api worker   # Ctrl-C to stop following
```

Expected: `db` healthy, `api` and `worker` up, `exit-alarm-web` up.
Check the API from inside the web container (the API is not published
to the host):

```bash
docker compose exec web wget -qO- http://api:3000/api/health
```

## 4. Route the domain through the shared Caddy proxy

```bash
cd /opt/janus/deploy
sudo cp Caddyfile "Caddyfile.before-exitalarm-$(date +%Y%m%d-%H%M%S)"
cat /opt/exit-alarm/deploy/Caddyfile.snippet | sudo tee -a Caddyfile
sudo docker exec deploy-proxy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

Do NOT restart the proxy container. If the reload fails, restore the
backup and reload again.

## 5. Verify live

```bash
curl -s https://exitalarm.govmind.xyz/api/health
curl -sI https://exitalarm.govmind.xyz | head -3
```

The web app should load; `/api/health` should report the CoinGecko
budget and a watched-token count of 0 until a wallet is linked.

## Updating

```bash
cd /opt/exit-alarm
git pull
docker compose up -d --build
```

## Logs and troubleshooting

```bash
docker compose logs --tail=100 api
docker compose logs --tail=100 worker
docker compose logs --tail=100 db
sudo docker exec deploy-proxy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

- API/worker crash-looping on start: check `.env` — a missing
  `DATABASE_URL` or `COINGECKO_API_KEY` fails fast with a clear message.
- `https://exitalarm.govmind.xyz` shows a certificate error: DNS has not
  propagated to the VPS IP yet, or the Caddy block was added before DNS.
  Fix DNS, wait, then reload Caddy again.
- Caddy cannot reach the web container: the `web` service must be on
  the external `deploy_default` network with
  `container_name: exit-alarm-web` (see `docker-compose.yml`).
