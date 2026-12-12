import { useEffect, useState } from "react";
import { api, shortAddress, usd, type AlertItem, type Holding, type HealthResponse } from "../lib/api";
import { Logo, Wordmark } from "../components/Logo";
import { StatusChip } from "../components/StatusChip";

export function Holdings({
  wallet,
  readOnly,
  onOpenAlarm,
  onSell,
  onLinkTelegram,
}: {
  wallet: string;
  readOnly: boolean;
  onOpenAlarm: (id: string) => void;
  onSell: (mint: string) => void;
  onLinkTelegram: () => void;
}) {
  const [data, setData] = useState<{ totalShownUsd: number; totalExitUsd: number; holdings: Holding[] } | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [telegramLinked, setTelegramLinked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openAlerts, setOpenAlerts] = useState<Map<string, AlertItem>>(new Map());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.holdings(wallet), api.alerts(wallet), api.health()])
      .then(([h, a, he]) => {
        if (cancelled) return;
        setData(h);
        setTelegramLinked(a.telegramLinked);
        setHealth(he);
        // "Open" means an alert in the last 24 h, latest per mint, with its
        // real level + title. The alerts endpoint returns the last 50 rows
        // with no time filter, so an unfiltered set stays red forever; and
        // the chip used to hardcode "Liquidity pulled" for every code
        // (A4 "Can't sell" alerts showed as liquidity pulls — found live
        // 2026-12-12). A persistent condition re-fires every 30 min, so
        // the 24 h window keeps it red while it is live.
        const cutoff = Date.now() - 24 * 3_600_000;
        const latest = new Map<string, AlertItem>();
        for (const al of a.alerts) {
          if (new Date(al.created_at).getTime() < cutoff) continue;
          const prev = latest.get(al.mint);
          if (!prev || new Date(al.created_at).getTime() > new Date(prev.created_at).getTime()) {
            latest.set(al.mint, al);
          }
        }
        setOpenAlerts(latest);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wallet]);

  const gap =
    data && data.totalShownUsd > 0
      ? Math.max(0, (data.totalShownUsd - data.totalExitUsd) / data.totalShownUsd)
      : 0;

  return (
    <div className="px-4 pb-28 pt-4">
      <header className="flex items-center justify-between py-2">
        <span className="flex items-center gap-2">
          <Logo size={28} />
          <Wordmark className="text-[18px]" />
        </span>
        <span className="rounded-full bg-surf2 px-3 py-1.5 font-mono text-xs text-text2">
          {shortAddress(wallet)}
        </span>
      </header>

      {readOnly && (
        <p className="mt-2 rounded-[12px] bg-surf2 px-3 py-2 text-xs text-text2">
          Read-only mode: watching this address. Connect your wallet to sell.
        </p>
      )}

      {loading ? (
        <div className="mt-4 space-y-3" aria-label="Reading your tokens...">
          <div className="h-[132px] animate-pulse rounded-[18px] bg-surf2" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[72px] animate-pulse rounded-[18px] bg-surf2" />
          ))}
          <p className="text-center text-sm text-muted">Reading your tokens&hellip;</p>
        </div>
      ) : error ? (
        <div className="mt-4 rounded-[18px] border border-border bg-surf p-4">
          <p className="font-display text-[16px] font-semibold">Couldn&rsquo;t read your tokens.</p>
          <p className="mt-1 text-sm text-text2">{error}</p>
          <p className="mt-2 text-sm text-text2">Check the API is running and try again.</p>
        </div>
      ) : data ? (
        <>
          <section aria-label="Portfolio value" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
            <p className="text-sm text-muted">Shown value</p>
            <p className="font-mono text-[15px] text-text2">{usd(data.totalShownUsd)}</p>
            <p className="mt-2 text-sm text-muted">Exit value now</p>
            <p className="font-display text-[30px] font-semibold leading-none">{usd(data.totalExitUsd)}</p>
            <p className="mt-2 text-xs text-text2">What you&rsquo;d get selling everything right now</p>
            {gap > 0 && (
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-red-bg px-2.5 py-1 text-xs font-medium text-red-text">
                {Math.round(gap * 100)}% less than shown
              </span>
            )}
          </section>

          {health?.budget.over70Percent && (
            <p className="mt-3 text-center text-xs text-muted">
              Checking every 5 minutes to save data.
            </p>
          )}

          {!telegramLinked && (
            <button
              type="button"
              onClick={onLinkTelegram}
              className="mt-4 w-full rounded-[18px] border border-border bg-surf p-4 text-left"
            >
              <span className="block font-display text-[16px] font-semibold">Turn on phone alarms</span>
              <span className="mt-1 block text-sm text-text2">
                Get alerts in Telegram, even when the app is closed
              </span>
              <span className="mt-3 inline-block rounded-[12px] bg-primary px-3 py-2 text-sm font-semibold text-on-primary">
                Link Telegram
              </span>
            </button>
          )}

          {data.holdings.length === 0 ? (
            <p className="mt-8 text-center text-sm text-text2">
              Nothing to watch yet. Exit Alarm watches tokens with a trading pool.
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {data.holdings.map((h) => {
                const holdingGap =
                  h.shownUsd > 0 && h.exitUsd !== null
                    ? Math.max(0, (h.shownUsd - h.exitUsd) / h.shownUsd)
                    : null;
                const hasAlarm = openAlerts.get(h.mint);
                const showName = h.name && h.name.toLowerCase() !== h.symbol.toLowerCase();
                // CoinGecko has no symbol for some long-tail tokens —
                // show a short mint instead of a blank row.
                const label = h.symbol || `${h.mint.slice(0, 4)}…${h.mint.slice(-4)}`;
                return (
                  <li key={h.mint}>
                    <button
                      type="button"
                      onClick={() => (hasAlarm ? onOpenAlarm(h.mint) : onSell(h.mint))}
                      className="block w-full rounded-[18px] border border-border bg-surf p-3 text-left"
                    >
                      {/* Line 1: icon + name + shown/exit values. The old
                          one-line row (icon + name + balance + values + chip)
                          could not fit a price and a holding amount at phone
                          width — the values spilled over the balance. */}
                      <span className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-surf2 font-display text-sm font-semibold">
                          {label.slice(0, 3)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-[15px] font-semibold">
                            {label}
                            {showName && <span className="font-normal text-text2"> {h.name}</span>}
                          </span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-right">
                          <span
                            className={`block font-mono text-sm ${
                              holdingGap !== null && holdingGap > 0.3
                                ? "text-red-text line-through"
                                : h.shownUsd > 0
                                  ? "text-text2"
                                  : "text-muted"
                            }`}
                          >
                            {h.shownUsd > 0 ? usd(h.shownUsd) : "No price"}
                          </span>
                          <span className={`block font-mono text-sm font-semibold ${h.exitUsd === null ? "text-muted" : "text-text"}`}>
                            {h.exitUsd === null ? "No buyer" : usd(h.exitUsd)}
                          </span>
                        </span>
                      </span>
                      {/* Line 2: full holding amount + status chip. */}
                      <span className="mt-2 flex items-center justify-between gap-2 pl-14">
                        <span className="block min-w-0 flex-1 truncate font-mono text-xs text-text2">
                          {h.balance.toLocaleString("en-US", { maximumFractionDigits: 4 })} {label}
                        </span>
                        <span className="shrink-0">
                          {hasAlarm ? (
                            <StatusChip kind={hasAlarm.level === "amber" ? "amber" : "red"} label={hasAlarm.title} />
                          ) : !h.watchable ? (
                            <StatusChip kind="grey" label="No pool" />
                          ) : (
                            <StatusChip kind="green" label="Watching" />
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
