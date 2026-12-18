# Demo — REHEARSED 2026-12-12 (live, mainnet, team's own wallets)

Status: **rehearsed and recorded below**. The EATEST test token was created,
pooled, pulled and wound up on 2026-12-11/12 with Francis's go-ahead
(approved 2026-12-11 ~20:41 WAT; demo-wallet delegation approved ~23:32 WAT;
0.5 SOL funded 2026-12-12 ~00:10 WAT). Every transaction is listed below
with its Solscan link. The rehearsal found and fixed two real bugs in the
live watcher (see "What the rehearsal caught").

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

## Transactions — EATEST rehearsal (2026-12-12, all times WAT = UTC+1)

Token: **Exit Alarm Test (EATEST)**, mint
`GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC`, 1,000,000,000 supply,
6 decimals, no freeze authority. Metadata: "Exit Alarm by GovMind — Know
before it's gone. Test token for the hackathon demo. Liquidity will be
removed after the demo.", image
`https://exitalarm.govmind.xyz/icons/icon-512.png`,
`https://raw.githubusercontent.com/cryptolover10k/exit-alarm/main/metadata/eatest.json`.

Wallets: demo (Muse-operated) `4Mg4taWjvcQAmbWw7YVZPiyYehVMPXjFpsycNeRQGDBB`
— the creator, remover and funder of the rehearsal; holder (Francis's main
wallet) `3vu98ym4AjsDwJRjTe6Bz4Shwecv3ViBp8ayAhCJQge1`. The demo wallet is
NOT Francis's wallet; its key lives only on Muse's machine.

| # | What | Tx / link | Notes |
|---|------|-----------|-------|
| 1 | Fund demo wallet: 0.5 SOL from Francis | (funded 2026-12-12 ~00:10 WAT, verified on-chain, slot 480381750) | Only SOL ever put in the demo wallet. |
| 2 | Create mint account | `2Fn6iarEWsKoumoYoBzkWtcCqiwyfjyaDvxX3Hr9uhd4M1Nh2MQUPGNdqqQy7ycoYMCLVDo2dZNbLnrAvemZCjAc` ([Solscan](https://solscan.io/tx/2Fn6iarEWsKoumoYoBzkWtcCqiwyfjyaDvxX3Hr9uhd4M1Nh2MQUPGNdqqQy7ycoYMCLVDo2dZNbLnrAvemZCjAc)) | Mint `GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC`, 6 decimals, no freeze authority. |
| 3 | Create metadata (Metaplex, PDA `HoP3zw4FfazartiGVwU5tT7N2kiTU1RqAWNY6QcHpoVQ`) | `5Tk68AtA3iZ3KQHebrZpKQxxfyCR9aTvXrxpGzzANYyihLBxJNGbz4rSpDbKwqTANu4pdeTYWL4qz4bzigky4Xb4` ([Solscan](https://solscan.io/tx/5Tk68AtA3iZ3KQHebrZpKQxxfyCR9aTvXrxpGzzANYyihLBxJNGbz4rSpDbKwqTANu4pdeTYWL4qz4bzigky4Xb4)) | Name "Exit Alarm Test", symbol EATEST, project metadata URI (see above). |
| 4 | Mint 1,000,000,000 EATEST to demo wallet | `4QFjbSJk8rmD8w55zU9n1JchKccp77fGQ3CTzAn8yMCWh31aAkuWTGMnx1WFv2oEPLmcGVZ98r4NQKcHS3RPAxxF` ([Solscan](https://solscan.io/tx/4QFjbSJk8rmD8w55zU9n1JchKccp77fGQ3CTzAn8yMCWh31aAkuWTGMnx1WFv2oEPLmcGVZ98r4NQKcHS3RPAxxF)) | Full supply to the demo wallet's ATA `Hb9ZiBPfurSMofFpzA6JigM8CesKdiBK5XyW2hj76zMb`. |
| 5 | Create PumpSwap pool: 500M EATEST + 0.3 SOL | `5yvvBj1jM1uGRuSWYn3kvjNAUydTow69R9FsCdWHoBoaweDLtNFPAaWhsbwfjG94ZhufttaQ5TLjK8QXHD3cBZoP` ([Solscan](https://solscan.io/tx/5yvvBj1jM1uGRuSWYn3kvjNAUydTow69R9FsCdWHoBoaweDLtNFPAaWhsbwfjG94ZhufttaQ5TLjK8QXHD3cBZoP)) | Pool `2bwrw2MbJ2GwT6wHrQVNKDHYUGoCLYeFXN1eWKCy8VVc`; reserves verified 499,510,303.92 EATEST + 0.300295 wSOL; 387.29833452 LP tokens to the demo wallet. Official `@pump-fun/pump-swap-sdk`, no creator-fee options. |
| 6 | Transfer 80,000,000 EATEST to Francis's main wallet | `31jL16xnYwCh2H9sP1ruiMPeAfWQdTp83ZdbLL1BfMZQnKcAtRbhSnHXEA8TRz8HCHH6drPCiLBynvq96rP6LMwv` ([Solscan](https://solscan.io/tx/31jL16xnYwCh2H9sP1ruiMPeAfWQdTp83ZdbLL1BfMZQnKcAtRbhSnHXEA8TRz8HCHH6drPCiLBynvq96rP6LMwv)) | Holder got the tokens by **transfer, not a buy** (spec §9 said buy through the pool; transfer is the honest equivalent since Muse held the demo wallet). Holdings then showed EATEST $2.76, Jupiter exit quote $2.36. |
| 7 | CoinGecko indexes the pool | (verified ~00:38 WAT) | `tokenPools` returns "EATEST / SOL", created 2026-12-11T23:22:45Z; EATEST shown with the project description and icon. |
| 8 | **Pull 100% of the liquidity** (demo wallet withdraws all 387.29833452 LP) | `2SjXakMvaz8G4bh7Kwsg2ciSJyuWovLBG2aTyjYM7Rywn7QYQQQ8yz2n53W8CKYXqWj6vMaLEHiDHihVrgRouk4N` ([Solscan](https://solscan.io/tx/2SjXakMvaz8G4bh7Kwsg2ciSJyuWovLBG2aTyjYM7Rywn7QYQQQ8yz2n53W8CKYXqWj6vMaLEHiDHihVrgRouk4N)) | Confirmed 2026-12-11T23:49:37Z (00:49:37 WAT). Removed 499,510,303.79 EATEST + 0.30029485 SOL, $34.45. Pool left with 0.129 EATEST dust. Remover = the demo wallet (team's own). |
| 9 | Telegram alert (first, wrong %) | (alert row created 2026-12-12T00:05:23Z / 01:05:23 WAT) | A1 red "Liquidity pulled", $34 removed, correct tx link — but the fact line read "968660973% of the pool was removed" (share-denominator bug, see below). 15 min 46 s after the pull; the first ~14 min were lost to the parser bug. |
| 10 | Telegram alert (corrected, re-fired) | (alert row created 2026-12-12T00:12:00Z / 01:12:00 WAT) | A1 red "Liquidity pulled": **"100% of the pool was removed in 1 minute. Removed about $34 from the pool."** The bad row was deleted and the fixed watcher re-fired it inside the 60-min window. |
| 11 | Return 0.48 SOL to Francis's main wallet | `jQwjoRqQALUjnKP9adFzajVT3HKSvwBzViN7vr7oW8dhQ1YDdXbDjAXhaLc7Qs5cJchTMkvKLBntDNLDrUGxqWC` ([Solscan](https://solscan.io/tx/jQwjoRqQALUjnKP9adFzajVT3HKSvwBzViN7vr7oW8dhQ1YDdXbDjAXhaLc7Qs5cJchTMkvKLBntDNLDrUGxqWC)) | Finalized 00:12:26Z. Demo wallet left with 0.0024 SOL dust; main wallet 0.4912 SOL after. **Rehearsal cost: 0.5 SOL in, 0.48 back ≈ 0.02 SOL in rent + fees.** |

**What the rehearsal caught (both fixed live the same night):**
1. **Event/trade parser bug** (`packages/cg/src/client.ts`): CoinGecko
   onchain events carry `volume_in_usd` (not `value_usd`) and
   `block_timestamp` as an ISO string (not unix seconds). The old parser
   read `value_usd` → $0 and `Number(ISO)` → NaN, so every event fell
   outside every time window and rules A1–A3 could never fire. The EATEST
   pull was indexed by CoinGecko but produced no alert for 10 minutes.
   Fix: `volume_in_usd` + a `toUnixSeconds` helper (ISO or unix). Same fix
   applied to trades (`volume_in_usd`, `tx_from_address`,
   `price_to_in_usd` on buys / `price_from_in_usd` on sells). Regression
   tests use the real EATEST event and REXHAT trade shapes.
2. **A1 share-denominator bug** (`packages/core/src/rules.ts`): the share
   was `removed / currentReserve`. After a 100% pull the current reserve
   is ~$0.00000356, so the alert said "968660973%". Fix: share of the
   reserve as it stood before the removals, `removed / (current + removed)`,
   capped at 100%. The bad alert row was deleted and the corrected alert
   re-fired (row 10 above).

**Honest limits for the video:** the pull was the team's own test token
(remover = demo wallet, checkable on-chain); the holder got EATEST by
transfer, not a buy; the first alert took 15 min 46 s, not ~2 min, because
a parser bug had to be found and fixed mid-rehearsal — the corrected alert
re-fired at 01:12 WAT. The two backtests below are the real-rug proof; the
live clip proves the loop fires end to end. Never market EATEST or send it
to anyone else; the pool is drained and the leftover SOL is returned.

## Backtest examples

Fetched live from CoinGecko Pro (Analyst) on 2026-12-11 ~15:15 WAT
via `liquidity_events` + minute OHLCV. Both fired rule A1 (remove-liquidity
≥ 30% of pool reserve within 60 min). The pull is the crash — qrBTC fell
98.5% in the same minute candle and CLAVTOSHI's next candle had already
crashed — so A1 does not fire before the price falls. It reports the
removal with proof, while there is still reserve left in the pool to sell
into.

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
