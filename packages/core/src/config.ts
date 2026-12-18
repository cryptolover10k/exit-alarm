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
  /**
   * A1: the "before" reserve snapshot must be no older than this many
   * minutes (2x the comparison window) for trigger 2 to fire, and a
   * snapshot older than this cannot support a removed-share claim.
   * Without this, snapshots days apart fire claiming a fall "in the
   * last 60 minutes" (finding B19).
   */
  a1ReserveSnapshotMaxAgeMinutes: 120,
  /** A1: the "now" reserve snapshot must be this fresh for trigger 2. */
  a1ReserveLatestMaxAgeMinutes: 30,
  /**
   * A1: when no usable reserve snapshot exists the removed share is
   * unknown, so trigger 1 fires on removed value alone at/above this
   * USD floor and the fact line states no percentage (finding B18).
   */
  a1NoSnapshotMinRemovedUsd: 100,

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
  /**
   * A3: minimum sell volume (USD) in the window. Without a floor, a few
   * dollars of trades on a dust pool manufactures an alarm (finding D12).
   */
  a3MinSellVolumeUsd: 100,
  /**
   * A3: the trade window must have ended within this many minutes,
   * matching the "last 15 minutes" the fact line claims (finding D11).
   */
  a3MaxWindowAgeMinutes: 15,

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
