import { useState } from "react";
import { api, type BacktestResponse } from "../lib/api";

/**
 * Replay tab (spec §8.4.6): past tokens whose liquidity was pulled, replayed
 * through the same alarm rules. Two real rugs are one tap away (verified
 * 2026-12-11/12 against CoinGecko, documented in docs/DEMO.md); any other
 * mint can be pasted. Numbers come from real CoinGecko data only — when
 * the minute-candle window no longer covers an event, the screen says so
 * instead of inventing a price.
 */
const EXAMPLES: { symbol: string; mint: string; label: string }[] = [
  {
    symbol: "CLAVTOSHI",
    mint: "DRaaXQnaphZQxbJZH5uQ5bv38MXk7eZh8e8LfFBnpump",
    label: "CLAVTOSHI · 11 Dec · $2,293 pulled",
  },
  {
    symbol: "qrBTC",
    mint: "8Pxu2hGvvpfrDkCMYor4Psa2iWzQJMLvH3TGXQbupump",
    label: "qrBTC · 10 Dec · $10,839 pulled",
  },
];

/** Tiny token prices need significant digits, not decimal places. */
function price(p: number): string {
  return `$${Number(p.toPrecision(3)).toString()}`;
}
export function Replay() {
  const [mint, setMint] = useState("");
  const [result, setResult] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (m: string) => {
    const target = m.trim();
    if (!target) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.backtest(target));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Replay failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="px-4 pb-28 pt-4">
      <h1 className="py-2 font-display text-[22px] font-semibold">Would it have warned me?</h1>
      <p className="text-sm leading-relaxed text-text2">
        Past tokens whose liquidity was pulled, replayed through the same alarm rules.
      </p>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(mint);
        }}
      >
        <label htmlFor="replay-mint" className="sr-only">
          Token mint to replay
        </label>
        <input
          id="replay-mint"
          value={mint}
          onChange={(e) => setMint(e.target.value)}
          placeholder="Paste a token mint"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-[12px] border border-border bg-surf px-3 py-3 font-mono text-xs text-text placeholder:text-muted"
        />
        <button
          type="submit"
          disabled={loading}
          className="h-[48px] shrink-0 rounded-[14px] bg-primary px-4 font-display text-sm font-semibold text-on-primary disabled:opacity-40"
        >
          {loading ? "Replaying…" : "Replay"}
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Example replays">
        {EXAMPLES.map((ex) => (
          <button
            key={ex.mint}
            type="button"
            disabled={loading}
            onClick={() => {
              setMint(ex.mint);
              void run(ex.mint);
            }}
            className="rounded-full border border-border bg-surf px-3 py-2 text-xs font-medium text-text disabled:opacity-40"
          >
            {ex.label}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-red-text">{error}</p>}

      {!result && !loading && !error && (
        <div className="mt-8 rounded-[18px] border border-border bg-surf p-6 text-center">
          <p className="font-display text-[16px] font-semibold">Two real rugs, replayed.</p>
          <p className="mt-2 text-sm leading-relaxed text-text2">
            Tap CLAVTOSHI or qrBTC above — both had their liquidity pulled in December, by the
            same wallet. Or paste any token mint to replay its past liquidity events through the
            same alarm rules.
          </p>
        </div>
      )}

      {result && (
        <section aria-label="Replay result" className="mt-4">
          {result.replayAvailable ? (
            <>
              <div className="rounded-[18px] border border-border bg-surf p-4">
                <p className="font-display text-[16px] font-semibold">
                  {result.symbol || "Token"}{" "}
                  <span className="font-mono text-xs font-normal text-muted">
                    {result.mint.slice(0, 4)}&hellip;{result.mint.slice(-4)}
                  </span>
                </p>
                <p className="mt-1 font-mono text-xs text-text2">
                  Pool liquidity now: ${result.reserveUsd != null ? Math.round(result.reserveUsd).toLocaleString("en-US") : "—"} &middot;{" "}
                  {result.eventsConsidered} liquidity events replayed
                </p>
                {result.alert && result.priceBefore != null && result.priceAfter != null ? (
                  <p className="mt-3 text-sm leading-relaxed text-text2">
                    Price {price(result.priceBefore)} before the pull &rarr;{" "}
                    {price(result.priceAfter)} after
                    {result.priceChangePct != null && (
                      <> ({result.priceChangePct.toFixed(1)}%)</>
                    )}
                    .
                    {result.liquidityLeftUsd != null && (
                      <>
                        {" "}
                        About ${Math.round(result.liquidityLeftUsd).toLocaleString("en-US")} was
                        still in the pool right after the pull.
                      </>
                    )}
                  </p>
                ) : result.alert ? (
                  <p className="mt-3 text-sm leading-relaxed text-text2">
                    Minute price history for this event is no longer available from CoinGecko.
                    {result.liquidityLeftUsd != null && (
                      <>
                        {" "}
                        About ${Math.round(result.liquidityLeftUsd).toLocaleString("en-US")} was
                        still in the pool right after the pull.
                      </>
                    )}
                  </p>
                ) : null}
                {result.alert && result.sameMinuteCrash && (
                  <p className="mt-2 text-sm leading-relaxed text-text2">
                    The price crashed in the same minute as the pull — the pull is the crash. The
                    alarm tells you it happened, with proof, so you can sell what&rsquo;s left.
                  </p>
                )}
              </div>

              {result.alert ? (
                <div className="mt-4 rounded-[18px] bg-red-bg p-4">
                  <p className="font-mono text-xs font-semibold tracking-wide text-red-text">
                    RED ALARM AT{" "}
                    {new Date(result.alert.eventAt).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                  <p className="mt-2 font-display text-[18px] font-semibold">
                    Exit Alarm would have alerted here.
                  </p>
                  <ul className="mt-2 space-y-1">
                    {result.alert.facts.map((f, i) => (
                      <li key={i} className="text-sm text-text2">
                        {f}
                      </li>
                    ))}
                  </ul>
                  {result.alert.txs.length > 0 && (
                    <a
                      href={result.alert.txs[0]}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-3 block truncate font-mono text-xs text-text2 underline"
                    >
                      {result.alert.txs[0]}
                    </a>
                  )}
                </div>
              ) : (
                <div className="mt-4 rounded-[18px] border border-border bg-surf p-4">
                  <p className="font-display text-[16px] font-semibold">No alarm fired.</p>
                  <p className="mt-1 text-sm text-text2">
                    The replayed events did not meet any alarm rule for this token.
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-[18px] border border-border bg-surf p-4">
              <p className="font-display text-[16px] font-semibold">No replay available.</p>
              <p className="mt-1 text-sm text-text2">{result.reason}</p>
            </div>
          )}
          <p className="mt-4 text-center text-xs text-muted">
            Replay of real past onchain events. Not a prediction.
          </p>
        </section>
      )}
    </div>
  );
}
