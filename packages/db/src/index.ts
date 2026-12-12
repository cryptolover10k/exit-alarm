/**
 * Postgres schema + data access, shared by apps/api and apps/worker.
 *
 * Deployed default: Render Postgres (managed, shared by both services via
 * DATABASE_URL set in the Render dashboard). SQLite on local disk does NOT
 * survive Render deploys/restarts and cannot be shared between two services,
 * so it is not used. For local development, run a local Postgres
 * (e.g. `docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:16`)
 * and point DATABASE_URL at it.
 *
 * Tables (spec §3.2, same names as the original SQLite plan):
 *   wallets, link_codes, telegram_links, watched_tokens, alerts, muted
 *
 * Privacy: never log wallet balances together with chat ids (spec §14.4).
 * This module never logs at all.
 */
import pg from "pg";

const { Pool } = pg;

export type PoolLike = pg.Pool;

export function createPool(databaseUrl: string): pg.Pool {
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not set. On Render it comes from the attached Postgres database; locally point it at a Postgres instance — see packages/db/src/index.ts.",
    );
  }
  return new Pool({
    connectionString: databaseUrl,
    // Render Postgres requires SSL.
    ssl: databaseUrl.includes("onrender.com") ? { rejectUnauthorized: false } : undefined,
    max: 5,
  });
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS wallets (
  address TEXT PRIMARY KEY,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS link_codes (
  code TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS telegram_links (
  wallet_address TEXT PRIMARY KEY REFERENCES wallets(address) ON DELETE CASCADE,
  chat_id BIGINT NOT NULL,
  paused_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS watched_tokens (
  wallet_address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  pool_address TEXT,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet_address, mint)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL,
  level TEXT NOT NULL,
  title TEXT NOT NULL,
  facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  txs JSONB NOT NULL DEFAULT '[]'::jsonb,
  shown_usd NUMERIC,
  exit_usd NUMERIC,
  event_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS muted (
  wallet_address TEXT NOT NULL REFERENCES wallets(address) ON DELETE CASCADE,
  mint TEXT NOT NULL,
  muted_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet_address, mint)
);

-- One-time nonces for wallet-signed actions (link/mute/pause/unlink).
-- The exact message the wallet signs is stored, so verification never
-- depends on re-formatting. No FK: a nonce can be issued before the
-- wallet row exists (first link). 5-minute TTL, single use.
CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '-',
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_alerts_wallet ON alerts(wallet_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_mint_code ON alerts(mint, code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_watched_mint ON watched_tokens(mint);
`;

export async function ensureSchema(pool: pg.Pool): Promise<void> {
  await pool.query(SCHEMA_SQL);
}

// ---------------------------------------------------------------------------
// Link codes
// ---------------------------------------------------------------------------

export interface LinkCodeRow {
  code: string;
  wallet_address: string;
  expires_at: Date;
  used_at: Date | null;
}

export async function createLinkCode(
  pool: pg.Pool,
  walletAddress: string,
  code: string,
  expiresAt: Date,
): Promise<void> {
  await pool.query(
    "INSERT INTO wallets(address) VALUES ($1) ON CONFLICT (address) DO NOTHING",
    [walletAddress],
  );
  await pool.query(
    "INSERT INTO link_codes(code, wallet_address, expires_at) VALUES ($1, $2, $3)",
    [code, walletAddress, expiresAt.toISOString()],
  );
}

export async function consumeLinkCode(pool: pg.Pool, code: string): Promise<LinkCodeRow | null> {
  const { rows } = await pool.query<LinkCodeRow>(
    "SELECT code, wallet_address, expires_at, used_at FROM link_codes WHERE code = $1",
    [code],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.used_at) return null;
  if (row.expires_at.getTime() < Date.now()) return null;
  await pool.query("UPDATE link_codes SET used_at = now() WHERE code = $1", [code]);
  return row;
}

// ---------------------------------------------------------------------------
// Telegram links
// ---------------------------------------------------------------------------

export interface TelegramLinkRow {
  wallet_address: string;
  chat_id: number;
  paused_until: Date | null;
}

export async function linkTelegram(
  pool: pg.Pool,
  walletAddress: string,
  chatId: number,
): Promise<void> {
  await pool.query(
    `INSERT INTO telegram_links(wallet_address, chat_id) VALUES ($1, $2)
     ON CONFLICT (wallet_address) DO UPDATE SET chat_id = EXCLUDED.chat_id, paused_until = NULL`,
    [walletAddress, chatId],
  );
}

export async function getTelegramLink(
  pool: pg.Pool,
  walletAddress: string,
): Promise<TelegramLinkRow | null> {
  const { rows } = await pool.query<TelegramLinkRow>(
    "SELECT wallet_address, chat_id, paused_until FROM telegram_links WHERE wallet_address = $1",
    [walletAddress],
  );
  return rows[0] ?? null;
}

export async function unlinkTelegram(pool: pg.Pool, walletAddress: string): Promise<void> {
  await pool.query("DELETE FROM telegram_links WHERE wallet_address = $1", [walletAddress]);
}

export async function setTelegramPaused(
  pool: pg.Pool,
  walletAddress: string,
  pausedUntil: Date | null,
): Promise<void> {
  await pool.query("UPDATE telegram_links SET paused_until = $1 WHERE wallet_address = $2", [
    pausedUntil?.toISOString() ?? null,
    walletAddress,
  ]);
}

// ---------------------------------------------------------------------------
// Watched tokens
// ---------------------------------------------------------------------------

export interface WatchedTokenRow {
  wallet_address: string;
  mint: string;
  symbol: string;
  pool_address: string | null;
}

export async function addWatchedToken(
  pool: pg.Pool,
  walletAddress: string,
  mint: string,
  symbol: string,
  poolAddress?: string | null,
): Promise<void> {
  await pool.query(
    `INSERT INTO watched_tokens(wallet_address, mint, symbol, pool_address)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (wallet_address, mint) DO UPDATE SET symbol = EXCLUDED.symbol, pool_address = EXCLUDED.pool_address`,
    [walletAddress, mint, symbol, poolAddress ?? null],
  );
}

/** Distinct mints watched by anyone (one watcher per token, many subscribers). */
export async function listDistinctWatchedMints(pool: pg.Pool): Promise<WatchedTokenRow[]> {
  const { rows } = await pool.query<WatchedTokenRow>(
    `SELECT DISTINCT ON (mint) wallet_address, mint, symbol, pool_address
     FROM watched_tokens ORDER BY mint, wallet_address`,
  );
  return rows;
}

export async function listWatchedTokens(
  pool: pg.Pool,
  walletAddress: string,
): Promise<WatchedTokenRow[]> {
  const { rows } = await pool.query<WatchedTokenRow>(
    "SELECT wallet_address, mint, symbol, pool_address FROM watched_tokens WHERE wallet_address = $1 ORDER BY symbol",
    [walletAddress],
  );
  return rows;
}

export async function listSubscribersForMint(pool: pg.Pool, mint: string): Promise<string[]> {
  const { rows } = await pool.query<{ wallet_address: string }>(
    "SELECT wallet_address FROM watched_tokens WHERE mint = $1",
    [mint],
  );
  return rows.map((r) => r.wallet_address);
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

export interface AlertRow {
  id: string;
  wallet_address: string;
  mint: string;
  symbol: string;
  code: string;
  level: string;
  title: string;
  facts: string[];
  txs: string[];
  shown_usd: number | null;
  exit_usd: number | null;
  event_at: Date;
  created_at: Date;
}

export async function insertAlert(pool: pg.Pool, alert: Omit<AlertRow, "created_at">): Promise<void> {
  await pool.query(
    `INSERT INTO alerts(id, wallet_address, mint, symbol, code, level, title, facts, txs, shown_usd, exit_usd, event_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      alert.id,
      alert.wallet_address,
      alert.mint,
      alert.symbol,
      alert.code,
      alert.level,
      alert.title,
      JSON.stringify(alert.facts),
      JSON.stringify(alert.txs),
      alert.shown_usd,
      alert.exit_usd,
      alert.event_at.toISOString(),
    ],
  );
}

/** Last alert for a token+code for a wallet (for the dedupe rule). */
export async function lastAlertFor(
  pool: pg.Pool,
  walletAddress: string,
  mint: string,
  code: string,
): Promise<{ level: string; created_at: Date } | null> {
  const { rows } = await pool.query<{ level: string; created_at: Date }>(
    `SELECT level, created_at FROM alerts
     WHERE wallet_address = $1 AND mint = $2 AND code = $3
     ORDER BY created_at DESC LIMIT 1`,
    [walletAddress, mint, code],
  );
  return rows[0] ?? null;
}

export async function listAlerts(
  pool: pg.Pool,
  walletAddress: string,
  limit = 50,
): Promise<AlertRow[]> {
  const { rows } = await pool.query<AlertRow>(
    `SELECT id, wallet_address, mint, symbol, code, level, title, facts, txs,
            shown_usd, exit_usd, event_at, created_at
     FROM alerts WHERE wallet_address = $1 ORDER BY created_at DESC LIMIT $2`,
    [walletAddress, limit],
  );
  return rows;
}

export async function getAlert(pool: pg.Pool, id: string): Promise<AlertRow | null> {
  const { rows } = await pool.query<AlertRow>(
    `SELECT id, wallet_address, mint, symbol, code, level, title, facts, txs,
            shown_usd, exit_usd, event_at, created_at FROM alerts WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Muted
// ---------------------------------------------------------------------------

export async function muteToken(
  pool: pg.Pool,
  walletAddress: string,
  mint: string,
  mutedUntil: Date,
): Promise<void> {
  // A signed mute can arrive before any other row exists for the wallet
  // (signature proves ownership; the FK needs the parent row).
  await pool.query(
    "INSERT INTO wallets(address) VALUES ($1) ON CONFLICT (address) DO NOTHING",
    [walletAddress],
  );
  await pool.query(
    `INSERT INTO muted(wallet_address, mint, muted_until) VALUES ($1, $2, $3)
     ON CONFLICT (wallet_address, mint) DO UPDATE SET muted_until = EXCLUDED.muted_until`,
    [walletAddress, mint, mutedUntil.toISOString()],
  );
}

export async function isMuted(
  pool: pg.Pool,
  walletAddress: string,
  mint: string,
): Promise<boolean> {
  const { rows } = await pool.query<{ muted_until: Date }>(
    "SELECT muted_until FROM muted WHERE wallet_address = $1 AND mint = $2",
    [walletAddress, mint],
  );
  const row = rows[0];
  return Boolean(row && row.muted_until.getTime() > Date.now());
}

export async function deleteWalletData(pool: pg.Pool, walletAddress: string): Promise<void> {
  await pool.query("DELETE FROM wallets WHERE address = $1", [walletAddress]);
}

// ---------------------------------------------------------------------------
// Auth nonces (wallet-signed actions: link / mute / pause / unlink)
// ---------------------------------------------------------------------------

export interface AuthNonceRow {
  nonce: string;
  wallet_address: string;
  action: string;
  detail: string;
  message: string;
  expires_at: Date;
  used_at: Date | null;
}

export async function createAuthNonce(
  pool: pg.Pool,
  walletAddress: string,
  action: string,
  detail: string,
  nonce: string,
  message: string,
  expiresAt: Date,
): Promise<void> {
  // Opportunistic cleanup so the table cannot grow without bound.
  await pool.query("DELETE FROM auth_nonces WHERE expires_at < now()");
  await pool.query(
    "INSERT INTO auth_nonces(nonce, wallet_address, action, detail, message, expires_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [nonce, walletAddress, action, detail, message, expiresAt.toISOString()],
  );
}

/**
 * Atomically consume a nonce: succeeds exactly once, only for the wallet
 * and action it was issued to, and only before expiry. Returns the stored
 * row (with the exact message to verify) or null.
 */
export async function consumeAuthNonce(
  pool: pg.Pool,
  nonce: string,
  walletAddress: string,
  action: string,
): Promise<AuthNonceRow | null> {
  const { rows } = await pool.query<AuthNonceRow>(
    `UPDATE auth_nonces SET used_at = now()
     WHERE nonce = $1 AND wallet_address = $2 AND action = $3
       AND used_at IS NULL AND expires_at > now()
     RETURNING *`,
    [nonce, walletAddress, action],
  );
  return rows[0] ?? null;
}
