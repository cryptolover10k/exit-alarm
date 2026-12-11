import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "./client";

/**
 * Regression tests for the two CoinGecko Onchain parsers that broke live
 * on 2026-12-11 (holdings 500: "(data.data ?? []).map is not a function").
 * Both endpoints return a single OBJECT under data, not an array:
 * - wallet balances: { data: { attributes: { balances: [...] } } }
 * - token prices:   { data: { attributes: { token_prices: { mint: price } } } }
 * The fixtures below are the real response shapes recorded live.
 */

function mockFetch(body: unknown, status = 200): typeof fetch {
  return (async () => {
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("CoinGeckoClient.walletBalances", () => {
  it("parses the real wallet-balance object shape", async () => {
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchImpl: mockFetch({
        data: {
          id: "Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE",
          type: "wallet_balance",
          attributes: {
            wallet_address: "Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE",
            total_value_usd: "0.0000000050081980293",
            total_holdings: 2,
            balances: [
              {
                network: "solana",
                address: "F2W7NDb6xRnPf1iyvRosmp3V5kfqnKM3aKJGkiP8pump",
                token_type: "spl",
                name: "Justice for Punch",
                symbol: "PUNCH",
                decimals: 6,
                balance_raw: "9",
                balance: "0.000009",
                price_usd: "0.0005564664477",
                value_usd: "0.0000000050081980293",
              },
              {
                network: "solana",
                address: "77LYT6z65K6Zkt3hse1PhbuZDN9Kd9rp4ZRJQQgfpWxc",
                token_type: "spl",
                name: null,
                symbol: null,
                decimals: 9,
                balance_raw: "3892160188309",
                balance: "3892.160188309",
                price_usd: null,
                value_usd: null,
              },
            ],
          },
        },
      }),
    });

    const rows = await client.walletBalances(
      "Fyod7DTnRkNALxUDJAdMpKDxHs2CU32bRqv2GRNnRUWE",
    );
    expect(rows).toHaveLength(2);
    // balance is the RAW balance (holdings divides by 10 ** decimals).
    expect(rows[0]).toEqual({
      mint: "F2W7NDb6xRnPf1iyvRosmp3V5kfqnKM3aKJGkiP8pump",
      symbol: "PUNCH",
      name: "Justice for Punch",
      balance: "9",
      decimals: 6,
      valueUsd: 0.0000000050081980293,
    });
    expect(rows[1].symbol).toBe("");
    expect(rows[1].valueUsd).toBeUndefined();
  });

  it("returns an empty list when the wallet has no balances", async () => {
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchImpl: mockFetch({
        data: { type: "wallet_balance", attributes: { balances: [] } },
      }),
    });
    expect(await client.walletBalances("So11111111111111111111111111111111111111112")).toEqual([]);
  });
});

describe("CoinGeckoClient unavailable data", () => {
  function errorFetch(status: number): { fetchImpl: typeof fetch; calls: () => number } {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return {
        status,
        ok: false,
        headers: { get: () => null },
        json: async () => ({
          status: { error_code: status, error_message: status === 404 ? "Not found" : "Liquidity events are not tracked for this network or DEX." },
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    return { fetchImpl, calls: () => calls };
  }

  it("tokenPools returns [] on 404 and caches it (token not in CoinGecko's onchain index)", async () => {
    const { fetchImpl, calls } = errorFetch(404);
    const client = new CoinGeckoClient({ apiKey: "test-key", fetchImpl });
    expect(
      await client.tokenPools("HJ1F2Abjm29kXZXmWyTMnhjxQMqVjpNoFYWxsvSgVMK"),
    ).toEqual([]);
    // Second call is served from cache: no second fetch, no budget burn.
    expect(
      await client.tokenPools("HJ1F2Abjm29kXZXmWyTMnhjxQMqVjpNoFYWxsvSgVMK"),
    ).toEqual([]);
    expect(calls()).toBe(1);
  });

  it("poolLiquidityEvents returns [] on 400 and caches it (DEX not tracked for events)", async () => {
    const { fetchImpl, calls } = errorFetch(400);
    const client = new CoinGeckoClient({ apiKey: "test-key", fetchImpl });
    expect(
      await client.poolLiquidityEvents(
        "CyDX4CtUgz4MSdVhnfZuKFzbZRZfRnBoSEw24qS1qWVz",
      ),
    ).toEqual([]);
    expect(
      await client.poolLiquidityEvents(
        "CyDX4CtUgz4MSdVhnfZuKFzbZRZfRnBoSEw24qS1qWVz",
      ),
    ).toEqual([]);
    expect(calls()).toBe(1);
  });
});

describe("CoinGeckoClient.tokenInfo", () => {
  // CoinGecko returns these as STRINGS: is_honeypot "true" | "false" |
  // "unknown", mint/freeze_authority "yes" | "no". Boolean("unknown") and
  // Boolean("no") are both true, so a naive cast flagged every token as a
  // honeypot — live 2026-12-12 EATEST, LOONTIQ, REXHAT, IQ50 and GRASS all
  // returned "unknown" and all got false A4 alerts. Fixture is EATEST's
  // real response shape, recorded live.
  function infoClient(attrs: Record<string, unknown>): CoinGeckoClient {
    return new CoinGeckoClient({
      apiKey: "test-key",
      fetchImpl: mockFetch({ data: { id: "x", type: "token", attributes: attrs } }),
    });
  }

  it("treats is_honeypot 'unknown' as not a honeypot", async () => {
    const info = await infoClient({
      address: "GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC",
      name: "Exit Alarm Test",
      symbol: "EATEST",
      decimals: 6,
      mint_authority: "yes",
      freeze_authority: "no",
      is_honeypot: "unknown",
      developer_address: "4Mg4taWjvcQAmbWw7YVZPiyYehVMPXjFpsycNeRQGDBB",
      developer_holding_percentage: "50.0",
    }).tokenInfo("GHhMWFkQSJ1nMLRqASwMMCRSCngpM3GL7WDtqDj5E5AC");
    expect(info.isHoneypot).toBe(false);
    expect(info.mintAuthorityActive).toBe(true);
    expect(info.freezeAuthorityActive).toBe(false);
    expect(info.symbol).toBe("EATEST");
  });

  it("treats 'false' / 'no' strings as false, and real trues as true", async () => {
    const no = await infoClient({
      is_honeypot: "false",
      mint_authority: "no",
      freeze_authority: "no",
    }).tokenInfo("m1");
    expect(no.isHoneypot).toBe(false);
    expect(no.mintAuthorityActive).toBe(false);
    expect(no.freezeAuthorityActive).toBe(false);

    const yes = await infoClient({
      is_honeypot: true,
      mint_authority: "yes",
      freeze_authority: "true",
    }).tokenInfo("m2");
    expect(yes.isHoneypot).toBe(true);
    expect(yes.mintAuthorityActive).toBe(true);
    expect(yes.freezeAuthorityActive).toBe(true);
  });
});

describe("CoinGeckoClient.tokenPrices", () => {
  it("parses the real token_prices map shape", async () => {
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchImpl: mockFetch({
        data: {
          id: "a8e70e73-ae93-4611-9f36-1f7ada913aa1",
          type: "simple_token_price",
          attributes: {
            token_prices: {
              EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v:
                "0.9977063627017518417439086318794336425790275",
              So11111111111111111111111111111111111111112:
                "56.933809842632265678302828881",
            },
          },
        },
      }),
    });

    const rows = await client.tokenPrices([
      "So11111111111111111111111111111111111111112",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    ]);
    expect(rows).toHaveLength(2);
    const byMint = new Map(rows.map((r) => [r.mint, r.priceUsd]));
    expect(byMint.get("So11111111111111111111111111111111111111112")).toBeCloseTo(
      56.9338,
      4,
    );
    expect(
      byMint.get("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
    ).toBeCloseTo(0.9977, 4);
    expect(rows.every((r) => r.change24h === undefined)).toBe(true);
  });
});
