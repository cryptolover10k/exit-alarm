/**
 * Exit Alarm watcher worker (Render Background Worker, see render.yaml).
 *
 * Two loops:
 * 1. Watcher — every 60-120 s per token (5 min when the budget meter is
 *    above 70% of the monthly limit). Dedupe tokens across users: one
 *    watcher per token, many subscribers. Max 25 distinct tokens (spec §4.1).
 *    Fetches CoinGecko data, runs core rules A1-A4, writes alerts, and sends
 *    Telegram alerts (respecting mute/pause). One alert per token per code
 *    per 30 min; amber -> red escalates immediately.
 * 2. Telegram polling — long-polling getUpdates for /start <code>, /status,
 *    /pause, /stop. Webhook is a later option (the API has the handler).
 *
 * Privacy (spec §14.4): never log wallet balances together with chat ids,
 * never log tokens/keys. Logs carry only counts, mints and error kinds.
 */
import { CoinGeckoClient, BudgetMeter } from "@exit-alarm/cg";
import {
  createPool,
  ensureSchema,
  listDistinctWatchedMints,
  listSubscribersForMint,
  listWatchedTokens,
  lastAlertFor,
  insertAlert,
  isMuted,
  getTelegramLink,
  linkTelegram,
  consumeLinkCode,
  setTelegramPaused,
  unlinkTelegram,
  muteToken,
} from "@exit-alarm/db";
import { TelegramClient, parseStartCode, parseCommand } from "@exit-alarm/telegram";
import {
  ALARM_CONFIG,
  runRules,
  shouldAlert,
  formatAlertMessage,
  formatLinkConfirmation,
  shortAddress,
  escapeMarkdownV2,
} from "@exit-alarm/core";
import type { TokenState } from "@exit-alarm/core";
import { randomUUID } from "node:crypto";

const APP_BASE_URL = process.env.APP_BASE_URL ?? "https://exitalarm.govmind.xyz";
const POLL_TIMEOUT_S = 30;

const pool = createPool(process.env.DATABASE_URL ?? "");
const budget = new BudgetMeter();
const cg = new CoinGeckoClient({
  apiKey: process.env.COINGECKO_API_KEY ?? "",
  budget,
});
const telegram = new TelegramClient(process.env.TELEGRAM_BOT_TOKEN ?? "");

/** Format a USD amount for the alert message. */
function usd(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtTimeRange(fromMs: number, toMs: number, tz: string): string {
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: tz,
    }).format(new Date(ms));
  const tzName = tz === "Africa/Lagos" ? "WAT" : tz;
  return `${fmt(fromMs)}–${fmt(toMs)} ${tzName}`;
}

/** One watcher pass over every distinct watched token. */
async function watchOnce(): Promise<void> {
  const tokens = await listDistinctWatchedMints(pool);
  const capped = tokens.slice(0, ALARM_CONFIG.maxWatchedTokens);
  if (tokens.length > capped.length) {
    console.log(`watch: ${tokens.length} tokens watched, capped at ${capped.length}`);
  }
  for (const token of capped) {
    try {
      await watchToken(token.mint, token.symbol, token.pool_address);
    } catch (err) {
      console.error(`watch: token ${token.mint.slice(0, 8)} failed:`, err instanceof Error ? err.message : err);
    }
  }
}

async function watchToken(mint: string, symbol: string, knownPool: string | null): Promise<void> {
  const now = Date.now();
  const pools = await cg.tokenPools(mint);
  const mainPool = pools.sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
  const poolAddress = mainPool?.poolAddress ?? knownPool;
  if (!poolAddress) return; // No pool: not watchable (spec §8.5).

  const [events, trades, info, holders, prices] = await Promise.all([
    cg.poolLiquidityEvents(poolAddress),
    cg.poolTrades(poolAddress).catch(() => []),
    cg.tokenInfo(mint).catch(() => null),
    cg.topHolders(mint).catch(() => []),
    cg.tokenPrices([mint]).catch(() => []),
  ]);
  const priceUsd = prices[0]?.priceUsd ?? 0;

  const reserveHistory = [{ poolAddress, reserveUsd: mainPool?.reserveUsd ?? 0, at: now }];

  // A3 window: last 15 min of trades.
  const windowStart = now - ALARM_CONFIG.a3WindowMinutes * 60_000;
  const recentTrades = trades.filter((t) => t.timestamp * 1000 >= windowStart);
  const buyVolumeUsd = recentTrades.filter((t) => t.side === "buy").reduce((s, t) => s + t.valueUsd, 0);
  const sellVolumeUsd = recentTrades.filter((t) => t.side === "sell").reduce((s, t) => s + t.valueUsd, 0);
  const firstPrice = recentTrades[0]?.priceUsd;
  const lastPrice = recentTrades[recentTrades.length - 1]?.priceUsd;
  const priceChange =
    firstPrice && lastPrice && firstPrice > 0 ? (lastPrice - firstPrice) / firstPrice : 0;

  // A2: holder sales derived from trades by top-10 holders / developer.
  // Sold fraction is estimated from fetched data only: trade value vs the
  // holder's remaining balance value (balance x last price) plus the trade.
  const holderSales = [];
  const holderByAddress = new Map(holders.map((h) => [h.address, h]));
  const decimals = info?.decimals ?? 0;
  for (const trade of recentTrades.filter((t) => t.side === "sell")) {
    const holder = holderByAddress.get(trade.trader);
    if (!holder) continue;
    const isDev = info?.developerAddress === trade.trader;
    const holderBalanceUsd = (Number(holder.balance) / 10 ** decimals) * priceUsd;
    const soldFraction =
      holderBalanceUsd + trade.valueUsd > 0
        ? trade.valueUsd / (holderBalanceUsd + trade.valueUsd)
        : 0;
    holderSales.push({
      holderAddress: trade.trader,
      isDeveloper: isDev,
      supplyShareBefore: holder.supplyShare,
      soldFractionOfBalance: soldFraction,
      soldUsd: trade.valueUsd,
      txs: [trade.tx],
      at: trade.timestamp * 1000,
    });
  }

  const state: TokenState = {
    mint,
    symbol,
    name: info?.name ?? symbol,
    poolAddress,
    liquidityEvents: events.map((e) => ({
      type: e.type,
      valueUsd: e.valueUsd,
      timestamp: e.timestamp,
      tx: e.tx,
      actor: e.actor,
    })),
    reserveHistory,
    holderSales,
    tradeWindow: {
      windowStart,
      windowEnd: now,
      buyVolumeUsd,
      sellVolumeUsd,
      priceChange,
    },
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
  if (alerts.length === 0) return;

  const subscribers = await listSubscribersForMint(pool, mint);
  for (const walletAddress of subscribers) {
    for (const alert of alerts) {
      const last = await lastAlertFor(pool, walletAddress, mint, alert.code);
      const lastAt = last ? new Date(last.created_at).getTime() : null;
      if (!shouldAlert(lastAt, last ? (last.level as "red" | "amber") : null, alert.level, now)) {
        continue;
      }
      if (await isMuted(pool, walletAddress, mint)) continue;

      const alertId = randomUUID();
      await insertAlert(pool, {
        id: alertId,
        wallet_address: walletAddress,
        mint,
        symbol,
        code: alert.code,
        level: alert.level,
        title: alert.title,
        facts: alert.facts,
        txs: alert.txs,
        shown_usd: null,
        exit_usd: null,
        event_at: new Date(alert.eventAt),
      });

      const link = await getTelegramLink(pool, walletAddress);
      if (!link) continue; // alarm still shows in the app (spec §8.5)
      if (link.paused_until && link.paused_until.getTime() > now) continue;

      // Real user balance + shown value from CoinGecko (cached 120 s).
      // Exit value is a fresh Jupiter quote, shown in the app — the worker
      // never invents it, so exitState stays "unknown" here.
      const balances = await cg.walletBalances(walletAddress).catch(() => []);
      const holding = balances.find((b) => b.mint === mint);
      const balanceUnits = holding ? Number(holding.balance) / 10 ** holding.decimals : 0;
      const shownUsd = balanceUnits * priceUsd;
      const when = fmtTimeRange(alert.eventAt - 3 * 60_000, alert.eventAt, "Africa/Lagos");
      const { text, replyMarkup } = formatAlertMessage({
        alert,
        tokenSymbol: symbol,
        mint,
        userBalance: balanceUnits.toLocaleString("en-US"),
        shownUsd: usd(shownUsd),
        exitUsd: null,
        exitState: "unknown",
        when,
        appBaseUrl: APP_BASE_URL,
        alertId,
      });
      await telegram.sendMessage(link.chat_id, text, replyMarkup.inline_keyboard);
    }
  }
}

// ---------------------------------------------------------------------------
// Telegram polling loop: /start <code>, /status, /pause, /mute, /stop.
// Commands from the linked chat are how read-only ("watch an address")
// users manage alarms: owning the chat is the proof of ownership, since
// they have no wallet key to sign with (web actions require a signature).
// ---------------------------------------------------------------------------
let telegramOffset: number | undefined;

async function walletForChat(chatId: number): Promise<string | null> {
  const { rows } = await pool.query<{ wallet_address: string }>(
    "SELECT wallet_address FROM telegram_links WHERE chat_id = $1",
    [chatId],
  );
  return rows[0]?.wallet_address ?? null;
}

async function pollTelegramOnce(): Promise<void> {
  const updates = await telegram.getUpdates(telegramOffset, POLL_TIMEOUT_S);
  for (const update of updates) {
    telegramOffset = update.update_id + 1;
    const msg = update.message;
    if (!msg?.text || !msg.chat) continue;
    const chatId = msg.chat.id;
    const text = msg.text;

    const code = parseStartCode(text);
    if (code) {
      const row = await consumeLinkCode(pool, code);
      if (row) {
        await linkTelegram(pool, row.wallet_address, chatId);
        await telegram.sendMessage(chatId, formatLinkConfirmation(shortAddress(row.wallet_address)));
      } else {
        await telegram.sendMessage(
          chatId,
          "That link code is expired or already used\\. Open Exit Alarm and tap Turn on phone alarms to get a new one\\.",
        );
      }
      continue;
    }

    const cmd = parseCommand(text);
    if (!cmd) continue;
    if (cmd.command === "status") {
      const wallet = await walletForChat(chatId);
      if (!wallet) {
        await telegram.sendMessage(chatId, "No wallet is linked to this chat yet\\. Open Exit Alarm and tap Turn on phone alarms\\.");
        continue;
      }
      const watched = await listWatchedTokens(pool, wallet);
      const names = watched.map((w) => w.symbol || w.mint.slice(0, 4)).join(", ") || "none yet";
      await telegram.sendMessage(
        chatId,
        escapeMarkdownV2(`Watching ${watched.length} token${watched.length === 1 ? "" : "s"}: ${names}.`),
      );
    } else if (cmd.command === "pause") {
      const hours = cmd.arg === "24h" ? 24 : 1;
      const wallet = await walletForChat(chatId);
      if (wallet) {
        await setTelegramPaused(pool, wallet, new Date(Date.now() + hours * 3_600_000));
        await telegram.sendMessage(
          chatId,
          escapeMarkdownV2(`Alarms paused for ${hours} hour${hours === 1 ? "" : "s"}. Send /status to check, or open the app to resume.`),
        );
      }
    } else if (cmd.command === "mute") {
      const wallet = await walletForChat(chatId);
      if (!wallet) {
        await telegram.sendMessage(chatId, "No wallet is linked to this chat yet\\. Open Exit Alarm and tap Turn on phone alarms\\.");
        continue;
      }
      const watched = await listWatchedTokens(pool, wallet);
      const wanted = (cmd.arg ?? "").toLowerCase();
      const match = watched.find(
        (w) => w.symbol.toLowerCase() === wanted || w.mint.toLowerCase().startsWith(wanted),
      );
      if (!wanted || !match) {
        const names = watched.map((w) => w.symbol || w.mint.slice(0, 4)).join(", ") || "none yet";
        await telegram.sendMessage(
          chatId,
          escapeMarkdownV2(`Send /mute SYMBOL to mute one token for 24 hours. Watching: ${names}.`),
        );
        continue;
      }
      await muteToken(pool, wallet, match.mint, new Date(Date.now() + 24 * 3_600_000));
      await telegram.sendMessage(
        chatId,
        escapeMarkdownV2(`Muted ${match.symbol || match.mint.slice(0, 4)} for 24 hours. Other alarms stay on.`),
      );
    } else if (cmd.command === "stop") {
      const wallet = await walletForChat(chatId);
      if (wallet) {
        await unlinkTelegram(pool, wallet);
        await telegram.sendMessage(chatId, "Alarms off\\. Your chat id has been removed\\. Open Exit Alarm to link again\\.");
      }
    } else if (cmd.command === "start") {
      // Bare /start with no link code (the code branch above already
      // handled /start <code>): point the user back to the app instead
      // of staying silent.
      await telegram.sendMessage(
        chatId,
        escapeMarkdownV2("No link code in that message. Open Exit Alarm and tap Turn on phone alarms to get a new one."),
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Main loops
// ---------------------------------------------------------------------------
async function main() {
  await ensureSchema(pool);
  console.log("Exit Alarm worker started.");

  // Watcher loop: interval follows the budget meter (90 s normally,
  // 5 min above 70% of the monthly budget).
  const watchLoop = async () => {
    const intervalSeconds = budget.snapshot().pollIntervalSeconds;
    try {
      await watchOnce();
    } catch (err) {
      console.error("watch loop error:", err instanceof Error ? err.message : err);
    }
    setTimeout(watchLoop, Math.max(intervalSeconds, 60) * 1000);
  };
  void watchLoop();

  // Telegram polling loop (long-polling; sequential, no overlap).
  for (;;) {
    try {
      await pollTelegramOnce();
    } catch (err) {
      console.error("telegram poll error:", err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

main().catch((err) => {
  console.error("Worker failed to start:", err instanceof Error ? err.message : err);
  process.exit(1);
});
