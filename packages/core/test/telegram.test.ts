import { describe, it, expect } from "vitest";
import {
  escapeMarkdownV2,
  formatAlertMessage,
  formatLinkConfirmation,
} from "../src/index.js";
import type { AlertMessageInput } from "../src/index.js";

/**
 * Regression tests for the Telegram MarkdownV2 bug found live 2026-12-11:
 * the bot's link confirmation was rejected by Telegram with
 * "can't parse entities: Character '.' is reserved", so Francis's wallet
 * linked in the database but the bot stayed silent. The alert formatter
 * had the same class of bug (\≈, \ —, \· are invalid escapes — those
 * characters are not reserved), so the first real alert would have failed
 * to send too.
 *
 * Telegram's rule, enforced by assertValidMarkdownV2 below:
 * - a backslash must be followed by a reserved character
 *   (_ * [ ] ( ) ~ ` > # + - = | { } . ! or a backslash itself)
 * - a reserved character must be preceded by a backslash
 * Anything else (·, —, ≈, ', spaces) must appear plain.
 */
const RESERVED = new Set(
  "_*[]()~`>#+\\-=|{}.!\\".split(""),
);

function assertValidMarkdownV2(text: string): void {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      const next = text[i + 1];
      expect(
        next !== undefined && RESERVED.has(next),
        `backslash at ${i} in ${JSON.stringify(text)} must be followed by a reserved character, got ${JSON.stringify(next)}`,
      ).toBe(true);
      i++; // skip the escaped character
    } else {
      expect(
        !RESERVED.has(ch),
        `reserved character ${JSON.stringify(ch)} at ${i} in ${JSON.stringify(text)} must be escaped`,
      ).toBe(true);
    }
  }
}

function sampleAlertInput(exitUsd: string | null): AlertMessageInput {
  return {
    alert: {
      level: "red",
      code: "A1",
      title: "Liquidity pulled",
      facts: [
        "72% of the pool was removed in 3 minutes (14:02-14:05 WAT).",
        "Price fell 99.5% in the last hour.",
      ],
      txs: ["5xKX111111111111111111111111111111111111111111111111111111111111"],
      eventAt: Date.UTC(2026, 11, 11, 14, 5, 0),
    },
    tokenSymbol: "TEST",
    mint: "7xKXtestMint1111111111111111111111111111111",
    userBalance: "1,000,000",
    shownUsd: "$14.80",
    exitUsd,
    exitState: exitUsd === null ? "no-buyer" : undefined,
    when: "14:02-14:05 WAT",
    appBaseUrl: "https://exitalarm.govmind.xyz",
    alertId: "alert-1",
  };
}

describe("formatLinkConfirmation", () => {
  it("is valid MarkdownV2 (no raw dots, no \\' escapes)", () => {
    const text = formatLinkConfirmation("3v...ge1");
    assertValidMarkdownV2(text);
    expect(text).toContain("3v\\.\\.\\.ge1");
    expect(text).not.toContain("'");
  });
});

describe("formatAlertMessage", () => {
  it("is valid MarkdownV2 with an exit value", () => {
    const { text } = formatAlertMessage(sampleAlertInput("$4.10"));
    assertValidMarkdownV2(text);
    expect(text).toContain("sell now ≈");
    expect(text).toContain("EXIT ALARM · RED");
  });

  it("is valid MarkdownV2 with no buyer", () => {
    const { text } = formatAlertMessage(sampleAlertInput(null));
    assertValidMarkdownV2(text);
    expect(text).toContain("no buyer at any price right now");
  });
});

describe("escapeMarkdownV2", () => {
  it("escapes reserved characters and leaves · — ≈ alone", () => {
    expect(escapeMarkdownV2("a.b_c·d—e≈f!")).toBe("a\\.b\\_c·d—e≈f\\!");
  });
});
