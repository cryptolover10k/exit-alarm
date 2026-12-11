# Demo — NOT DONE

Status: **not recorded yet**. This file will list every demo transaction,
like the Safe Send demo doc. Do not create any token or pool, do not spend
SOL, until Francis gives the explicit go-ahead (spec §14).

## Demo plan (spec §2, §9)

1. Connect wallet on the Seeker → Exit Alarm lists holdings with "Shown
   value" vs "Exit value now".
2. Tap "Turn on alarms" → link Telegram in one tap.
3. On camera, the team's creator wallet removes liquidity from the team's
   test pool.
4. Within ~2 minutes the phone gets a Telegram alert: "Liquidity pulled
   from TEST: 72% of the pool removed in 3 min. Your 1,000,000 TEST could
   sell for about $4.10 now (was $14.80)." with a **Sell to USDC** button.
   (Numbers in that sentence are the spec's example — the real alert will
   carry the real numbers.)
5. Tap → sell screen with a fresh Jupiter quote, price impact and fee →
   the wallet signs → Solscan link.
6. Backtest screen: a real past token whose liquidity was pulled (picked
   from CoinGecko liquidity-event data via `scripts/find-backtests.ts`),
   replayed through the same rules. Fallback demo if CoinGecko is slow to
   index the brand-new test pool.

## Demo token steps (spec §9 — do on day 1, biggest risk)

1. Create a test SPL token from a team wallet ("creator"), mint supply,
   and create a small pool (e.g. ~0.3 SOL of liquidity) on a DEX that
   CoinGecko indexes for Solana. Send some tokens to a second team wallet
   ("holder") by buying through the pool.
2. Check that CoinGecko shows the pool and its liquidity events, and how
   long indexing takes. If it takes hours, keep the pool alive until the
   recording.
3. Rehearse: creator removes liquidity → measure time to Telegram alert.
4. If CoinGecko indexing is too slow or missing: record the backtest as
   the main demo and the live test as a secondary clip.
5. After recording, remove all remaining liquidity. Document every tx
   below. Never market the token or send it to anyone else.

## Transactions

| # | What | Tx / link | Notes |
|---|------|-----------|-------|
| — | — | — | _No demo transactions yet._ |

## Backtest examples

Fetched live from CoinGecko Pro (Analyst) on 2026-12-11 ~15:15 WAT
via `liquidity_events` + minute OHLCV. Both fired rule A1 (remove-liquidity
≥ 30% of pool reserve within 60 min) and both crashed ~99% right after
the removal — the alarm would have fired before the price fell.

| Token | Pool | Alarm fired | Price fall after |
|-------|------|-------------|------------------|
| CLAVTOSHI | `2ag3PFrNdBY7VNKKXxpyDx9oohW5W9Wc2DKvzFnrhQgs` (PumpSwap, created 2026-12-11T02:20:41Z) | 2026-12-11T09:29:49Z — $1,334.07 removed (tx `3FS1te69GiyF6k87DxL4KhkTZwugCWYBv3g4LqrhSBfsoJoJA1JUby2CZV8z9x1ESc6khNLDRvFeRURRAKTaDuec`), + $959.11 13 s later (tx `G1GsFwHEMrdXZ9jc68N4RzkMmZEJVrwMuhwbUargbqM8iDB6u6B6FHaAjiELNqYWa9XGs5n5m35YY3dWbwtDkPw`); $2,293 total vs $1,343 reserve left | −99.5% within 60 min ($0.000262 → $0.00000121 low; 09:30 candle already $0.00000128) |
| qrBTC | `EUHJMcYfcUMjwp29UzfkdM9eF3NVWgLC1m7yRwif5427` (created 2026-12-10T17:52:58Z) | 2026-12-10T23:05:00Z — $10,838.85 removed in one event (tx `2hxR9rgZ7mP6DZsgDRhKpvofhataNaRyMDLHjZpU9pPUs4AFL4Vbi4NYrjhLNJZjeUtfxNbowV5HiCKzMcU3JrWf`); $1,288 reserve left | −98.5% in the same minute candle ($0.000102 → $0.00000157), −99.6% within 60 min |

Notes:
- Both removals were made by the same address
  `Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE` — worth naming in the
  demo as the remover, not the token creator (creator not verified here).
- QWOJAK, UBF and Pumpball also fell −95% to −99.9% in 24 h but showed no
  remove-liquidity event in the last 100 events — their drain was sells,
  not an LP pull, so they do not fit rule A1 and are not used.
- Finder scripts (throwaway, in /tmp): `find_backtests.py`,
  `check_rugs.py`, `warning_minutes.py` — they call CoinGecko via
  `~/workspace/custom-connectors/custom.coingecko/bin/cg.py` (stored key).
