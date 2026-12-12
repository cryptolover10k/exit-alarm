import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import {
  authDetail,
  base58Decode,
  buildAuthMessage,
  isWalletAddress,
  verifySignedAction,
  verifyWalletSignature,
  type AuthAction,
  type NonceStore,
} from "./auth.js";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Buffer): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => ALPHABET[d]).join("");
}

function makeWallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" }) as { x: string };
  const raw = Buffer.from(jwk.x, "base64url");
  const address = base58Encode(raw);
  const sign = (message: string) =>
    cryptoSign(null, Buffer.from(message, "utf8"), privateKey).toString("base64");
  return { address, sign };
}

describe("base58Decode / isWalletAddress", () => {
  it("decodes the all-ones address to 32 zero bytes", () => {
    const raw = base58Decode("11111111111111111111111111111111");
    expect(raw).not.toBeNull();
    expect(raw!.length).toBe(32);
    expect(raw!.every((b) => b === 0)).toBe(true);
  });

  it("round-trips a generated wallet address", () => {
    const { address } = makeWallet();
    expect(isWalletAddress(address)).toBe(true);
    expect(base58Decode(address)!.length).toBe(32);
  });

  it("rejects invalid input", () => {
    expect(base58Decode("")).toBeNull();
    expect(base58Decode("0OIl")).toBeNull(); // not in the base58 alphabet
    expect(isWalletAddress("not an address")).toBe(false);
    expect(isWalletAddress(42)).toBe(false);
    expect(isWalletAddress("1111")).toBe(false); // valid base58, wrong length
  });
});

describe("verifyWalletSignature", () => {
  it("accepts a real signature and rejects tampering", () => {
    const { address, sign } = makeWallet();
    const message = buildAuthMessage("mute", address, "mint=X hours=24", "abc123", "2026-12-12T08:40:00.000Z");
    const sig = sign(message);
    expect(verifyWalletSignature(address, message, sig)).toBe(true);
    // Tampered message
    expect(verifyWalletSignature(address, message.replace("mute", "unlink"), sig)).toBe(false);
    // Wrong wallet
    const other = makeWallet();
    expect(verifyWalletSignature(other.address, message, sig)).toBe(false);
    // Garbage signature
    expect(verifyWalletSignature(address, message, "aGVsbG8=")).toBe(false);
    expect(verifyWalletSignature(address, message, "")).toBe(false);
  });
});

/** In-memory nonce store with the same semantics as the SQL consume. */
function makeStore() {
  const rows = new Map<
    string,
    { wallet: string; action: AuthAction; detail: string; message: string; expiresAt: number; used: boolean }
  >();
  const store: NonceStore & {
    issue: (wallet: string, action: AuthAction, detail: string, message: string, ttlMs?: number) => string;
  } = {
    issue(wallet, action, detail, message, ttlMs = 5 * 60_000) {
      const nonce = `nonce-${rows.size}-${Math.random().toString(16).slice(2)}`;
      rows.set(nonce, { wallet, action, detail, message, expiresAt: Date.now() + ttlMs, used: false });
      return nonce;
    },
    async consume(nonce, wallet, action) {
      const row = rows.get(nonce);
      if (!row || row.used || row.wallet !== wallet || row.action !== action) return null;
      if (row.expiresAt <= Date.now()) return null;
      row.used = true;
      return { message: row.message, detail: row.detail };
    },
  };
  return store;
}

describe("verifySignedAction", () => {
  it("accepts a valid signed action exactly once (replay -> false)", async () => {
    const { address, sign } = makeWallet();
    const store = makeStore();
    const detail = authDetail("mute", { mint: "Mint111", hours: 24 });
    const message = buildAuthMessage("mute", address, detail, "n1", "2026-12-12T08:40:00.000Z");
    const nonce = store.issue(address, "mute", detail, message);
    const input = { wallet: address, action: "mute" as const, detail, nonce, signature: sign(message) };
    expect(await verifySignedAction(store, input)).toBe(true);
    // Replay of the identical request must fail: the nonce is burned.
    expect(await verifySignedAction(store, input)).toBe(false);
  });

  it("rejects unsigned, wrong-action, wrong-detail and expired requests", async () => {
    const { address, sign } = makeWallet();
    const store = makeStore();
    const detail = authDetail("pause", { hours: 24 });
    const message = buildAuthMessage("pause", address, detail, "n2", "2026-12-12T08:40:00.000Z");
    const sig = sign(message);

    // Unsigned
    const n1 = store.issue(address, "pause", detail, message);
    expect(
      await verifySignedAction(store, { wallet: address, action: "pause", detail, nonce: n1, signature: "" }),
    ).toBe(false);

    // A pause signature cannot be spent as an unlink.
    const n2 = store.issue(address, "pause", detail, message);
    expect(
      await verifySignedAction(store, { wallet: address, action: "unlink", detail: "-", nonce: n2, signature: sig }),
    ).toBe(false);

    // Detail mismatch: signed for 24h, spent on 168h.
    const n3 = store.issue(address, "pause", detail, message);
    expect(
      await verifySignedAction(store, {
        wallet: address,
        action: "pause",
        detail: authDetail("pause", { hours: 168 }),
        nonce: n3,
        signature: sig,
      }),
    ).toBe(false);

    // Expired nonce.
    const n4 = store.issue(address, "pause", detail, message, -1);
    expect(
      await verifySignedAction(store, { wallet: address, action: "pause", detail, nonce: n4, signature: sig }),
    ).toBe(false);

    // Unknown nonce.
    expect(
      await verifySignedAction(store, { wallet: address, action: "pause", detail, nonce: "nope", signature: sig }),
    ).toBe(false);
  });
});
