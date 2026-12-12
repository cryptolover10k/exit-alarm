/** Tiny API client for the Exit Alarm API (same origin in production). */
const API_BASE = import.meta.env.VITE_API_URL ?? "";

export interface Holding {
  mint: string;
  symbol: string;
  name: string;
  balance: number;
  balanceRaw: string;
  decimals: number;
  priceUsd: number;
  shownUsd: number;
  exitUsd: number | null;
  priceImpact: number | null;
  route?: string;
  watchable: boolean;
}

export interface HoldingsResponse {
  wallet: string;
  totalShownUsd: number;
  totalExitUsd: number;
  holdings: Holding[];
}

export interface AlertItem {
  id: string;
  wallet_address: string;
  mint: string;
  symbol: string;
  code: string;
  level: string;
  title: string;
  facts: string[];
  txs: string[];
  shown_usd: number | null;
  exit_usd: number | null;
  event_at: string;
  created_at: string;
}

export interface AlertsResponse {
  wallet: string;
  telegramLinked: boolean;
  telegramPaused: boolean;
  alerts: AlertItem[];
}

export interface HealthResponse {
  status: string;
  budget: {
    callsToday: number;
    callsThisMonth: number;
    monthlyLimit: number;
    over70Percent: boolean;
    pollIntervalSeconds: number;
  };
  watchedTokens: number;
  maxWatchedTokens: number;
  telegramConfigured: boolean;
}

export interface BacktestResponse {
  mint: string;
  symbol: string;
  poolAddress?: string;
  reserveUsd?: number;
  replayAvailable: boolean;
  reason?: string;
  eventsConsidered?: number;
  alert?: { code: string; level: string; facts: string[]; eventAt: number; txs: string[] } | null;
  /** Minute-candle close ~2 min before the pull; null when CoinGecko's
   *  100-candle window no longer covers the event. */
  priceBefore?: number | null;
  /** Minute-candle close ~1 hour after the pull (or latest available). */
  priceAfter?: number | null;
  priceChangePct?: number | null;
  /** True when a candle within ~3 min of the pull closed ≥50% below
   *  the pre-pull price — the pull is the crash. */
  sameMinuteCrash?: boolean;
  /** Pool reserve right after the pull, reconstructed from events. */
  liquidityLeftUsd?: number | null;
  note?: string;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface SignedAuth {
  nonce: string;
  signature: string;
}

export const api = {
  health: () => req<HealthResponse>("/api/health"),
  holdings: (wallet: string) =>
    req<HoldingsResponse>(`/api/holdings?wallet=${encodeURIComponent(wallet)}`),
  /** One-time nonce + exact message for a wallet-signed action. */
  authNonce: (wallet: string, action: string, detail: string) =>
    req<{ nonce: string; message: string; expiresAt: string }>(
      `/api/auth/nonce?wallet=${encodeURIComponent(wallet)}&action=${encodeURIComponent(action)}&detail=${encodeURIComponent(detail)}`,
    ),
  link: (wallet: string, auth?: SignedAuth) =>
    req<{ code: string; expiresInSeconds: number; telegramUrl: string | null }>("/api/link", {
      method: "POST",
      body: JSON.stringify({ wallet, ...auth }),
    }),
  alerts: (wallet: string) =>
    req<AlertsResponse>(`/api/alerts?wallet=${encodeURIComponent(wallet)}`),
  alert: (id: string) => req<AlertItem>(`/api/alerts/${encodeURIComponent(id)}`),
  mute: (wallet: string, mint: string, hours = 24, auth?: SignedAuth) =>
    req<{ ok: boolean }>("/api/mute", {
      method: "POST",
      body: JSON.stringify({ wallet, mint, hours, ...auth }),
    }),
  pause: (wallet: string, hours: number, auth?: SignedAuth) =>
    req<{ ok: boolean }>("/api/pause", {
      method: "POST",
      body: JSON.stringify({ wallet, hours, ...auth }),
    }),
  unlink: (wallet: string, auth?: SignedAuth) =>
    req<{ ok: boolean }>("/api/unlink", {
      method: "POST",
      body: JSON.stringify({ wallet, ...auth }),
    }),
  sellQuote: (mint: string, amount: string, taker?: string) =>
    req<{
      requestId: string;
      inAmount: string;
      outAmount: string;
      outUsd: number;
      priceImpactPct: number;
      route?: string;
      transaction: string | null;
    }>("/api/sell/quote", {
      method: "POST",
      body: JSON.stringify({ mint, amount, taker }),
    }),
  sellExecute: (requestId: string, signedTransaction: string) =>
    req<{ signature: string; solscan: string }>("/api/sell/execute", {
      method: "POST",
      body: JSON.stringify({ requestId, signedTransaction }),
    }),
  backtest: (mint: string) => req<BacktestResponse>(`/api/backtest/${encodeURIComponent(mint)}`),
};

export function shortAddress(address: string): string {
  if (!address || address.length <= 8) return address;
  return `${address.slice(0, 2)}...${address.slice(-3)}`;
}

export function usd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n > 0 && n < 0.005) return "<$0.01";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
