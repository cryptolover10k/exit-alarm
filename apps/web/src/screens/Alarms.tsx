import { useEffect, useState } from "react";
import { api, usd, type AlertItem, type SignedAuth } from "../lib/api";
import type { AuthAction } from "../lib/auth";
import { StatusChip } from "../components/StatusChip";

function levelLabel(code: string): { kind: "red" | "amber"; text: string } {
  switch (code) {
    case "A1":
      return { kind: "red", text: "Liquidity pulled" };
    case "A2":
      return { kind: "amber", text: "Big holder selling" };
    case "A3":
      return { kind: "amber", text: "Heavy sell pressure" };
    case "A4":
      return { kind: "red", text: "Can't sell" };
    default:
      return { kind: "amber", text: code };
  }
}

export function Alarms({
  wallet,
  onOpen,
  onLinkTelegram,
}: {
  wallet: string;
  onOpen: (id: string) => void;
  onLinkTelegram: () => void;
}) {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [telegramLinked, setTelegramLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .alerts(wallet)
      .then((r) => {
        if (cancelled) return;
        setAlerts(r.alerts);
        setTelegramLinked(r.telegramLinked);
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

  return (
    <div className="px-4 pb-28 pt-4">
      <h1 className="py-2 font-display text-[22px] font-semibold">Alarms</h1>

      {!telegramLinked && (
        <button
          type="button"
          onClick={onLinkTelegram}
          className="mt-2 w-full rounded-[18px] border border-amber bg-amber-bg p-4 text-left"
        >
          <span className="block font-display text-[16px] font-semibold text-amber-text">
            Telegram not linked
          </span>
          <span className="mt-1 block text-sm text-text2">
            Alarms show here, but you won&rsquo;t get them on your phone until you link Telegram.
          </span>
        </button>
      )}

      {loading ? (
        <div className="mt-4 space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-[88px] animate-pulse rounded-[18px] bg-surf2" />
          ))}
        </div>
      ) : error ? (
        <p className="mt-4 text-sm text-text2">Couldn&rsquo;t load alarms: {error}</p>
      ) : alerts.length === 0 ? (
        <div className="mt-8 text-center">
          <p className="font-display text-[16px] font-semibold">All quiet.</p>
          <p className="mt-1 text-sm text-text2">
            You&rsquo;ll hear from Exit Alarm only if something&rsquo;s wrong.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {alerts.map((a) => {
            const chip = levelLabel(a.code);
            return (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpen(a.id)}
                  className="w-full rounded-[18px] border border-border bg-surf p-4 text-left"
                >
                  <span className="flex items-center justify-between gap-2">
                    <StatusChip kind={chip.kind} label={chip.text} />
                    <time className="font-mono text-xs text-muted" dateTime={a.created_at}>
                      {new Date(a.created_at).toLocaleString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </span>
                  <span className="mt-2 block font-display text-[16px] font-semibold">
                    {a.symbol} is losing its buyers
                  </span>
                  <span className="mt-1 block text-sm text-text2">{a.facts[0]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function AlarmDetail({
  alertId,
  wallet,
  readOnly,
  authFor,
  onBack,
  onSell,
}: {
  alertId: string;
  wallet: string;
  readOnly: boolean;
  authFor: (
    action: AuthAction,
    fields?: { mint?: string; hours?: number },
  ) => Promise<SignedAuth | null>;
  onBack: () => void;
  onSell: (mint: string) => void;
}) {
  const [alert, setAlert] = useState<AlertItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [muteError, setMuteError] = useState<string | null>(null);

  const mute = async () => {
    if (!alert) return;
    if (readOnly) {
      setMuteError(`Read-only watching: mute from Telegram with /mute ${alert.symbol || "SYMBOL"}.`);
      return;
    }
    try {
      const auth = await authFor("mute", { mint: alert.mint, hours: 24 });
      if (!auth) {
        setMuteError(`This wallet can't sign messages. Mute from Telegram with /mute ${alert.symbol || "SYMBOL"}.`);
        return;
      }
      await api.mute(wallet, alert.mint, 24, auth);
      setMuted(true);
      setMuteError(null);
    } catch {
      setMuteError("Mute didn't go through — alarms are unchanged. Try again, or mute from Telegram.");
    }
  };

  useEffect(() => {
    let cancelled = false;
    api
      .alert(alertId)
      .then((a) => {
        if (!cancelled) setAlert(a);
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
  }, [alertId]);

  const chip = alert ? levelLabel(alert.code) : { kind: "amber" as const, text: "" };

  return (
    <div className="px-4 pb-28 pt-4">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back to alarms"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-surf2"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>

      {loading ? (
        <div className="mt-4 h-[200px] animate-pulse rounded-[18px] bg-surf2" />
      ) : error || !alert ? (
        <p className="mt-4 text-sm text-text2">Couldn&rsquo;t load this alarm: {error ?? "not found"}</p>
      ) : (
        <>
          <section
            className={`mt-4 rounded-[18px] p-4 ${alert.level === "red" ? "bg-red-bg" : "bg-amber-bg"}`}
          >
            <p className={`font-mono text-xs font-semibold tracking-wide ${alert.level === "red" ? "text-red-text" : "text-amber-text"}`}>
              {alert.level.toUpperCase()} &middot; {chip.text.toUpperCase()}
            </p>
            <h1 className="mt-2 font-display text-[22px] font-semibold leading-tight">
              {alert.symbol} is losing its buyers
            </h1>
            <p className="mt-1 text-sm text-text2">{alert.facts.join(" ")}</p>
          </section>

          <section aria-label="Facts" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
            <dl className="space-y-3">
              {alert.facts.map((f, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <dt className="text-sm text-muted">Fact {i + 1}</dt>
                  <dd className="text-right font-mono text-xs text-text">{f}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3">
                <dt className="text-sm text-muted">When</dt>
                <dd className="text-right font-mono text-xs text-text">
                  {new Date(alert.event_at).toLocaleString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Your value" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
            <p className="text-sm text-text2">
              Your {alert.symbol}, shown {usd(alert.shown_usd)}
            </p>
            <p className="mt-1 font-display text-[22px] font-semibold text-red-text">
              Sell now &asymp; {alert.exit_usd === null ? "check the app for a fresh quote" : usd(alert.exit_usd)}
            </p>
          </section>

          {alert.txs.length > 0 && (
            <section aria-label="Transactions" className="mt-4">
              <h2 className="font-display text-[15px] font-semibold">Transactions</h2>
              <ul className="mt-2 space-y-2">
                {alert.txs.slice(0, 3).map((tx) => (
                  <li key={tx}>
                    <a
                      href={tx}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate rounded-[12px] border border-border bg-surf px-3 py-3 font-mono text-xs text-text2"
                    >
                      {tx}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => onSell(alert.mint)}
              className="h-[52px] w-full rounded-[14px] bg-primary font-display text-[16px] font-semibold text-on-primary"
            >
              Sell to USDC
            </button>
            <button
              type="button"
              disabled={muted}
              onClick={() => void mute()}
              className="h-[48px] w-full rounded-[14px] border border-border bg-surf font-display text-[15px] font-semibold"
            >
              {muted ? `Muted ${alert.symbol} for 24 hours` : `Mute ${alert.symbol} for 24 hours`}
            </button>
            {muteError && <p className="text-sm text-red-text">{muteError}</p>}
          </div>

          <p className="mt-6 text-center text-xs text-muted">
            Not financial advice. You decide.
          </p>
        </>
      )}
    </div>
  );
}
