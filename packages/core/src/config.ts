/**
 * All alarm thresholds live in this one config object (spec §5).
 * Change a threshold here and it changes everywhere; the README table
 * mirrors these values.
 */
export const ALARM_CONFIG = {
  /** A1: remove-liquidity events totalling >= this share of pool reserve within the window. */
  a1RemoveShareOfReserve: 0.3,
  /** A1 window, minutes. */
  a1WindowMinutes: 60,
  /** A1 alternative trigger: reserve drop >= this share vs 60 min ago. */
  a1ReserveDropShare: 0.4,
  /** A1 reserve comparison window, minutes. */
  a1ReserveWindowMinutes: 60,

  /** A2: top-10 holder sells >= this share of its own balance within 60 min. */
  a2HolderSoldShare: 0.25,
  /** A2: developer sells >= this share of its own balance. */
  a2DevSoldShare: 0.1,
  /** A2 window, minutes. */
  a2WindowMinutes: 60,
  /** A2: red when the seller held >= this share of total supply. */
  a2RedSupplyShare: 0.05,

  /** A3 window, minutes. */
  a3WindowMinutes: 15,
  /** A3: sell volume >= this multiple of buy volume. */
  a3SellToBuyRatio: 3,
  /** A3: price change <= this (fraction) to fire. */
  a3PriceDrop: -0.2,
  /** A3: red when price change <= this (fraction). */
  a3RedPriceDrop: -0.4,

  /** A4: honeypot -> red. Mint authority active -> context only, never an alarm. */

  /** Dedupe: one alert per token per code per this many minutes. */
  dedupeMinutes: 30,
  /** Watcher cap: max distinct tokens watched across all users (spec §4.1). */
  maxWatchedTokens: 25,
  /** Quote cache, seconds (spec §5.1). */
  quoteCacheSeconds: 30,
  /** Quote is stale for signing after this many seconds (spec §6). */
  quoteStaleSeconds: 20,
  /** Price impact above this share requires the "I understand" checkbox. */
  highPriceImpact: 0.15,
} as const;

export type AlarmConfig = typeof ALARM_CONFIG;
