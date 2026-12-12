# Demo video script — Exit Alarm (≤ 3 min)

Status: **draft, ready to record once the API is live.**
Record only real footage of the live app and the real Telegram bot.
No staged transactions, no invented numbers, no AI-generated art.
Every number below is from `docs/DEMO.md` (fetched live from CoinGecko
Pro on 2026-12-11 ~15:15 WAT) or from the spec §2 demo story.

## Before recording

- [ ] API + worker running on the VPS (needs the 3 secrets in the server
      `.env` + `exitalarm.govmind.xyz` DNS pointing at the VPS).
- [ ] Replay tab shows both backtests below (CLAVTOSHI, qrBTC).
- [ ] Telegram bot `@ExitAlarmGovMindBot` linked to a wallet in the app.
- [ ] A wallet connected with at least one real holding to show
      "Shown value vs Exit value now" (or the team's own TEST token —
      never anyone else's token, never a marketed token).
- [ ] Screen record 1920x1080, phone Telegram footage alongside the
      browser where the alert lands.

## Script (180 s max)

### 0:00–0:12 — Hook (voiceover over the holdings screen)
> "Wallets show what your tokens were worth at the last price.
> Exit Alarm shows what you can actually exit with — and messages
> you the moment that changes."

Show: holdings list with Shown value vs Exit value now.

### 0:12–0:40 — Connect + turn on alarms (live app, real clicks)
- Connect wallet (Solana wallet adapter, user signs in their own wallet).
- Tap "Turn on alarms" → link Telegram in one tap
  (`/start` deep link to `@ExitAlarmGovMindBot`).
- Voiceover: "It watches only tokens you already hold. No custody —
  Exit Alarm never holds your money and never auto-sells."

### 0:40–1:25 — Backtest 1: CLAVTOSHI (Replay tab, the main demo)
Replay the real event through rule A1 (remove-liquidity ≥ 30% of pool
reserve within 60 min):
- Pool `2ag3PFrNdBY7VNKKXxpyDx9oohW5W9Wc2DKvzFnrhQgs` (PumpSwap).
- **2026-12-11 09:29:49 UTC:** $1,334.07 removed, then $959.11
  thirteen seconds later — **$2,293 total vs $1,343 left in the pool**.
- Price fell **−99.5% within 60 min** ($0.000262 → $0.00000121 low;
  the 09:30 candle was already $0.00000128).
- Voiceover: "The alarm fires on the removal, before the price falls.
  That's the whole point — the exit window is minutes, not hours."
- On screen: the two removal txs
  `3FS1te69…KTaDuec` and `G1GsFwHE…WbwtDkPw` (Solscan links in the app).

### 1:25–1:55 — Backtest 2: qrBTC (same remover, same pattern)
- Pool `EUHJMcYfcUMjwp29UzfkdM9eF3NVWgLC1m7yRwif5427`.
- **2026-12-10 23:05 UTC:** one **$10,838.85** pull vs $1,288 left.
- Price fell **−98.5% in the same minute**, −99.6% within the hour.
- Voiceover: "Same remover address both times —
  `Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE`. One event is a
  warning; the same wallet doing it twice is a pattern."
- Tx on screen: `2hxR9rgZ…CKzMcU3JrWf`.

### 1:55–2:30 — The exit: Telegram alert → Sell to USDC (live app)
- Phone shows the Telegram alert with the numbers and a
  **Sell to USDC** button (use the real alert text from the app —
  do not read the spec's example 72% / $4.10 / $14.80 numbers as if
  they happened).
- Tap Sell → fresh Jupiter Swap API V2 quote, price impact and fee
  on screen → wallet signs → Solscan link.
- Voiceover: "One tap, a fresh quote, you sign in your own wallet.
  Exit Alarm builds the swap — it never signs for you."
- If a live signed sell cannot be shown on camera, show the quote
  screen and say so on camera. **Do not fake a transaction.**
- If the alert shown is the EATEST rehearsal pull: say it plainly
  on camera in one line — "We tested this live on our own test
  token: pulled the liquidity ourselves, and the alert landed." Do NOT
  give a time for the alert ("under two minutes" was in an earlier
  draft and is wrong — the first alert took 15 min 46 s because a
  parser bug had to be found and fixed mid-rehearsal; see docs/DEMO.md).
  Do NOT present the test-token pull as a real
  rug — the remover is the team's own wallet and it is checkable
  on-chain. The two backtests above are the real-rug proof; the
  live clip proves the loop fires end to end.

### 2:30–3:00 — Wrap (rules + honest limits, over the app)
- The four alarms in one line each: A1 liquidity pulled, A2 big-holder
  selling, A3 heavy sell pressure, A4 can't-sell / honeypot.
- Limits, said plainly: alerts within ~2 minutes (60–120 s polling),
  25-token cap in v1, CoinGecko indexing delay on brand-new pools —
  which is why the backtest is the demo.
- End card (text only, no generated art): Exit Alarm — Know before
  it's gone. Live site + public repo (links go in the submission
  form, not in the YouTube description).

## YouTube description (draft — no links, per Francis's rule)

```
Exit Alarm watches the Solana tokens you already hold and messages you
on Telegram the moment liquidity is pulled, a big holder dumps, or a
token can't be sold — with a one-tap sell to USDC you sign yourself.

In this demo (all real footage, no simulations):
- A real CLAVTOSHI liquidity pull on 11 Dec 2026: $2,293 removed
  against $1,343 left in the pool, price down 99.5% within the hour.
  The alarm fires on the removal, before the fall.
- The same wallet pulled $10,839 from qrBTC the day before; price
  down 98.5% in the same minute.
- A Telegram alert with the numbers, and a Jupiter V2 sell quote the
  user signs in their own wallet.

Built for the Long Tail hackathon (CoinGecko API x Superteam),
Consumer Apps track. No custody, no auto-selling, not financial
advice. Demo uses only team wallets.
```

Tags: `Exit Alarm, CoinGecko, Solana, Jupiter, Telegram bot, Long Tail,
Superteam, liquidity, rug pull`

## Cut order if behind (spec §12)

Never cut: A1, Telegram alert with numbers, exit value, user-signed
sell. Cut first: A3, token detail screen, mute/pause commands.
