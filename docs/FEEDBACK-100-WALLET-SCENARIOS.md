# Feedback: 100 wallet scenarios

I ran 100 simulated wallet scenarios against Exit Alarm's alarm logic on
2026-12-18 and I am recording the results here as feedback. 93 scenarios
passed and 7 failed. The 7 failures are findings, not regressions: in each
one I wrote down the behaviour a wallet owner should get, and the code did
something else. I did not change any production code in this run.

## How I ran it

- Harness: `scripts/wallet-scenarios.ts`, run with `npm run scenarios:wallets`.
  It exits 1 while any scenario fails, so the findings stay visible.
- Base: commit `971065d` (main at the time of the run).
- Everything is simulated and deterministic: a fixed clock, mocked
  market/pool/holder data, a mock `fetch` for the CoinGecko client, and a
  mock database pool for the mute check. No network, no real wallets, no
  funds, no transactions.
- The scenarios import the real logic — the A1–A4 rules, exit-value math,
  the dedupe rule and Telegram formatting from `packages/core`, the
  CoinGecko parsers from `packages/cg`, and `isMuted` from `packages/db` —
  so a pass exercises the shipped code paths rather than a reimplementation.
- I ran the harness twice and got byte-identical output both times.

## Results by category

| Category | Scenarios | Pass | Fail |
|---|---:|---:|---:|
| A. Healthy wallets (no alarm) | 12 | 12 | 0 |
| B. A1 liquidity pulls | 20 | 18 | 2 |
| C. A2 big-holder sells | 16 | 14 | 2 |
| D. A3 sell pressure | 14 | 11 | 3 |
| E. A4 honeypot & CoinGecko parsing | 10 | 10 | 0 |
| F. Whole-wallet mixes | 12 | 12 | 0 |
| G. Delivery gating (dedupe/mute) | 8 | 8 | 0 |
| H. Exit value & message honesty | 8 | 8 | 0 |
| **Total** | **100** | **93** | **7** |

What held up well:

- Every threshold boundary behaved exactly as configured: 30% removal,
  40% reserve drop, developer 10%, holder 25%, 5%-of-supply red line,
  3x sell/buy ratio, -20% / -40% price lines, and the 60-minute and
  15-minute windows (including events landing exactly on the edge).
- All 12 healthy-wallet scenarios stayed silent, including stablecoin
  holdings, dust-only wallets, no-price tokens and a big removal that had
  already aged out of the window. I found no false positives there.
- The CoinGecko `is_honeypot: "unknown"` case — the one that produced
  false A4 alerts live on 2026-12-12 — now correctly produces no alarm,
  and `"true"` / boolean `true` still alarm.
- Whole-wallet mixes aggregated correctly, up to 50 held tokens, two
  simultaneous rugs, and one token tripping all four alarms at once.
- Dedupe and mute gating behaved: repeats inside 30 minutes are
  suppressed, amber-to-red escalation sends immediately, and an active
  mute suppresses while an expired one does not.
- Exit-value honesty held: a missing quote is never presented as
  "no buyer", and negative/NaN quotes are rejected instead of shown.

## The 7 failures

1. **B18 — A1 claims a share it cannot know.** A removal event arrives
   but there is no reserve snapshot. Expected: alarm, but without claiming
   what share of the pool was removed. Actual: the fact line claims
   "100% of the pool was removed", because with no snapshot the current
   reserve defaults to 0 and the share computes as removed/(0+removed).
   The alarm itself is right; the percentage is invented.
2. **B19 — A1 reserve comparison has no freshness limit.** The only
   snapshots are 3 days apart ($10,000 then $5,000). Expected: no alarm,
   or at least no claim about the last 60 minutes. Actual: A1 fires
   claiming liquidity "fell 50% in the last 60 minutes", because trigger 2
   compares against the latest snapshot at or before 60 minutes ago,
   however old that snapshot is. A watcher restart or a data gap could
   produce this in production.
3. **C13 — A2 reports the first qualifying sale, not the worst.** An amber
   top-holder sale listed before a developer selling 90% of their balance.
   Expected: the red developer alert. Actual: amber, because `ruleA2`
   returns on the first sale that crosses its threshold. Ordering of the
   sales list decides severity, which is backwards: a developer exit is
   the strongest signal A2 has.
4. **C15 — A2 fact line can exceed 100%.** A sold fraction reported as
   1.5 (bad upstream data) produces "sold 150% of their balance". The
   alarm is fine; the number shown to the user is impossible.
5. **D11 — A3 has no recency check.** A qualifying 15-minute window that
   ended 2 hours ago still fires. In production the worker builds the
   window from fresh trades, so this is a robustness gap rather than a
   live bug, but the rule itself does not enforce the "last 15 minutes"
   its fact line claims.
6. **D12 — A3 has no volume floor.** $3 of sells against $1 of buys with
   price -25% fires an amber alarm. On a dust pool anyone can manufacture
   this signal for a few dollars, and a wallet holding many small tokens
   would collect noise alarms. The same shape exists in A1 (B16: $3 of a
   $10 pool alarms, by design) and A2 (C14: a $10 developer sale alarms);
   A3 is where I judge it most likely to become spam, because it needs
   only ordinary trades, not a liquidity event or a tracked holder.
7. **D13 — A3 fact line can exceed 100%.** A price change reported as
   -150% (bad upstream data) produces "Price fell 150%". Same class as
   C15: clamp or sanity-check percentages before showing them.

## Observations from passing scenarios

- **C12:** two holders each selling 20% (40% combined) does not alarm.
  That matches the per-holder rule as specified, but coordinated or
  split-wallet exits sit under the threshold by construction. Worth a
  deliberate decision rather than an accident.
- **D07:** zero buy volume with heavy sells and price -50% does not fire
  A3 (the ratio guard). A token nobody will buy is exactly when the owner
  most needs to know; today that case relies on A1/A4 or the exit-value
  "no buyer" line to surface.
- **Pause coverage:** I could test mute through the real `isMuted`, but
  the Telegram pause check is inline in the worker
  (`paused_until > now`), so no scenario exercises it. Extracting it next
  to `shouldAlert` in core would make it testable.
- **B05:** the drained-pool case reports 100%, not a nonsense share —
  the fix for the 2026-12-12 incident holds under scenario conditions.

## Recommendations, in order

1. Fix C13: evaluate all qualifying A2 sales and return the most severe
   (developer/red first). Small change, removes a real under-reporting
   path.
2. Fix B19: require the "before" reserve snapshot to be reasonably fresh
   (for example within 2x the comparison window) before trigger 2 fires,
   and word the fact from the actual snapshot age.
3. Fix B18: when there is no reserve snapshot, drop the percentage from
   the A1 fact line instead of claiming 100%.
4. Add a minimum-volume floor to A3 (and consider one for A1/A2), sized
   so dust pools cannot manufacture alarms.
5. Clamp displayed percentages at 100% in A2/A3 fact lines (C15, D13),
   and add the A3 window-recency check (D11) while in there.
6. Decide deliberately on C12 (combined holder selling) and D07
   (zero-buy crash) rather than leaving both as side effects.

## Existing test suites

I re-ran the existing suites after adding the harness: core 44, CoinGecko
client 11, API auth 6 — 61 tests, all passing. The harness is additive;
it changes no production code and one `package.json` script line.

## Fixes (2026-12-18, same day)

I fixed all 7 findings in the alarm rules (`packages/core/src/rules.ts`,
thresholds in `packages/core/src/config.ts`) rather than changing any
scenario expectation:

1. **B18** — when no reserve snapshot is usable (none, or older than
   2 hours), A1 trigger 1 fires on removed value alone (≥ $100 removed)
   and the fact line states no percentage: "Liquidity was removed from
   the pool in N minutes. The pool size is unknown right now, so the
   share removed can't be stated."
2. **B19** — A1 trigger 2 now requires fresh snapshots: the "before"
   snapshot no older than 2 hours (2× the comparison window) and the
   "now" snapshot no older than 30 minutes. The fact line states the
   actual span between the snapshots instead of always claiming
   60 minutes.
3. **C13** — `ruleA2` evaluates every qualifying sale and reports the
   most severe (red before amber, developer first, then largest sold
   fraction), so list ordering no longer decides severity.
4. **C15** — the A2 sold percentage is clamped to 100% for display.
5. **D11** — `ruleA3` rejects a trade window that ended more than
   15 minutes ago (with a 1-minute future tolerance for clock skew),
   matching the "last 15 minutes" its fact line claims.
6. **D12** — A3 requires at least $100 of sell volume in the window, so
   dust-pool trades cannot manufacture an alarm.
7. **D13** — the A3 price-fall percentage is clamped to 100% for
   display.

I added 9 unit tests covering these behaviours to
`packages/core/test/rules.test.ts`, and I updated the README alarm table
to match the new guards. Results after the fixes, from the actual runs:
scenarios **100/100 pass**; existing suites core 53 (44 + 9 new),
CoinGecko client 11, API auth 6 — **70 tests, all passing**; full
workspace build and typecheck clean.

The two deliberate-decision observations (C12 combined holder selling,
D07 zero-buy crash) are unchanged: both still behave as the passing
scenarios describe, and I left them for a separate decision rather than
changing alarm semantics inside a bug-fix pass.
