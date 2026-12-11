import { useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { api, usd, type Holding } from "../lib/api";

/** Base64 <-> bytes without Node's Buffer (browser-safe). */
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const CHIPS = [25, 50, 100] as const;

export function Sell({
  mint,
  wallet,
  onBack,
  onDone,
}: {
  mint: string;
  wallet: string;
  onBack: () => void;
  onDone: (signature: string) => void;
}) {
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const [holding, setHolding] = useState<Holding | null>(null);
  const [pct, setPct] = useState<number>(100);
  const [slippage, setSlippage] = useState(3);
  const [quote, setQuote] = useState<{
    requestId: string;
    outUsd: number;
    priceImpactPct: number;
    route?: string;
    transaction: string | null;
    fetchedAt: number;
  } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteAge, setQuoteAge] = useState(0);
  const [understood, setUnderstood] = useState(false);
  const [signing, setSigning] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const amountRaw = useMemo(() => {
    if (!holding) return "0";
    const raw = BigInt(holding.balanceRaw);
    return ((raw * BigInt(pct)) / 100n).toString();
  }, [holding, pct]);

  useEffect(() => {
    let cancelled = false;
    api
      .holdings(wallet)
      .then((h) => {
        if (!cancelled) setHolding(h.holdings.find((x) => x.mint === mint) ?? null);
      })
      .catch(() => {
        if (!cancelled) setHolding(null);
      });
    return () => {
      cancelled = true;
    };
  }, [wallet, mint]);

  const fetchQuote = async (withTaker: boolean) => {
    if (amountRaw === "0") return;
    setQuoteError(null);
    try {
      const q = await api.sellQuote(mint, amountRaw, withTaker ? publicKey?.toBase58() : undefined);
      setQuote({ ...q, fetchedAt: Date.now() });
    } catch (e) {
      setQuoteError(e instanceof Error ? e.message : "Quote failed");
      setQuote(null);
    }
  };

  // Fresh quote on amount change; re-quote before signing (spec §6).
  useEffect(() => {
    void fetchQuote(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountRaw]);

  // Quote age ticker (aria-live for the refresh line, spec §8.6).
  useEffect(() => {
    timer.current = window.setInterval(() => {
      setQuoteAge(quote ? Math.floor((Date.now() - quote.fetchedAt) / 1000) : 0);
    }, 1000);
    return () => window.clearInterval(timer.current);
  }, [quote]);

  const highImpact = quote !== null && quote.priceImpactPct > 0.15;
  const canReview = quote !== null && (!highImpact || understood) && !signing && !simError;

  const reviewInWallet = async () => {
    setError(null);
    setSimError(null);
    if (!publicKey || !signTransaction) {
      setError("Connect your wallet to sign.");
      return;
    }
    setSigning(true);
    try {
      // Re-quote if older than 20 s (spec §6), this time with taker for a tx.
      let q = quote;
      if (!q || Date.now() - q.fetchedAt > 20_000 || !q.transaction) {
        const fresh = await api.sellQuote(mint, amountRaw, publicKey.toBase58());
        q = { ...fresh, fetchedAt: Date.now() };
        setQuote(q);
      }
      if (!q.transaction) {
        setError("No route for this amount. Try a smaller amount.");
        return;
      }
      const tx = VersionedTransaction.deserialize(b64ToBytes(q.transaction));
      // Simulate before asking the wallet to sign (spec §6).
      const sim = await connection.simulateTransaction(tx);
      if (sim.value.err) {
        setSimError(`Simulation failed: ${JSON.stringify(sim.value.err)}. Nothing was signed.`);
        return;
      }
      const signed = await signTransaction(tx);
      const signedB64 = bytesToB64(signed.serialize());
      const result = await api.sellExecute(q.requestId, signedB64);
      onDone(result.signature);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Signing failed. The quote is unchanged — try again.");
    } finally {
      setSigning(false);
    }
  };

  return (
    <div className="px-4 pb-28 pt-4">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-surf2"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>

      <h1 className="mt-4 font-display text-[22px] font-semibold">Sell to USDC</h1>

      <div className="mt-4 flex gap-2" role="group" aria-label="Amount to sell">
        {CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={pct === c}
            onClick={() => setPct(c)}
            className={`h-[48px] flex-1 rounded-full font-display text-[15px] font-semibold ${
              pct === c ? "bg-primary text-on-primary" : "bg-surf2 text-text2"
            }`}
          >
            {c}%
          </button>
        ))}
      </div>

      <section aria-label="Quote" className="mt-4 rounded-[18px] border border-border bg-surf p-4">
        <p className="text-sm text-muted">
          You sell {holding ? `${((holding.balance * pct) / 100).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${holding.symbol}` : "—"}
        </p>
        <p className="mt-1 text-sm text-muted">You receive about</p>
        {quoteError ? (
          <p className="mt-2 font-display text-[20px] font-semibold">No buyer at any price right now. Try a smaller amount.</p>
        ) : quote ? (
          <>
            <p className="font-display text-[36px] font-semibold leading-tight">{usd(quote.outUsd)} USDC</p>
            <p className="mt-1 text-xs text-muted" aria-live="polite">
              Quote updated {quoteAge} s ago &middot; refreshes before you sign
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-text2">Getting a fresh quote&hellip;</p>
        )}
        {quote && (
          <dl className="mt-4 space-y-2 border-t border-border pt-4">
            <div className="flex justify-between">
              <dt className="text-sm text-muted">Price impact</dt>
              <dd className={`font-mono text-sm ${highImpact ? "text-amber-text" : "text-text"}`}>
                {(quote.priceImpactPct * 100).toFixed(2)}%
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-sm text-muted">Route</dt>
              <dd className="font-mono text-sm text-text">{quote.route ?? "Jupiter"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-sm text-muted">Max slippage</dt>
              <dd className="font-mono text-sm text-text">
                <label htmlFor="slippage" className="sr-only">Max slippage percent</label>
                <input
                  id="slippage"
                  type="number"
                  min={0.5}
                  max={15}
                  step={0.5}
                  value={slippage}
                  onChange={(e) => setSlippage(Math.min(15, Math.max(0.5, Number(e.target.value) || 3)))}
                  className="w-16 rounded-md border border-border bg-surf2 px-2 py-1 text-right"
                />
                %
              </dd>
            </div>
          </dl>
        )}
      </section>

      {highImpact && (
        <section aria-label="High price impact warning" className="mt-4 rounded-[18px] bg-amber-bg p-4">
          <p className="font-display text-[16px] font-semibold text-amber-text">High price impact</p>
          <p className="mt-1 text-sm text-text2">
            Selling this much moves the price. You&rsquo;ll get much less than the shown value.
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
              className="mt-0.5 h-5 w-5 accent-[#F5A524]"
            />
            I understand
          </label>
        </section>
      )}

      {simError && (
        <p className="mt-4 rounded-[12px] bg-red-bg p-3 text-sm text-red-text">{simError}</p>
      )}
      {error && <p className="mt-4 text-sm text-red-text">{error}</p>}

      <button
        type="button"
        onClick={reviewInWallet}
        disabled={!canReview}
        className="mt-6 h-[52px] w-full rounded-[14px] bg-primary font-display text-[16px] font-semibold text-on-primary disabled:opacity-40"
      >
        {signing ? "Waiting for your wallet…" : "Review in wallet"}
      </button>

      <p className="mt-4 text-center text-xs leading-relaxed text-muted">
        Swap built with Jupiter. Your wallet signs. We never hold your money.
      </p>
    </div>
  );
}
