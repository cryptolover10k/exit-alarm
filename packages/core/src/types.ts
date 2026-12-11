/**
 * Shared types for Exit Alarm. Pure data — no I/O, no secrets.
 */

export type AlertLevel = "red" | "amber";
export type AlertCode = "A1" | "A2" | "A3" | "A4";

/** One deterministic alarm rule result. */
export interface Alert {
  level: AlertLevel;
  code: AlertCode;
  /** Short human title, e.g. "Liquidity pulled". */
  title: string;
  /** Evidence lines, plain language with numbers. */
  facts: string[];
  /** Solscan transaction links (0-3). */
  txs: string[];
  /** When the triggering event happened (ms epoch). */
  eventAt: number;
}

export interface LiquidityEvent {
  /** "add" | "remove" */
  type: "add" | "remove";
  /** USD value removed/added. */
  valueUsd: number;
  /** Unix seconds of the event. */
  timestamp: number;
  /** Transaction signature, if known. */
  tx?: string;
  /** Address that removed/added liquidity, if known. */
  actor?: string;
}

export interface PoolSnapshot {
  poolAddress: string;
  reserveUsd: number;
  /** ms epoch of this snapshot. */
  at: number;
}

export interface HolderSale {
  holderAddress: string;
  /** True when this holder is the token developer/creator. */
  isDeveloper: boolean;
  /** Share of total supply held before the sale (0-1). */
  supplyShareBefore: number;
  /** Fraction of the holder's own balance sold within the window (0-1). */
  soldFractionOfBalance: number;
  /** USD value sold in the window. */
  soldUsd: number;
  txs: string[];
  at: number;
}

export interface TradeWindow {
  /** ms epoch window start. */
  windowStart: number;
  /** ms epoch window end. */
  windowEnd: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  /** Price change over the window as a fraction, e.g. -0.2 = -20%. */
  priceChange: number;
}

export interface TokenSafety {
  mint: string;
  isHoneypot: boolean;
  /** True when mint authority is still active (context only, not an alarm). */
  mintAuthorityActive: boolean;
  developerAddress?: string;
  developerHoldingPercentage?: number;
}

/** A watched token's live state passed to the rules engine. */
export interface TokenState {
  mint: string;
  symbol: string;
  name: string;
  /** Main pool address. */
  poolAddress?: string;
  liquidityEvents: LiquidityEvent[];
  /** Reserve snapshots, newest last. */
  reserveHistory: PoolSnapshot[];
  holderSales: HolderSale[];
  tradeWindow?: TradeWindow;
  safety?: TokenSafety;
  now: number;
}
