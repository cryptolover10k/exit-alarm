# Findings: everything I found while building Exit Alarm

Exit Alarm watches the Solana tokens in a wallet and sends a Telegram
alarm when something goes wrong: liquidity pulled (A1), a developer or
top holder selling (A2), heavy sell pressure (A3), or a token that
can't be sold (A4). It is live at https://exitalarm.govmind.xyz with
the bot @ExitAlarmGovMindBot, built for the Long Tail hackathon
(CoinGecko API × Superteam) and submitted on Superteam.

This document records every significant thing I found wrong, misleading,
or fragile during the build, how I found it, how I fixed it, and how I
verified the fix. I gathered these findings five ways: verifying
external APIs against the live services before coding, deploying to
production and using the real app with a real wallet, rehearsing a
live liquidity pull with my own test token, an external judge review,
and a deterministic harness of 100 simulated wallet scenarios. Detail
lives in the linked documents — [DECISIONS.md](DECISIONS.md) (verified
facts and choices), [DEMO.md](DEMO.md) (the rehearsal record, every
transaction), and
[FEEDBACK-100-WALLET-SCENARIOS.md](FEEDBACK-100-WALLET-SCENARIOS.md)
(the scenario run and its fixes). This file is the index of what went
wrong and what I did about it.

Two honesty rules run through everything below. The EATEST pull was my
own test token, removed by my own wallet — it proves the alarm loop
fires end to end, and it is not a real rug. The CLAVTOSHI and qrBTC
backtests are the real-rug proof. And A1 reports a pull with proof so
holders can sell what is left; it does not fire before the price falls,
because the pull is the crash.

## Alarm honesty and wording

### A1 does not fire "before the crash" (judge review, 2026-12-12)

My early framing implied the liquidity-pull alarm warns you before the
price falls. My own backtests disprove it: qrBTC fell about 98.5% in
the same minute candle as the pull, and CLAVTOSHI's next candle was
already crashed. The watcher polls every 90 seconds after CoinGecko
indexes the event, so the alert arrives after the fall. The honest
value is that within minutes you know it happened, with proof — amount,
share of pool, remover, Solscan links — so you can sell whatever
liquidity remains (qrBTC still had about $1,288 after an 89% pull)
instead of holding a dead token unaware. The early warnings are A2 and
A3. I corrected the README, video script, voiceover, and description,
re-rendered the demo video before upload, and kept "Know before it's
gone" as a brand line only. An early backtest write-up in DEMO.md
carried the old "before the price fell" phrasing until I corrected it
on 2026-12-18 to the framing above.

### A1 share divided by the drained reserve (EATEST rehearsal, 2026-12-12)

The first live alert read "968660973% of the pool was removed". The
share was `removed / currentReserve`, which is fine for a partial pull
and absurd for a total one: after my 100% pull the reserve was about
$0.00000356. I changed it to the share of the reserve as it stood
before the removals, `removed / (current + removed)`, capped at 100%.
I deleted the bad alert row, and the fixed watcher re-fired the
corrected alert ("100% of the pool was removed in 1 minute. Removed
about $34 from the pool.") inside the 60-minute window. I added
pre-removal reserve fixtures and an EATEST regression test (removed
$34.45, reserve $0.00000356 → "100%"), and scenario B05 later confirmed
the fix holds under simulated conditions.

### Seven scenario findings in the alarm rules (2026-12-18)

I ran 100 simulated wallet scenarios against the real alarm logic
(`npm run scenarios:wallets`, deterministic, mocked data, no real
wallets or funds). 93 passed; the 7 failures were all cases where the
alarm was right but the words or guards were not. I fixed all seven in
the rules rather than changing any scenario expectation, and the
harness now passes 100/100 with 70 unit tests green (9 of them new).
Full detail in
[FEEDBACK-100-WALLET-SCENARIOS.md](FEEDBACK-100-WALLET-SCENARIOS.md).

1. **B18 — A1 claimed a share it could not know.** With no reserve
   snapshot, the share computed as removed/(0+removed) and the fact
   line claimed "100% of the pool was removed" — an invented number.
   Now, when no snapshot is usable (none, or older than 2 hours), A1
   fires on removed value alone (at least $100) and states no
   percentage: "The pool size is unknown right now, so the share
   removed can't be stated."
2. **B19 — A1 reserve comparison had no freshness limit.** Snapshots
   3 days apart fired an alarm claiming liquidity "fell 50% in the
   last 60 minutes". A watcher restart or data gap could have produced
   this in production. Trigger 2 now requires fresh snapshots (before
   ≤ 2 hours old, now ≤ 30 minutes) and the fact line states the
   actual span between them.
3. **C13 — A2 reported the first qualifying sale, not the worst.** An
   amber top-holder sale listed before a developer selling 90% of
   their balance reported amber. List ordering decided severity,
   backwards for the strongest signal A2 has. `ruleA2` now evaluates
   every qualifying sale and reports the most severe (red before
   amber, developer first, then largest sold fraction).
4. **C15 — A2 fact line could exceed 100%.** A sold fraction of 1.5
   from bad upstream data printed "sold 150% of their balance". The
   displayed percentage is now clamped at 100%.
5. **D11 — A3 had no recency check.** A qualifying 15-minute window
   that ended 2 hours ago still fired, while its fact line claims
   "the last 15 minutes". `ruleA3` now rejects windows that ended
   more than 15 minutes ago (1-minute future tolerance for clock
   skew).
6. **D12 — A3 had no volume floor.** $3 of sells against $1 of buys
   at −25% fired an amber alarm; on a dust pool anyone can
   manufacture that signal for a few dollars. A3 now requires at
   least $100 of sell volume in the window.
7. **D13 — A3 fact line could exceed 100%.** A reported price change
   of −150% printed "Price fell 150%". Clamped at 100% for display,
   same class as C15.

What the same run proved healthy: every threshold boundary (30%
removal, 40% reserve drop, developer 10%, holder 25%, 3x sell/buy
ratio, −20%/−40% price lines, window edges) behaved exactly as
configured; all 12 healthy-wallet scenarios stayed silent, so I found
no false positives there; dedupe and mute gating behaved; and a
missing exit quote is never presented as "no buyer".

### Replay numbers had to match the live product (2026-12-12)

Building the Replay screen surfaced three honesty details. The
price-before figure was anchored to the last removal instead of the
first, understating the fall; I anchored it to the first removal
(CLAVTOSHI $0.00035 → $0.00000124, −99.6%, about $1,350 liquidity
left; qrBTC −98.8%, about $1,348 left). The liquidity-left wording now
says "right after the pull" so nobody reads it as what remains today.
And the README and video script rounded the price falls differently
from the live replay, so I rounded them to match — a judge comparing
the video to the product should see the same numbers. I render-checked
the screens in headless Chromium with real API responses.

### The worker must not invent an exit value (design, 2026-12-11)

The Telegram alert carries the user's real balance and shown value,
but a fresh sell quote can only come from Jupiter at alert time
through the app/API. Rather than estimate one, the worker says "open
the app for a fresh sell quote" (`exitState: "unknown"`). Only an
actual no-route result is worded "no buyer at any price right now".
The scenario harness later confirmed a missing quote is never
presented as "no buyer" and negative/NaN quotes are rejected.

## Security

### Anyone could silence anyone's alarms (judge review, 2026-12-12)

`POST /api/mute`, `/api/pause`, and `/api/unlink` took only
`{ wallet }`. One request could pause a victim's alarms for 7 days or
delete their data, and `/api/link` issued codes for any wallet, so
re-linking a victim's wallet to an attacker's chat would silence them.
I replaced this with wallet-signed actions: the server issues a
one-time nonce (5-minute TTL) with the exact message to sign — action,
wallet, detail (mint/hours), nonce, expiry — the wallet signs with
`signMessage`, and the API atomically consumes the nonce exactly once,
checks the detail matches, and verifies the Ed25519 signature (Node
built-in crypto, hand-rolled base58, no new dependencies). Unsigned or
replayed requests get a plain-language 401. Read-only "watch an
address" users cannot sign, so they manage alarms from the linked
Telegram chat (`/pause 24h`, `/mute SYMBOL`, `/stop`), where owning
the chat is the proof. Re-linking an already-linked wallet requires a
signature. I verified live: 9/9 checks (unsigned 401 ×4, webhook 404,
signed mute 200, replay 401), and the auth test suite covers unsigned
and replayed requests. After the 2026-12-18 redeploy I re-checked
unsigned mute/pause/unlink live: 401 each.

### An unauthenticated webhook route with no user (2026-12-12)

The API had a Telegram webhook handler, but the worker polls
`getUpdates` — the webhook was unused attack surface. I removed the
route; it now returns 404, verified in the same live check above.

### Signed mute before first link crashed on a foreign key (2026-12-12)

A signed mute from a wallet with no wallet row yet returned 500 on the
muted table's foreign key. `muteToken` now ensures the wallet row
exists first. Found during the signed-actions live verification, fixed
the same day.

## External API and data handling

The recurring lesson of this build: verify every endpoint's real
response shape against the live API before coding its parser. The
documented example shapes were wrong four separate times, and each
time the failure was silent or misleading rather than loud.

### Holdings 500: two endpoints return objects, not arrays (2026-12-11)

Connecting a wallet showed "Couldn't read your tokens. Request failed:
500" — `(data.data ?? []).map is not a function`. The wallet-balances
and token-price endpoints return a single object under `data`
(`attributes.balances[]`, `attributes.token_prices{}`), not the array
the code assumed from the GeckoTerminal-style shape. I verified both
shapes live with the real key, rewrote the two parsers, and added
regression tests with the recorded real shapes (CoinGecko client
tests, mocked fetch).

### String booleans flagged every token as a honeypot (2026-12-12)

Holdings showed red "Liquidity pulled" chips on ordinary tokens. The
token-info endpoint returns `is_honeypot`, `mint_authority`, and
`freeze_authority` as strings ("true"/"false"/"unknown", "yes"/"no"),
not booleans. The parser did `Boolean(a.is_honeypot)`, and
`Boolean("unknown")` is true — so every token whose status was
"unknown" got a false A4 "Can't sell" alert. I verified live that
EATEST, LOONTIQ, REXHAT, IQ50, and GRASS all return "unknown"; all 37
A4 rows in the database were false positives and I deleted them. The
parser now accepts only `true`, `"true"`, or `"yes"`. Regression tests
cover unknown/false/no versus real trues, and scenario category E
re-confirmed the "unknown" case produces no alarm while `"true"` still
does.

### Event/trade parser read field names that don't exist (EATEST rehearsal, 2026-12-12)

The rehearsal pull produced no alert for 10 minutes. CoinGecko
onchain events carry `volume_in_usd` (not `value_usd`) and
`block_timestamp` as an ISO string (not unix seconds). The parser read
`value_usd` → $0 and `Number("2026-12-11T23:49:36Z")` → NaN, so every
event fell outside every time window and rules A1–A3 could never fire.
The pull was indexed by CoinGecko — I verified by curl — the app just
couldn't see it. Trades had the same class of bug (`volume_in_usd`,
`tx_from_address`, `price_to_in_usd` on buys / `price_from_in_usd` on
sells; the old `price_usd` field doesn't exist, so A3's price
condition could never fire either). I fixed both parsers with a
`toUnixSeconds` helper and regression tests using the real recorded
EATEST event and REXHAT trade shapes. Honest timing for the record:
pull 00:49:37 WAT, first alert 01:05:23 WAT (15 min 46 s, the first
~14 minutes lost to this bug), corrected alert 01:12:00 WAT. The
steady-state latency is the 90-second poll cycle plus CoinGecko's
event-indexing lag. Full record in [DEMO.md](DEMO.md).

### The watcher was blind on 8 of 10 tokens (2026-12-11)

`/status` listed 10 watched tokens, but the worker log showed 8 of the
10 checks failing every cycle, so no alert could have fired. Listing
tokens is not proof the watcher can evaluate them. Two causes, both
verified live: 5 tokens return 404 from the pools, info, and
top-holders endpoints — CoinGecko does not know them in its onchain
index at all, so they are genuinely unwatchable via CoinGecko; and 3
tokens resolve to Raydium pools, where the liquidity-events endpoint
returns 400 "Liquidity events are not tracked for this network or
DEX", so A1 cannot fire there (trades work, so A2/A3 still run; a
PumpSwap control pool returned events fine). The watcher also aborted
the whole token on any one failing endpoint, discarding rules that
had good data, and re-asked the failing endpoints every 90-second
cycle, which would have burned about 46% of the 500k monthly budget
on 404/400 responses. I made `tokenPools` return [] on 404 and
`poolLiquidityEvents` return [] on 400, both cached 30 minutes, and
the worker tolerates trades failures. After redeploy, the first full
watch cycle logged zero token failures. The honest coverage line:
/status lists what the wallet holds; only tokens with a
CoinGecko-indexed pool on a tracked DEX get the full A1 alarm.

### Jupiter V6 was already superseded (verified before coding, 2026-12-11)

The quote API I first reached for, `quote-api.jup.ag/v6`, was
deprecated. I verified against current docs and coded against Swap
API V2 (`api.jup.ag/swap/v2`) from the start, with a comment noting
the deprecation. The API builds swap transactions; it never signs.

### A2 sold fraction is an estimate (design limit)

CoinGecko exposes top-holder balances and pool trades, but not
per-holder balance history. The worker estimates the sold fraction as
`trade value / (holder's remaining balance value + trade value)`. It
is labelled as an estimate in the source; if balance history becomes
available, I should replace it with the exact figure.

## Display and UX edge cases

### Blank page from two React copies (first live deploy, 2026-12-11)

The site returned HTTP 200 with all assets loading, and rendered a
blank dark page. The bundle contained two react-dom copies — 19.3.1
(the app's own) and 16.14.0 (hoisted for wallet-adapter packages).
React 19 removed an internal the old copy relied on, so react-dom 16
threw at module evaluation, before any render. I captured the exact
stack via Chrome DevTools Protocol, pinned react/react-dom to 19.3.1
with overrides, imported the Phantom/Solflare adapters from their own
packages instead of the umbrella package that dragged in the old
chain, and regenerated the lockfile from scratch (incremental install
kept re-installing the hoisted old copy; overrides only took effect
after deleting both `node_modules` and `package-lock.json`). Verified:
single react-dom in the tree, build clean, headless Chromium renders
the Welcome screen with zero exceptions. Lesson I now follow: HTTP 200
proves nothing about the app starting — render-check the built app in
a real browser before calling a deploy done.

### Holdings chips lied twice (2026-12-12)

Beyond the honeypot false positives above, the Holdings chip hardcoded
the label "Liquidity pulled" for any open alert, so A4 alerts displayed
as A1s; and the alerts query returned the last 50 rows with no time
filter, so a chip stayed red forever once any alert had fired. The
chip now shows the alert's real level and title, and "open" means an
alert in the last 24 hours (a live condition re-fires every 30
minutes, so it stays red while live).

### Phone-width rows overlapped and truncated (2026-12-12)

At 390 px the values column spilled over the balance ("No buyer"
overlapping), because it had no shrink/nowrap protection and the
middle column was squeezed to about 21 px by a wide chip. One line
cannot hold a price and a holding amount at phone width, so the row is
now two lines: icon, name, and values on line 1; full holding amount
and status chip on line 2. Verified at 360 px and 390 px in headless
Chromium before and after.

### Missing data must say so plainly (2026-12-12)

Holdings now shows "No price" and "No buyer" instead of blanks or
zeroes, falls back to a short mint when a token has no symbol, and
shows tiny USD values as "<$0.01" rather than "$0.00" — a holding
worth a fraction of a cent is not worth nothing, and the display
should not claim it is.

### Telegram rejected the bot's own replies (2026-12-11)

The link flow appeared dead: I sent /start and the bot stayed silent.
The link had actually succeeded — the database had the wallet and chat
id — but the confirmation reply failed with "can't parse entities:
Character '.' is reserved and must be escaped". Three variants of one
mistake in hand-built MarkdownV2: a raw "." after a code span plus
invalid `\'` escapes; template-literal \` being consumed by
JavaScript so the runtime string had bare backticks (the regression
test caught my first fix still failing); and `\≈`, `\ —`, `\·` —
backslashes before characters that are not reserved. Any real alert
would have failed to send the same way, so this bug would have killed
the core feature at the first alert. I rewrote the formatters, made
the worker answer a bare /start with instructions (it used to stay
silent), and added tests with a validator enforcing Telegram's exact
escaping rule on the produced text. Lesson: never hand-escape
MarkdownV2; build through an escaper or validate in tests, because
template-literal escaping and Telegram's escaping silently disagree.

### Linked but watching nothing (2026-12-11)

After the Telegram fix, `watched_tokens` was still empty: linking
Telegram does not by itself start watching — the user must load
Holdings in the app first, after which /status lists the tokens. An
onboarding gap worth knowing about: a user who links and waits gets
no alarms and no explanation.

## Infrastructure and deployment

### Render could not host this shape; the VPS could (2026-12-11)

I first planned for Render, then moved to the VPS the same day.
Findings that forced it: SQLite on local disk would not survive
Render deploys and cannot be shared between the API and worker, so the
database had to be Postgres either way; Render's free Postgres expires
30 days after creation; background workers have no free instance
($7/month each for API and worker); and the free web service spins
down with 50 s+ wake delays. The VPS already existed, so Exit Alarm
runs there as its own Docker Compose project (Postgres internal-only,
API, worker, web) behind the shared Caddy proxy that owns ports
80/443. `render.yaml` stays in the repo unused. Deploy rules I follow
on that shared server: own project, own volumes and network, never
touch other projects' containers or volumes, never restart the proxy
— one route block appended to the shared Caddyfile with a dated
backup first, then a graceful reload. Procedure in
[DEPLOY-VPS.md](DEPLOY-VPS.md).

### Clean builds broke on arm64 and workspace order (2026-12-11)

The VPS is aarch64; clean Docker builds failed on native dependencies
and on workspace packages building out of order. I fixed the build to
install the native deps for arm64 and build workspaces in dependency
order. Separately, nginx now resolves the API upstream per request, so
recreating the API container does not leave the web container pointing
at a stale address.

### The budget meter resets on restart (known limit)

The CoinGecko budget counter lives in-process: it flips the watcher to
5-minute polling above 70% of the monthly budget, but counts reset
when the process restarts. The provider dashboard figure is
authoritative; the meter is a guardrail, not accounting.

### Track and prize facts I had wrong (2026-12-11)

Two process findings. The Seeker Mobile Apps track rejects wrapped
web apps verbatim, including PWAs packaged with the Solana Mobile
webshell — so the APK/dApp Store work I had planned would have been
ineligible, and I entered Consumer Apps instead (web apps and bots
count there). And the Consumer prize figures I first quoted
($5,000/$3,500/$2,000) were total value including the API plan; the
live page breaks it down as $3,000 + 1-year Lite, $2,000 + Lite,
$1,250 + Lite. I corrected both before they reached any submission
material.

## Open and known items

Stated plainly, in rough order of how much they matter:

- **Unsigned `POST /api/link` still issues a code for any wallet**
  (observed live 2026-12-18). First-time linking stays unsigned so
  watch-address onboarding works, and re-linking an already-linked
  wallet requires a signature — but the residual first-link race is
  real: if an attacker links a never-linked wallet to their own chat
  before the owner does, they receive that (public) wallet's alerts
  until the owner re-links with a signature, which replaces them.
  Tightening link issuance is an open decision.
- **Watcher coverage limits.** Tokens CoinGecko has not indexed (404)
  cannot be watched at all, and Raydium pools get no A1 because
  liquidity events are not tracked for that DEX; A2/A3 still run there
  from trades. Helius is the identified gap-filler and is not wired
  in yet.
- **C12 — combined holder selling does not alarm.** Two holders each
  selling 20% (40% combined) stays under the per-holder threshold by
  construction. Coordinated or split-wallet exits sit under the rule;
  this needs a deliberate decision, not a side effect.
- **D07 — zero-buy crash does not fire A3.** Heavy sells with zero buy
  volume and price −50% fails the ratio guard. A token nobody will buy
  is exactly when the owner most needs to know; today that case relies
  on A1/A4 or the exit-value "no buyer" line to surface.
- **Telegram pause is not unit-testable.** I could test mute through
  the real `isMuted`, but the pause check is inline in the worker
  (`paused_until > now`), so no scenario exercises it. Extracting it
  next to `shouldAlert` in core would make it testable.
- **A2 sold fraction is estimated**, not exact (see above).
- **Budget meter resets on restart** (see above).
- **Not re-verified after the 2026-12-18 redeploy:** no live Telegram
  alert was triggered end to end (that needs a real pull), and the
  signed mute/pause flow was not re-exercised (it needs my wallet
  signature). What I did verify live that day: site and health
  endpoint 200, watcher polling, unsigned mute/pause/unlink 401,
  containers up with clean logs, and both Replay backtests returning
  the correct figures.

## Where the evidence lives

- [DECISIONS.md](DECISIONS.md) — verified API facts, the blank-page,
  holdings-500, MarkdownV2, watcher-blindness, honeypot, rehearsal,
  and judge-review records in full.
- [DEMO.md](DEMO.md) — the EATEST rehearsal: every transaction with
  Solscan links, the two bugs it caught, honest timing, and the
  CLAVTOSHI/qrBTC backtest data.
- [FEEDBACK-100-WALLET-SCENARIOS.md](FEEDBACK-100-WALLET-SCENARIOS.md)
  — the 100-scenario run (93 pass, 7 findings), the fixes, and the
  final 100/100 with 70 tests green.
- [DEPLOY-VPS.md](DEPLOY-VPS.md) — the production deploy procedure
  and shared-server rules.
