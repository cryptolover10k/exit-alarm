/**
 * find-backtests.ts — find real Solana tokens with large remove-liquidity
 * events in the last 30 days, for the Replay tab (spec §9).
 *
 * Uses the CoinGecko liquidity-events endpoint (Analyst+):
 *   GET /onchain/networks/solana/pools/{pool}/liquidity_events
 *
 * This is a STUB / documented starting point, not a finished finder:
 * CoinGecko has no "list pools with big removals" endpoint, so a real
 * finder needs a candidate pool list first (e.g. from recently-traded
 * tokens, the demo token's pool, or pools surfaced by the trades endpoint).
 * It is NOT run without a key: it exits with a clear error when
 * COINGECKO_API_KEY is missing. No token or pool is created here.
 *
 * Usage:
 *   COINGECKO_API_KEY=... npx tsx scripts/find-backtests.ts <pool-address> [pool-address ...]
 *
 * Output: for each pool, the remove events in the last 30 days with USD
 * value, timestamp and tx — the data the Replay tab needs. Store only the
 * fetched event data needed for the replay.
 */
const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const DAYS = 30;

interface LiquidityEventRow {
  type: string;
  valueUsd: number;
  timestamp: number;
  tx?: string;
}

async function fetchEvents(pool: string, apiKey: string): Promise<LiquidityEventRow[]> {
  const url = new URL(`${CG_BASE}/onchain/networks/solana/pools/${encodeURIComponent(pool)}/liquidity_events`);
  url.searchParams.set("limit", "100");
  const res = await fetch(url.toString(), {
    headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`CoinGecko liquidity_events for ${pool} failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as { data?: { attributes?: Record<string, unknown> }[] };
  return (json.data ?? []).map((row) => {
    const a = (row.attributes ?? {}) as Record<string, unknown>;
    const kind = String(a.kind ?? a.event_type ?? "");
    return {
      type: kind.toLowerCase().includes("add") ? "add" : "remove",
      valueUsd: Number(a.value_usd ?? a.amount_usd ?? 0),
      timestamp: Number(a.timestamp ?? a.block_timestamp ?? 0),
      tx: a.tx_hash ? String(a.tx_hash) : undefined,
    };
  });
}

async function main() {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) {
    console.error("COINGECKO_API_KEY is not set. Set it in .env — see .env.example.");
    process.exit(1);
  }
  const pools = process.argv.slice(2);
  if (pools.length === 0) {
    console.error(
      "Usage: COINGECKO_API_KEY=... npx tsx scripts/find-backtests.ts <pool-address> [...]\n" +
        "Note: this finder needs candidate pool addresses — CoinGecko has no endpoint that lists pools by removal size. " +
        "Start from pools you already know (e.g. the demo pool, or pools from recent trades).",
    );
    process.exit(1);
  }
  const since = Date.now() / 1000 - DAYS * 24 * 3600;
  for (const pool of pools) {
    const events = await fetchEvents(pool, apiKey);
    const removals = events.filter((e) => e.type === "remove" && e.timestamp >= since);
    const total = removals.reduce((s, e) => s + e.valueUsd, 0);
    console.log(`\nPool ${pool}`);
    console.log(`  remove events (last ${DAYS}d): ${removals.length}, total $${total.toLocaleString("en-US")}`);
    for (const e of removals.slice(0, 10)) {
      console.log(
        `    - $${e.valueUsd.toLocaleString("en-US")} at ${new Date(e.timestamp * 1000).toISOString()}${e.tx ? ` tx ${e.tx}` : ""}`,
      );
    }
    if (removals.length === 0) {
      console.log("  No large removals found in this window for this pool.");
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
