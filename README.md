# Exit Alarm

[![track](https://img.shields.io/badge/Long%20Tail%20Hackathon-Consumer%20Apps-1f7a4d)](#for-the-judges)
[![live](https://img.shields.io/badge/live-exitalarm.govmind.xyz-e0321c)](https://exitalarm.govmind.xyz)
[![tests](https://img.shields.io/badge/tests-70%20passing-1f7a4d)](#run-it-yourself)
[![scenarios](https://img.shields.io/badge/wallet%20scenarios-100%2F100-1f7a4d)](docs/FEEDBACK-100-WALLET-SCENARIOS.md)
[![license](https://img.shields.io/badge/license-MIT-141413)](LICENSE)

**Know before it's gone. Exit Alarm watches the Solana tokens you already hold and messages you on Telegram the
minute liquidity is pulled, a big holder dumps, or a token can't be sold — with a one-tap sell to USDC you sign
yourself.**

Your wallet shows what your tokens were worth at the last price. Long-tail Solana tokens can lose most of their
value in minutes when the creator pulls liquidity or a big holder dumps, and you find out whenever you next open
your wallet. Exit Alarm checks every 90 seconds so you don't have to.

> **What it means for your money.** You hold a long-tail token. The creator pulls the liquidity. Your phone buzzes
> with what happened, how big it was, and the Solscan proof — while some liquidity is still in the pool. One tap
> shows what your whole balance would actually sell for in USDC right now, and you sign the exit in your own
> wallet. Exit Alarm never holds your money and never auto-sells.

**Live now at [exitalarm.govmind.xyz](https://exitalarm.govmind.xyz).** Watch any address read-only, link
Telegram, and open the Replay tab: two real December rugs replayed through the same alarm rules, one tap each.

**I tested it live on mainnet with my own test token: created it, pooled it, held it in my main wallet, then
pulled 100% of the liquidity myself. The alert landed — "100% of the pool was removed in 1 minute. Removed about
$34 from the pool."** Every transaction is documented in [docs/DEMO.md](docs/DEMO.md).

**[Demo video (2:02)](https://youtu.be/bWSXfz0rZiE)** · **[Live app](https://exitalarm.govmind.xyz)** ·
**[Telegram bot](https://t.me/ExitAlarmGovMindBot)** · [Judge box](#for-judges-in-60-seconds) ·
[Check every number](#measured)

### What only Exit Alarm does

- **It watches what you already hold, not what you might buy.** Most token tools are for entry. Exit Alarm is for
  the exit: the tokens sitting in your wallet right now, checked every 90 seconds against CoinGecko liquidity
  events, trades and top holders.
- **Shown value vs Exit value now.** Every holding shows what the wallet claims it's worth next to what a real
  Jupiter sell quote returns for your whole balance. When those two numbers split apart, you see it before you
  try to sell, not during.
- **The alert is evidence, not a vibe.** Amount removed, share of pool, remover address, Solscan transaction
  links, and a Sell to USDC button. It never says "this is a rug" or "sell now" — it says what happened, with
  numbers, and lets you decide.
- **Nobody can silence your alarms.** Mute, pause, unlink and re-link require a wallet signature (one-time nonce,
  5-minute expiry, bound to the exact action) or your linked Telegram chat. A bare request naming your wallet
  gets a 401. [Signed actions](#nobody-can-silence-your-alarms)
- **It states its own limits.** Tokens CoinGecko doesn't index, and pools on DEXes where it doesn't track
  liquidity events, don't get the full alarm — the app says "No pool" instead of pretending. A pull is itself the
  crash, so the liquidity alarm reports it with proof while reserve is left to sell into; it does not claim to
  fire before the price falls. [Honest timing](#honest-timing)

### What the evidence shows

Each finding links to its data. The full build record, including every bug found and fixed, is in
[docs/FINDINGS.md](docs/FINDINGS.md).

1. **The same wallet rugged twice in two days, and both replays fire.** CLAVTOSHI: $2,293 pulled on 2026-12-11,
   price down over 99% within the hour, about $1,343 left in the pool. qrBTC: $10,839 pulled the day before by the
   same remover address, down about 99% in the same minute, about $1,288 left. Both are one tap away in the
   Replay tab, with price before/after from CoinGecko minute candles. [Two real rugs](#two-real-rugs-replayed)
2. **The loop works end to end on mainnet.** My own test token EATEST, a real PumpSwap pool, a real 100% pull
   from my own wallet, and a real Telegram alert with the numbers and proof. The first alert took 15m46s because
   a CoinGecko parser bug had to be found and fixed mid-rehearsal; the corrected alert fired on the next
   90-second poll cycle. [The live test](#the-live-test-on-my-own-token)
3. **100 wallet scenarios, 100 passing.** Liquidity pulls at different sizes, big-holder sells, sell-pressure
   spikes, honeypots (including CoinGecko's `"unknown"` false-positive case), quiet wallets that must stay
   silent, muted/paused tokens, dust and no-price holdings, threshold boundaries. The first run scored 93/100;
   the 7 findings were honesty and robustness bugs in my own alarm wording, all fixed in the rules engine without
   weakening a single scenario. [docs/FEEDBACK-100-WALLET-SCENARIOS.md](docs/FEEDBACK-100-WALLET-SCENARIOS.md)
4. **Quiet wallets stay quiet.** Zero false positives on healthy wallets across the scenario suite, and the
   honeypot false-alarm bug (CoinGecko returns `is_honeypot` as the string `"unknown"`, and
   `Boolean("unknown")` is true) is fixed with regression tests. [docs/FINDINGS.md](docs/FINDINGS.md)
5. **Unsigned requests can't touch your alarms.** Verified live: unsigned mute, pause, unlink and re-link all
   return 401; a properly signed mute succeeds; replaying the same signed request returns 401.
   [Nobody can silence your alarms](#nobody-can-silence-your-alarms)

### Every CoinGecko feature it uses

| CoinGecko feature | What Exit Alarm does with it | Where |
|---|---|---|
| **Wallet balances** (`/onchain/wallets/{address}/balances`) | What you hold and its shown value; the first 25 holdings become watched tokens | `walletBalances` in [`packages/cg/src/client.ts`](packages/cg/src/client.ts) |
| **Liquidity events** (`/pools/{pool}/liquidity_events`, Analyst) | The core alarm: remove-liquidity events with amount, remover and tx hash, polled every 60–120 s | `poolLiquidityEvents`, rule A1 in [`packages/core/src/rules.ts`](packages/core/src/rules.ts) |
| **Pool trades** (`/pools/{pool}/trades`, Analyst) | Sell-pressure alarm and big-holder sale detection | `poolTrades`, rules A2/A3 |
| **Top holders** (`/tokens/{mint}/top_holders`, Analyst) | Who the big holders are, so a dump is attributed, not just noticed | `topHolders`, rule A2 |
| **Token info** (`/tokens/{mint}/info`) | Honeypot flag and mint-authority context for the can't-sell alarm | `tokenInfo`, rule A4 |
| **Token pools** (`/tokens/{mint}/pools`) | Each token's main pool and reserve; the denominator for "share of pool removed" | `tokenPools` |
| **Token price** (`/simple/.../token_price`, batched ≤30 mints) | Shown value, refreshed every 120 s | `tokenPrices` |
| **Minute OHLCV** (`/pools/{pool}/ohlcv/minute`) | Replay price before/after and the same-minute-crash statement | `poolOhlcvMinute`, `/api/backtest/:mint` |

Base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`. Every endpoint's real response shape was
verified against the live API before its parser was trusted — several differ from the documented examples, and
the differences are recorded in [docs/DECISIONS.md](docs/DECISIONS.md) and [docs/FINDINGS.md](docs/FINDINGS.md).

### Every Solana feature it uses

| Solana feature | What Exit Alarm does with it | Where |
|---|---|---|
| **Jupiter Swap API V2** (`api.jup.ag/swap/v2`) | `GET /order` for exit quotes (quote-only without `taker`, ready-to-sign tx with `taker`), `POST /execute` to send your signed swap. V6 is superseded; the client codes against V2 | `apps/api` sell routes |
| **Wallet adapter + Mobile Wallet Adapter** | You connect and sign in your own wallet (Phantom/Solflare). The API builds the swap transaction; it never signs | `apps/web` |
| **Ed25519 message signing** | Mute/pause/unlink/re-link are authorized by a wallet signature over a one-time nonce, verified server-side | `apps/api/src/auth.ts` |
| **SPL tokens + PumpSwap** | The live test: my own mint, a direct PumpSwap pool, a 100% liquidity pull, all on mainnet | [docs/DEMO.md](docs/DEMO.md) |
| **Solana RPC** | Fallback balances, send/confirm | `apps/api`, `apps/worker` |

### Measured

| What | Measured |
|---|---|
| CLAVTOSHI replay (real pull, 2026-12-11) | **$2,293 removed** in about a minute; price $0.00035 → $0.00000124 (**−99.6%**); about **$1,350 left** in the pool |
| qrBTC replay (real pull, 2026-12-10, same remover) | **$10,839 removed** in one event; price $0.000100 → $0.00000120 (**−98.8%**, same minute); about **$1,348 left** |
| Live test on my own token (EATEST, mainnet) | **100% of the pool removed**, about $34; alert text exact; first alert 15m46s (parser bug, fixed mid-rehearsal), corrected alert on the next 90 s poll |
| Wallet scenarios | **100 of 100** passing (first run 93/100; 7 findings fixed in the rules, none weakened) |
| Unit tests | **70 of 70** passing (core rules, CoinGecko parsers, API auth) |
| Watcher poll | Every **90 s** per token (60–120 s band); backs off to 5 min above 70% of the monthly CoinGecko budget |
| CoinGecko budget | Analyst plan, 500k calls/month; `/api/health` exposes the live meter |
| Signed-action checks, live | Unsigned mute/pause/unlink/re-link **401**; signed mute **200**; replayed signature **401**; webhook route removed (**404**) |
| Cost of the live test | About **0.02 SOL** (0.5 SOL in, 0.48 returned; rent and fees) |

### Check it yourself in 90 seconds

1. Open **[exitalarm.govmind.xyz](https://exitalarm.govmind.xyz)** and watch any address read-only — no wallet
   needed. Holdings show Shown value vs Exit value now.
2. Open the **Replay** tab and tap **CLAVTOSHI** or **qrBTC**: the real pull, replayed through the same alarm
   rules, with price before/after and liquidity left. Follow the Solscan link to the removal transaction.
3. Run `npm test` and `npm run scenarios:wallets` in this repo: 70 unit tests and the 100 wallet scenarios,
   deterministic, no keys needed.

### For the judges

| Judged on | Where to see it |
|---|---|
| **Usefulness:** a problem real users have | Long-tail holders find out about a pull when they next open their wallet. Exit Alarm messages them with proof while reserve is left to sell into: [two real rugs](#two-real-rugs-replayed), [the live test](#the-live-test-on-my-own-token), and the [demo video](https://youtu.be/bWSXfz0rZiE) |
| **CoinGecko integration** | Eight onchain endpoints doing real work, Analyst-gated ones included: [every CoinGecko feature it uses](#every-coingecko-feature-it-uses). Real response shapes verified live and documented where they differ from the docs |
| **Solana integration** | Jupiter Swap API V2 exit quotes and user-signed sells, wallet-adapter signing, Ed25519-authorized actions, and a mainnet live test with my own token and pool: [every Solana feature it uses](#every-solana-feature-it-uses) |
| **Execution:** working product, not a mockup | Live at [exitalarm.govmind.xyz](https://exitalarm.govmind.xyz) since 2026-12-11, Telegram bot linked and alerting, 70/70 tests, 100/100 wallet scenarios, [findings documented](docs/FINDINGS.md) |
| **Honesty** | A pull is itself the crash and the README, app and video all say so; the test token is never presented as a real rug; coverage limits are stated in the app, not hidden: [honest timing](#honest-timing), [limits](#limits) |

Track: **Consumer Apps** (Long Tail, CoinGecko × Superteam) — the Seeker track does not accept wrapped web apps,
so no APK is built for this submission. See [Seeker APK](#seeker-apk--not-part-of-this-submission).

## For judges in 60 seconds

- **Live app:** https://exitalarm.govmind.xyz — connect a wallet or watch any address read-only, link Telegram,
  open the **Replay** tab.
- **Demo video (2:02):** https://youtu.be/bWSXfz0rZiE
- **Telegram bot:** https://t.me/ExitAlarmGovMindBot — link it from the app (Settings) to receive the alarms on
  your phone.
- **Demo token:** EATEST (`GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC`), my own test token. On 2026-12-12 I
  created a PumpSwap pool with it, held it in my main wallet, then pulled 100% of the liquidity myself
  ([pull tx](https://solscan.io/tx/2SjXakMvaz8G4bh7Kwsg2ciSJyuWovLBG2aTyjYM7Rywn7QYQQQ8yz2n53W8CKYXqWj6vMaLEHiDHihVrgRouk4N)).
  Full record, every transaction, in `docs/DEMO.md`.
- **Alert:** the real Telegram alert that fired read "100% of the pool was removed in 1 minute. Removed about $34
  from the pool." with a Solscan link and a **Sell to USDC** button. Honest timing: that first alert took 15m46s
  because a CoinGecko parser bug (wrong field names, ISO timestamps) had to be found and fixed mid-rehearsal; the
  corrected alert fired on the next 90-second poll cycle. Expected path now: CoinGecko indexing lag plus up to
  one 90-second poll.
- **Backtest:** the Replay tab replays real past liquidity-pull events through the same rules — two are one tap
  away, no mint pasting needed: CLAVTOSHI (`DRaaXQnaphZQxbJZH5uQ5bv38MXk7eZh8e8LfFBnpump`, $2,293 pulled
  2026-12-11, price down over 99% within the hour) and qrBTC (`8Pxu2hGvvpfrDkCMYor4Psa2iWzQJMLvH3TGXQbupump`,
  $10,839 pulled 2026-12-10, down about 99% in the same minute). Same remover wallet both times. Details in
  `docs/DEMO.md`.

## Two real rugs, replayed

Both backtests were fetched live from CoinGecko and are replayed in the app through the same rules engine that
watches real wallets. Numbers below are what the Replay tab shows; the full record is in `docs/DEMO.md`.

**CLAVTOSHI / SOL** (PumpSwap pool `2ag3PFrNdBY7VNKKXxpyDx9oohW5W9Wc2DKvzFnrhQgs`, created 2026-12-11 02:20 UTC).
At 09:29:49 UTC, $1,334.07 of liquidity was removed, then $959.11 thirteen seconds later — $2,293 total against
about $1,343 left in the pool. The minute candle before the pull closed at $0.00035; after, $0.00000124. The
crash candle is the pull minute itself.

**qrBTC / SOL** (PumpSwap pool `EUHJMcYfcUMjwp29UzfkdM9eF3NVWgLC1m7yRwif5427`, created 2026-12-10 17:52 UTC).
At 23:05 UTC on 2026-12-10, one removal took $10,838.85 against about $1,288 left. Price $0.000100 →
$0.00000120, down about 99% in the same minute.

**Same remover both times:** `Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE`. One event is a warning; the same
wallet doing it twice is a pattern. (Named as the remover — the token creator was not verified, so the app and
docs don't claim it.)

The replay anchors "price before" to the first removal, not the last: CLAVTOSHI's removals span 09:29:49–09:30:02
and the crash candle starts 09:28, so anchoring to the last removal puts the "before" price inside the crash.
That bug was caught by checking the live replay against the recorded candles, and fixed.

## The live test on my own token

A backtest proves the rules fire on history. It doesn't prove the loop — pool, indexing, watcher, Telegram —
works today. So I ran it live, on mainnet, with my own money:

1. Created **EATEST** ("Exit Alarm Test", mint `GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC`) and a direct
   PumpSwap pool with about 0.3 SOL. (A pump.fun coin trades on a bonding curve — there is no liquidity to pull
   until graduation, and after graduation the LP is burned. A direct PumpSwap pool is the honest rehearsal, and
   CoinGecko indexes PumpSwap events, as CLAVTOSHI proves.)
2. Held 80,000,000 EATEST in my main wallet, linked Telegram, confirmed the token was watched: shown $2.76,
   Jupiter exit quote $2.36.
3. Pulled 100% of the liquidity myself
   ([pull tx](https://solscan.io/tx/2SjXakMvaz8G4bh7Kwsg2ciSJyuWovLBG2aTyjYM7Rywn7QYQQQ8yz2n53W8CKYXqWj6vMaLEHiDHihVrgRouk4N)).

Then the rehearsal earned its keep: **no alert for 10 minutes.** CoinGecko had indexed the removal; my parser
was reading `value_usd` and `Number(block_timestamp)` where the real fields are `volume_in_usd` and an ISO
string, so every event arrived with value 0 and timestamp NaN and the rule filtered it out. The same bug class
had already bitten wallet balances, token prices and token-info booleans — each verified live, each fixed with
regression tests using the real response shapes. The first alert then fired with a percentage divided by the
drained reserve ("968660973% of the pool was removed"); the share is now computed against the pre-removal
reserve and capped at 100%. The corrected alert — "100% of the pool was removed in 1 minute. Removed about $34
from the pool." — fired on the next poll cycle.

Total cost about 0.02 SOL. The token was never marketed or sent to anyone else, and the pool is drained. Every
transaction, both bugs, and the honest timing are in `docs/DEMO.md`.

## Honest timing

A liquidity pull is itself the crash — in both backtests the price fell in the same minute as the removal. The A1
alarm tells you it happened, with proof (amount, share of pool, remover, Solscan links), so you can sell
whatever liquidity is left instead of holding a dead token unaware. The early warnings are A2 (developer/top
holder selling) and A3 (sell pressure), which often come before a pull. "Know before it's gone" is the brand
line, not a promise that A1 beats the crash.

An alert lands after CoinGecko indexes the event plus up to one 90-second poll cycle. That is the expected path;
the one measured first-alert time (15m46s) included finding and fixing a parser bug mid-rehearsal, and is
reported as such rather than rounded into a marketing claim.

## Nobody can silence your alarms

The first version let anyone mute, pause or unlink anyone's alarms with one unauthenticated request naming a
wallet — and re-link a victim's wallet to an attacker's Telegram. A judge review caught it; the fix is live and
verified:

- Mute, pause, unlink and re-link require a **wallet signature**: the server issues a one-time nonce (5-minute
  expiry) and the exact message to sign, bound to the action and its fields (mint, hours). The nonce is consumed
  atomically, exactly once, before signature verification — even a failed verify burns it, so replay is
  impossible.
- Read-only watchers manage alarms from the **linked Telegram chat** instead: `/pause 24h`, `/mute SYMBOL`,
  `/stop`.
- The unused Telegram webhook route was **removed** (the worker polls); an unauthenticated handler was a
  liability with no upside.
- First link may be unsigned (watch-address onboarding); the residual race — an attacker linking a never-linked
  wallet first receives that public wallet's alerts until the owner re-links with a signature — is stated plainly
  in `docs/DECISIONS.md`, not hidden.

Verified live: unsigned mute/pause/unlink/re-link → 401, signed mute → 200, replayed signature → 401, webhook →
404. A signed mute from a wallet with no server row initially crashed on a foreign key; that is fixed too, and
recorded in `docs/FINDINGS.md` with the other ~30 findings from the build.

## How it runs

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

Live at https://exitalarm.govmind.xyz since 2026-12-11 (Docker Compose on a VPS behind a shared Caddy proxy;
`docs/DEPLOY-VPS.md`). Telegram bot @ExitAlarmGovMindBot is linked and alerting.

### The four alarms

| Code | Name | Fires when (v1) | Level |
|---|---|---|---|
| A1 | Liquidity pulled | Remove-liquidity events total ≥ 30% of pool reserve within 60 min, or reserve drops ≥ 40% vs 60 min ago (snapshots must be fresh: "before" ≤ 2 h old, "now" ≤ 30 min old; with no usable snapshot, ≥ $100 removed fires with no share claimed) | red |
| A2 | Big holder selling | A top-10 holder sells ≥ 25% of its balance within 60 min (developer: ≥ 10%); the most severe qualifying sale is reported | red if dev or ≥ 5% of supply, else amber |
| A3 | Heavy sell pressure | Last 15 min: sell volume ≥ 3× buy volume, ≥ $100 of sells, and price −20% or worse | amber (red if −40%) |
| A4 | Can't sell / can be diluted | `is_honeypot = true` → red. Mint authority active → context only, not an alarm | red / info |

One alert per token per code per 30 min; amber → red escalates immediately. Thresholds live in one config
object: `packages/core/src/config.ts`. Every alert carries the token, what happened with numbers, when, 1–3
Solscan links, and shown vs exit value.

### Call budget

Analyst access is about 500 calls/min and 500k calls/month. The watcher polls liquidity events every 60–120 s
per token, trades every 120 s, prices batched (up to 30 mints/call) every 120 s, and token info/pools/top
holders every 30 min. At most **25 distinct tokens** are watched across all users; tokens are deduped across
users. `/api/health` exposes a budget meter, and polling backs off to 5 minutes above 70% of the monthly budget.
Deterministic failures (a token CoinGecko doesn't index, a DEX whose events aren't tracked) are cached for
30 minutes instead of re-asked every cycle — re-asking would have burned roughly half the monthly budget on
errors.

## Safety

- No custody: Exit Alarm never holds funds, never asks for a seed phrase, never signs for the user, never
  auto-sells. Sell guards: amount chips 25/50/100%, slippage default 3% (max 15%), price impact over 15% needs
  an explicit "I understand", quotes older than 20 s are re-quoted before signing, and a failed simulation shows
  the error with no sign button.
- Plain-language alerts with evidence: what happened, how big, when, with Solscan transaction links.
- Never says "this is a rug" or "sell now". Says "Liquidity was pulled" and "You can sell to USDC", with numbers.
  Not financial advice.
- Demo uses only my own wallets and my own test token; the test pool is drained after recording. The token was
  never marketed or sent to anyone else.
- Never log wallet balances together with chat ids; never log tokens/keys. Secrets live in `.env` (gitignored)
  and the Secure Vault; `.env.example` carries placeholders only.

## Limits

- Polling interval 60–120 s per token (up to 5 min above 70% budget). An alert lands after CoinGecko indexes the
  event plus up to one poll cycle, so A1 arrives after a pull, not before it.
- 25-token cap across all users in v1.
- Coverage: tokens CoinGecko doesn't index in its onchain data return 404 and can't be watched; liquidity events
  are not tracked for every DEX (Raydium pools return 400), so A1 can't fire there — A2/A3 still run on trades.
  The app labels these "No pool" rather than implying coverage it doesn't have.
- Minute OHLCV is capped at the 100 most recent trade-minutes and ignores `before_timestamp`, so an old event can
  fall out of the candle window; the Replay tab then says price history is no longer available instead of
  inventing numbers.
- Thresholds are heuristics, not guarantees.
- A2's sold fraction is estimated from fetched trade + holder-balance data (see `docs/DECISIONS.md`).

## Run it yourself

```bash
cp .env.example .env   # fill in COINGECKO_API_KEY, TELEGRAM_BOT_TOKEN, DATABASE_URL
npm install
npm test               # Vitest: core rules, CoinGecko parsers, API auth (70 tests)
npm run scenarios:wallets   # 100 wallet scenarios against the real rules
npm run build          # all packages + apps
```

Local dev needs a Postgres instance (e.g. `docker run -e POSTGRES_PASSWORD=<redacted> -p 5432:5432 postgres:16`)
with `DATABASE_URL` pointed at it — SQLite is not used (it would not survive restarts or share between
services).

```bash
npm run dev:api        # Hono API on :3000
npm run dev:worker     # watcher + Telegram polling
npm run dev:web        # Vite dev server on :5173 (proxies /api to :3000)
```

## Deploy (VPS, Docker Compose)

Full steps in `docs/DEPLOY-VPS.md`. Short version:

1. Push the repo to GitHub (done — `cryptolover10k/exit-alarm`).
2. On the VPS: clone to `/opt/exit-alarm`, create `.env` with the secrets.
3. Point `exitalarm.govmind.xyz` at the VPS IP (govmind.xyz DNS is Vercel-managed).
4. `docker compose up -d --build`, then append the block from `deploy/Caddyfile.snippet` to the shared Caddyfile
   (backup first) and graceful reload.
5. Check `https://exitalarm.govmind.xyz/api/health`.

`render.yaml` is kept in the repo but unused — I switched the deploy from Render to the VPS on 2026-12-11 (see
`docs/DECISIONS.md`).

## Repository

```
packages/core      rules engine A1–A4, config, Telegram formatter (pure, tested)
packages/cg        CoinGecko client: cache, budget meter, verified parsers
packages/db        Postgres schema and queries
packages/telegram  Bot API client, command parsing
apps/api           Hono API: holdings, signed actions, sell quotes, backtest replay
apps/worker        watcher (60–120 s/token) + Telegram long-polling
apps/web           React + Vite app: Welcome, Holdings, Alarms, Replay, Sell, Settings
scripts/           wallet-scenarios.ts (100 scenarios), find-backtests.ts, generate-icons.py
docs/              DEMO.md (live-test record), FINDINGS.md (~30 findings),
                   DECISIONS.md, DEPLOY-VPS.md, VIDEO-SCRIPT.md,
                   FEEDBACK-100-WALLET-SCENARIOS.md
mobile/            Seeker webshell instructions — not part of this submission
```

## Seeker APK — not part of this submission

Dropped 2026-12-11 (I locked in Consumer Apps). The Seeker track rejects wrapped web apps, so no APK is built
and nothing is submitted to the dApp Store for this entry. The webshell instructions in `mobile/README.md` are
kept for a possible later step only.

## License

MIT — see [LICENSE](LICENSE). Built solo by Christian John (GovMind) for the Long Tail hackathon, Consumer Apps
track.
