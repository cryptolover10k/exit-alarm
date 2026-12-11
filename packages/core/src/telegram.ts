/**
 * Telegram message formatting (spec §7). Plain text, no emoji.
 * MarkdownV2 escaping per Telegram rules: escape _ * [ ] ( ) ~ ` > # + - = | { } . !
 */
import type { Alert } from "./types.js";

const MDV2_SPECIALS = /([_*\[\]()~`>#+\-=|{}.!\\])/g;

/** Escape a string for Telegram MarkdownV2. */
export function escapeMarkdownV2(text: string): string {
  return text.replace(MDV2_SPECIALS, "\\$1");
}

/** Shorten a base58 address: Cg...GJA style. */
export function shortAddress(address: string): string {
  if (address.length <= 8) return address;
  return `${address.slice(0, 2)}...${address.slice(-3)}`;
}

export interface AlertMessageInput {
  alert: Alert;
  tokenSymbol: string;
  mint: string;
  /** User's balance of the token, formatted already (e.g. "1,000,000"). */
  userBalance: string;
  /** Shown value in USD, formatted already (e.g. "$14.80"). */
  shownUsd: string;
  /** Exit value in USD, formatted already (e.g. "$4.10"), or null. */
  exitUsd: string | null;
  /**
   * What a null exitUsd means: "no-buyer" (Jupiter returned no route) or
   * "unknown" (no fresh quote yet — the app shows it). Defaults to "unknown"
   * so a missing quote is never presented as "no buyer".
   */
  exitState?: "no-buyer" | "unknown";
  /** Time window of the event, already formatted in the user's timezone. */
  when: string;
  /** Base URL of the app, e.g. https://exitalarm.govmind.xyz */
  appBaseUrl: string;
  /** Alert id for the sell deep link. */
  alertId: string;
}

/**
 * Build the alert message body (MarkdownV2) and the inline keyboard.
 * Buttons: Sell to USDC (URL), See the transactions (URL), Mute this token (URL).
 */
export function formatAlertMessage(input: AlertMessageInput): {
  text: string;
  replyMarkup: { inline_keyboard: { text: string; url: string }[][] };
} {
  const { alert, tokenSymbol, mint, userBalance, shownUsd, exitUsd, when, appBaseUrl, alertId } = input;
  const exitState = input.exitState ?? "unknown";
  const level = alert.level === "red" ? "RED" : "AMBER";
  const exitLine =
    exitUsd !== null
      ? `Your ${escapeMarkdownV2(userBalance)} ${escapeMarkdownV2(tokenSymbol)}: shown ${escapeMarkdownV2(shownUsd)}, sell now ≈ ${escapeMarkdownV2(exitUsd)} — price impact shown in the app\\.`
      : exitState === "no-buyer"
        ? `Your ${escapeMarkdownV2(userBalance)} ${escapeMarkdownV2(tokenSymbol)}: shown ${escapeMarkdownV2(shownUsd)}, no buyer at any price right now\\.`
        : `Your ${escapeMarkdownV2(userBalance)} ${escapeMarkdownV2(tokenSymbol)}: shown ${escapeMarkdownV2(shownUsd)} — open the app for a fresh sell quote\\.`;
  const lines: string[] = [
    `EXIT ALARM · ${level}`,
    `${escapeMarkdownV2(alert.title)} from ${escapeMarkdownV2(tokenSymbol)} \\(${escapeMarkdownV2(shortAddress(mint))}\\)`,
    ...alert.facts.map((f) => escapeMarkdownV2(f)),
    when ? escapeMarkdownV2(when) : "",
    exitLine,
  ].filter((l) => l.length > 0);

  const text = lines.join("\n");
  const sellUrl = `${appBaseUrl}/sell?mint=${encodeURIComponent(mint)}&from=alert_${encodeURIComponent(alertId)}`;
  const txUrl = alert.txs[0] ?? `https://solscan.io/token/${encodeURIComponent(mint)}`;
  const muteUrl = `${appBaseUrl}/alarms/${encodeURIComponent(alertId)}/mute`;

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [{ text: "Sell to USDC", url: sellUrl }],
        [{ text: "See the transactions", url: txUrl }],
        [{ text: "Mute this token", url: muteUrl }],
      ],
    },
  };
}

/** Confirmation message after /start <code> links a wallet. */
export function formatLinkConfirmation(walletShort: string): string {
  // NB: in a template literal \` is just an escaped backtick (the backslash
  // is consumed), so a literal \` for Telegram needs \\\` in source.
  // The old text also had a raw "." after the code span and two \'
  // sequences (apostrophe is not reserved), so Telegram rejected every
  // confirmation with "can't parse entities" (found live 2026-12-11).
  return `Alarms on for \\\`${escapeMarkdownV2(walletShort)}\\\`\\. You will hear from me only if something is wrong\\.`;
}
