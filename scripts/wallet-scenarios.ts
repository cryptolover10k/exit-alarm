/**
 * 100 wallet scenarios for Exit Alarm (feedback run, 2026-12-18).
 *
 * Every scenario is simulated and deterministic: fixed clock, mocked
 * market/pool/holder data, no network, no real wallets, no funds.
 * Scenarios import the real logic — packages/core rules, exit-value
 * math, dedupe, Telegram formatting, the CoinGecko client's parsers
 * (mock fetch), and the db mute check (mock pool) — so a pass means
 * the shipped code paths behave as expected, not a reimplementation.
 *
 * Run: npm run scenarios:wallets
 * Exit code is 1 when any scenario fails. Failures are findings:
 * the expected column states the behaviour a wallet owner should
 * get, so a FAIL line is a bug or a design gap to review, recorded
 * in docs/FEEDBACK-100-WALLET-SCENARIOS.md.
 */
import {
  exitValueUsd,
  formatAlertMessage,
  runRules,
  shouldAlert,
  valueGapShare,
  valueGapUsd,
} from "../packages/core/src/index.js";
import type { Alert, TokenState } from "../packages/core/src/index.js";
import { CoinGeckoClient } from "../packages/cg/src/client.js";
import { isMuted } from "../packages/db/src/index.js";

const NOW = Date.UTC(2026, 11, 18, 8, 0, 0);
const MIN = 60_000;

let mintSeq = 0;
function token(overrides: Partial<TokenState> = {}): TokenState {
  mintSeq += 1;
  return {
    mint: `ScenarioMint${mintSeq}1111111111111111111111111`,
    symbol: `SC${mintSeq}`,
    name: `Scenario Token ${mintSeq}`,
    poolAddress: "ScenarioPool11111111111111111111111111111",
    liquidityEvents: [],
    reserveHistory: [{ poolAddress: "p", reserveUsd: 10_000, at: NOW }],
    holderSales: [],
    safety: { mint: "m", isHoneypot: false, mintAuthorityActive: false },
    now: NOW,
    ...overrides,
  };
}

/** Removal of `usd` that happened `minsAgo` minutes before NOW. */
function removal(usd: number, minsAgo: number, tx = "txscenario") {
  return { type: "remove" as const, valueUsd: usd, timestamp: (NOW - minsAgo * MIN) / 1000, tx };
}
function reserve(usd: number, minsAgo = 0) {
  return { poolAddress: "p", reserveUsd: usd, at: NOW - minsAgo * MIN };
}
function sale(opts: {
  dev?: boolean;
  supply?: number;
  fraction: number;
  usd?: number;
  minsAgo?: number;
  txs?: string[];
}) {
  return {
    holderAddress: opts.dev ? "DevWallet111" : "HolderWallet111",
    isDeveloper: opts.dev ?? false,
    supplyShareBefore: opts.supply ?? 0.02,
    soldFractionOfBalance: opts.fraction,
    soldUsd: opts.usd ?? 5_000,
    txs: opts.txs ?? ["txsale"],
    at: NOW - (opts.minsAgo ?? 10) * MIN,
  };
}
function window_(buy: number, sell: number, priceChange: number, mins = 15, endMinsAgo = 0) {
  return {
    windowStart: NOW - (endMinsAgo + mins) * MIN,
    windowEnd: NOW - endMinsAgo * MIN,
    buyVolumeUsd: buy,
    sellVolumeUsd: sell,
    priceChange,
  };
}
const codes = (alerts: Alert[]) => alerts.map((a) => `${a.code}:${a.level}`).join(",") || "none";
const walletCodes = (tokens: TokenState[]) =>
  tokens.flatMap((t) => runRules(t).map((a) => a.code)).sort().join(",") || "none";

interface Scenario {
  id: string;
  category: string;
  name: string;
  expected: string;
  run: () => string | Promise<string>;
}
const S: Scenario[] = [];
const add = (id: string, category: string, name: string, expected: string, run: Scenario["run"]) =>
  S.push({ id, category, name, expected, run });

// ---------------------------------------------------------------------------
// A. Healthy / quiet wallets — must produce NO alarm (false-positive guard)
// ---------------------------------------------------------------------------
const A = "A. Healthy wallets (no alarm)";
add("A01", A, "single healthy token, stable reserve", "none", () => codes(runRules(token())));
add("A02", A, "liquidity being added, reserve growing", "none", () =>
  codes(runRules(token({
    reserveHistory: [reserve(8_000, 60), reserve(10_000)],
    liquidityEvents: [{ type: "add", valueUsd: 2_000, timestamp: (NOW - 5 * MIN) / 1000 }],
  }))));
add("A03", A, "small 5% liquidity removal (LP rebalancing)", "none", () =>
  codes(runRules(token({ reserveHistory: [reserve(9_500)], liquidityEvents: [removal(500, 5)] }))));
add("A04", A, "ordinary dip: sells 2x buys, price -10%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 2_000, -0.1) }))));
add("A05", A, "developer sells 5% of balance", "none", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.05 })] }))));
add("A06", A, "top holder sells 20% of balance", "none", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.2 })] }))));
add("A07", A, "mint authority active only (context, not alarm)", "none", () =>
  codes(runRules(token({ safety: { mint: "m", isHoneypot: false, mintAuthorityActive: true } }))));
add("A08", A, "no safety data available for token", "none", () =>
  codes(runRules(token({ safety: undefined }))));
add("A09", A, "brand-new token, no pool data at all", "none", () =>
  codes(runRules(token({ reserveHistory: [], poolAddress: undefined }))));
add("A10", A, "buying pressure: buys 5x sells, price +15%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(5_000, 1_000, 0.15) }))));
add("A11", A, "reserve drifts down 10% over an hour", "none", () =>
  codes(runRules(token({ reserveHistory: [reserve(10_000, 60), reserve(9_000)] }))));
add("A12", A, "big removal 2h ago, reserve since recovered", "none", () =>
  codes(runRules(token({
    reserveHistory: [reserve(10_000, 60), reserve(10_000)],
    liquidityEvents: [removal(8_000, 120)],
  }))));

// ---------------------------------------------------------------------------
// B. A1 — liquidity pulled
// ---------------------------------------------------------------------------
const B = "B. A1 liquidity pulls";
add("B01", B, "exactly 30% removed (boundary, inclusive)", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(7_000)], liquidityEvents: [removal(3_000, 3)] }))));
add("B02", B, "29% removed (just under threshold)", "none", () =>
  codes(runRules(token({ reserveHistory: [reserve(7_100)], liquidityEvents: [removal(2_900, 3)] }))));
add("B03", B, "31% removed (just over threshold)", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(6_900)], liquidityEvents: [removal(3_100, 3)] }))));
add("B04", B, "50% removed in 3 minutes, fact says 50%", "A1:red 50%", () => {
  const a = runRules(token({ reserveHistory: [reserve(5_000)], liquidityEvents: [removal(5_000, 3)] }));
  return `${codes(a)} ${a[0]?.facts[0].match(/\d+%/)?.[0] ?? "?"}`;
});
add("B05", B, "100% pull, pool drained to dust", "A1:red 100%", () => {
  const a = runRules(token({ reserveHistory: [reserve(0.00000356)], liquidityEvents: [removal(34.45, 3)] }));
  return `${codes(a)} ${a[0]?.facts[0].match(/\d+%/)?.[0] ?? "?"}`;
});
add("B06", B, "two removals 15% + 15% inside the hour", "A1:red", () =>
  codes(runRules(token({
    reserveHistory: [reserve(7_000)],
    liquidityEvents: [removal(1_500, 50, "t1"), removal(1_500, 5, "t2")],
  }))));
add("B07", B, "20% removed now + 20% removed 61 min ago", "none", () =>
  codes(runRules(token({
    reserveHistory: [reserve(6_000, 60), reserve(6_000)],
    liquidityEvents: [removal(2_000, 61, "t1"), removal(2_000, 5, "t2")],
  }))));
add("B08", B, "40% removed exactly 60 min ago (window edge)", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(6_000)], liquidityEvents: [removal(4_000, 60)] }))));
add("B09", B, "40% removed 60 min 1 s ago (just outside)", "none", () =>
  codes(runRules(token({
    reserveHistory: [reserve(6_000, 60), reserve(6_000)],
    liquidityEvents: [{ type: "remove", valueUsd: 4_000, timestamp: (NOW - 60 * MIN - 1000) / 1000 }],
  }))));
add("B10", B, "removal timestamped in the future (clock skew)", "none", () =>
  codes(runRules(token({ liquidityEvents: [removal(9_000, -5)] }))));
add("B11", B, "large add-liquidity event only", "none", () =>
  codes(runRules(token({
    liquidityEvents: [{ type: "add", valueUsd: 9_000, timestamp: (NOW - 3 * MIN) / 1000 }],
  }))));
add("B12", B, "reserve fell exactly 40% vs 60 min ago, no events", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(10_000, 60), reserve(6_000)] }))));
add("B13", B, "reserve fell 39% vs 60 min ago", "none", () =>
  codes(runRules(token({ reserveHistory: [reserve(10_000, 60), reserve(6_100)] }))));
add("B14", B, "reserve fell 90% with no removal events indexed", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(10_000, 60), reserve(1_000)] }))));
add("B15", B, "small removal + 50% reserve drop (trigger 2)", "A1:red", () =>
  codes(runRules(token({
    reserveHistory: [reserve(10_000, 60), reserve(5_000)],
    liquidityEvents: [removal(1_000, 5)],
  }))));
add("B16", B, "dust pool: $3 of $10 removed (30%)", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(7)], liquidityEvents: [removal(3, 3)] }))));
add("B17", B, "large pool: $3M of $10M removed (30%)", "A1:red", () =>
  codes(runRules(token({ reserveHistory: [reserve(7_000_000)], liquidityEvents: [removal(3_000_000, 3)] }))));
add("B18", B, "removal seen but no reserve snapshot (share unknown)", "A1:red share-not-claimed", () => {
  const a = runRules(token({ reserveHistory: [], liquidityEvents: [removal(5_000, 3)] }));
  const claimed = /\d+% of the pool/.test(a[0]?.facts[0] ?? "") ? "share-claimed" : "share-not-claimed";
  return `${codes(a)} ${claimed}`;
});
add("B19", B, "only reserve snapshots are 3 days apart (stale compare)", "none", () =>
  codes(runRules(token({ reserveHistory: [reserve(10_000, 3 * 24 * 60), reserve(5_000)] }))));
add("B20", B, "ten small removals totalling 40%, tx links capped at 3", "A1:red txs=3", () => {
  const events = Array.from({ length: 10 }, (_, i) => removal(400, 55 - i * 5, `tx${i}`));
  const a = runRules(token({ reserveHistory: [reserve(6_000)], liquidityEvents: events }));
  return `${codes(a)} txs=${a[0]?.txs.length ?? 0}`;
});

// ---------------------------------------------------------------------------
// C. A2 — big holder / developer selling
// ---------------------------------------------------------------------------
const C = "C. A2 big-holder sells";
add("C01", C, "developer sells exactly 10% (boundary)", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.1 })] }))));
add("C02", C, "developer sells 9.9%", "none", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.099 })] }))));
add("C03", C, "developer sells entire balance", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 1 })] }))));
add("C04", C, "holder sells exactly 25%, holds 2% of supply", "A2:amber", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.25, supply: 0.02 })] }))));
add("C05", C, "holder sells 24.9%", "none", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.249 })] }))));
add("C06", C, "holder sells 25%, holds exactly 5% of supply", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.25, supply: 0.05 })] }))));
add("C07", C, "holder sells 25%, holds 4.9% of supply", "A2:amber", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.25, supply: 0.049 })] }))));
add("C08", C, "whale (10% supply) sells 60%", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.6, supply: 0.1 })] }))));
add("C09", C, "developer sold 50% but 61 min ago", "none", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.5, minsAgo: 61 })] }))));
add("C10", C, "developer sold 20% exactly 60 min ago (window edge)", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.2, minsAgo: 60 })] }))));
add("C11", C, "sale timestamped in the future", "none", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.5, minsAgo: -5 })] }))));
add("C12", C, "two holders each sell 20% (40% combined)", "none", () =>
  codes(runRules(token({ holderSales: [sale({ fraction: 0.2 }), sale({ fraction: 0.2 })] }))));
add("C13", C, "amber holder sale listed before developer exit", "A2:red", () =>
  codes(runRules(token({
    holderSales: [sale({ fraction: 0.25, supply: 0.02 }), sale({ dev: true, fraction: 0.9 })],
  }))));
add("C14", C, "developer sells 15% worth only $10 (no USD floor)", "A2:red", () =>
  codes(runRules(token({ holderSales: [sale({ dev: true, fraction: 0.15, usd: 10 })] }))));
add("C15", C, "data glitch: sold fraction reported as 150%", "A2:red fact<=100%", () => {
  const a = runRules(token({ holderSales: [sale({ dev: true, fraction: 1.5 })] }));
  const pct = Number(a[0]?.facts[0].match(/(\d+)%/)?.[1] ?? 0);
  return `${codes(a)} fact${pct <= 100 ? "<=100%" : `=${pct}%`}`;
});
add("C16", C, "qualifying sale with no tx signatures known", "A2:amber txs=0", () => {
  const a = runRules(token({ holderSales: [sale({ fraction: 0.3, txs: [] })] }));
  return `${codes(a)} txs=${a[0]?.txs.length ?? 0}`;
});

// ---------------------------------------------------------------------------
// D. A3 — heavy sell pressure
// ---------------------------------------------------------------------------
const D = "D. A3 sell pressure";
add("D01", D, "sells exactly 3x buys, price exactly -20%", "A3:amber", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 3_000, -0.2) }))));
add("D02", D, "sells 2.99x buys, price -30%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 2_990, -0.3) }))));
add("D03", D, "sells 5x buys, price -19.9%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 5_000, -0.199) }))));
add("D04", D, "price exactly -40% (red boundary)", "A3:red", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 5_000, -0.4) }))));
add("D05", D, "price -39.9% stays amber", "A3:amber", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 5_000, -0.399) }))));
add("D06", D, "crash: sells 10x buys, price -80%", "A3:red", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 10_000, -0.8) }))));
add("D07", D, "zero buy volume, heavy sells, price -50%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(0, 10_000, -0.5) }))));
add("D08", D, "price -30% but buys exceed sells", "none", () =>
  codes(runRules(token({ tradeWindow: window_(5_000, 1_000, -0.3) }))));
add("D09", D, "30-minute window (longer than the 15-min rule)", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 5_000, -0.3, 30) }))));
add("D10", D, "16-minute window (inside 1-min tolerance)", "A3:amber", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 3_000, -0.2, 16) }))));
add("D11", D, "qualifying window that ended 2 hours ago (stale)", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1_000, 5_000, -0.3, 15, 120) }))));
add("D12", D, "dust volumes: $3 sells vs $1 buys, price -25%", "none", () =>
  codes(runRules(token({ tradeWindow: window_(1, 3, -0.25) }))));
add("D13", D, "data glitch: price change reported as -150%", "A3:red fact<=100%", () => {
  const a = runRules(token({ tradeWindow: window_(1_000, 5_000, -1.5) }));
  const pct = Number(a[0]?.facts[1].match(/(\d+)%/)?.[1] ?? 0);
  return `${codes(a)} fact${pct <= 100 ? "<=100%" : `=${pct}%`}`;
});
add("D14", D, "no trade window data", "none", () =>
  codes(runRules(token({ tradeWindow: undefined }))));

// ---------------------------------------------------------------------------
// E. A4 — honeypot / safety, incl. CoinGecko string parsing (mock fetch)
// ---------------------------------------------------------------------------
const E = "E. A4 honeypot & CoinGecko parsing";
function cgClient(body: unknown) {
  return new CoinGeckoClient({
    apiKey: "scenario-test-key",
    fetchImpl: (async () => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => body,
    })) as unknown as typeof fetch,
  });
}
const infoBody = (attrs: Record<string, unknown>) => ({
  data: { attributes: { name: "Scenario", symbol: "SC", decimals: 6, ...attrs } },
});
async function a4FromCg(attrs: Record<string, unknown>): Promise<string> {
  const info = await cgClient(infoBody(attrs)).tokenInfo("ScenarioMint");
  return codes(runRules(token({
    safety: { mint: "m", isHoneypot: info.isHoneypot, mintAuthorityActive: info.mintAuthorityActive },
  })));
}
add("E01", E, "CoinGecko is_honeypot 'true'", "A4:red", () => a4FromCg({ is_honeypot: "true" }));
add("E02", E, "CoinGecko is_honeypot 'false'", "none", () => a4FromCg({ is_honeypot: "false" }));
add("E03", E, "CoinGecko is_honeypot 'unknown' (live false-positive case)", "none", () =>
  a4FromCg({ is_honeypot: "unknown" }));
add("E04", E, "CoinGecko is_honeypot boolean true", "A4:red", () => a4FromCg({ is_honeypot: true }));
add("E05", E, "CoinGecko omits is_honeypot entirely", "none", () => a4FromCg({}));
add("E06", E, "mint_authority 'yes' + honeypot 'unknown'", "none", () =>
  a4FromCg({ is_honeypot: "unknown", mint_authority: "yes" }));
add("E07", E, "mint_authority 'no' parses as inactive", "mintAuthorityActive=false", async () => {
  const info = await cgClient(infoBody({ mint_authority: "no" })).tokenInfo("ScenarioMint");
  return `mintAuthorityActive=${info.mintAuthorityActive}`;
});
add("E08", E, "freeze_authority 'yes' parses, no alarm alone", "freeze=true none", async () => {
  const info = await cgClient(infoBody({ freeze_authority: "yes", is_honeypot: "false" }))
    .tokenInfo("ScenarioMint");
  return `freeze=${info.freezeAuthorityActive} ${await a4FromCg({ freeze_authority: "yes", is_honeypot: "false" })}`;
});
add("E09", E, "wallet balance row with no price and null symbol", "valueUsd=undefined", async () => {
  const rows = await cgClient({
    data: { attributes: { balances: [
      { address: "MintNoPrice", symbol: null, name: null, decimals: 9,
        balance_raw: "3892160188309", price_usd: null, value_usd: null },
    ] } },
  }).walletBalances("ScenarioWallet");
  return `valueUsd=${rows[0]?.valueUsd}`;
});
add("E10", E, "wallet balance row with dust value", "valueUsd~5e-9", async () => {
  const rows = await cgClient({
    data: { attributes: { balances: [
      { address: "MintDust", symbol: "DUST", name: "Dust", decimals: 6,
        balance_raw: "9", price_usd: "0.0005564664477", value_usd: "0.0000000050081980293" },
    ] } },
  }).walletBalances("ScenarioWallet");
  return `valueUsd~${rows[0]?.valueUsd?.toExponential(0)}`;
});

// ---------------------------------------------------------------------------
// F. Whole-wallet mixes (runRules per held token, aggregated)
// ---------------------------------------------------------------------------
const F = "F. Whole-wallet mixes";
const rug = () => token({ reserveHistory: [reserve(2_000)], liquidityEvents: [removal(8_000, 2)] });
const honeypot = () => token({ safety: { mint: "m", isHoneypot: true, mintAuthorityActive: false } });
add("F01", F, "wallet holds 1 token, it rugs", "A1", () => walletCodes([rug()]));
add("F02", F, "wallet holds 10 healthy tokens", "none", () =>
  walletCodes(Array.from({ length: 10 }, () => token())));
add("F03", F, "25 tokens, one is a honeypot", "A4", () =>
  walletCodes([...Array.from({ length: 24 }, () => token()), honeypot()]));
add("F04", F, "stablecoin-only wallet (USDC + USDT)", "none", () =>
  walletCodes([token({ symbol: "USDC" }), token({ symbol: "USDT" })]));
add("F05", F, "dust-only wallet: 20 tokens, tiny quiet pools", "none", () =>
  walletCodes(Array.from({ length: 20 }, () => token({ reserveHistory: [reserve(5)] }))));
add("F06", F, "5 no-price tokens with no market data", "none", () =>
  walletCodes(Array.from({ length: 5 }, () =>
    token({ reserveHistory: [], safety: undefined, poolAddress: undefined }))));
add("F07", F, "two held tokens rug at the same time", "A1,A1", () => walletCodes([rug(), rug()]));
add("F08", F, "one token trips all four alarms at once", "A1,A2,A3,A4", () =>
  walletCodes([token({
    reserveHistory: [reserve(2_000)],
    liquidityEvents: [removal(8_000, 2)],
    holderSales: [sale({ dev: true, fraction: 0.9 })],
    tradeWindow: window_(1_000, 9_000, -0.7),
    safety: { mint: "m", isHoneypot: true, mintAuthorityActive: true },
  })]));
add("F09", F, "one rug + one sell-pressure token", "A1,A3", () =>
  walletCodes([rug(), token({ tradeWindow: window_(1_000, 6_000, -0.35) })]));
add("F10", F, "empty wallet", "none", () => walletCodes([]));
add("F11", F, "50 tokens, 3 developer exits among them", "A2,A2,A2", () =>
  walletCodes([
    ...Array.from({ length: 47 }, () => token()),
    ...Array.from({ length: 3 }, () => token({ holderSales: [sale({ dev: true, fraction: 0.5 })] })),
  ]));
add("F12", F, "mixed: stable + honeypot + dev exit + healthy", "A2,A4", () =>
  walletCodes([
    token({ symbol: "USDC" }),
    honeypot(),
    token({ holderSales: [sale({ dev: true, fraction: 0.4 })] }),
    token(),
  ]));

// ---------------------------------------------------------------------------
// G. Delivery gating — dedupe (shouldAlert) and mute (isMuted, mock pool)
// ---------------------------------------------------------------------------
const G = "G. Delivery gating (dedupe/mute)";
add("G01", G, "first ever alert for token+code", "send", () =>
  shouldAlert(null, null, "red", NOW) ? "send" : "suppress");
add("G02", G, "repeat red 10 min after red", "suppress", () =>
  shouldAlert(NOW - 10 * MIN, "red", "red", NOW) ? "send" : "suppress");
add("G03", G, "repeat red 31 min after red", "send", () =>
  shouldAlert(NOW - 31 * MIN, "red", "red", NOW) ? "send" : "suppress");
add("G04", G, "amber escalates to red after 5 min", "send", () =>
  shouldAlert(NOW - 5 * MIN, "amber", "red", NOW) ? "send" : "suppress");
add("G05", G, "red then amber after 5 min (no downgrade spam)", "suppress", () =>
  shouldAlert(NOW - 5 * MIN, "red", "amber", NOW) ? "send" : "suppress");
add("G06", G, "repeat exactly at 30-min dedupe boundary", "send", () =>
  shouldAlert(NOW - 30 * MIN, "red", "red", NOW) ? "send" : "suppress");
function mockPool(rows: { muted_until: Date }[]) {
  return { query: async () => ({ rows }) } as never;
}
add("G07", G, "token muted for another hour", "muted", async () =>
  (await isMuted(mockPool([{ muted_until: new Date(Date.now() + 60 * MIN) }]), "W", "M"))
    ? "muted" : "not-muted");
add("G08", G, "mute expired / never muted", "not-muted", async () => {
  const expired = await isMuted(mockPool([{ muted_until: new Date(Date.now() - MIN) }]), "W", "M");
  const never = await isMuted(mockPool([]), "W", "M");
  return !expired && !never ? "not-muted" : "muted";
});

// ---------------------------------------------------------------------------
// H. Exit value / no-buyer honesty
// ---------------------------------------------------------------------------
const H = "H. Exit value & message honesty";
add("H01", H, "normal quote: shown $14.80, exit $4.10", "exit=4.1 gapShare~0.72", () => {
  const exit = exitValueUsd({ outUsd: 4.1, priceImpactPct: 0.03 });
  return `exit=${exit} gapShare~${valueGapShare(14.8, exit)?.toFixed(2)}`;
});
add("H02", H, "no route at any price (null quote)", "exit=null gap=null", () => {
  const exit = exitValueUsd(null);
  return `exit=${exit} gap=${valueGapUsd(14.8, exit)}`;
});
add("H03", H, "quote returns exactly $0 out", "exit=0 gapShare=1", () => {
  const exit = exitValueUsd({ outUsd: 0, priceImpactPct: 1 });
  return `exit=${exit} gapShare=${valueGapShare(14.8, exit)}`;
});
add("H04", H, "negative quote (bad data) rejected", "exit=null", () =>
  `exit=${exitValueUsd({ outUsd: -5, priceImpactPct: 0 })}`);
add("H05", H, "NaN quote (bad data) rejected", "exit=null", () =>
  `exit=${exitValueUsd({ outUsd: Number.NaN, priceImpactPct: 0 })}`);
add("H06", H, "exit value above shown value (price moved up)", "gapShare=0", () =>
  `gapShare=${valueGapShare(10, 12)}`);
function message(exitState?: "no-buyer" | "unknown") {
  return formatAlertMessage({
    alert: { level: "red", code: "A1", title: "Liquidity pulled",
      facts: ["72% of the pool was removed in 3 minutes."], txs: [], eventAt: NOW },
    tokenSymbol: "SCEN",
    mint: "ScenarioMint111111111111111111111111111111",
    userBalance: "1,000,000",
    shownUsd: "$14.80",
    exitUsd: null,
    exitState,
    when: "",
    appBaseUrl: "https://exitalarm.govmind.xyz",
    alertId: "scenario-alert",
  }).text;
}
add("H07", H, "confirmed no-buyer message says so", "says-no-buyer", () =>
  message("no-buyer").includes("no buyer at any price") ? "says-no-buyer" : "missing");
add("H08", H, "missing quote never presented as no-buyer", "does-not-claim-no-buyer", () =>
  message("unknown").includes("no buyer") ? "claims-no-buyer" : "does-not-claim-no-buyer");

// ---------------------------------------------------------------------------
async function main() {
  if (S.length !== 100) {
    console.error(`Scenario count is ${S.length}, expected exactly 100`);
    process.exit(2);
  }
  const byCategory = new Map<string, { pass: number; fail: number }>();
  const failures: string[] = [];
  for (const s of S) {
    let actual: string;
    try {
      actual = await s.run();
    } catch (err) {
      actual = `threw: ${err instanceof Error ? err.message : String(err)}`;
    }
    const pass = actual === s.expected;
    const bucket = byCategory.get(s.category) ?? { pass: 0, fail: 0 };
    if (pass) bucket.pass += 1; else bucket.fail += 1;
    byCategory.set(s.category, bucket);
    console.log(
      `${pass ? "PASS" : "FAIL"} ${s.id} [${s.category}] ${s.name} — expected ${s.expected}, got ${actual}`,
    );
    if (!pass) failures.push(`${s.id} ${s.name}: expected ${s.expected}, got ${actual}`);
  }
  console.log("\nCategory summary:");
  for (const [cat, b] of byCategory) {
    console.log(`  ${cat}: ${b.pass + b.fail} scenarios, ${b.pass} pass, ${b.fail} fail`);
  }
  const passed = S.length - failures.length;
  console.log(`\nTOTAL: ${S.length} scenarios, ${passed} pass, ${failures.length} fail`);
  if (failures.length > 0) {
    console.log("Failures (findings):");
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
