/**
 * Jupiter Swap API V2 client.
 *
 * NOTE: Jupiter V6 (quote-api.jup.ag/v6) is SUPERSEDED. This client codes
 * against Swap API V2 at https://api.jup.ag/swap/v2 (see docs/DECISIONS.md).
 *
 * - GET /swap/v2/order — quote. Omit `taker` for quote-only; add
 *   `taker=<wallet>` to also get a ready-to-sign transaction.
 * - POST /swap/v2/execute — needs requestId + signedTransaction.
 * - GET /swap/v2/build — raw instructions.
 *
 * Keyless access is 0.5 rps; an x-api-key header (JUPITER_API_KEY) raises
 * limits. Response fields used: inAmount, outAmount, priceImpactPct,
 * routePlan, transaction, requestId.
 *
 * The API builds swap transactions; it never signs (spec §6).
 */
export const JUPITER_API_BASE = "https://api.jup.ag/swap/v2";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface JupiterOrderResponse {
  requestId: string;
  inAmount: string;
  outAmount: string;
  /** Price impact as a decimal string, e.g. "0.03" = 3%. */
  priceImpactPct: string;
  routePlan?: { swapInfo?: { label?: string } }[];
  /** Base64 transaction, present when `taker` was supplied. */
  transaction?: string;
  [key: string]: unknown;
}

export class JupiterError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "JupiterError";
  }
}

interface CacheEntry {
  value: JupiterOrderResponse;
  expiresAt: number;
}

export class JupiterClient {
  private readonly base: string;
  private readonly apiKey?: string;
  private readonly quoteCache = new Map<string, CacheEntry>();

  constructor(base = JUPITER_API_BASE, apiKey?: string) {
    this.base = base.replace(/\/$/, "");
    this.apiKey = apiKey;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { accept: "application/json" };
    if (this.apiKey) h["x-api-key"] = this.apiKey;
    return h;
  }

  /**
   * Quote selling `inAmount` (raw token units) of `inputMint` for USDC.
   * Quote-only when `taker` is omitted; pass `taker` to also receive a
   * ready-to-sign transaction. Quotes are cached 30 s (spec §5.1).
   */
  async order(inputMint: string, inAmount: string, taker?: string): Promise<JupiterOrderResponse> {
    const key = `${inputMint}:${inAmount}:${taker ?? "quote"}`;
    const cached = this.quoteCache.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.value;

    const url = new URL(`${this.base}/order`);
    url.searchParams.set("inputMint", inputMint);
    url.searchParams.set("outputMint", USDC_MINT);
    url.searchParams.set("amount", inAmount);
    url.searchParams.set("slippageBps", "300"); // default 3% (spec §6)
    if (taker) url.searchParams.set("taker", taker);

    const res = await fetch(url.toString(), { headers: this.headers() });
    if (!res.ok) {
      throw new JupiterError(`Jupiter /order failed: HTTP ${res.status}`, res.status);
    }
    const data = (await res.json()) as JupiterOrderResponse;
    this.quoteCache.set(key, { value: data, expiresAt: Date.now() + 30_000 });
    return data;
  }

  /** Execute a signed swap: needs the requestId from /order + signed tx. */
  async execute(requestId: string, signedTransaction: string): Promise<{ signature: string }> {
    const res = await fetch(`${this.base}/execute`, {
      method: "POST",
      headers: { ...this.headers(), "content-type": "application/json" },
      body: JSON.stringify({ requestId, signedTransaction }),
    });
    if (!res.ok) {
      throw new JupiterError(`Jupiter /execute failed: HTTP ${res.status}`, res.status);
    }
    return (await res.json()) as { signature: string };
  }

  /** Raw instructions for a swap (alternative to the ready-made transaction). */
  async build(inputMint: string, inAmount: string, taker: string): Promise<unknown> {
    const url = new URL(`${this.base}/build`);
    url.searchParams.set("inputMint", inputMint);
    url.searchParams.set("outputMint", USDC_MINT);
    url.searchParams.set("amount", inAmount);
    url.searchParams.set("taker", taker);
    const res = await fetch(url.toString(), { headers: this.headers() });
    if (!res.ok) {
      throw new JupiterError(`Jupiter /build failed: HTTP ${res.status}`, res.status);
    }
    return await res.json();
  }
}

/** USDC out of a quote, in whole USDC (6 decimals). */
export function quoteOutUsd(order: JupiterOrderResponse): number {
  return Number(order.outAmount) / 1e6;
}

/** Price impact of a quote as a fraction (0.03 = 3%). */
export function quotePriceImpact(order: JupiterOrderResponse): number {
  return Number(order.priceImpactPct ?? 0);
}

/** Human route description from routePlan labels, e.g. "TEST -> USDC via Raydium". */
export function quoteRoute(order: JupiterOrderResponse): string | undefined {
  const labels = (order.routePlan ?? [])
    .map((step) => step.swapInfo?.label)
    .filter((l): l is string => Boolean(l));
  return labels.length > 0 ? labels.join(" -> ") : undefined;
}
