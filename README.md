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

## For judges in 60 seconds

- **Demo token:** TEST, the team's own test token (demo not recorded yet —
  see `docs/DEMO.md`).
- **Alert:** the phone gets a Telegram message with the numbers ("72% of
  the pool removed in 3 min. Your 1,000,000 TEST could sell for about
  $4.10 now (was $14.80).") and a **Sell to USDC** button.
- **Backtest:** the Replay tab replays real past liquidity-pull events
  through the same rules. No replay has been fetched yet — run
  `scripts/find-backtests.ts` to find one.

## How it works

```
Your phone (browser or Seeker)
 ├─ Exit Alarm web app → loads exitalarm.govmind.xyz
 │    React + Vite, Solana wallet adapter
 └─ Telegram app  ◄── alerts ──┐
                               │
Render                         │
 ├─ API (Node + Hono)  ◄── web app: holdings, quotes, settings, link Telegram
 ├─ Watcher worker (Node) ── every 60–120 s ──► CoinGecko Pro API
 │        rules engine A1–A4 ──► alerts table ──► Telegram Bot API
 └─ Postgres (shared by API + worker)
Jupiter Swap API V2 ◄── quote + swap tx (built server-side, signed in the wallet)
Solana RPC ◄── fallback balances, send/confirm
```

### The four alarms

| Code | Name | Fires when (v1) | Level |
|---|---|---|---|
| A1 | Liquidity pulled | Remove-liquidity events total ≥ 30% of pool reserve within 60 min, or reserve drops ≥ 40% vs 60 min ago | red |
| A2 | Big holder selling | A top-10 holder sells ≥ 25% of its balance within 60 min (developer: ≥ 10%) | red if dev or ≥ 5% of supply, else amber |
| A3 | Heavy sell pressure | Last 15 min: sell volume ≥ 3× buy volume and price −20% or worse | amber (red if −40%) |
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

- Polling interval 60–120 s per token (up to 5 min above 70% budget), so
  alerts arrive within ~2 minutes, not instantly.
- 25-token cap across all users in v1.
- CoinGecko indexing delay for brand-new pools (the backtest is the
  fallback demo).
- Thresholds are heuristics, not guarantees.
- A2's sold fraction is estimated from fetched trade + holder-balance data
  (see `docs/DECISIONS.md`).

## Status — what is built, what needs the human

Built in this repo (tests passing — see below):
- Rules engine A1–A4 with fixtures (`packages/core`), CoinGecko client
  with cache + budget meter (`packages/cg`), Postgres schema
  (`packages/db`), Hono API (`apps/api`), watcher + Telegram polling
  worker (`apps/worker`), React web app with all §8 screens
  (`apps/web`), `render.yaml` blueprint, backtest finder stub.

Still needs the human (nothing here is provisioned or deployed):
- **CoinGecko Pro API key**, **Telegram bot token** (create the bot with
  @BotFather), **Solana RPC URL**, optional **Jupiter API key** — set in
  `.env` locally and in the Render dashboard for deploy.
- **Deploy**: create the Render services from `render.yaml`, attach the
  Render Postgres database, set env vars in the dashboard.
  **Attach `exitalarm.govmind.xyz` to the web hosting project (Vercel,
  dashboard step)** — govmind.xyz DNS is Vercel-managed; the subdomain
  404s until attached (same as countersign.govmind.xyz). Verify with a
  live HTTP check afterwards.
- **Demo token + pool** and any SOL spending: explicit go-ahead required
  (spec §14).
- **Track: Consumer Apps** (locked in 2026-12-11 by Francis). No APK and no
  dApp Store submission for this entry — the Seeker track rejects wrapped
  web apps, and Consumer Apps accepts web apps and bots. The webshell
  instructions in `mobile/README.md` are kept for a possible later
  native/Seeker step, not for this submission.

## Run locally

```bash
cp .env.example .env   # fill in COINGECKO_API_KEY, TELEGRAM_BOT_TOKEN, DATABASE_URL
npm install
npm test               # Vitest, packages/core
npm run build          # all packages + apps
```

Local dev needs a Postgres instance (e.g.
`docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:16`) with
`DATABASE_URL` pointed at it — SQLite is not used (it would not survive
Render restarts or share between services).

```bash
npm run dev:api        # Hono API on :3000
npm run dev:worker     # watcher + Telegram polling
npm run dev:web        # Vite dev server on :5173 (proxies /api to :3000)
```

## Deploy (Render)

1. Push the repo to GitHub.
2. In the Render dashboard: **New → Blueprint**, point it at the repo.
   `render.yaml` creates `exit-alarm-api` (Web Service),
   `exit-alarm-worker` (Background Worker) and `exit-alarm-db`
   (Postgres, free plan — 1 GB, expires 30 days after creation; upgrade before the
   demo if that matters).
3. Set the env vars in the dashboard: `COINGECKO_API_KEY`,
   `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `SOLANA_RPC_URL`,
   `JUPITER_API_KEY` (optional). `DATABASE_URL` is wired automatically
   from the database; `APP_BASE_URL` is set in the blueprint.
4. Deploy. Check `/api/health` on the API's `*.onrender.com` URL.
5. Deploy the web app separately and attach `exitalarm.govmind.xyz` to
   it (see "Status" above).

## Seeker APK — not part of this submission

Dropped 2026-12-11 (Francis locked in Consumer Apps). The Seeker track
rejects wrapped web apps, so no APK is built and nothing is submitted to
the dApp Store for this entry. The webshell instructions in
`mobile/README.md` are kept for a possible later step only.
