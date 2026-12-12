/**
 * Telegram Bot API client.
 * Base: https://api.telegram.org/bot<TOKEN>/METHOD
 * v1 uses long-polling getUpdates in the worker (no public webhook URL
 * needed yet); the API also exposes a webhook handler for later use.
 * Token comes from env (TELEGRAM_BOT_TOKEN), never from the repo.
 */

export interface InlineKeyboardButton {
  text: string;
  url?: string;
  callback_data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: { id: number; username?: string };
    text?: string;
    date: number;
  };
}

export class TelegramError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

export class TelegramClient {
  private readonly base: string;

  constructor(botToken: string) {
    if (!botToken) {
      throw new TelegramError(
        "TELEGRAM_BOT_TOKEN is not set. Create a bot with @BotFather and set it in .env — see .env.example.",
      );
    }
    this.base = `https://api.telegram.org/bot${botToken}`;
  }

  private async call<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.base}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!res.ok || !json.ok) {
      throw new TelegramError(
        `Telegram ${method} failed: ${json.description ?? `HTTP ${res.status}`}`,
        res.status,
      );
    }
    return json.result as T;
  }

  /** Send a MarkdownV2 message with an optional inline keyboard. */
  async sendMessage(
    chatId: number,
    text: string,
    inlineKeyboard?: InlineKeyboardButton[][],
  ): Promise<void> {
    await this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "MarkdownV2",
      reply_markup: inlineKeyboard ? { inline_keyboard: inlineKeyboard } : undefined,
      disable_web_page_preview: true,
    });
  }

  /** Long-poll for updates. Returns updates; caller tracks offset. */
  async getUpdates(offset?: number, timeoutSeconds = 30): Promise<TelegramUpdate[]> {
    return this.call<TelegramUpdate[]>("getUpdates", {
      offset,
      timeout: timeoutSeconds,
      allowed_updates: ["message"],
    });
  }

  /** Bot info (used by /api/health to confirm the bot is configured). */
  async getMe(): Promise<{ id: number; username: string }> {
    return this.call<{ id: number; username: string }>("getMe");
  }
}

/** Parse a "/start <code>" deep link payload from a message text. */
export function parseStartCode(text: string | undefined): string | null {
  if (!text) return null;
  const m = text.trim().match(/^\/start\s+(\S+)/);
  return m ? m[1] : null;
}

/** Parse bot commands: returns { command, arg } for "/status", "/pause 24h", "/mute EATEST", "/stop". */
export function parseCommand(text: string | undefined): { command: string; arg?: string } | null {
  if (!text) return null;
  const m = text.trim().match(/^\/(start|status|pause|mute|stop)(?:\s+(\S+))?/);
  if (!m) return null;
  return { command: m[1], arg: m[2] };
}
