import { useState } from "react";
import { api, shortAddress, type SignedAuth } from "../lib/api";
import type { AuthAction } from "../lib/auth";

export type Theme = "dark" | "light";

const RULES: { code: string; name: string; threshold: string }[] = [
  { code: "A1", name: "Liquidity pulled", threshold: "Removals ≥ 30% of pool reserve in 60 min, or reserve −40% vs 60 min ago" },
  { code: "A2", name: "Big holder selling", threshold: "Top-10 holder sells ≥ 25% of balance in 60 min (developer: ≥ 10%)" },
  { code: "A3", name: "Heavy sell pressure", threshold: "Sell volume ≥ 3× buy volume in 15 min and price −20% (red at −40%)" },
  { code: "A4", name: "Can't sell", threshold: "Honeypot flag → red. Mint authority active → context only, not an alarm" },
];

export function Settings({
  wallet,
  readOnly,
  authFor,
  theme,
  onTheme,
  onUnlink,
}: {
  wallet: string | null;
  readOnly: boolean;
  authFor: (
    action: AuthAction,
    fields?: { mint?: string; hours?: number },
  ) => Promise<SignedAuth | null>;
  theme: Theme;
  onTheme: (t: Theme) => void;
  onUnlink: () => void;
}) {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseChoice, setPauseChoice] = useState<"off" | "1h" | "24h">("off");
  const [linking, setLinking] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [telegramUrl, setTelegramUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pauseError, setPauseError] = useState<string | null>(null);

  const refreshLink = () => {
    if (!wallet) return;
    api.alerts(wallet).then((r) => {
      setLinked(r.telegramLinked);
      setPaused(r.telegramPaused);
      setPauseChoice(r.telegramPaused ? "24h" : "off");
    }).catch(() => undefined);
  };

  const startLink = async () => {
    if (!wallet) return;
    setLinking(true);
    setError(null);
    try {
      // Connected wallet: sign to prove ownership (required to re-link
      // an already-linked wallet). Read-only: unsigned first link.
      const auth = readOnly ? null : await authFor("link");
      const r = await api.link(wallet, auth ?? undefined);
      setLinkCode(r.code);
      setTelegramUrl(r.telegramUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Link failed");
    } finally {
      setLinking(false);
    }
  };

  const setPause = async (choice: "off" | "1h" | "24h") => {
    if (!wallet || readOnly) return;
    const hours = choice === "off" ? 0 : choice === "1h" ? 1 : 24;
    try {
      const auth = await authFor("pause", { hours });
      if (!auth) {
        setPauseError("This wallet can't sign messages. Pause from Telegram with /pause 24h instead.");
        return;
      }
      await api.pause(wallet, hours, auth);
      setPauseChoice(choice);
      setPaused(hours > 0);
      setPauseError(null);
    } catch {
      setPauseError("Pause didn't go through — alarms are unchanged. Try again, or send /pause 24h in Telegram.");
    }
  };

  return (
    <div className="px-4 pb-28 pt-4">
      <h1 className="py-2 font-display text-[22px] font-semibold">Settings</h1>

      <section aria-label="Phone alarms" className="mt-2 rounded-[18px] border border-border bg-surf p-4">
        <h2 className="font-display text-[16px] font-semibold">Phone alarms</h2>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm text-text2">Telegram</span>
          {linked === null ? (
            <button type="button" onClick={refreshLink} className="text-sm font-medium underline underline-offset-4">
              Check status
            </button>
          ) : linked ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-green-bg px-2.5 py-1 text-xs font-medium text-green-text">
              <span className="h-1.5 w-1.5 rounded-full bg-green" aria-hidden="true" /> Linked · On
            </span>
          ) : (
            <span className="text-sm text-muted">Not linked</span>
          )}
        </div>
        {!linked && wallet && (
          <div className="mt-3">
            <button
              type="button"
              onClick={startLink}
              disabled={linking}
              className="h-[48px] w-full rounded-[14px] bg-primary font-display text-[15px] font-semibold text-on-primary disabled:opacity-40"
            >
              {linking ? "Getting a code…" : "Turn on phone alarms"}
            </button>
            {linkCode && telegramUrl && (
              <p className="mt-3 text-sm text-text2">
                Code: <span className="font-mono font-semibold text-text">{linkCode}</span> (10 min).{" "}
                <a href={telegramUrl} target="_blank" rel="noreferrer" className="font-medium text-text underline underline-offset-4">
                  Open Telegram to link
                </a>
              </p>
            )}
            {linkCode && !telegramUrl && (
              <p className="mt-3 font-mono text-sm text-text2">
                Code: {linkCode} — open Telegram and send /start {linkCode} to the bot.
              </p>
            )}
            {error && <p className="mt-2 text-sm text-red-text">{error}</p>}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-2">
          <label htmlFor="pause" className="text-sm text-text2">Pause alarms</label>
          <div className="flex rounded-full bg-surf2 p-1" role="group" aria-label="Pause alarms">
            {(["off", "1h", "24h"] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={pauseChoice === c}
                disabled={readOnly}
                onClick={() => void setPause(c)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${
                  pauseChoice === c ? "bg-primary text-on-primary" : "text-text2"
                }`}
              >
                {c === "off" ? "Off" : c === "1h" ? "1 hour" : "24 hours"}
              </button>
            ))}
          </div>
        </div>
        {readOnly && (
          <p className="mt-2 text-xs text-muted">
            Read-only watching: pause from Telegram with /pause 24h, mute with /mute SYMBOL, stop with /stop.
          </p>
        )}
        {pauseError && <p className="mt-2 text-sm text-red-text">{pauseError}</p>}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm text-text2">Timezone</span>
          <span className="font-mono text-xs text-text">
            {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </span>
        </div>
        {paused && <p className="mt-2 text-xs text-amber-text">Alarms are paused.</p>}
      </section>

      <section aria-label="Appearance" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
        <h2 className="font-display text-[16px] font-semibold">Appearance</h2>
        <div className="mt-3 flex items-center justify-between">
          <label htmlFor="theme" className="text-sm text-text2">Theme</label>
          <div className="flex rounded-full bg-surf2 p-1" role="group" aria-label="Theme">
            {(["dark", "light"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={theme === t}
                onClick={() => onTheme(t)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize ${
                  theme === t ? "bg-primary text-on-primary" : "text-text2"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section aria-label="Alarm rules" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
        <h2 className="font-display text-[16px] font-semibold">Alarm rules (fixed in v1)</h2>
        <ul className="mt-3 space-y-3">
          {RULES.map((r) => (
            <li key={r.code}>
              <p className="font-mono text-xs font-semibold">
                {r.code} · {r.name}
              </p>
              <p className="mt-0.5 font-mono text-xs leading-relaxed text-text2">{r.threshold}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">
          One alert per token per rule per 30 minutes. Amber escalates to red immediately.
        </p>
      </section>

      <section aria-label="Your data" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
        <h2 className="font-display text-[16px] font-semibold">Your data</h2>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm text-text2">Watched wallet</span>
          <span className="font-mono text-xs text-text">{wallet ? shortAddress(wallet) : "—"}</span>
        </div>
        {wallet && (
          <button
            type="button"
            onClick={onUnlink}
            className="mt-4 text-sm font-medium text-red-text underline underline-offset-4"
          >
            {readOnly ? "Forget this watched address" : "Unlink Telegram and delete my data"}
          </button>
        )}
      </section>

      <p className="mt-6 text-center text-xs leading-relaxed text-muted">
        Token data by CoinGecko. Swaps by Jupiter. Exit Alarm never holds your money.
      </p>
    </div>
  );
}
