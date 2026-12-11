/**
 * Exit-value math (spec §5.1) and the dedupe rule (spec §5).
 */

/** Result of a Jupiter quote for selling a whole balance to USDC. */
export interface ExitQuote {
  /** USDC out, in whole USDC (6 decimals already applied by the caller). */
  outUsd: number;
  /** Price impact as a fraction, e.g. 0.03 = 3%. */
  priceImpactPct: number;
  /** Human route description, e.g. "TEST -> USDC via Raydium". */
  route?: string;
}

/**
 * exitValueUsd = Jupiter quote `outAmount` for selling the user's entire
 * balance to USDC. Returns null when there is no route: "No buyer at any
 * price right now" (spec §5.1).
 */
export function exitValueUsd(quote: ExitQuote | null): number | null {
  if (!quote) return null;
  if (!Number.isFinite(quote.outUsd) || quote.outUsd < 0) return null;
  return quote.outUsd;
}

/** Shown value minus exit value, in USD. Positive means you lose that much. */
export function valueGapUsd(shownUsd: number, exitUsd: number | null): number | null {
  if (exitUsd === null) return null;
  return shownUsd - exitUsd;
}

/** Gap as a share of shown value (0-1), or null when it cannot be computed. */
export function valueGapShare(shownUsd: number, exitUsd: number | null): number | null {
  if (exitUsd === null || shownUsd <= 0) return null;
  return Math.max(0, (shownUsd - exitUsd) / shownUsd);
}

/**
 * Dedupe rule (spec §5): one alert per token per code per 30 min.
 * Amber -> red escalates immediately, even inside the dedupe window.
 *
 * @param lastAlertAt ms epoch of the last alert for this token+code, or null
 * @param lastLevel level of that last alert
 * @param newLevel level of the alert now being considered
 * @param now ms epoch
 * @param dedupeMinutes window from ALARM_CONFIG (default 30)
 */
export function shouldAlert(
  lastAlertAt: number | null,
  lastLevel: "red" | "amber" | null,
  newLevel: "red" | "amber",
  now: number,
  dedupeMinutes = 30,
): boolean {
  if (lastAlertAt === null) return true;
  // Amber -> red escalates immediately.
  if (lastLevel === "amber" && newLevel === "red") return true;
  return now - lastAlertAt >= dedupeMinutes * 60_000;
}
