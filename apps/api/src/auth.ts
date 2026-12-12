/**
 * Wallet-signed action auth (judge review fix, 2026-12-12).
 *
 * Before this, POST /api/mute, /api/pause and /api/unlink took only
 * { wallet } — anyone could pause a victim's alarms for 7 days or delete
 * their data with one request, and /api/link issued codes for any wallet
 * (re-linking someone else's wallet to your chat silences them).
 *
 * Protocol:
 *   1. GET /api/auth/nonce?wallet&action&detail
 *      -> { nonce, message, expiresAt } (5-min TTL, single use).
 *      The exact message is stored server-side with the nonce.
 *   2. The wallet signs `message` (wallet adapter signMessage).
 *   3. POST the action with { wallet, ..., nonce, signature }.
 *      The server atomically consumes the nonce (exactly once, only for
 *      that wallet + action, only before expiry), checks the action
 *      detail matches what was signed, and verifies the ed25519
 *      signature against the wallet address. Anything else -> 401.
 *
 * Read-only ("watch an address") users cannot sign; they use the linked
 * Telegram chat instead (/pause, /mute, /stop), where owning the chat
 * is the proof. First-time linking stays unsigned so watch-address
 * onboarding works; RE-linking an already-linked wallet requires a
 * signature (enforced in the /api/link route).
 *
 * No new dependencies: ed25519 verification is Node's built-in crypto;
 * base58 decoding is implemented here and covered by tests.
 */
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

export const AUTH_ACTIONS = ["link", "mute", "pause", "unlink"] as const;
export type AuthAction = (typeof AUTH_ACTIONS)[number];

export function isAuthAction(v: unknown): v is AuthAction {
  return typeof v === "string" && (AUTH_ACTIONS as readonly string[]).includes(v);
}

const ACTION_LABELS: Record<AuthAction, string> = {
  link: "link Telegram alarms to this wallet",
  mute: "mute a token's alarms",
  pause: "pause or resume alarms",
  unlink: "unlink Telegram and delete my data",
};

/**
 * Canonical detail string binding a signature to the exact action fields.
 * The web client builds the same string when requesting a nonce; the
 * route rebuilds it from the POST body and requires an exact match.
 */
export function authDetail(
  action: AuthAction,
  fields: { mint?: string; hours?: number },
): string {
  if (action === "mute") return `mint=${fields.mint ?? ""} hours=${fields.hours ?? ""}`;
  if (action === "pause") return `hours=${fields.hours ?? ""}`;
  return "-";
}

/** The exact message the wallet is asked to sign. Shown in the wallet UI. */
export function buildAuthMessage(
  action: AuthAction,
  wallet: string,
  detail: string,
  nonce: string,
  expiresAtIso: string,
): string {
  return [
    "Exit Alarm — prove this wallet is yours",
    `Action: ${ACTION_LABELS[action]}`,
    `Wallet: ${wallet}`,
    `Detail: ${detail}`,
    `Nonce: ${nonce}`,
    `Expires: ${expiresAtIso}`,
  ].join("\n");
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decode a base58 string. Returns null on any invalid character. */
export function base58Decode(input: string): Buffer | null {
  if (!input) return null;
  let zeros = 0;
  while (zeros < input.length && input[zeros] === "1") zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < input.length; i++) {
    const idx = BASE58_ALPHABET.indexOf(input[i]);
    if (idx === -1) return null;
    let carry = idx;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = Buffer.alloc(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[zeros + bytes.length - 1 - i] = bytes[i];
  }
  return out;
}

/** True if the string is a Solana address (base58, 32 bytes). */
export function isWalletAddress(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const raw = base58Decode(v);
  return raw !== null && raw.length === 32;
}

// SPKI DER prefix for an ed25519 public key (RFC 8410).
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/**
 * Verify an ed25519 signature (base64) over `message` for a Solana
 * wallet address. Any malformed input is simply false.
 */
export function verifyWalletSignature(
  wallet: string,
  message: string,
  signatureB64: string,
): boolean {
  try {
    const raw = base58Decode(wallet);
    if (!raw || raw.length !== 32) return false;
    const signature = Buffer.from(signatureB64, "base64");
    if (signature.length !== 64) return false;
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: "der",
      type: "spki",
    });
    return cryptoVerify(null, Buffer.from(message, "utf8"), key, signature);
  } catch {
    return false;
  }
}

export interface NonceStore {
  consume(
    nonce: string,
    wallet: string,
    action: AuthAction,
  ): Promise<{ message: string; detail: string } | null>;
}

/**
 * Verify a signed action end to end. The nonce is consumed first, so a
 * signature can never be replayed — even a failed verification burns it
 * and the client simply requests a fresh nonce.
 */
export async function verifySignedAction(
  store: NonceStore,
  input: {
    wallet: string;
    action: AuthAction;
    detail: string;
    nonce: string;
    signature: string;
  },
): Promise<boolean> {
  if (!input.nonce || !input.signature) return false;
  const row = await store.consume(input.nonce, input.wallet, input.action);
  if (!row) return false;
  if (row.detail !== input.detail) return false;
  return verifyWalletSignature(input.wallet, row.message, input.signature);
}
