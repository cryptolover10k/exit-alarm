/**
 * Alarm rules A1–A4 (spec §5). Pure functions: inputs are fetched data
 * and `now`; outputs are `Alert | null`. Thresholds come from config.ts.
 */
import { ALARM_CONFIG as C } from "./config.js";
import type {
  Alert,
  LiquidityEvent,
  PoolSnapshot,
  TokenState,
} from "./types.js";

const MIN = 60_000;

function solscanTx(tx: string): string {
  return `https://solscan.io/tx/${tx}`;
}

function sumRemovals(events: LiquidityEvent[], fromMs: number, toMs: number): number {
  return events
    .filter((e) => e.type === "remove" && e.timestamp * 1000 >= fromMs && e.timestamp * 1000 <= toMs)
    .reduce((sum, e) => sum + e.valueUsd, 0);
}

function latestReserveBefore(history: PoolSnapshot[], atMs: number): PoolSnapshot | undefined {
  let best: PoolSnapshot | undefined;
  for (const s of history) {
    if (s.at <= atMs && (!best || s.at > best.at)) best = s;
  }
  return best;
}

/**
 * A1 — Liquidity pulled (red).
 * Fires when remove-liquidity events on the main pool total >= 30% of pool
 * reserve within 60 min, OR reserve drops >= 40% vs 60 min ago.
 */
export function ruleA1(state: TokenState): Alert | null {
  const now = state.now;
  const windowStart = now - C.a1WindowMinutes * MIN;
  const removedUsd = sumRemovals(state.liquidityEvents, windowStart, now);
  const latest = latestReserveBefore(state.reserveHistory, now);
  const reserveUsd = latest?.reserveUsd ?? 0;

  // Share of the reserve as it stood BEFORE the removals: the current
  // reserve is what's LEFT after the pull, so removed / (current + removed).
  // Dividing by the current reserve was wrong — the EATEST 100% pull
  // (2026-12-12) left a $0.00000356 reserve and produced "968660973%".
  const beforeUsd = reserveUsd + removedUsd;
  const removedShare = beforeUsd > 0 ? Math.min(1, removedUsd / beforeUsd) : 0;
  const removedEvents = state.liquidityEvents.filter(
    (e) => e.type === "remove" && e.timestamp * 1000 >= windowStart && e.timestamp * 1000 <= now,
  );

  // The removed share is only knowable with a reasonably fresh reserve
  // snapshot. Without one, removed/(0+removed) invents "100% of the pool
  // was removed" (finding B18): fire on removed value alone and state no
  // percentage.
  const shareKnown =
    latest !== undefined && now - latest.at <= C.a1ReserveSnapshotMaxAgeMinutes * MIN;

  // Trigger 1: removals >= 30% of reserve within 60 min (or, share
  // unknown, removals at/above the no-snapshot USD floor).
  const trigger1 =
    removedEvents.length > 0 &&
    (shareKnown
      ? removedShare >= C.a1RemoveShareOfReserve
      : removedUsd >= C.a1NoSnapshotMinRemovedUsd);
  if (trigger1) {
    const first = Math.min(...removedEvents.map((e) => e.timestamp * 1000));
    const last = Math.max(...removedEvents.map((e) => e.timestamp * 1000));
    const minutes = Math.max(1, Math.round((last - first) / MIN));
    const span = `${minutes} minute${minutes === 1 ? "" : "s"}`;
    return {
      level: "red",
      code: "A1",
      title: "Liquidity pulled",
      facts: [
        shareKnown
          ? `${Math.round(removedShare * 100)}% of the pool was removed in ${span}.`
          : `Liquidity was removed from the pool in ${span}. The pool size is unknown right now, so the share removed can't be stated.`,
        `Removed about $${removedUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} from the pool.`,
      ],
      txs: removedEvents
        .map((e) => e.tx)
        .filter((t): t is string => Boolean(t))
        .slice(0, 3)
        .map(solscanTx),
      eventAt: last,
    };
  }

  // Trigger 2: reserve dropped >= 40% vs 60 min ago. Both snapshots must
  // be fresh enough to support the claim: without a freshness limit,
  // snapshots days apart fire claiming a fall "in the last 60 minutes"
  // after a watcher restart or data gap (finding B19).
  const before = latestReserveBefore(
    state.reserveHistory,
    now - C.a1ReserveWindowMinutes * MIN,
  );
  const beforeFresh =
    before !== undefined && before.at >= now - C.a1ReserveSnapshotMaxAgeMinutes * MIN;
  const latestFresh =
    latest !== undefined && now - latest.at <= C.a1ReserveLatestMaxAgeMinutes * MIN;
  if (latest && before && beforeFresh && latestFresh && before.reserveUsd > 0) {
    const drop = (before.reserveUsd - latest.reserveUsd) / before.reserveUsd;
    if (drop >= C.a1ReserveDropShare) {
      const spanMinutes = Math.max(1, Math.round((latest.at - before.at) / MIN));
      return {
        level: "red",
        code: "A1",
        title: "Liquidity pulled",
        facts: [
          `Pool liquidity fell ${Math.round(Math.min(1, drop) * 100)}% in the last ${spanMinutes} minutes.`,
          `Pool liquidity was about $${before.reserveUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} and is now about $${latest.reserveUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}.`,
        ],
        txs: removedEvents
          .map((e) => e.tx)
          .filter((t): t is string => Boolean(t))
          .slice(0, 3)
          .map(solscanTx),
        eventAt: now,
      };
    }
  }

  return null;
}

/**
 * A2 — Big holder selling.
 * A top-10 holder (excluding pool/exchange accounts) or the developer sells
 * >= 25% of its balance within 60 min (developer: >= 10%).
 * Red if the seller is the developer or held >= 5% of supply, else amber.
 */
export function ruleA2(state: TokenState): Alert | null {
  const windowStart = state.now - C.a2WindowMinutes * MIN;
  const sales = state.holderSales.filter((s) => s.at >= windowStart && s.at <= state.now);
  // Evaluate every qualifying sale and report the most severe. Returning
  // the first match let list ordering decide severity — an amber holder
  // sale listed before a developer exit under-reported as amber
  // (finding C13).
  const qualifying = sales.filter((sale) => {
    const threshold = sale.isDeveloper ? C.a2DevSoldShare : C.a2HolderSoldShare;
    return sale.soldFractionOfBalance >= threshold;
  });
  if (qualifying.length === 0) return null;
  const severity = (sale: (typeof qualifying)[number]): number =>
    (sale.isDeveloper || sale.supplyShareBefore >= C.a2RedSupplyShare ? 2 : 0) +
    (sale.isDeveloper ? 1 : 0);
  const sale = [...qualifying].sort(
    (a, b) =>
      severity(b) - severity(a) || b.soldFractionOfBalance - a.soldFractionOfBalance,
  )[0];
  const who = sale.isDeveloper ? "The developer" : "A top holder";
  const isRed = sale.isDeveloper || sale.supplyShareBefore >= C.a2RedSupplyShare;
  // Clamp for display: bad upstream data must not print "sold 150% of
  // their balance" (finding C15).
  const soldPct = Math.round(Math.min(1, Math.max(0, sale.soldFractionOfBalance)) * 100);
  return {
    level: isRed ? "red" : "amber",
    code: "A2",
    title: "Big holder selling",
    facts: [
      `${who} sold ${soldPct}% of their balance in the last ${C.a2WindowMinutes} minutes.`,
      `That is about $${sale.soldUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} sold.`,
    ],
    txs: sale.txs.slice(0, 3).map(solscanTx),
    eventAt: sale.at,
  };
}

/**
 * A3 — Heavy sell pressure (amber, red if price -40% or worse).
 * Last 15 min: sell volume >= 3x buy volume AND price -20% or worse.
 */
export function ruleA3(state: TokenState): Alert | null {
  const w = state.tradeWindow;
  if (!w) return null;
  if (w.windowEnd - w.windowStart > C.a3WindowMinutes * MIN + MIN) return null;
  // Recency: the fact line claims "the last 15 minutes", so a window that
  // ended long ago must not fire (finding D11). A small future tolerance
  // covers clock skew between the data source and this clock.
  if (state.now - w.windowEnd > C.a3MaxWindowAgeMinutes * MIN) return null;
  if (w.windowEnd - state.now > MIN) return null;
  if (w.buyVolumeUsd <= 0) return null;
  // Volume floor: a few dollars of dust-pool trades must not manufacture
  // an alarm (finding D12).
  if (w.sellVolumeUsd < C.a3MinSellVolumeUsd) return null;
  if (w.sellVolumeUsd < C.a3SellToBuyRatio * w.buyVolumeUsd) return null;
  if (w.priceChange > C.a3PriceDrop) return null;

  const ratio = w.sellVolumeUsd / w.buyVolumeUsd;
  // Clamp for display: bad upstream data must not print "Price fell 150%"
  // (finding D13).
  const fellPct = Math.min(100, Math.abs(Math.round(w.priceChange * 100)));
  return {
    level: w.priceChange <= C.a3RedPriceDrop ? "red" : "amber",
    code: "A3",
    title: "Heavy sell pressure",
    facts: [
      `Sell volume was ${ratio.toFixed(1)}x buy volume in the last ${C.a3WindowMinutes} minutes.`,
      `Price fell ${fellPct}% in the same window.`,
    ],
    txs: [],
    eventAt: w.windowEnd,
  };
}

/**
 * A4 — Can't sell / can be diluted.
 * is_honeypot = true -> red. Mint authority active -> context only,
 * never an alarm (returns null; callers surface it as a context line).
 */
export function ruleA4(state: TokenState): Alert | null {
  if (state.safety?.isHoneypot) {
    return {
      level: "red",
      code: "A4",
      title: "Can't sell",
      facts: [
        "This token is flagged as a honeypot: sells may be blocked.",
        "Check the token details before trying to sell.",
      ],
      txs: [],
      eventAt: state.now,
    };
  }
  return null;
}

/** Run all rules over a token state, in A1..A4 order. */
export function runRules(state: TokenState): Alert[] {
  return [ruleA1(state), ruleA2(state), ruleA3(state), ruleA4(state)].filter(
    (a): a is Alert => a !== null,
  );
}
