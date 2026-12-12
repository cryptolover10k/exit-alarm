# Decisions

Verified facts and choices made while building Exit Alarm. Every external
API claim below was checked against the provider's current docs before
coding (spec §14.2). Nothing here is from memory.

## 2026-12-11 — Render, not VPS (Francis)

Francis: "DO NOT use a VPS. Use Render instead." That replaces spec §3.1's
"pm2 or systemd on the VPS, behind Caddy or nginx with HTTPS". Render
provides HTTPS and process supervision, so Caddy/nginx/pm2/systemd are
dropped from the architecture and docs. No reason beyond his instruction is
claimed here.

Implemented:
- `render.yaml` blueprint at the repo root: one Render Web Service for
  `apps/api`, one Render Background Worker for `apps/worker`, both from the
  same repo, Node 20. Env vars are set in the Render dashboard, never in
  `render.yaml` values.
- Database: SQLite on local disk will NOT survive Render deploys/restarts
  and cannot be shared between the API and worker services. The deployed
  default is **Render Postgres** (managed, shared by both services via
  `DATABASE_URL`), implemented in `packages/db` with the `pg` driver and
  the same tables (wallets, link_codes, telegram_links, watched_tokens,
  alerts, muted). Local dev needs a local Postgres (see
  `packages/db/src/index.ts`); there is no SQLite fallback in code.
- Free-tier limits to know about: Render Postgres free plan is 1 GB
  storage, **expires 30 days after creation** (then a 14-day grace period
  to move to a paid plan before deletion), no backups — upgrade to a paid
  plan before the demo if the 30-day expiry matters. Background workers
  have no free instance: the cheapest worker is $7/month (0.5 CPU /
  512 MB, formerly Starter), same as the API service, so the deploy as
  written in `render.yaml` costs $7 + $7/month compute, prorated by the
  second. The free Web Service spins
  down with inactivity (the same behaviour seen on GovMind's Render free
  Hobby plan: 50 s+ delay on wake); the watcher runs in the Background
  Worker, not the web service, so polling is not gated on web-service
  wake-ups — but check the worker plan/limits before demo day.
- Nothing is provisioned or deployed in this step. Deployment needs
  Francis's explicit go-ahead (spec §14).

## 2026-12-11 — Canonical domain: exitalarm.govmind.xyz (Francis)

Francis: use `https://exitalarm.govmind.xyz` as the home / canonical site
URL, NOT `https://exitalarm.verdiktlabs.site`. Applied everywhere:
`.env.example` APP_BASE_URL, `apps/web` manifest (`start_url`, `scope`),
webshell manifest URL (`https://exitalarm.govmind.xyz/manifest.webmanifest`),
Telegram sell-link base URL, README live link, docs, and hardcoded links in
the web app. The Render API/worker services stay on their
`*.onrender.com` URLs behind this domain; no custom Render domain mapping
is invented.

Pending dashboard step for Francis: attach `exitalarm.govmind.xyz` to the
web hosting project (Vercel — govmind.xyz DNS is Vercel-managed,
ns1/ns2.vercel-dns.com). Precedent (countersign.govmind.xyz): the subdomain
record existed and 404'd until attached to the Vercel project via the
dashboard. Verify with a live HTTP check after attaching. No DNS change was
attempted here, and nothing was deployed.

## CoinGecko Pro API — verified 2026-12-11

- Base: `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`,
  Solana network id `solana`.
- Confirmed endpoints (code in `packages/cg`):
  - `GET /onchain/wallets/{address}/balances?networks=solana` (Analyst+,
    top 50 holdings)
  - `GET /onchain/simple/networks/solana/token_price/{addresses}` (all,
    batch up to 30)
  - `GET /onchain/networks/solana/tokens/{mint}/info`
  - `GET /onchain/networks/solana/tokens/{mint}/pools`
  - `GET /onchain/networks/solana/pools/{pool}/liquidity_events` (Analyst+)
  - `GET /onchain/networks/solana/pools/{pool}/trades`
  - `GET /onchain/networks/solana/tokens/{mint}/top_holders` (Analyst+)
- Long Tail build window: 1–15 Dec 2026.
- Budget (spec §4.1, confirm on the API dashboard): about 500 calls/min,
  500k calls/month. The budget meter (`packages/cg/src/budget.ts`) counts
  calls in-process and flips the watcher to 5-minute polling above 70% of
  the monthly budget. Counts reset on process restart — the dashboard
  figure is authoritative.

## Jupiter Swap API — V2, not V6 — verified 2026-12-11

- **V6 (`quote-api.jup.ag/v6`) is SUPERSEDED. Use Swap API V2 at
  `https://api.jup.ag/swap/v2`.** The client (`apps/api/src/jupiter.ts`)
  codes against V2, with a comment noting V1/V6 deprecation.
- `GET /swap/v2/order` — quote; add `taker=<wallet>` to also get a
  ready-to-sign transaction, omit `taker` for quote-only.
- `POST /swap/v2/execute` — needs `requestId` + `signedTransaction`.
- `GET /swap/v2/build` — raw instructions.
- Keyless 0.5 rps; `x-api-key` header (`JUPITER_API_KEY`) raises limits.
- Response fields used: `inAmount`, `outAmount`, `priceImpactPct`,
  `routePlan`, `transaction`, `requestId`.
- USDC mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, SOL mint
  `So11111111111111111111111111111111111111112`.
- The API builds swap transactions; it never signs (spec §6).

## Telegram Bot API — verified 2026-12-11

- `https://api.telegram.org/bot<TOKEN>/METHOD`, `sendMessage` with
  `inline_keyboard` URL buttons, `parse_mode` MarkdownV2 (escaped per
  spec §7), `/start <code>` deep link `https://t.me/<bot>?start=<code>`.
- v1 uses long-polling `getUpdates` in the worker (simpler than a webhook,
  no public webhook URL needed yet); the API also implements a webhook
  handler (`POST /api/telegram/webhook`) for later. Webhook is a later
  option, not the v1 path.

## Solana Mobile webshell — verified 2026-12-11

- `npx solana-mobile@latest webshell init --manifest https://exitalarm.govmind.xyz/manifest.webmanifest`,
  then `webshell build` → `app/build/outputs/apk/release/app-release.apk`.
- Needs JDK 17+ and Android SDK. Keystore passwords via
  `SOLANA_MOBILE_KEYSTORE_PASSWORD` / `SOLANA_MOBILE_KEY_PASSWORD` env.
- App id `xyz.govmind.exitalarm`.
- No keystore is created in this step (needs a human backup decision) —
  see `mobile/README.md`.

## Worker alert values — design choice

The worker sends the Telegram alert with the user's **real** balance and
shown value (fetched from CoinGecko wallet balances, cached 120 s). The
exit value is a fresh Jupiter quote that only the app/API can produce at
alert time, so the worker does **not** invent one: the message says "open
the app for a fresh sell quote" (`exitState: "unknown"` in
`packages/core/src/telegram.ts`). Only an actual no-route result is worded
as "no buyer at any price right now". The alert detail screen in the app
fills in the exit value from a live quote.

## A2 sold-fraction estimate — design choice

CoinGecko exposes top-holder balances and pool trades, but not per-holder
balance history. The worker estimates the sold fraction from fetched data
only: `trade value / (holder's remaining balance value + trade value)`,
where the balance value is `balance × last price`. It is an estimate, and
is labelled as such in the worker source. If a holder's balance history
becomes available, replace the estimate with the exact figure.

## Fonts — design choice

Fonts are bundled via `@fontsource` (Space Grotesk / Inter / IBM Plex
Mono) so the app renders identically offline and in the webshell APK,
with system fallbacks. No Google Fonts dependency at runtime.

## Track: Consumer Apps — decided 2026-12-11 (Francis: "Yes")

- Verified live from the Consumer Apps listing: "Does it have to be a mobile app? No. Web apps, extensions, bots, Blinks and widgets all count. Native Android apps go in the Seeker Mobile Apps track instead." And: "If they mainly use it to do something, enter Consumer."
- The Seeker track rejects wrapped web apps verbatim: "Wrapped web apps are not accepted, including PWAs packaged with Bubblewrap or the Solana Mobile webshell."
- Consequence: APK / dApp Store work is dropped from this submission. The webshell instructions in `mobile/README.md` are kept for a possible later step only. The Monday 19:00-22:00 APK/dApp Store block in the spec milestones is freed.
- Consumer prizes (live page, corrected from an earlier $5,000/$3,500/$2,000 quote): 1st $3,000 USDC + 1-year Lite plan, 2nd $2,000 + Lite, 3rd $1,250 + Lite, 4th/5th 1-year Analyst plan only.

## 2026-12-11 — VPS, not Render (Francis changed his mind)

- Francis at ~15:57 WAT: "Yes vps" — supersedes the 13:13 "Use render"
  decision above. Reason: the VPS already exists and Render's Background
  Worker has no free tier ($14/mo Starter for API + worker, card needed).
- VPS: Ubuntu 24.04.5 LTS, Oracle, 2 vCPU / 12 GB RAM / 45 GB disk,
  Docker 29.9.2, no Node/Postgres/nginx, passwordless sudo. SSH from Muse
  via `~/workspace/ssh-via-proxy.sh` (HTTP CONNECT through the VM egress
  proxy; plain ssh is reset; ssh needs explicit `-i ~/.ssh/id_ed25519`).
- Other projects on the VPS (surveyed 2026-12-11, do not harm): shared
  Caddy 2.11.7 proxy `deploy-proxy-1` owns 80/443 (compose project
  "deploy" at /opt/janus/deploy, currently no active sites — Forma and
  Styx were removed 2026-12-08); `ariadne-crawler` exited; /opt holds
  Janus, Ikenga worker, Ariadne, Inquest, backups. Janus and Styx have
  NO containers or processes — only files remain.
- Consequence: `render.yaml` stays in the repo unused. Deploy is
  `Dockerfile` + `docker-compose.yml` + `deploy/nginx.conf` +
  `deploy/Caddyfile.snippet` (see `docs/DEPLOY-VPS.md`): own Compose
  project in /opt/exit-alarm, own volumes/network, Postgres
  internal-only, web container joins the proxy's `deploy_default`
  network as `exit-alarm-web`, one route block appended to the shared
  Caddyfile (backup first) + graceful `caddy reload`, never a proxy
  restart. The three secrets for the server `.env` must be placed on
  the server by Francis — they cannot be read back from secure storage.

## Blank page on first live deploy (2026-12-11, fixed same day)

- Symptom: https://exitalarm.govmind.xyz loaded (HTTP 200, all JS/CSS
  returned 200) but rendered a blank dark page; `#root` stayed empty.
  Reproduced locally in headless Chromium against the built `dist/`.
- Cause: the bundle contained TWO react-dom copies — 19.3.1 (the app's
  own `createRoot` import, nested under `apps/web/node_modules`) and
  16.14.0 (hoisted to the repo root for `@solana/wallet-adapter-react-ui`
  and the Fractal/Keystone adapters pulled in by
  `@solana/wallet-adapter-wallets`). React 19 removed
  `__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED`, so react-dom 16
  threw `TypeError: Cannot read properties of undefined (reading
  'hasOwnProperty')` at module evaluation, before any render. Exact stack
  captured via Chrome DevTools Protocol (index-BbR_vi43.js:485:37196,
  `U3` <- `k3` module init).
- Fix: (1) root `package.json` `overrides` pin `react` and `react-dom`
  to 19.3.1; (2) the app now imports `PhantomWalletAdapter` /
  `SolflareWalletAdapter` from their own packages instead of
  `@solana/wallet-adapter-wallets`, so the Fractal/Keystone chain (and
  its old React copies) is no longer installed at all; (3) lockfile +
  `node_modules` regenerated from scratch (incremental `npm install`
  kept re-installing the hoisted 16.14.0 — overrides only took effect
  after deleting BOTH `node_modules` and `package-lock.json`).
- Verified: single react-dom 19.3.1 in the tree (`npm ls` clean), `npm
  run build` exit 0, Vitest 39/39, headless Chromium renders the Welcome
  screen (`#root` inner length 3363, zero exceptions; only the harmless
  "MWA not registered" desktop warning).
- Lesson: always render-check the built web app in a real browser before
  calling a deploy done — HTTP 200 from the server proves nothing about
  the app starting. Never trust `npm ls` "deduped" copies of React;
  one React copy in the bundle is a hard requirement.

## Holdings 500: CoinGecko response shapes (2026-12-11, fixed same day)

- Symptom: after the blank-page fix, connecting a wallet showed
  "Couldn't read your tokens. Request failed: 500". API log:
  `TypeError: (data.data ?? []).map is not a function` at
  `CoinGeckoClient.walletBalances`.
- Cause: two Onchain endpoints return a single OBJECT under `data`,
  not the array the code assumed (it was written from the
  GeckoTerminal-style shape):
  - `GET /onchain/wallets/{address}/balances` returns
    `{ data: { type: "wallet_balance",
      attributes: { balances: [{ address, symbol, name, decimals,
      balance_raw, balance, price_usd, value_usd, ... }] } } }`.
    `data.data` is an object, so `.map` threw.
  - `GET /onchain/simple/networks/solana/token_price/{mints}` returns
    `{ data: { type: "simple_token_price",
      attributes: { token_prices: { "<mint>": "<price>" } } } }`
    (no 24h change in this endpoint).
  Both shapes verified live 2026-12-11 with the real key (test wallet
  Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE).
- Fix (`packages/cg/src/client.ts`): `walletBalances` reads
  `data.data.attributes.balances[]` and maps `address` -> mint,
  `balance_raw` -> balance (raw units; the holdings handler divides by
  10 ** decimals), `value_usd` -> valueUsd. `tokenPrices` reads the
  `token_prices` map; `change24h` stays undefined.
- The other array-based parsers (pools, liquidity events, trades, top
  holders) are NOT affected — `poolLiquidityEvents` was proven live by
  the backtest fetch. The holdings handler already catches per-holding
  Jupiter failures, so only these two parsers could 500 the request.
- Regression tests: `packages/cg/src/client.test.ts` (3 tests, mocked
  fetch with the real recorded shapes) + `vitest` devDep for the cg
  package; root `npm test` now runs core + cg. Verified: cg 3/3, core
  39/39, `npm run build` exit 0.
- Side note: the worker logged sporadic `telegram poll error: fetch
  failed` 16:41-17:12 UTC, then silent (polling succeeding) for 70+
  min; `getMe` from inside the worker container works. Treated as
  transient; watch it when testing Telegram linking.
- Lesson: verify EVERY external endpoint's real response shape against
  the live API before coding its parser — the docs' example shapes
  were wrong for these two endpoints.

## Telegram replies rejected by MarkdownV2 (2026-12-11, fixed same day)

- Symptom: Francis tapped the bot link in the app and sent /start at
  18:52 WAT; the bot stayed silent. The worker log showed one error at
  17:52:40Z: `Telegram sendMessage failed: Bad Request: can't parse
  entities: Character '.' is reserved and must be escaped`.
- What actually happened: the link SUCCEEDED — telegram_links has his
  wallet 3v...ge1 with chat id 1020632848, created 17:52:40Z. Only the
  confirmation reply failed to send, so the bot looked dead.
- Root cause (three variants of one mistake — hand-built MarkdownV2):
  1. `formatLinkConfirmation` had a RAW "." after the closing backtick
     of the wallet code span, plus two `\'` escapes (apostrophe is not a
     reserved character). Telegram rejects both.
  2. In a template literal, \` is just an escaped backtick — the
     backslash is consumed, so the runtime string had BARE backticks
     around the wallet address. A literal \` for Telegram needs \\\` in
     source. (The test caught this: the first fix still failed.)
  3. `formatAlertMessage` had `\≈`, `\ —` and `\·` — backslash before
     characters that are not reserved, all invalid escapes. Any real
     alert would have failed to send the same way, so this bug would
     have killed the app's core feature at the first alert.
- Fix (`packages/core/src/telegram.ts`): confirmation rewritten with no
  apostrophes and every dot escaped; alert text uses plain ≈, — and ·
  (none are reserved). The worker now also answers a bare /start (it
  used to stay silent — no "start" branch) with instructions, built via
  escapeMarkdownV2. The API webhook handler uses the same formatter,
  so it is fixed too.
- Regression tests: `packages/core/test/telegram.test.ts` (4 tests) with
  a validator that enforces Telegram's exact rule on the produced text
  (backslash only before a reserved char; reserved chars only after a
  backslash). Verified: core 43/43, cg 3/3, `npm run build` exit 0.
- Follow-up found while verifying: watched_tokens is EMPTY — Francis
  linked Telegram but has not loaded Holdings since the fix, so no
  tokens are watched and no alert can fire yet. He needs to open
  Holdings in the app first, then /status in Telegram should list his
  tokens.
- Lesson: never hand-escape MarkdownV2. Build message text through
  escapeMarkdownV2 (or a validator in tests) — template-literal
  escaping and Telegram's escaping are different rules and they
  silently disagree.

## Watcher could not evaluate Francis's tokens (2026-12-11, fixed same day)

- Symptom: /status correctly listed 10 watched tokens, but the worker
  log showed every token check failing each cycle (8 of 10), so no
  alert could ever have fired. The bot listing tokens is NOT proof the
  watcher can evaluate them.
- Two distinct causes, both verified live with the real key:
  1. 5 tokens (HJ1F, 5H3w, 9WZe, DFYd, GXey) return HTTP 404 from
     `GET /onchain/networks/solana/tokens/{mint}/pools` — and 404 from
     token info and top_holders too. CoinGecko does not know these
     tokens in its onchain index at all (only the wallet-balances and
     price endpoints know them). They are genuinely unwatchable via
     CoinGecko; Helius (already connected) is the future gap-filler.
  2. 3 tokens (REXHAT, LOONTIQ, GRASS) resolve to a pool, but
     `GET .../pools/{pool}/liquidity_events` returns HTTP 400:
     "Liquidity events are not tracked for this network or DEX."
     Verified: the REXHAT pool (CyDX...) is a Raydium pool. The
     control (PumpSwap CLAVTOSHI pool, full address) returns events
     fine. So A1 (liquidity pulled) can only fire on DEXes CoinGecko
     tracks events for; Raydium pools are blind for A1. Trades DO work
     for the Raydium pool, so A2/A3 can still run there.
- Bug in the watcher: `watchToken` had no catch on `tokenPools`,
  `poolLiquidityEvents` or `poolTrades`, so one failing endpoint
  aborted the whole token — including the rules that had good data.
  It also re-asked the failing endpoints every 90 s cycle, which
  would have burned ~46% of the 500k monthly budget on 404/400s.
- Fix (`packages/cg/src/client.ts`, `apps/worker/src/index.ts`):
  `tokenPools` returns [] on 404 and `poolLiquidityEvents` returns []
  on 400, both cached 30 min (deterministic per token/pool). The
  worker also catches `poolTrades` failures. Net effect: unknown
  tokens are skipped quietly; Raydium-pool tokens are evaluated on
  A2/A3/A4 from trades; PumpSwap-style tokens keep full A1 coverage.
  The backtest endpoint already handles empty pools cleanly
  ("No pool found for this token"), so the client change is safe
  there. Regression tests: cg 5/5 (new 404/400 + caching tests).
- Honest coverage statement for the demo: /status lists what the
  wallet holds; only tokens with a CoinGecko-indexed pool on a
  tracked DEX get the full A1 liquidity-pull alarm. Say so in the
  video/README rather than implying all 10 are fully covered.

## 2026-12-12 — Holdings display: false "Liquidity pulled" chips + overlapping values
- Symptom (Francis's screenshot, 2026-12-12 ~00:25 WAT): LOONTIQ, REXHAT,
  IQ50 showed red "Liquidity pulled" chips, and the SOL/GRASS rows had
  "No buyer" overlapping the balance. Reproduced at 390 px in headless
  Chromium against the live bundle + real API responses.
- Root cause 1 (the chips): CoinGecko's token-info endpoint returns
  `is_honeypot`, `mint_authority`, `freeze_authority` as STRINGS
  ("true"/"false"/"unknown", "yes"/"no"), not booleans. The parser did
  `Boolean(a.is_honeypot)`, and `Boolean("unknown")` is true — so every
  token whose status was "unknown" got a false A4 "Can't sell" alert.
  Verified live: EATEST, LOONTIQ, REXHAT, IQ50, GRASS all return
  "unknown". All 37 A4 rows in the DB were false positives and were
  deleted. Fix: parse strictly (`=== true || === "true" || === "yes"`).
  Same lesson as the holdings-500 bug: verify EVERY endpoint's real
  response shape against the live API before coding its parser.
- Root cause 2 (the chips, again): the Holdings chip hardcoded the label
  "Liquidity pulled" for ANY open alert, so the A4s displayed as A1s.
  And `listAlerts` returns the last 50 rows with no time filter, so a
  chip stayed red forever once any alert had fired. Fix: chip shows the
  alert's real level + title, and "open" means an alert in the last
  24 h (a live condition re-fires every 30 min, so it stays red while
  live). The "Not watchable: no pool" label was shortened to "No pool".
- Root cause 3 (the overlap): the values column had no `shrink-0` /
  `whitespace-nowrap`, so a right-aligned "No buyer" wider than its
  squeezed box spilled left over the balance. The middle column was
  squeezed to ~21 px by the 164 px chip. First fix: values `shrink-0
  whitespace-nowrap`, balance line `truncate`, shorter chip, and the
  name is hidden when it duplicates the symbol. That stopped the
  overlap, but Francis was right that one line still cannot hold a
  price and a holding amount at phone width (names still truncated).
  Final fix (same night): the row is now two lines — line 1 icon +
  name + shown/exit values, line 2 full holding amount + status chip
  — so the amount is never truncated and the values have their own
  column. Verified at 360 px and 390 px in headless Chromium.
- Regression tests: cg 7/7 (new tokenInfo string-field tests). Layout
  verified at 390 px in headless Chromium before/after (see repro
  notes in the chat, 2026-12-12).

## 2026-12-12 — EATEST rehearsal: two bugs the live pull caught

The rehearsal (pool pulled 00:49:37 WAT, $34.45 out) produced no alert for
10 minutes, then a wrong one. Both bugs were in code that had never seen a
real remove-liquidity event: the Raydium tokens' events endpoint 400s and
the dead tokens have no events, so the worker had never processed one.

- **Bug 1 — event/trade parser read the wrong field names
  (`packages/cg/src/client.ts`).** CoinGecko onchain events carry
  `volume_in_usd` (not `value_usd`) and `block_timestamp` as an ISO string
  (not unix seconds). The parser read `value_usd` → 0 and
  `Number("2026-12-11T23:49:36Z")` → NaN, so every event fell outside every
  time window and rules A1–A3 could never fire. The pull WAS indexed by
  CoinGecko (verified by curl); the app just couldn't see it. Fix:
  `volume_in_usd` + a `toUnixSeconds` helper (ISO or unix). Same fix for
  trades: `volume_in_usd`, trader `tx_from_address`, token price
  `price_to_in_usd` on buys / `price_from_in_usd` on sells (the old
  `price_usd` field doesn't exist, so A3's price condition could never
  fire either). Regression tests use the real recorded EATEST event and
  REXHAT trade shapes. Lesson (again): verify EVERY endpoint's real
  response shape against the live API before coding its parser — the docs'
  example shapes were wrong for wallet-balances, token-price, token-info
  string booleans, and now events/trades.
- **Bug 2 — A1 share divided by the drained reserve
  (`packages/core/src/rules.ts`).** `removedShare = removed / currentReserve`
  is fine for a partial pull but absurd for a total one: the EATEST pool's
  reserve after the pull was $0.00000356, so the first alert read
  "968660973% of the pool was removed". Fix: share of the reserve as it
  stood before the removals, `removed / (current + removed)`, capped at
  100%. The bad alert row was deleted and the fixed watcher re-fired it
  ("100% of the pool was removed in 1 minute. Removed about $34 from the
  pool.") inside the 60-min window. Test fixtures updated to model
  post-removal reserves, plus an EATEST regression test (removed $34.45,
  reserve $0.00000356 → "100%").
- **Honest timing:** pull 00:49:37 WAT → first alert 01:05:23 WAT
  (15 min 46 s, first ~14 min lost to bug 1) → corrected alert 01:12:00 WAT.
  The video script's "under two minutes" line was wrong and is removed
  (see docs/DEMO.md for the full rehearsal record). The loop's steady-state
  latency is the 90 s poll cycle + CoinGecko's event-indexing lag.

## 2026-12-12 — Judge review: honest A1 framing + signed actions

An external judge review (12 Dec 2026) found two real problems; both are
fixed and the reasoning is recorded here.

- **A1 does not fire "before the crash".** The project's own backtests
  prove it: qrBTC fell −98.5% in the same minute candle as the pull;
  CLAVTOSHI's next candle was already crashed. A liquidity pull IS the
  crash, and the watcher polls every 90 s after CoinGecko indexes the
  event, so the A1 alert arrives after the fall. The honest value:
  within minutes you know it happened, with proof (amount, share of
  pool, remover, Solscan links), so you can sell whatever liquidity is
  left (qrBTC still had $1,288 after an 89% pull) instead of holding a
  dead token unaware. The early warnings are A2 (developer/top holder
  selling) and A3 (sell pressure). README, video script, voiceover and
  description corrected; "Know before it's gone" stays as a brand line
  only. The demo video was re-rendered (2:03) before upload.
- **Anyone could silence anyone's alarms.** `POST /api/mute`,
  `/api/pause`, `/api/unlink` took only `{ wallet }` — one request
  could pause a victim's alarms for 7 days or delete their data, and
  `/api/link` issued codes for any wallet (re-linking a victim's
  wallet to your chat silences them). Fix: wallet-signed actions. The
  server issues a one-time nonce (5-min TTL) with the exact message to
  sign — action, wallet, detail (mint/hours), nonce, expiry — stored
  server-side; the wallet signs via `signMessage`; the API atomically
  consumes the nonce (exactly once, only for that wallet + action,
  only before expiry), checks the detail matches, and verifies the
  ed25519 signature (Node built-in crypto, hand-rolled base58, no new
  dependencies). Unsigned or replayed requests get a plain-language
  401. Read-only ("watch an address") users cannot sign, so they manage
  alarms from the linked Telegram chat (`/pause 24h`, `/mute SYMBOL`,
  `/stop`) where owning the chat is the proof. First-time linking
  stays unsigned so watch-address onboarding works; RE-linking an
  already-linked wallet requires a signature. Residual risk, stated
  plainly: if an attacker links a never-linked wallet to their own
  chat before the owner does, they receive that (public) wallet's
  alerts until the owner re-links with a signature, which replaces
  them. The unused Telegram webhook route was removed — the worker
  polls `getUpdates`, and an unauthenticated webhook handler was a
  liability with no user.
