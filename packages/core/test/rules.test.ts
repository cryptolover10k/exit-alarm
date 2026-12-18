import { describe, it, expect } from "vitest";
import {
  ALARM_CONFIG as C,
  ruleA1,
  ruleA2,
  ruleA3,
  ruleA4,
  runRules,
  exitValueUsd,
  valueGapUsd,
  valueGapShare,
  shouldAlert,
  escapeMarkdownV2,
  shortAddress,
  formatAlertMessage,
} from "../src/index.js";
import type { TokenState } from "../src/index.js";

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const MIN = 60_000;

function baseState(overrides: Partial<TokenState> = {}): TokenState {
  return {
    mint: "7xKXtestMint1111111111111111111111111111111",
    symbol: "TEST",
    name: "Test Token",
    poolAddress: "PoolAddr111111111111111111111111111111111",
    liquidityEvents: [],
    reserveHistory: [],
    holderSales: [],
    now: NOW,
    ...overrides,
  };
}

describe("A1 — Liquidity pulled", () => {
  it("fires red when removals total >= 30% of reserve within 60 min", () => {
    const alert = ruleA1(
      baseState({
        // Reserve is what's LEFT after the pull: 7,000 left + 3,000 removed
        // = 10,000 before, so the share is exactly 30%.
        reserveHistory: [{ poolAddress: "p", reserveUsd: 7_000, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 3_000, timestamp: (NOW - 3 * MIN) / 1000, tx: "txaaa111" },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("red");
    expect(alert!.code).toBe("A1");
    expect(alert!.txs).toEqual(["https://solscan.io/tx/txaaa111"]);
  });

  it("fires at exactly 30% (boundary, inclusive)", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 7_000, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 1_500, timestamp: (NOW - 50 * MIN) / 1000, tx: "t1" },
          { type: "remove", valueUsd: 1_500, timestamp: (NOW - 5 * MIN) / 1000, tx: "t2" },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.txs).toHaveLength(2);
  });

  it("does not fire at 29% removed", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 7_100, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 2_900, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("a 100% pull of a drained pool reports 100%, not a nonsense share", () => {
    // Live EATEST case 2026-12-12: removed $34.45, reserve left $0.00000356.
    // Dividing by the current reserve gave "968660973%".
    const alert = ruleA1(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 0.00000356, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 34.45, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.facts[0]).toContain("100% of the pool was removed");
    expect(alert!.facts[1]).toContain("$34");
  });

  it("ignores removals older than 60 min", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 10_000, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 9_000, timestamp: (NOW - 61 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("ignores add-liquidity events", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 10_000, at: NOW }],
        liquidityEvents: [
          { type: "add", valueUsd: 9_000, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("fires on a >= 40% reserve drop vs 60 min ago even without removal events", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [
          { poolAddress: "p", reserveUsd: 10_000, at: NOW - 60 * MIN },
          { poolAddress: "p", reserveUsd: 5_500, at: NOW },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("red");
    expect(alert!.facts[0]).toContain("45%");
  });

  it("does not fire on a 39% reserve drop", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [
          { poolAddress: "p", reserveUsd: 10_000, at: NOW - 60 * MIN },
          { poolAddress: "p", reserveUsd: 6_100, at: NOW },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("does not fire with no reserve data at all", () => {
    expect(ruleA1(baseState())).toBeNull();
  });

  it("removal with no reserve snapshot fires without claiming a share (B18)", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [],
        liquidityEvents: [
          { type: "remove", valueUsd: 5_000, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("red");
    expect(alert!.facts[0]).not.toMatch(/\d+% of the pool/);
    expect(alert!.facts[1]).toContain("$5,000");
  });

  it("small removal with no reserve snapshot stays silent (B18 floor)", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [],
        liquidityEvents: [
          { type: "remove", valueUsd: 50, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("does not compare reserve snapshots days apart (B19)", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [
          { poolAddress: "p", reserveUsd: 10_000, at: NOW - 3 * 24 * 60 * MIN },
          { poolAddress: "p", reserveUsd: 5_000, at: NOW },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("reserve-drop fact states the actual snapshot span (B19)", () => {
    const alert = ruleA1(
      baseState({
        reserveHistory: [
          { poolAddress: "p", reserveUsd: 10_000, at: NOW - 90 * MIN },
          { poolAddress: "p", reserveUsd: 5_000, at: NOW },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.facts[0]).toContain("50%");
    expect(alert!.facts[0]).toContain("90 minutes");
  });
});

describe("A2 — Big holder selling", () => {
  it("fires red when the developer sells >= 10% of balance", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Dev111",
            isDeveloper: true,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.1,
            soldUsd: 5_000,
            txs: ["txdev1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("red");
    expect(alert!.code).toBe("A2");
  });

  it("does not fire when the developer sells 9%", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Dev111",
            isDeveloper: true,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.09,
            soldUsd: 5_000,
            txs: ["txdev1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("fires amber for a top holder selling 25% with < 5% of supply", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Holder111",
            isDeveloper: false,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.25,
            soldUsd: 8_000,
            txs: ["txh1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("amber");
  });

  it("fires red for a top holder selling 25% with >= 5% of supply", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Holder111",
            isDeveloper: false,
            supplyShareBefore: 0.05,
            soldFractionOfBalance: 0.25,
            soldUsd: 8_000,
            txs: ["txh1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert!.level).toBe("red");
  });

  it("does not fire for a top holder selling 24%", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Holder111",
            isDeveloper: false,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.24,
            soldUsd: 8_000,
            txs: ["txh1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("ignores sales older than 60 min", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Dev111",
            isDeveloper: true,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.5,
            soldUsd: 8_000,
            txs: ["txh1"],
            at: NOW - 61 * MIN,
          },
        ],
      }),
    );
    expect(alert).toBeNull();
  });

  it("reports the most severe sale, not the first listed (C13)", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Holder111",
            isDeveloper: false,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.25,
            soldUsd: 8_000,
            txs: ["txh1"],
            at: NOW - 10 * MIN,
          },
          {
            holderAddress: "Dev111",
            isDeveloper: true,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 0.9,
            soldUsd: 40_000,
            txs: ["txdev1"],
            at: NOW - 5 * MIN,
          },
        ],
      }),
    );
    expect(alert!.level).toBe("red");
    expect(alert!.facts[0]).toContain("The developer sold 90%");
  });

  it("clamps an impossible sold fraction at 100% (C15)", () => {
    const alert = ruleA2(
      baseState({
        holderSales: [
          {
            holderAddress: "Dev111",
            isDeveloper: true,
            supplyShareBefore: 0.02,
            soldFractionOfBalance: 1.5,
            soldUsd: 8_000,
            txs: ["txdev1"],
            at: NOW - 10 * MIN,
          },
        ],
      }),
    );
    expect(alert!.facts[0]).toContain("sold 100%");
    expect(alert!.facts[0]).not.toContain("150%");
  });
});

describe("A3 — Heavy sell pressure", () => {
  it("fires amber at 3x sell volume and -20% price", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 3_000,
          priceChange: -0.2,
        },
      }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("amber");
    expect(alert!.code).toBe("A3");
  });

  it("fires red at -40% price", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 5_000,
          priceChange: -0.4,
        },
      }),
    );
    expect(alert!.level).toBe("red");
  });

  it("does not fire at 2.9x sell volume", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 2_900,
          priceChange: -0.3,
        },
      }),
    );
    expect(alert).toBeNull();
  });

  it("does not fire at -19% price", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 4_000,
          priceChange: -0.19,
        },
      }),
    );
    expect(alert).toBeNull();
  });

  it("does not fire with no trade window", () => {
    expect(ruleA3(baseState())).toBeNull();
  });

  it("does not fire on a stale window that ended 2 hours ago (D11)", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 135 * MIN,
          windowEnd: NOW - 120 * MIN,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 5_000,
          priceChange: -0.3,
        },
      }),
    );
    expect(alert).toBeNull();
  });

  it("does not fire on dust volumes (D12)", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1,
          sellVolumeUsd: 3,
          priceChange: -0.25,
        },
      }),
    );
    expect(alert).toBeNull();
  });

  it("clamps an impossible price fall at 100% (D13)", () => {
    const alert = ruleA3(
      baseState({
        tradeWindow: {
          windowStart: NOW - 15 * MIN,
          windowEnd: NOW,
          buyVolumeUsd: 1_000,
          sellVolumeUsd: 5_000,
          priceChange: -1.5,
        },
      }),
    );
    expect(alert!.level).toBe("red");
    expect(alert!.facts[1]).toContain("Price fell 100%");
    expect(alert!.facts[1]).not.toContain("150%");
  });
});

describe("A4 — Can't sell / can be diluted", () => {
  it("fires red when is_honeypot is true", () => {
    const alert = ruleA4(
      baseState({ safety: { mint: "m", isHoneypot: true, mintAuthorityActive: false } }),
    );
    expect(alert).not.toBeNull();
    expect(alert!.level).toBe("red");
    expect(alert!.code).toBe("A4");
  });

  it("does not alarm on mint authority alone (context only)", () => {
    const alert = ruleA4(
      baseState({ safety: { mint: "m", isHoneypot: false, mintAuthorityActive: true } }),
    );
    expect(alert).toBeNull();
  });

  it("does not fire with no safety data", () => {
    expect(ruleA4(baseState())).toBeNull();
  });
});

describe("runRules", () => {
  it("returns all firing rules in A1..A4 order", () => {
    const alerts = runRules(
      baseState({
        reserveHistory: [{ poolAddress: "p", reserveUsd: 6_000, at: NOW }],
        liquidityEvents: [
          { type: "remove", valueUsd: 4_000, timestamp: (NOW - 3 * MIN) / 1000, tx: "t1" },
        ],
        safety: { mint: "m", isHoneypot: true, mintAuthorityActive: false },
      }),
    );
    expect(alerts.map((a) => a.code)).toEqual(["A1", "A4"]);
  });

  it("returns empty when nothing fires", () => {
    expect(runRules(baseState())).toEqual([]);
  });
});

describe("exit value math", () => {
  it("returns the quote outAmount as exit value", () => {
    expect(exitValueUsd({ outUsd: 4.1, priceImpactPct: 0.03 })).toBe(4.1);
  });

  it("returns null with no route", () => {
    expect(exitValueUsd(null)).toBeNull();
  });

  it("gap math: shown 14.80, exit 4.10 -> gap 10.70, share ~72%", () => {
    expect(valueGapUsd(14.8, 4.1)).toBeCloseTo(10.7, 2);
    expect(valueGapShare(14.8, 4.1)).toBeCloseTo(0.723, 3);
  });

  it("gap is null when there is no exit value", () => {
    expect(valueGapUsd(14.8, null)).toBeNull();
    expect(valueGapShare(14.8, null)).toBeNull();
  });

  it("gap share is 0 when exit >= shown", () => {
    expect(valueGapShare(10, 12)).toBe(0);
  });
});

describe("dedupe rule", () => {
  it("allows the first alert", () => {
    expect(shouldAlert(null, null, "red", NOW)).toBe(true);
  });

  it("blocks a repeat within 30 min", () => {
    expect(shouldAlert(NOW - 10 * MIN, "red", "red", NOW, C.dedupeMinutes)).toBe(false);
  });

  it("allows a repeat after 30 min", () => {
    expect(shouldAlert(NOW - 31 * MIN, "red", "red", NOW, C.dedupeMinutes)).toBe(true);
  });

  it("escalates amber -> red immediately inside the window", () => {
    expect(shouldAlert(NOW - 5 * MIN, "amber", "red", NOW, C.dedupeMinutes)).toBe(true);
  });

  it("does not escalate red -> amber inside the window", () => {
    expect(shouldAlert(NOW - 5 * MIN, "red", "amber", NOW, C.dedupeMinutes)).toBe(false);
  });
});

describe("Telegram formatting", () => {
  it("escapes MarkdownV2 specials", () => {
    expect(escapeMarkdownV2("a_b*c[d] (e) f.g!")).toBe("a\\_b\\*c\\[d\\] \\(e\\) f\\.g\\!");
  });

  it("shortens addresses Cg...GJA style", () => {
    expect(shortAddress("Cg1234567890GJA")).toBe("Cg...GJA");
  });

  it("formats the §7 alert message with no emoji and three buttons", () => {
    const { text, replyMarkup } = formatAlertMessage({
      alert: {
        level: "red",
        code: "A1",
        title: "Liquidity pulled",
        facts: ["72% of the pool was removed in 3 minutes."],
        txs: ["https://solscan.io/tx/txaaa111"],
        eventAt: NOW,
      },
      tokenSymbol: "TEST",
      mint: "7xKXtestMint1111111111111111111111111111111",
      userBalance: "1,000,000",
      shownUsd: "$14.80",
      exitUsd: "$4.10",
      when: "14:02–14:05 WAT",
      appBaseUrl: "https://exitalarm.govmind.xyz",
      alertId: "alert-1",
    });
    expect(text).toContain("EXIT ALARM");
    expect(text).toContain("RED");
    expect(text).toContain("TEST");
    expect(text).toContain("1,000,000");
    // MarkdownV2 escapes the "." in amounts: $14.80 is sent as $14\.80.
    expect(text).toContain("$14\\.80");
    expect(text).toContain("$4\\.10");
    expect(text).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    const buttons = replyMarkup.inline_keyboard.flat();
    expect(buttons.map((b) => b.text)).toEqual([
      "Sell to USDC",
      "See the transactions",
      "Mute this token",
    ]);
    expect(buttons[0].url).toContain("https://exitalarm.govmind.xyz/sell?mint=");
    expect(buttons[1].url).toBe("https://solscan.io/tx/txaaa111");
  });

  it("formats the no-buyer case (exitState no-buyer)", () => {
    const { text } = formatAlertMessage({
      alert: {
        level: "red",
        code: "A4",
        title: "Can't sell",
        facts: ["This token is flagged as a honeypot."],
        txs: [],
        eventAt: NOW,
      },
      tokenSymbol: "TEST",
      mint: "7xKXtestMint1111111111111111111111111111111",
      userBalance: "1,000,000",
      shownUsd: "$14.80",
      exitUsd: null,
      exitState: "no-buyer",
      when: "",
      appBaseUrl: "https://exitalarm.govmind.xyz",
      alertId: "alert-2",
    });
    expect(text).toContain("no buyer at any price right now");
  });

  it("never presents a missing quote as no-buyer (default unknown)", () => {
    const { text } = formatAlertMessage({
      alert: {
        level: "red",
        code: "A1",
        title: "Liquidity pulled",
        facts: ["72% of the pool was removed in 3 minutes."],
        txs: [],
        eventAt: NOW,
      },
      tokenSymbol: "TEST",
      mint: "7xKXtestMint1111111111111111111111111111111",
      userBalance: "1,000,000",
      shownUsd: "$14.80",
      exitUsd: null,
      when: "",
      appBaseUrl: "https://exitalarm.govmind.xyz",
      alertId: "alert-3",
    });
    expect(text).not.toContain("no buyer");
    expect(text).toContain("open the app for a fresh sell quote");
  });
});
