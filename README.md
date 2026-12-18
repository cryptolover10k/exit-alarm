# Exit Alarm

**Know before it's gone.**

Live site: https://exitalarm.govmind.xyz · Track: **Consumer Apps** (Long Tail, CoinGecko × Superteam) — the Seeker track does not accept wrapped web apps, so no APK is built for this submission.

## Problem

Wallets show what your tokens were worth at the last price. Long-tail
Solana tokens can lose most of their value in minutes when the creator
pulls liquidity or a big holder dumps.

## What Exit Alarm does

- Watches the tokens you **already hold** — not tokens you're thinking of buying.
- Messages your phone on Telegram the moment liquidity is pulled, a big
  holder sells, sell pressure spikes, or a token can't be sold.
- Shows **Shown value vs Exit value now** — what a real Jupiter sell quote
  returns for your whole balance, not the last price.
- Turns the alert into an exit: one tap opens a sell screen with a fresh
  quote, price impact and fee. **Your wallet signs. Exit Alarm never holds
  your money and never auto-sells.**

Honest timing: a liquidity pull is itself the crash — the price falls in
the same minute. The A1 alarm tells you it happened, with proof (amount,
share of pool, remover, Solscan links), so you can sell whatever liquidity
is left instead of holding a dead token unaware. The early warnings are
A2 (developer/top holder selling) and A3 (sell pressure), which often come
before a pull. "Know before it's gone" is the brand line, not a promise
that A1 beats the crash.

## For judges in 60 seconds

- **Live app:** https://exitalarm.govmind.xyz — connect a wallet or watch
  any address read-only, link Telegram, open the **Replay** tab.
- **Demo video (2:02):** https://youtu.be/bWSXfz0rZiE
- **Telegram bot:** https://t.me/ExitAlarmGovMindBot — link it from the
  app (Settings) to receive the alarms on your phone.
- **Demo token:** EATEST (`GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC`),
  my own test token. On 2026-12-12 I created a PumpSwap pool with it,
  held it in my main wallet, then pulled 100% of the liquidity myself
  ([pull tx](https://solscan.io/tx/2SjXakMvaz8G4bh7Kwsg2ciSJyuWovLBG2aTyjYM7Rywn7QYQQQ8yz2n53W8CKYXqWj6vMaLEHiDHihVrgRouk4N)).
  Full record, every transaction, in `docs/DEMO.md`.
- **Alert:** the real Telegram alert that fired read "100% of the pool was
  removed in 1 minute. Removed about $34 from the pool." with a Solscan
  link and a **Sell to USDC** button. Honest timing: that first alert
  took 15m46s because a CoinGecko parser bug (wrong field names, ISO
  timestamps) had to be found and fixed mid-rehearsal; the corrected
  alert fired on the next 90-second poll cycle. Expected path now:
  CoinGecko indexing lag plus up to one 90-second poll.
- **Backtest:** the Replay tab replays real past liquidity-pull events
  through the same rules — two are one tap away, no mint pasting needed:
  CLAVTOSHI (`DRaaXQnaphZQxbJZH5uQ5bv38MXk7eZh8e8LfFBnpump`, $2,293
  pulled 2026-12-11, price down over 99% within the hour) and qrBTC
  (`8Pxu2hGvvpfrDkCMYor4Psa2iWzQJMLvH3TGXQbupump`, $10,839 pulled
  2026-12-10, down about 99% in the same minute). Same remover wallet both
  times. Details in `docs/DEMO.md`.

## How it works

```
Your phone (browser or Seeker)
 ├─ Exit Alarm web app → loads exitalarm.govmind.xyz
 │    React + Vite, Solana wallet adapter
 └─ Telegram app  ◄── alerts ──┐
                               │
VPS (Docker Compose)           │
 ├─ Web (nginx) ── serves the React app, proxies /api/* to the API
 ├─ API (Node + Hono)  ◄── web app: holdings, quotes, settings, link Telegram
 ├─ Watcher worker (Node) ── every 60–120 s ──► CoinGecko Pro API
 │        rules engine A1–A4 ──► alerts table ──► Telegram Bot API
 └─ Postgres (shared by API + worker, internal-only)
Shared Caddy proxy terminates HTTPS for exitalarm.govmind.xyz.
Jupiter Swap API V2 ◄── quote + swap tx (built server-side, signed in the wallet)
Solana RPC ◄── fallback balances, send/confirm
```

### The four alarms

| Code | Name | Fires when (v1) | Level |
|---|---|---|---|
| A1 | Liquidity pulled | Remove-liquidity events total ≥ 30% of pool reserve within 60 min, or reserve drops ≥ 40% vs 60 min ago (snapshots must be fresh: "before" ≤ 2 h old, "now" ≤ 30 min old; with no usable snapshot, ≥ $100 removed fires with no share claimed) | red |
| A2 | Big holder selling | A top-10 holder sells ≥ 25% of its balance within 60 min (developer: ≥ 10%); the most severe qualifying sale is reported | red if dev or ≥ 5% of supply, else amber |
| A3 | Heavy sell pressure | Last 15 min: sell volume ≥ 3× buy volume, ≥ $100 of sells, and price −20% or worse | amber (red if −40%) |
| A4 | Can't sell / can be diluted | `is_honeypot = true` → red. Mint authority active → context only, not an alarm | red / info |

One alert per token per code per 30 min; amber → red escalates immediately.
Thresholds live in one config object: `packages/core/src/config.ts`.

### Call budget

Analyst access is about 500 calls/min and 500k calls/month (confirm on the
API dashboard). The watcher polls liquidity events every 60–120 s per
token, trades every 120 s, prices batched (up to 30 mints/call) every
120 s, and token info/pools/top holders every 30 min. At most **25
distinct tokens** are watched across all users; tokens are deduped across
users. `/api/health` exposes a budget meter, and polling backs off to
5 minutes above 70% of the monthly budget.

## How CoinGecko is used

| Need | Endpoint | Plan |
|---|---|---|
| What the wallet holds | `GET /onchain/wallets/{address}/balances?networks=solana` | Analyst |
| Price | `GET /onchain/simple/networks/solana/token_price/{mints}` | all |
| Token safety | `GET /onchain/networks/solana/tokens/{mint}/info` | all/paid |
| Main pools | `GET /onchain/networks/solana/tokens/{mint}/pools` | all |
| Liquidity pulled | `GET /onchain/networks/solana/pools/{pool}/liquidity_events` | Analyst |
| Who is selling | `GET /onchain/networks/solana/pools/{pool}/trades` | Analyst |
| Big holders | `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Analyst |

Base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`.
The liquidity-events endpoint is new (Oct 2026). See `docs/DECISIONS.md`
for what was verified and when.

## How Solana / Jupiter / Mobile are used

- **Jupiter Swap API V2** (`https://api.jup.ag/swap/v2`): `GET /order` for
  quotes (quote-only without `taker`, ready-to-sign transaction with
  `taker`), `POST /execute` to send a signed swap. V6
  (`quote-api.jup.ag/v6`) is superseded — the client codes against V2.
- **Solana wallet adapter + Mobile Wallet Adapter**: the user connects and
  signs in their own wallet. The API builds the swap transaction; it never
  signs. No Seeker APK for this submission (Consumer Apps track).

## Safety

- No custody: Exit Alarm never holds funds, never asks for a seed phrase,
  never signs for the user, never auto-sells.
- Plain-language alerts with evidence: what happened, how big, when, with
  Solscan transaction links.
- Never says "this is a rug" or "sell now". Says "Liquidity was pulled"
  and "You can sell to USDC", with numbers. Not financial advice.
- Demo uses only team wallets and the team's own test token; the test pool
  is removed after recording.
- Never log wallet balances together with chat ids; never log tokens/keys.

## Limits

- Polling interval 60–120 s per token (up to 5 min above 70% budget). An
  alert lands after CoinGecko indexes the event plus up to one poll cycle,
  so A1 arrives after a pull, not before it.
- 25-token cap across all users in v1.
- CoinGecko indexing delay for brand-new pools (the backtest is the
  fallback demo).
- Thresholds are heuristics, not guarantees.
- A2's sold fraction is estimated from fetched trade + holder-balance data
  (see `docs/DECISIONS.md`).

## Status — live

Live at https://exitalarm.govmind.xyz since 2026-12-11 (Docker Compose on
a VPS behind a shared Caddy proxy; `docs/DEPLOY-VPS.md`). Telegram bot
@ExitAlarmGovMindBot is linked and alerting; the EATEST live-pull
rehearsal is done and documented in `docs/DEMO.md`.

Built in this repo (tests passing — see below):
- Rules engine A1–A4 with fixtures (`packages/core`), CoinGecko client
  with cache + budget meter (`packages/cg`), Postgres schema
  (`packages/db`), Hono API (`apps/api`), watcher + Telegram polling
  worker (`apps/worker`), React web app with all §8 screens
  (`apps/web`).
- Alarm-changing actions (mute, pause, unlink, re-link) require a wallet
  signature — one-time nonce, 5-minute expiry — or the linked Telegram
  chat. Nobody can silence someone else's alarms with a bare request.

- **Track: Consumer Apps** (locked in 2026-12-11 by Francis). No APK and no
  dApp Store submission for this entry — the Seeker track rejects wrapped
  web apps, and Consumer Apps accepts web apps and bots. The webshell
  instructions in `mobile/README.md` are kept for a possible later
  native/Seeker step, not for this submission.

## Run locally

```bash
cp .env.example .env   # fill in COINGECKO_API_KEY, TELEGRAM_BOT_TOKEN, DATABASE_URL
npm install
npm test               # Vitest: core rules, CoinGecko parsers, API auth
npm run build          # all packages + apps
```

Local dev needs a Postgres instance (e.g.
`docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:16`) with
`DATABASE_URL` pointed at it — SQLite is not used (it would not survive
restarts or share between services).

```bash
npm run dev:api        # Hono API on :3000
npm run dev:worker     # watcher + Telegram polling
npm run dev:web        # Vite dev server on :5173 (proxies /api to :3000)
```

## Deploy (VPS, Docker Compose)

Full steps in `docs/DEPLOY-VPS.md`. Short version:

1. Push the repo to GitHub (done — `cryptolover10k/exit-alarm`).
2. On the VPS: clone to `/opt/exit-alarm`, create `.env` with the secrets.
3. Point `exitalarm.govmind.xyz` at the VPS IP (govmind.xyz DNS is
   Vercel-managed).
4. `docker compose up -d --build`, then append the block from
   `deploy/Caddyfile.snippet` to the shared Caddyfile
   (`/opt/janus/deploy/Caddyfile`, backup first) and graceful reload:
   `docker exec deploy-proxy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`.
5. Check `https://exitalarm.govmind.xyz/api/health`.

`render.yaml` is kept in the repo but unused — Francis switched the deploy
from Render to the VPS on 2026-12-11 (see `docs/DECISIONS.md`).

## Seeker APK — not part of this submission

Dropped 2026-12-11 (Francis locked in Consumer Apps). The Seeker track
rejects wrapped web apps, so no APK is built and nothing is submitted to
the dApp Store for this entry. The webshell instructions in
`mobile/README.md` are kept for a possible later step only.
