/**
 * CoinGecko Pro API client (spec §4).
 *
 * Base: https://pro-api.coingecko.com/api/v3
 * Auth: header `x-cg-pro-api-key` (key from env, never in the repo).
 * Network id for Solana: `solana`.
 *
 * Verified endpoints (see docs/DECISIONS.md):
 * - GET /onchain/wallets/{address}/balances?networks=solana (Analyst+)
 * - GET /onchain/simple/networks/solana/token_price/{addresses} (all, batch up to 30)
 * - GET /onchain/networks/solana/tokens/{mint}/info
 * - GET /onchain/networks/solana/tokens/{mint}/pools
 * - GET /onchain/networks/solana/pools/{pool}/liquidity_events (Analyst+)
 * - GET /onchain/networks/solana/pools/{pool}/trades
 * - GET /onchain/networks/solana/tokens/{mint}/top_holders (Analyst+)
 *
 * Behaviour: in-memory TTL cache (at least the refresh interval in §4.1),
 * 429 handling with exponential backoff, and every call counted on the
 * budget meter. Throws a clear error when the API key is missing.
 */

import { BudgetMeter } from "./budget.js";

export const CG_BASE = "https://pro-api.coingecko.com/api/v3";
export const CG_NETWORK = "solana";

export interface WalletBalance {
  mint: string;
  symbol: string;
  name: string;
  balance: string; // raw amount as string (token units, not lamports-adjusted)
  decimals: number;
  /** USD value at the last price, if CoinGecko returned one. */
  valueUsd?: number;
}

export interface TokenPrice {
  mint: string;
  priceUsd: number;
  /** 24h change as a fraction, if present. */
  change24h?: number;
}

export interface TokenInfo {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  /** Mint authority still active (can dilute). */
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  isHoneypot: boolean;
  developerAddress?: string;
  developerHoldingPercentage?: number;
}

export interface PoolSummary {
  poolAddress: string;
  name: string;
  reserveUsd: number;
  /** 24h volume in USD, if present. */
  volume24hUsd?: number;
}

export interface LiquidityEvent {
  type: "add" | "remove";
  /** USD value of the event. */
  valueUsd: number;
  /** Unix seconds. */
  timestamp: number;
  tx?: string;
  actor?: string;
}

export interface PoolTrade {
  tx: string;
  trader: string;
  /** "buy" | "sell" from the pool's perspective (buy = trader buys token). */
  side: "buy" | "sell";
  valueUsd: number;
  priceUsd: number;
  timestamp: number;
}

export interface TopHolder {
  address: string;
  /** Share of total supply (0-1). */
  supplyShare: number;
  balance: string;
}

export interface OhlcvCandle {
  /** Candle start, unix seconds. */
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "CoinGeckoError";
  }
}

/**
 * CoinGecko onchain timestamps arrive as ISO strings
 * ("2026-12-11T23:49:36Z"), not unix numbers. Number("2026-...") is NaN,
 * and NaN silently fails every time comparison — rules A1/A2/A3 could
 * never fire (found live 2026-12-12: the EATEST pull event was indexed
 * but parsed to timestamp NaN + valueUsd 0, so no alert fired in 10 min).
 * Accepts unix seconds (number or numeric string) and ISO strings.
 */
function toUnixSeconds(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
    const t = Date.parse(v);
    return Number.isNaN(t) ? 0 : Math.floor(t / 1000);
  }
  return 0;
}

export interface CoinGeckoClientOptions {
  apiKey: string;
  /** Monthly call limit for the budget meter (default 500k, Analyst). */
  monthlyLimit?: number;
  /** Shared budget meter; a new one is created if not provided. */
  budget?: BudgetMeter;
  /** fetch implementation override (tests). */
  fetchImpl?: typeof fetch;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly budget: BudgetMeter;
  private readonly fetchImpl: typeof fetch;
  private readonly cache = new Map<string, CacheEntry<unknown>>();

  constructor(opts: CoinGeckoClientOptions) {
    if (!opts.apiKey) {
      throw new CoinGeckoError(
        "COINGECKO_API_KEY is not set. Set it in .env (CoinGecko Pro, Analyst plan) — see .env.example.",
      );
    }
    this.apiKey = opts.apiKey;
    this.budget = opts.budget ?? new BudgetMeter(opts.monthlyLimit);
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  get budgetSnapshot() {
    return this.budget.snapshot();
  }

  private cacheGet<T>(key: string): T | undefined {
    const entry = this.cache.get(key) as CacheEntry<T> | undefined;
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value;
  }

  private cacheSet<T>(key: string, value: T, ttlMs: number): void {
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /**
   * One GET with 429 backoff (up to 3 retries: 1s, 2s, 4s) and budget
   * counting. Only 429s are retried; other errors throw immediately.
   */
  private async get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const url = new URL(`${CG_BASE}${path}`);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);

    let lastError: Error | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      this.budget.recordCall();
      const res = await this.fetchImpl(url.toString(), {
        headers: { "x-cg-pro-api-key": this.apiKey, accept: "application/json" },
      });
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("retry-after") ?? "0");
        const waitMs = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
        lastError = new CoinGeckoError(
          `CoinGecko rate limited (429) on ${path}; backing off ${waitMs}ms`,
          429,
        );
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        throw new CoinGeckoError(
          `CoinGecko ${path} failed: HTTP ${res.status}`,
          res.status,
        );
      }
      return (await res.json()) as T;
    }
    throw lastError ?? new CoinGeckoError(`CoinGecko ${path} failed after retries`);
  }

  /** Wallet balances on Solana (Analyst+). Top 50 holdings. */
  async walletBalances(address: string): Promise<WalletBalance[]> {
    const key = `balances:${address}`;
    const cached = this.cacheGet<WalletBalance[]>(key);
    if (cached) return cached;
    // Real shape (verified live 2026-12-11): a single object, NOT an array:
    // { data: { type: "wallet_balance", attributes: { balances: [
    //   { address, symbol, name, decimals, balance_raw, balance,
    //     price_usd, value_usd, ... } ] } } }
    // (The old code expected data.data to be an array and threw
    // "map is not a function" on the live response.)
    const data = await this.get<{
      data?: { attributes?: { balances?: Record<string, unknown>[] } };
    }>(
      `/onchain/wallets/${encodeURIComponent(address)}/balances`,
      { networks: CG_NETWORK },
    );
    const rows = (data.data?.attributes?.balances ?? []).map((b) => {
      return {
        mint: String(b.address ?? ""),
        symbol: String(b.symbol ?? ""),
        name: String(b.name ?? ""),
        balance: String(b.balance_raw ?? "0"),
        decimals: Number(b.decimals ?? 0),
        valueUsd:
          b.value_usd === undefined || b.value_usd === null
            ? undefined
            : Number(b.value_usd),
      } satisfies WalletBalance;
    });
    this.cacheSet(key, rows, 120_000);
    return rows;
  }

  /** Token prices, batched up to 30 mints per call (all plans). */
  async tokenPrices(mints: string[]): Promise<TokenPrice[]> {
    if (mints.length === 0) return [];
    const batches: TokenPrice[] = [];
    for (let i = 0; i < mints.length; i += 30) {
      const batch = mints.slice(i, i + 30);
      const key = `prices:${batch.join(",")}`;
      const cached = this.cacheGet<TokenPrice[]>(key);
      if (cached) {
        batches.push(...cached);
        continue;
      }
      // Real shape (verified live 2026-12-11): a single object, NOT an array:
      // { data: { type: "simple_token_price",
      //   attributes: { token_prices: { "<mint>": "<price>" } } } }
      // No 24h change in this endpoint, so change24h stays undefined.
      // (The old code expected data.data to be an array and threw
      // "map is not a function" on the live response.)
      const data = await this.get<{
        data?: { attributes?: { token_prices?: Record<string, string> } };
      }>(
        `/onchain/simple/networks/${CG_NETWORK}/token_price/${batch.join(",")}`,
      );
      const prices = data.data?.attributes?.token_prices ?? {};
      const rows = Object.entries(prices).map(([mint, price]) => ({
        mint,
        priceUsd: Number(price ?? 0),
        change24h: undefined,
      }) satisfies TokenPrice);
      this.cacheSet(key, rows, 120_000);
      batches.push(...rows);
    }
    return batches;
  }

  /** Token info: mint/freeze authority, honeypot flag, developer holding. */
  async tokenInfo(mint: string): Promise<TokenInfo> {
    const key = `info:${mint}`;
    const cached = this.cacheGet<TokenInfo>(key);
    if (cached) return cached;
    const data = await this.get<{ data?: { attributes?: Record<string, unknown> } }>(
      `/onchain/networks/${CG_NETWORK}/tokens/${encodeURIComponent(mint)}/info`,
    );
    const a = (data.data?.attributes ?? {}) as Record<string, unknown>;
    // CoinGecko returns these as STRINGS, not booleans: is_honeypot is
    // "true" | "false" | "unknown", mint/freeze_authority are "yes" | "no".
    // Boolean("unknown") and Boolean("no") are both true, so a naive
    // Boolean() cast flags every token as a honeypot with authorities
    // active (found live 2026-12-12: EATEST, LOONTIQ, REXHAT, IQ50, GRASS
    // all returned "unknown" and all got false A4 alerts). Parse strictly.
    const boolField = (v: unknown): boolean => v === true || v === "true" || v === "yes";
    const info: TokenInfo = {
      mint,
      name: String(a.name ?? ""),
      symbol: String(a.symbol ?? ""),
      decimals: Number(a.decimals ?? 0),
      mintAuthorityActive: boolField(a.mint_authority),
      freezeAuthorityActive: boolField(a.freeze_authority),
      isHoneypot: boolField(a.is_honeypot),
      developerAddress: a.developer_address ? String(a.developer_address) : undefined,
      developerHoldingPercentage: a.developer_holding_percentage === undefined
        ? undefined
        : Number(a.developer_holding_percentage),
    };
    this.cacheSet(key, info, 30 * 60_000);
    return info;
  }

  /** Main pools for a token (reserve in USD). */
  async tokenPools(mint: string): Promise<PoolSummary[]> {
    const key = `pools:${mint}`;
    const cached = this.cacheGet<PoolSummary[]>(key);
    if (cached) return cached;
    let data: { data?: { attributes?: Record<string, unknown> }[] };
    try {
      data = await this.get<{ data?: { attributes?: Record<string, unknown> }[] }>(
        `/onchain/networks/${CG_NETWORK}/tokens/${encodeURIComponent(mint)}/pools`,
      );
    } catch (err) {
      // 404 = CoinGecko has no pools for this token (not in its onchain
      // index). Deterministic, so return [] and cache it for 30 min —
      // otherwise the watcher re-asks every 90 s and burns budget.
      // (Found live 2026-12-11: 5 of Francis's 10 tokens 404 here.)
      if (err instanceof CoinGeckoError && err.status === 404) {
        this.cacheSet(key, [], 30 * 60_000);
        return [];
      }
      throw err;
    }
    const rows = (data.data ?? []).map((row) => {
      const a = (row.attributes ?? {}) as Record<string, unknown>;
      return {
        poolAddress: String(a.address ?? ""),
        name: String(a.name ?? ""),
        reserveUsd: Number(a.reserve_in_usd ?? 0),
        volume24hUsd: a.volume_usd_24h === undefined ? undefined : Number(a.volume_usd_24h),
      } satisfies PoolSummary;
    });
    this.cacheSet(key, rows, 30 * 60_000);
    return rows;
  }

  /** Liquidity events (add/remove) for a pool (Analyst+). */
  async poolLiquidityEvents(pool: string, limit = 100): Promise<LiquidityEvent[]> {
    const key = `liq:${pool}:${limit}`;
    const cached = this.cacheGet<LiquidityEvent[]>(key);
    if (cached) return cached;
    let data: { data?: { attributes?: Record<string, unknown> }[] };
    try {
      data = await this.get<{ data?: { attributes?: Record<string, unknown> }[] }>(
        `/onchain/networks/${CG_NETWORK}/pools/${encodeURIComponent(pool)}/liquidity_events`,
        { limit: String(limit) },
      );
    } catch (err) {
      // 400 "Liquidity events are not tracked for this network or DEX"
      // (verified live 2026-12-11: Raydium pools, e.g. REXHAT/SOL).
      // Deterministic per pool, so return [] and cache it for 30 min —
      // A1 cannot fire for this pool, but the other rules still run.
      if (err instanceof CoinGeckoError && err.status === 400) {
        this.cacheSet(key, [], 30 * 60_000);
        return [];
      }
      throw err;
    }
    const rows = (data.data ?? []).map((row) => {
      const a = (row.attributes ?? {}) as Record<string, unknown>;
      const kind = String(a.kind ?? a.event_type ?? "");
      // Real field names, verified live 2026-12-12 (EATEST remove event):
      // volume_in_usd (not value_usd), block_timestamp is an ISO string,
      // actor is tx_from_address.
      return {
        type: kind.toLowerCase().includes("add") ? "add" : "remove",
        valueUsd: Number(a.volume_in_usd ?? a.value_usd ?? a.amount_usd ?? 0),
        timestamp: toUnixSeconds(a.block_timestamp ?? a.timestamp),
        tx: a.tx_hash ? String(a.tx_hash) : undefined,
        actor: a.tx_from_address ? String(a.tx_from_address) : a.address ? String(a.address) : undefined,
      } satisfies LiquidityEvent;
    });
    this.cacheSet(key, rows, 60_000);
    return rows;
  }

  /** Recent trades on a pool. */
  async poolTrades(pool: string, limit = 100): Promise<PoolTrade[]> {
    const key = `trades:${pool}:${limit}`;
    const cached = this.cacheGet<PoolTrade[]>(key);
    if (cached) return cached;
    const data = await this.get<{ data?: { attributes?: Record<string, unknown> }[] }>(
      `/onchain/networks/${CG_NETWORK}/pools/${encodeURIComponent(pool)}/trades`,
      { limit: String(limit) },
    );
    const rows = (data.data ?? []).map((row) => {
      const a = (row.attributes ?? {}) as Record<string, unknown>;
      const kind = String(a.kind ?? "").toLowerCase();
      const isSell = kind.includes("sell");
      // Real field names, verified live 2026-12-12 (REXHAT pool trades):
      // volume_in_usd, block_timestamp is an ISO string, trader is
      // tx_from_address, token price is price_to_in_usd on buys (SOL ->
      // token) and price_from_in_usd on sells (token -> SOL).
      return {
        tx: String(a.tx_hash ?? ""),
        trader: String(a.tx_from_address ?? a.trader_address ?? a.address ?? ""),
        side: isSell ? "sell" : "buy",
        valueUsd: Number(a.volume_in_usd ?? a.volume_usd ?? a.value_usd ?? 0),
        priceUsd: Number(isSell ? (a.price_from_in_usd ?? 0) : (a.price_to_in_usd ?? 0)),
        timestamp: toUnixSeconds(a.block_timestamp ?? a.timestamp),
      } satisfies PoolTrade;
    });
    this.cacheSet(key, rows, 120_000);
    return rows;
  }

  /** Top holders for a token (Analyst+). */
  async topHolders(mint: string): Promise<TopHolder[]> {
    const key = `holders:${mint}`;
    const cached = this.cacheGet<TopHolder[]>(key);
    if (cached) return cached;
    const data = await this.get<{ data?: { attributes?: Record<string, unknown> }[] }>(
      `/onchain/networks/${CG_NETWORK}/tokens/${encodeURIComponent(mint)}/top_holders`,
    );
    const rows = (data.data ?? []).map((row) => {
      const a = (row.attributes ?? {}) as Record<string, unknown>;
      return {
        address: String(a.address ?? ""),
        supplyShare: Number(a.percentage_of_supply ?? a.share ?? 0) / 100,
        balance: String(a.balance ?? "0"),
      } satisfies TopHolder;
    });
    this.cacheSet(key, rows, 30 * 60_000);
    return rows;
  }

  /**
   * Minute OHLCV candles for a pool, oldest first.
   * Real shape, verified live 2026-12-12 (CLAVTOSHI pool):
   * { data: { attributes: { ohlcv_list: [[ts, o, h, l, c, v], ...] } } },
   * newest first. The endpoint returns at most the 100 most recent
   * trade-minutes and ignores before_timestamp (also verified live), so
   * old events can fall out of the window — callers must degrade
   * honestly when no candle covers the event.
   */
  async poolOhlcvMinute(pool: string): Promise<OhlcvCandle[]> {
    const key = `ohlcv1m:${pool}`;
    const cached = this.cacheGet<OhlcvCandle[]>(key);
    if (cached) return cached;
    const data = await this.get<{
      data?: { attributes?: { ohlcv_list?: unknown } };
    }>(`/onchain/networks/${CG_NETWORK}/pools/${encodeURIComponent(pool)}/ohlcv/minute`, {
      aggregate: "1",
      limit: "100",
      currency: "usd",
    });
    const list = data.data?.attributes?.ohlcv_list;
    const rows: OhlcvCandle[] = (Array.isArray(list) ? list : [])
      .filter((r): r is number[] => Array.isArray(r) && r.length >= 6)
      .map((r) => ({
        timestamp: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volumeUsd: Number(r[5]),
      }))
      .filter((c) => Number.isFinite(c.timestamp) && c.timestamp > 0)
      .sort((a, b) => a.timestamp - b.timestamp);
    this.cacheSet(key, rows, 30 * 60_000);
    return rows;
  }
}
