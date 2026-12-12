/**
 * Wallet-signed actions (link / mute / pause / unlink).
 *
 * The server issues a one-time nonce plus the exact message to sign;
 * the wallet signs it (signMessage); the API verifies the signature
 * before acting. Read-only ("watch an address") users have no key to
 * sign with — they manage alarms from the linked Telegram chat
 * (/pause, /mute, /stop) instead.
 */
import { api, type SignedAuth } from "./api";

export type AuthAction = "link" | "mute" | "pause" | "unlink";

/**
 * Canonical detail string binding a signature to the exact action
 * fields. Must match authDetail() in apps/api/src/auth.ts.
 */
export function authDetail(
  action: AuthAction,
  fields: { mint?: string; hours?: number },
): string {
  if (action === "mute") return `mint=${fields.mint ?? ""} hours=${fields.hours ?? ""}`;
  if (action === "pause") return `hours=${fields.hours ?? ""}`;
  return "-";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Ask the server for a nonce, have the wallet sign the message, and
 * return the proof to attach to the action request. Throws if the
 * user rejects the signature in their wallet.
 */
export async function signAction(
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
  wallet: string,
  action: AuthAction,
  fields: { mint?: string; hours?: number } = {},
): Promise<SignedAuth> {
  const detail = authDetail(action, fields);
  const { nonce, message } = await api.authNonce(wallet, action, detail);
  const signature = await signMessage(new TextEncoder().encode(message));
  return { nonce, signature: toBase64(signature) };
}
