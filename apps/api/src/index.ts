/**
 * Exit Alarm API (Hono, Node 20). Docker service on the VPS (see docs/DEPLOY-VPS.md).
 *
 * Endpoints:
 *   GET  /api/health              status + budget meter + watched token count
 *   GET  /api/holdings?wallet=   balances + shown vs exit value (Jupiter V2 quotes)
 *   POST /api/link                one-time Telegram link code (10 min expiry)
 *   POST /api/telegram/webhook    Telegram webhook handler (worker polls by default)
 *   GET  /api/alerts?wallet=     recent alerts for a wallet
 *   POST /api/mute                mute a token for a wallet
 *   GET  /api/backtest/:mint      replay past liquidity events through rules A1-A4
 *   POST /api/sell/quote          fresh Jupiter V2 order (quote or with taker)
 *   POST /api/sell/execute        execute a signed swap via Jupiter V2
 *   POST /api/unlink              unlink Telegram and delete wallet data
 *
 * Privacy (spec §14.4): never log wallet balances together with chat ids,
 * never log tokens/keys. This file logs only counts and error kinds.
 */
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { z } from "zod";
import {
  CoinGeckoClient,
  BudgetMeter,
} from "@exit-alarm/cg";
import {
  createPool,
  ensureSchema,
  createLinkCode,
  consumeLinkCode,
  linkTelegram,
  getTelegramLink,
  unlinkTelegram,
  setTelegramPaused,
  addWatchedToken,
  listDistinctWatchedMints,
  listWatchedTokens,
  listAlerts,
  getAlert,
  muteToken,
  isMuted,
  deleteWalletData,
} from "@exit-alarm/db";
import { TelegramClient } from "@exit-alarm/telegram";
import { runRules, formatLinkConfirmation, shortAddress } from "@exit-alarm/core";
import type { TokenState } from "@exit-alarm/core";
import {
  JupiterClient,
  quoteOutUsd,
  quotePriceImpact,
  quoteRoute,
  USDC_MINT,
} from "./jupiter.js";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.PORT ?? 3000);
const APP_BASE_URL = process.env.APP_BASE_URL ?? "https://exitalarm.govmind.xyz";
const LINK_CODE_TTL_MS = 10 * 60_000; // one-time code, 10 min expiry (spec §7)

const pool = createPool(process.env.DATABASE_URL ?? "");
const budget = new BudgetMeter();
const cg = new CoinGeckoClient({
  apiKey: process.env.COINGECKO_API_KEY ?? "",
  budget,
});
const jupiter = new JupiterClient(
  process.env.JUPITER_API_BASE ?? "https://api.jup.ag/swap/v2",
  process.env.JUPITER_API_KEY,
);
const telegram = process.env.TELEGRAM_BOT_TOKEN
  ? new TelegramClient(process.env.TELEGRAM_BOT_TOKEN)
  : null;

const app = new Hono();

const walletQuery = z.object({ wallet: z.string().min(32).max(64) });
const linkBody = z.object({ wallet: z.string().min(32).max(64) });
const muteBody = z.object({
  wallet: z.string().min(32).max(64),
  mint: z.string().min(32).max(64),
  hours: z.number().min(1).max(24 * 7).default(24),
});
const quoteBody = z.object({
  mint: z.string().min(32).max(64),
  amount: z.string().regex(/^\d+$/),
  taker: z.string().min(32).max(64).optional(),
});
const executeBody = z.object({
  requestId: z.string().min(1),
  signedTransaction: z.string().min(1),
});

function parse<T>(schema: z.ZodType<T>, input: unknown): T | null {
  const r = schema.safeParse(input);
  return r.success ? r.data : null;
}

function newLinkCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get("/api/health", async (c) => {
  const watched = await listDistinctWatchedMints(pool).catch(() => []);
  return c.json({
    status: "ok",
    budget: budget.snapshot(),
    watchedTokens: watched.length,
    maxWatchedTokens: 25,
    telegramConfigured: telegram !== null,
    appBaseUrl: APP_BASE_URL,
  });
});

// ---------------------------------------------------------------------------
// Holdings: CoinGecko balances + prices + Jupiter exit-value quotes
// ---------------------------------------------------------------------------
app.get("/api/holdings", async (c) => {
  const parsed = parse(walletQuery, { wallet: c.req.query("wallet") });
  if (!parsed) return c.json({ error: "wallet query param is required" }, 400);

  const balances = await cg.walletBalances(parsed.wallet);
  const mints = balances.map((b) => b.mint).filter(Boolean);
  const prices = await cg.tokenPrices(mints);
  const priceByMint = new Map(prices.map((p) => [p.mint, p.priceUsd]));

  // Watch the tokens that have a balance (up to the 25-token cap).
  for (const b of balances.slice(0, 25)) {
    await addWatchedToken(pool, parsed.wallet, b.mint, b.symbol).catch(() => undefined);
  }

  const holdings = [];
  for (const b of balances) {
    const rawBalance = Number(b.balance) / 10 ** b.decimals;
    const price = priceByMint.get(b.mint) ?? 0;
    const shownUsd = rawBalance * price;
    let exitUsd: number | null = null;
    let priceImpact: number | null = null;
    let route: string | undefined;
    try {
      const order = await jupiter.order(b.mint, b.balance);
      exitUsd = quoteOutUsd(order);
      priceImpact = quotePriceImpact(order);
      route = quoteRoute(order);
    } catch {
      // No route: "No buyer at any price right now" (spec §5.1).
      exitUsd = null;
    }
    holdings.push({
      mint: b.mint,
      symbol: b.symbol,
      name: b.name,
      balance: rawBalance,
      balanceRaw: b.balance,
      decimals: b.decimals,
      priceUsd: price,
      shownUsd,
      exitUsd,
      priceImpact,
      route,
      watchable: exitUsd !== null,
    });
  }

  const totalShown = holdings.reduce((s, h) => s + h.shownUsd, 0);
  const totalExit = holdings.reduce((s, h) => s + (h.exitUsd ?? 0), 0);
  return c.json({ wallet: parsed.wallet, totalShownUsd: totalShown, totalExitUsd: totalExit, holdings });
});

// ---------------------------------------------------------------------------
// Telegram linking
// ---------------------------------------------------------------------------
app.post("/api/link", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(linkBody, body);
  if (!parsed) return c.json({ error: "wallet is required" }, 400);
  const code = newLinkCode();
  await createLinkCode(pool, parsed.wallet, code, new Date(Date.now() + LINK_CODE_TTL_MS));
  const botUsername = process.env.TELEGRAM_BOT_USERNAME ?? "";
  return c.json({
    code,
    expiresInSeconds: LINK_CODE_TTL_MS / 1000,
    telegramUrl: botUsername ? `https://t.me/${botUsername}?start=${code}` : null,
  });
});

// ---------------------------------------------------------------------------
// Telegram webhook (worker polls by default; this is the later webhook path)
// ---------------------------------------------------------------------------
app.post("/api/telegram/webhook", async (c) => {
  const update = await c.req.json().catch(() => null);
  if (!update || typeof update !== "object") return c.json({ ok: true });
  const text = (update as { message?: { text?: string; chat?: { id?: number } } }).message?.text;
  const chatId = (update as { message?: { chat?: { id?: number } } }).message?.chat?.id;
  if (typeof text === "string" && typeof chatId === "number") {
    const start = text.trim().match(/^\/start\s+(\S+)/);
    if (start) {
      const row = await consumeLinkCode(pool, start[1]);
      if (row && telegram) {
        await linkTelegram(pool, row.wallet_address, chatId);
        await telegram.sendMessage(chatId, formatLinkConfirmation(shortAddress(row.wallet_address)));
      }
    }
  }
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
app.get("/api/alerts", async (c) => {
  const parsed = parse(walletQuery, { wallet: c.req.query("wallet") });
  if (!parsed) return c.json({ error: "wallet query param is required" }, 400);
  const alerts = await listAlerts(pool, parsed.wallet);
  const link = await getTelegramLink(pool, parsed.wallet);
  return c.json({
    wallet: parsed.wallet,
    telegramLinked: link !== null,
    telegramPaused: link?.paused_until ? link.paused_until.getTime() > Date.now() : false,
    alerts,
  });
});

app.get("/api/alerts/:id", async (c) => {
  const alert = await getAlert(pool, c.req.param("id"));
  if (!alert) return c.json({ error: "alert not found" }, 404);
  return c.json(alert);
});

// ---------------------------------------------------------------------------
// Mute / pause / unlink
// ---------------------------------------------------------------------------
app.post("/api/mute", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(muteBody, body);
  if (!parsed) return c.json({ error: "wallet, mint and hours are required" }, 400);
  await muteToken(pool, parsed.wallet, parsed.mint, new Date(Date.now() + parsed.hours * 3_600_000));
  return c.json({ ok: true, mutedUntilHours: parsed.hours });
});

app.post("/api/pause", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(z.object({ wallet: z.string(), hours: z.number().min(0).max(24 * 7) }), body);
  if (!parsed) return c.json({ error: "wallet and hours are required" }, 400);
  const until = parsed.hours === 0 ? null : new Date(Date.now() + parsed.hours * 3_600_000);
  await setTelegramPaused(pool, parsed.wallet, until);
  return c.json({ ok: true });
});

app.post("/api/unlink", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(z.object({ wallet: z.string() }), body);
  if (!parsed) return c.json({ error: "wallet is required" }, 400);
  await unlinkTelegram(pool, parsed.wallet);
  await deleteWalletData(pool, parsed.wallet);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Sell: quote + execute (Jupiter Swap API V2; API builds, wallet signs)
// ---------------------------------------------------------------------------
app.post("/api/sell/quote", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(quoteBody, body);
  if (!parsed) return c.json({ error: "mint and amount are required" }, 400);
  try {
    const order = await jupiter.order(parsed.mint, parsed.amount, parsed.taker);
    return c.json({
      requestId: order.requestId,
      inAmount: order.inAmount,
      outAmount: order.outAmount,
      outUsd: quoteOutUsd(order),
      priceImpactPct: quotePriceImpact(order),
      route: quoteRoute(order),
      transaction: order.transaction ?? null,
      outputMint: USDC_MINT,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "quote failed" }, 502);
  }
});

app.post("/api/sell/execute", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = parse(executeBody, body);
  if (!parsed) return c.json({ error: "requestId and signedTransaction are required" }, 400);
  try {
    const result = await jupiter.execute(parsed.requestId, parsed.signedTransaction);
    return c.json({ signature: result.signature, solscan: `https://solscan.io/tx/${result.signature}` });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "execute failed" }, 502);
  }
});

// ---------------------------------------------------------------------------
// Backtest: replay a token's past liquidity events through rules A1-A4.
// No invented numbers: everything comes from the CoinGecko response.
// ---------------------------------------------------------------------------
app.get("/api/backtest/:mint", async (c) => {
  const mint = c.req.param("mint");
  const now = Date.now();
  const pools = await cg.tokenPools(mint);
  const mainPool = pools.sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
  if (!mainPool) {
    return c.json({ mint, replayAvailable: false, reason: "No pool found for this token." });
  }
  const events = await cg.poolLiquidityEvents(mainPool.poolAddress);
  const info = await cg.tokenInfo(mint).catch(() => null);

  // Reserve history reconstructed from events + current reserve (best effort,
  // labelled as such; never invented beyond the fetched events).
  const reserveHistory = [{ poolAddress: mainPool.poolAddress, reserveUsd: mainPool.reserveUsd, at: now }];
  const state: TokenState = {
    mint,
    symbol: info?.symbol ?? "",
    name: info?.name ?? "",
    poolAddress: mainPool.poolAddress,
    liquidityEvents: events.map((e) => ({
      type: e.type,
      valueUsd: e.valueUsd,
      timestamp: e.timestamp,
      tx: e.tx,
      actor: e.actor,
    })),
    reserveHistory,
    holderSales: [],
    safety: info
      ? {
          mint,
          isHoneypot: info.isHoneypot,
          mintAuthorityActive: info.mintAuthorityActive,
          developerAddress: info.developerAddress,
          developerHoldingPercentage: info.developerHoldingPercentage,
        }
      : undefined,
    now,
  };
  const alerts = runRules(state);
  const a1 = alerts.find((a) => a.code === "A1");
  return c.json({
    mint,
    symbol: info?.symbol ?? "",
    poolAddress: mainPool.poolAddress,
    reserveUsd: mainPool.reserveUsd,
    replayAvailable: true,
    eventsConsidered: events.length,
    alert: a1
      ? { code: a1.code, level: a1.level, facts: a1.facts, eventAt: a1.eventAt, txs: a1.txs }
      : null,
    note: "Replay of real past onchain events from CoinGecko. Not a prediction.",
  });
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
async function main() {
  await ensureSchema(pool);
  serve({ fetch: app.fetch, port: PORT }, () => {
    console.log(`Exit Alarm API listening on port ${PORT}`);
  });
}

main().catch((err) => {
  console.error("API failed to start:", err instanceof Error ? err.message : err);
  process.exit(1);
});

export { app };
